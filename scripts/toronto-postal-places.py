"""Find where each postal area of src/sketches/city-map/postal.json is (writes places.json).

{code: [x, y]}, the middle of the area's addresses
  x, y  metres from the middle of wind.json, turned so that the city's grid is upright; y runs
        down, as on a canvas

Needs the packages of scripts/toronto-streets.py.

  python scripts/toronto-postal-places.py src/sketches/wind
"""

import importlib.util
import json
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely

spec = importlib.util.spec_from_file_location(
    "toronto_streets", Path(__file__).with_name("toronto-streets.py")
)
city_map = importlib.util.module_from_spec(spec)
spec.loader.exec_module(city_map)

CENTRE = (-79.39, 43.72)  # as in scripts/toronto-wind.py


def main(folder):
    turn = np.radians(json.loads((Path(folder) / "streets.json").read_text())["turn"])
    upright = np.array([[np.cos(turn), np.sin(turn)], [np.sin(turn), -np.cos(turn)]])
    rows = city_map.read(
        "addresses", "address", ["postcode"], lambda r: (r["postcode"] or "").startswith("M")
    )
    points = shapely.get_coordinates(city_map.metres([r["geometry"] for r in rows]))
    middle = shapely.get_coordinates(city_map.metres([shapely.Point(CENTRE).wkb]))[0]
    areas = defaultdict(list)
    for row, point in zip(rows, points):
        areas[row["postcode"][:3]].append(point)
    places = {
        code: np.rint((np.median(areas[code], axis=0) - middle) @ upright.T).astype(int).tolist()
        for code in sorted(areas)
    }
    path = Path(folder) / "places.json"
    path.write_text(json.dumps(places, separators=(",", ":")) + "\n")
    print(path, len(places), "areas")


if __name__ == "__main__":
    main(sys.argv[1])
