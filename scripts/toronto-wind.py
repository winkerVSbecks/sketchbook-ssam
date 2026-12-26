"""Extract the wind over Toronto for src/sketches/wind (writes wind.json).

Each day holds 25 hours, from midnight to midnight in Toronto. An hour is a square of samples,
row by row from the north-west corner, 10 m above the ground:
{step, count, days: {date: [[east, south, east, south, ...], ...]}}
  step         metres between samples, across and down
  count        samples along each side
  east, south  the way the air is moving, in tenths of a metre a second; y runs down, as on a canvas

The wind is modelled, not measured: it is the hourly analysis of NOAA's HRRR, a 3 km weather model
that starts each hour from the latest observations. It is read from the University of Utah's copy
in a public bucket (https://hrrrzarr.s3.amazonaws.com). NOAA's data is in the public domain.

  pip install numcodecs numpy pyproj requests
  python scripts/toronto-wind.py src/sketches/wind
"""

import json
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
import requests
from numcodecs import Blosc
from pyproj import Proj

# Days when the wind blew several ways across the city at once: a calm midnight, and lake breezes.
DAYS = ["2026-01-06", "2024-01-06", "2023-06-12", "2023-07-09", "2024-08-18"]

CENTRE = (-79.39, 43.72)
STEP = 3000
COUNT = 21

BUCKET = "https://hrrrzarr.s3.amazonaws.com"
CHUNK = 150
CELL = 3000
LCC = Proj(proj="lcc", lat_1=38.5, lat_2=38.5, lat_0=38.5, lon_0=-97.5, R=6371229)
CORNER = LCC(-122.719528, 21.138123)


def model_grid(lon, lat):
    """Column and row in the model's own grid, whose rows run north."""
    x, y = LCC(lon, lat)
    return (x - CORNER[0]) / CELL, (y - CORNER[1]) / CELL


def samples():
    """Column and row of every sample, and how far the model's grid is turned from north there."""
    offsets = (np.arange(COUNT) - (COUNT - 1) / 2) * STEP
    east, south = np.meshgrid(offsets, offsets)
    lat = CENTRE[1] - south / 111_132
    lon = CENTRE[0] + east / (111_320 * np.cos(np.radians(CENTRE[1])))
    turn = np.radians(lon + 97.5) * np.sin(np.radians(38.5))
    return *model_grid(lon, lat), turn


def component(when, name, row, column):
    day = when.strftime("%Y%m%d")
    path = f"sfc/{day}/{day}_{when:%H}z_anl.zarr/10m_above_ground/{name}/10m_above_ground/{name}"
    response = requests.get(f"{BUCKET}/{path}/{row}.{column}", timeout=60)
    response.raise_for_status()
    raw = Blosc().decode(response.content)
    # The archive has changed between 16 and 32 bit numbers over the years.
    dtype = "<f2" if len(raw) == CHUNK * CHUNK * 2 else "<f4"
    return np.frombuffer(raw, dtype).reshape(CHUNK, CHUNK).astype(float)


def between(grid, x, y):
    """Bilinear interpolation."""
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = x - x0, y - y0
    top = grid[y0, x0] * (1 - fx) + grid[y0, x0 + 1] * fx
    bottom = grid[y0 + 1, x0] * (1 - fx) + grid[y0 + 1, x0 + 1] * fx
    return top * (1 - fy) + bottom * fy


def wind(when):
    x, y, turn = samples()
    column, row = int(x.min() // CHUNK), int(y.min() // CHUNK)
    x, y = x - column * CHUNK, y - row * CHUNK
    assert x.max() < CHUNK - 1 and y.max() < CHUNK - 1, "the city spans two chunks"
    u = between(component(when, "UGRD", row, column), x, y)
    v = between(component(when, "VGRD", row, column), x, y)
    # From the model's own axes to true east and north.
    east = u * np.cos(turn) + v * np.sin(turn)
    north = v * np.cos(turn) - u * np.sin(turn)
    return np.rint(np.stack([east, -north], axis=-1) * 10).astype(int).ravel().tolist()


def hours(day):
    midnight = datetime.fromisoformat(day).replace(tzinfo=ZoneInfo("America/Toronto"))
    first = midnight.astimezone(timezone.utc)
    return [first + timedelta(hours=h) for h in range(25)]


def main(folder):
    with ThreadPoolExecutor(12) as pool:
        days = {day: list(pool.map(wind, hours(day))) for day in DAYS}
    data = {"step": STEP, "count": COUNT, "days": days}
    path = Path(folder) / "wind.json"
    path.write_text(json.dumps(data, separators=(",", ":")))
    print(path, path.stat().st_size, "bytes")


if __name__ == "__main__":
    main(sys.argv[1])
