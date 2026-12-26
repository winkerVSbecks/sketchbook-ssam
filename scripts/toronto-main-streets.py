"""Extract Toronto's main streets for src/sketches/wind (writes streets.json).

{turn, outline: [[x, y, ...], ...], streets: [[rank, x, y, ...], ...]}
  turn  degrees anticlockwise that the city's grid leans from north, and that x and y are turned
        back by, so that the grid is upright
  x, y  metres from the middle of wind.json; y runs down, as on a canvas
  rank  0 for highways and the largest roads, 1 for secondary ones, 2 for tertiary

Reads Overture Maps the way scripts/toronto-streets.py does. The streets are (c) OpenStreetMap
contributors, available under the ODbL.

  pip install pyarrow fsspec aiohttp requests shapely numpy pyproj
  python scripts/toronto-main-streets.py src/sketches/wind
"""

import importlib.util
import json
import sys
from pathlib import Path

import numpy as np
import shapely
from shapely.ops import linemerge

spec = importlib.util.spec_from_file_location(
    "toronto_streets", Path(__file__).with_name("toronto-streets.py")
)
city_map = importlib.util.module_from_spec(spec)
spec.loader.exec_module(city_map)

CENTRE = (-79.39, 43.72)  # as in scripts/toronto-wind.py
RANKS = {"motorway": 0, "trunk": 0, "primary": 0, "secondary": 1, "tertiary": 2}
SHORTEST = 150  # metres
DETAIL = 12  # metres a simplified street may stray


def main(folder):
    city = shapely.union_all(
        city_map.metres(
            [
                r["geometry"]
                for r in city_map.read(
                    "divisions",
                    "division_area",
                    ["names", "subtype", "country", "class"],
                    lambda r: r["country"] == "CA"
                    and r["names"]["primary"] == "Toronto"
                    and r["class"] == "land"
                    and r["subtype"] in ("county", "locality"),
                )
            ]
        )
    )
    segments = city_map.read(
        "transportation",
        "segment",
        ["class", "subclass"],
        lambda r: r["class"] in RANKS and r["subclass"] != "link",
    )
    shapes = city_map.metres([r["geometry"] for r in segments])
    ranks = np.array([RANKS[r["class"]] for r in segments])

    # The direction most of the length of these streets runs in, give or take a right angle.
    d = np.concatenate([np.diff(shapely.get_coordinates(s), axis=0) for s in shapes])
    bearings = (np.degrees(np.arctan2(d[:, 1], d[:, 0])) + 45) % 90 - 45
    counts, edges = np.histogram(bearings, 180, (-45, 45), weights=np.hypot(*d.T))
    near = abs(bearings - edges[counts.argmax()] - 0.25) < 3
    turn = np.average(bearings[near], weights=np.hypot(*d[near].T))

    middle = shapely.get_coordinates(city_map.metres([shapely.Point(CENTRE).wkb]))[0]
    a = np.radians(turn)
    upright = np.array([[np.cos(a), np.sin(a)], [np.sin(a), -np.cos(a)]])

    def flat(shape):
        points = (shapely.get_coordinates(shape) - middle) @ upright.T
        return np.rint(points).astype(int).ravel().tolist()

    streets = []
    for rank in (0, 1, 2):
        inside = shapely.intersection(shapes[(ranks == rank) & shapely.intersects(shapes, city)], city)
        merged = linemerge([p for p in shapely.get_parts(inside) if p.geom_type == "LineString"])
        streets += [
            [rank, *flat(line.simplify(DETAIL))]
            for line in shapely.get_parts(merged)
            if line.length >= SHORTEST
        ]
    parts = [p for p in shapely.get_parts(city) if p.area > 2e5]
    data = {
        "source": f"Overture Maps {city_map.RELEASE}. Streets (c) OpenStreetMap contributors, "
        "ODbL, https://www.openstreetmap.org/copyright",
        "turn": round(float(turn), 2),
        "outline": [flat(p.exterior.simplify(20)) for p in parts],
        "streets": streets,
    }
    path = Path(folder) / "streets.json"
    path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False))
    print(path, path.stat().st_size, "bytes,", len(streets), f"streets, turned {turn:.1f} degrees")
    points = np.array(sum(data["outline"], [])).reshape(-1, 2)
    print("extent", points.min(0), points.max(0))


if __name__ == "__main__":
    main(sys.argv[1])
