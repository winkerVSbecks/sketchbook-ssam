"""Extract Toronto's streets for src/sketches/city-map (writes blocks.json,
streets.json and postal.json).

A block is a region enclosed by streets. Each is reduced to what the sketch uses:
[x, y, area, aspect, turn]
  x, y    centroid, metres east and north of the south-west corner of the city
  area    square metres
  aspect  width / height, once the block is turned upright
  turn    degrees anticlockwise from the city's grid, -45 to 45

A curving street (a named one, or a ramp) is simplified to the fewest circular arcs that stay
close to it, joined end to end:
[name, x, y, bulge, x, y, bulge, x, y, ...]
  x, y    metres, turned so that the city's grid is upright; y runs down, as on a canvas
  bulge   how the street curves between two points: the tangent of a quarter of the angle it
          sweeps, 0 for straight, positive for clockwise on screen

A postal area is the part of the city that shares the first three characters of its postal
code. Official boundaries are not used: each block goes to the area that most of its addresses
belong to, and a block without addresses to the nearest one that has some.
{code: {outline: [[x, y, ...], ...], streets: [[rank, x, y, ...], ...]}}
  x, y    metres from the area's north-west corner, turned so that the city's grid is upright
  rank    0 for highways and main roads, 1 for local streets, 2 for lanes

Source: Overture Maps, transportation, divisions and addresses themes, read from its public bucket.
The streets are (c) OpenStreetMap contributors, available under the ODbL.

  pip install pyarrow fsspec aiohttp requests shapely numpy pyproj
  python scripts/toronto-streets.py src/sketches/city-map
"""

import json
import re
import sys
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor

import fsspec
import numpy as np
import pyarrow.compute as pc
import pyarrow.parquet as pq
import requests
import shapely
from pyproj import Transformer
from shapely.ops import linemerge, polygonize

BUCKET = 'https://overturemaps-us-west-2.s3.amazonaws.com/'
RELEASE = '2026-12-16.0'  # Overture only keeps the latest releases; see <BUCKET>?prefix=release/&delimiter=/&list-type=2
WEST, SOUTH, EAST, NORTH = -79.66, 43.57, -79.10, 43.87
STREETS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street']
MIN_AREA = 3000  # drops traffic islands
SHORTEST = 150  # metres of street
SLIVER = 60  # metres; parts of a postal area narrower than this are dropped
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


def postal_areas(faces, segments, shapes, upright):
    addresses = read('addresses', 'address', ['postcode'], lambda r: (r['postcode'] or '').startswith('M'))
    points = metres([r['geometry'] for r in addresses])
    codes = np.array([r['postcode'][:3] for r in addresses])
    faces = np.array(faces)
    votes = defaultdict(Counter)
    for point, face in zip(*shapely.STRtree(faces).query(points, predicate='within')):
        votes[face][codes[point]] += 1
    known = np.array(sorted(votes))
    nearest = known[shapely.STRtree(faces[known]).nearest(faces)]
    owner = np.array([votes[face].most_common(1)[0][0] for face in nearest])

    lanes = np.array([s['class'] == 'service' for s in segments])
    main = np.array([s['class'] in ('motorway', 'trunk', 'primary', 'secondary', 'tertiary') for s in segments])
    rank = np.where(lanes, 2, np.where(main, 0, 1))
    areas = {}
    for code in sorted(set(owner)):
        # The small buffer closes hairline gaps between neighbouring blocks.
        area = shapely.union_all(faces[owner == code].tolist()).buffer(2).buffer(-1)
        # Shrinking and regrowing drops the long slivers between highway carriageways.
        area = area.buffer(-SLIVER / 2, join_style='mitre').buffer(SLIVER / 2, join_style='mitre')
        parts = [p for p in shapely.get_parts(area) if p.area > 0.1 * area.area]
        area = shapely.MultiPolygon([shapely.Polygon(p.exterior) for p in parts])
        turn = lambda g: shapely.transform(g, lambda p: p @ upright.T)
        west, north, _, _ = turn(area).bounds
        flat = lambda g: np.round(np.asarray(turn(g).coords) - [west, north]).astype(int).ravel().tolist()
        lines = []
        for level in (0, 1, 2):
            inside = shapely.intersection(shapes[(rank == level) & shapely.intersects(shapes, area)], area)
            merged = shapely.union_all(inside)
            merged = linemerge(merged) if merged.geom_type == 'MultiLineString' else merged
            lines += [[level, *flat(line.simplify(4))] for line in shapely.get_parts(merged)
                      if line.geom_type == 'LineString' and line.length > 15]
        areas[code] = {'outline': [flat(p.exterior.simplify(5)) for p in area.geoms], 'streets': lines}
    return areas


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


