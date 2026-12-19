/**
 * Endless land: tiles of `createFieldLayout`, each with its own seed, side by
 * side with a road between them. The tile at the origin is the plan of the bare
 * seed; every other is made when it is first asked for, the same whenever that is.
 *
 * Rows of tiles are shifted against each other, so the roads between tiles meet
 * at T-junctions as the roads inside a plan do, not in a regular grid.
 *
 * A tile's layout is in its own coordinates, from its corner at `x`, `y`.
 */
import Random from 'canvas-sketch-util/random';
import type { Coord } from '../nalee/types';
import { createFieldLayout } from './layout';
import type { FieldLayout, FieldLayoutConfig, LatticeRect, Way } from './layout';

export interface LandTile extends Coord {
  seed: string;
  /** Its ways include the roads along its right and bottom sides, outside `cols` and `rows`. */
  layout: FieldLayout;
}

export interface LandConfig extends Omit<FieldLayoutConfig, 'seed' | 'roadWidth'> {
  seed: string;
}

export interface Land {
  /** Every tile that touches `bounds`, row by row: the order does not depend on the bounds. */
  tilesIn(bounds: LatticeRect): LandTile[];
}

export const ROAD_WIDTH = 3;
/**
 * Tiles kept at hand: more than a view zoomed all the way out takes in, with
 * the land built ahead of it, in the tall reel frame too (about 60 there, 36 in
 * the square). One dropped comes back the same when it is next asked for, but
 * its lines are built again.
 */
export const MAX_TILES = 128;

export function createLand({ seed, cols, rows, ...options }: LandConfig): Land {
  const stepX = cols + ROAD_WIDTH;
  const stepY = rows + ROAD_WIDTH;
  const tiles = new Map<string, LandTile>();

  const shiftOf = (row: number) =>
    row === 0 ? 0 : Random.createRandom(`${seed}/row/${row}`).rangeFloor(0, stepX);

  const makeTile = (column: number, row: number): LandTile => {
    const tileSeed = column === 0 && row === 0 ? seed : `${seed}/${column},${row}`;
    const layout = createFieldLayout({
      ...options,
      seed: tileSeed,
      cols,
      rows,
      roadWidth: ROAD_WIDTH,
    });
    const borders: Way[] = [
      { kind: 'road', along: 'y', x: cols, y: 0, w: ROAD_WIDTH, h: rows },
      { kind: 'road', along: 'x', x: 0, y: rows, w: stepX, h: ROAD_WIDTH },
    ];
    return {
      seed: tileSeed,
      x: column * stepX + shiftOf(row),
      y: row * stepY,
      layout: { ...layout, ways: [...layout.ways, ...borders] },
    };
  };

  const tileAt = (column: number, row: number): LandTile => {
    const key = `${column},${row}`;
    const tile = tiles.get(key) ?? makeTile(column, row);
    // Put back last, so the first is always the one unused for longest.
    tiles.delete(key);
    tiles.set(key, tile);
    if (tiles.size > MAX_TILES) tiles.delete([...tiles.keys()][0]);
    return tile;
  };

  return {
    tilesIn: ({ x, y, w, h }) => {
      const found: LandTile[] = [];
      for (let row = Math.floor(y / stepY); row * stepY < y + h; row++) {
        const shift = shiftOf(row);
        const first = Math.floor((x - shift) / stepX);
        for (let column = first; column * stepX + shift < x + w; column++) {
          found.push(tileAt(column, row));
        }
      }
      return found;
    },
  };
}
