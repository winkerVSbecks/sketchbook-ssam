"""Extract Toronto's city blocks for src/sketches/city-map (writes blocks.json).

A block is a region enclosed by streets. Each is reduced to what the sketch uses:
[x, y, area, aspect, turn]
  x, y    centroid, metres east and north of the south-west corner of the city
  area    square metres
  aspect  width / height, once the block is turned upright
  turn    degrees anticlockwise from the city's grid, -45 to 45

Source: Overture Maps, transportation and divisions themes, read from its public bucket.
The streets are (c) OpenStreetMap contributors, available under the ODbL.

  pip install pyarrow fsspec aiohttp requests shapely numpy pyproj
  python scripts/toronto-blocks.py src/sketches/city-map/blocks.json
"""

import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor

import fsspec
import numpy as np
import pyarrow.compute as pc
import pyarrow.parquet as pq
import requests
import shapely
from pyproj import Transformer
from shapely.ops import polygonize

BUCKET = 'https://overturemaps-us-west-2.s3.amazonaws.com/'
RELEASE = '2026-12-16.0'  # Overture only keeps the latest releases; see <BUCKET>?prefix=release/&delimiter=/&list-type=2
WEST, SOUTH, EAST, NORTH = -79.66, 43.57, -79.10, 43.87
STREETS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street']
MIN_AREA = 3000  # drops traffic islands
MIN_ROUNDNESS = 0.2  # 4 pi area / perimeter^2; drops the strips between two carriageways


def read(theme, kind, columns, where):
    """Rows of one Overture type that touch the bounding box and pass `where`."""
    listing = requests.get(BUCKET, params={
        'list-type': '2', 'prefix': f'release/{RELEASE}/theme={theme}/type={kind}/'}, timeout=60).text
    http = fsspec.filesystem('https')

    def one(key):
        rows = []
        with http.open(BUCKET + key, block_size=1 << 20) as f:
            file = pq.ParquetFile(f)
            meta = file.metadata
            index = {meta.row_group(0).column(i).path_in_schema: i for i in range(meta.num_columns)}
            for g in range(file.num_row_groups):
                stat = {k: meta.row_group(g).column(index[f'bbox.{k}']).statistics for k in ('xmin', 'xmax', 'ymin', 'ymax')}
                if (stat['xmin'].min > EAST or stat['xmax'].max < WEST
                        or stat['ymin'].min > NORTH or stat['ymax'].max < SOUTH):
                    continue
                table = file.read_row_group(g, columns=columns + ['geometry', 'bbox'])
                box = table['bbox'].combine_chunks()
                inside = pc.and_(
                    pc.and_(pc.less(box.field('xmin'), EAST), pc.greater(box.field('xmax'), WEST)),
                    pc.and_(pc.less(box.field('ymin'), NORTH), pc.greater(box.field('ymax'), SOUTH)))
                rows += [r for r in table.filter(inside).to_pylist() if where(r)]
        return rows

    with ThreadPoolExecutor(12) as pool:
        return [r for rows in pool.map(one, re.findall(r'<Key>([^<]+)</Key>', listing)) for r in rows]


def metres(wkbs):
    to_utm = Transformer.from_crs(4326, 26917, always_xy=True)
    return shapely.transform(shapely.from_wkb(wkbs), lambda a: np.column_stack(to_utm.transform(a[:, 0], a[:, 1])))


def bearing(block):
    """Direction of the block's edges, longest counting most, folded into -45 to 45 degrees."""
    d = np.diff(np.asarray(block.exterior.coords), axis=0)
    length = np.hypot(d[:, 0], d[:, 1])
    return np.degrees(np.angle((length * np.exp(4j * np.arctan2(d[:, 1], d[:, 0]))).sum())) / 4


def aspect(block, angle):
    a = np.radians(angle)
    x, y = np.asarray(block.exterior.coords).T
    return np.ptp(x * np.cos(a) + y * np.sin(a)) / np.ptp(y * np.cos(a) - x * np.sin(a))


def main(path):
    city = shapely.union_all(metres([r['geometry'] for r in read(
        'divisions', 'division_area', ['names', 'subtype', 'country', 'class'],
        lambda r: r['country'] == 'CA' and r['names']['primary'] == 'Toronto' and r['class'] == 'land'
        and r['subtype'] in ('county', 'locality'))]))
    print(f'city: {city.area / 1e6:.0f} km2 (Toronto is about 631)')
    streets = metres([r['geometry'] for r in read(
        'transportation', 'segment', ['class', 'subclass'],
        lambda r: r['class'] in STREETS and r['subclass'] != 'link')])

    shapely.prepare(city)
    blocks = [b for b in polygonize(shapely.get_parts(shapely.union_all(streets)))
              if b.area > MIN_AREA and 4 * np.pi * b.area / b.length ** 2 > MIN_ROUNDNESS and city.contains(b.centroid)]
    bearings = np.array([bearing(b) for b in blocks])
    counts, edges = np.histogram(bearings, bins=180, range=(-45, 45))
    peak = edges[counts.argmax()] + 0.25
    grid = np.median(bearings[abs(bearings - peak) < 3])
    turns = (bearings - grid + 45) % 90 - 45
    west, south, _, _ = city.bounds
    rows = [[round(b.centroid.x - west), round(b.centroid.y - south), round(b.area), round(aspect(b, t), 3), round(turn, 1)]
            for b, t, turn in zip(blocks, bearings, turns)]
    print(f'{len(rows)} blocks, grid at {grid:.1f} degrees')
    for limit in (1, 2, 3, 5, 8, 12, 20, 30):
        print(f'  more than {limit} degrees off the grid: {np.mean(abs(turns) > limit):.1%}')
    with open(path, 'w') as f:
        json.dump({
            'source': f'Overture Maps {RELEASE}. Streets (c) OpenStreetMap contributors, ODbL, https://www.openstreetmap.org/copyright',
            'columns': ['x', 'y', 'area', 'aspect', 'turn'],
            'blocks': rows,
        }, f, separators=(',', ':'), ensure_ascii=False)


main(sys.argv[1])