def arc(points):
    """The circular arc between the first and last point that best follows the rest: (bulge, miss)."""
    chord = points[-1] - points[0]
    length = np.hypot(*chord)
    if len(points) < 3 or length < 1:
        return 0, 0 if len(points) < 3 else np.inf
    along = (points - points[0]) @ chord / length
    across = (points - points[0]) @ np.array([-chord[1], chord[0]]) / length
    straight = (0, abs(across).max())
    if straight[1] < 1:
        return straight
    # Every circle through both ends is centred on the line halfway between them; `k` is how far along it.
    k = ((along ** 2 - along * length + across ** 2) * across).sum() / (2 * (across ** 2).sum())
    radius = np.hypot(length / 2, k)
    bulge = 2 * (k + np.sign(across.sum()) * radius) / length
    miss = abs(np.hypot(along - length / 2, across - k) - radius).max()
    walked = np.hypot(*np.diff(points, axis=0).T).sum()
    # The circle has two arcs between the ends. Reject the wrong one by its length.
    right_way = abs(4 * np.arctan(abs(bulge)) * radius - walked) < 0.15 * walked
    return (bulge, miss) if right_way and miss < straight[1] else straight


def simplify(job):
    """The street as arcs, or None if it mostly follows the grid."""
    name, line = job
    d = np.diff(np.asarray(line.coords), axis=0)
    lengths = np.hypot(*d.T)
    off_grid = abs((np.degrees(np.arctan2(d[:, 1], d[:, 0])) + 45) % 90 - 45) > 12
    if lengths[off_grid].sum() < 0.35 * line.length:
        return None
    count = int(np.clip(line.length / 24, 4, 48))
    points = np.array([line.interpolate(t, normalized=True).coords[0] for t in np.linspace(0, 1, count + 1)])
    allowed = np.clip(line.length * 0.02, 8, 60)
    # cost[j]: the fewest arcs that reach point j, with a little added for how far they stray.
    cost = [0] + [np.inf] * count
    came = [None] * (count + 1)
    for j in range(1, count + 1):
        for i in range(j):
            bulge, miss = arc(points[i:j + 1])
            if miss <= allowed and cost[i] + 1 + 0.3 * miss / allowed < cost[j]:
                cost[j] = cost[i] + 1 + 0.3 * miss / allowed
                came[j] = i, bulge
    street, j = [], count
    while j:
        i, bulge = came[j]
        street = [round(-float(bulge), 3) + 0.0, *points[j].round(1).tolist()] + street
        j = i
    return [name, *points[0].round(1).tolist(), *street]


def main(folder):
    city = shapely.union_all(metres([r['geometry'] for r in read(
        'divisions', 'division_area', ['names', 'subtype', 'country', 'class'],
        lambda r: r['country'] == 'CA' and r['names']['primary'] == 'Toronto' and r['class'] == 'land'
        and r['subtype'] in ('county', 'locality'))]))
    print(f'city: {city.area / 1e6:.0f} km2 (Toronto is about 631)')
    segments = read(
        'transportation', 'segment', ['class', 'subclass', 'names'],
        lambda r: r['class'] in STREETS or r['subclass'] == 'alley')

    shapes = metres([r['geometry'] for r in segments])
    links = np.array([r['subclass'] == 'link' for r in segments])
    lanes = np.array([r['subclass'] == 'alley' for r in segments])
    streets = shapes[~links & ~lanes]

    shapely.prepare(city)
    faces = [f for f in polygonize(shapely.get_parts(shapely.union_all(streets))) if city.contains(f.centroid)]
    blocks = [b for b in faces
              if b.area > MIN_AREA and 4 * np.pi * b.area / b.length ** 2 > MIN_ROUNDNESS]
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
    save(f'{folder}/blocks.json', ['x', 'y', 'area', 'aspect', 'turn'], 'blocks', rows)

    named = defaultdict(list)
    for segment, shape, lane in zip(segments, shapes, lanes):
        name = 'Ramp' if segment['subclass'] == 'link' else (segment['names'] or {}).get('primary')
        if name and not lane and city.contains(shape):
            named[name].append(shape)
    a = np.radians(grid)
    upright = np.array([[np.cos(a), np.sin(a)], [np.sin(a), -np.cos(a)]])
    jobs = [(name, shapely.transform(line, lambda p: (p - [west, south]) @ upright.T))
            for name, parts in named.items() for line in shapely.get_parts(linemerge(parts) if len(parts) > 1 else parts[0])
            if line.length >= SHORTEST]
    with ProcessPoolExecutor() as pool:
        curved = [s for s in pool.map(simplify, jobs, chunksize=64) if s]
    print(f'{len(curved)} curving streets')
    save(f'{folder}/streets.json', ['name', 'x', 'y', 'bulge, x, y, ...'], 'streets', curved)

    areas = postal_areas(faces, segments, shapes, upright)
    print(f'{len(areas)} postal areas')
    save(f'{folder}/postal.json', ['rank', 'x, y, ...'], 'areas', areas)


def save(path, columns, key, rows):
    with open(path, 'w') as f:
        json.dump({
            'source': f'Overture Maps {RELEASE}. Streets (c) OpenStreetMap contributors, ODbL, https://www.openstreetmap.org/copyright',
            'columns': columns,
            key: rows,
        }, f, separators=(',', ':'), ensure_ascii=False)


if __name__ == '__main__':
    main(sys.argv[1])
