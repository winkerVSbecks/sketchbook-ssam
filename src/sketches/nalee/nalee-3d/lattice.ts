import type { Coord3, Direction3, Node3 } from './types';

/** The six axis neighbours, in a fixed order: +x, -x, +y, -y, +z, -z. */
export const DIRECTIONS: readonly Direction3[] = [
  { x: 1, y: 0, z: 0 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 1, z: 0 },
  { x: 0, y: -1, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: 0, y: 0, z: -1 },
];

/**
 * A box of `nx × ny × nz` grid positions, optionally masked to a sub-shape.
 *
 * Everything is constant-time by index: `slot` maps a grid position to its node
 * index (-1 when outside the box or masked out), `owner` holds the walker id
 * occupying each node (-1 when free), and `free` is a swap-remove list of free
 * node indices so a random free cell is one `pick` away.
 */
export interface Lattice {
  nx: number;
  ny: number;
  nz: number;
  nodes: Node3[];
  /** Grid position (x + nx * (y + ny * z)) → node index, or -1. */
  slot: Int32Array;
  /** Node index → occupying walker id, or -1. */
  owner: Int32Array;
  /** Free node indices (unordered). */
  free: number[];
  /** Node index → its position in `free`, or -1 once occupied. */
  freePos: Int32Array;
  occupiedCount: number;
}

export type LatticeMask = (x: number, y: number, z: number) => boolean;

export function createLattice(nx: number, ny: number, nz: number, mask?: LatticeMask): Lattice {
  const slot = new Int32Array(nx * ny * nz).fill(-1);
  const nodes: Node3[] = [];

  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        if (mask && !mask(x, y, z)) continue;
        const index = nodes.length;
        nodes.push({ x, y, z, index });
        slot[x + nx * (y + ny * z)] = index;
      }
    }
  }

  return {
    nx,
    ny,
    nz,
    nodes,
    slot,
    owner: new Int32Array(nodes.length).fill(-1),
    free: nodes.map((n) => n.index),
    freePos: Int32Array.from(nodes, (n) => n.index),
    occupiedCount: 0,
  };
}

/** Node index at a grid position, or -1 when outside the lattice. */
export function indexAt(lattice: Lattice, x: number, y: number, z: number): number {
  const { nx, ny, nz } = lattice;
  if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) return -1;
  return lattice.slot[x + nx * (y + ny * z)];
}

export function isFree(lattice: Lattice, index: number): boolean {
  return index >= 0 && lattice.owner[index] === -1;
}

/** Marks a free node as taken by `walker`. Returns false if it was already taken. */
export function occupy(lattice: Lattice, index: number, walker: number): boolean {
  if (!isFree(lattice, index)) return false;
  lattice.owner[index] = walker;

  // Swap-remove from the free list.
  const pos = lattice.freePos[index];
  const last = lattice.free.pop()!;
  if (last !== index) {
    lattice.free[pos] = last;
    lattice.freePos[last] = pos;
  }
  lattice.freePos[index] = -1;
  lattice.occupiedCount++;
  return true;
}

/** Node index one step from `from` along `dir`, or -1. */
export function neighbour(lattice: Lattice, from: number, dir: Direction3): number {
  const n = lattice.nodes[from];
  return indexAt(lattice, n.x + dir.x, n.y + dir.y, n.z + dir.z);
}

/** Free axis neighbours of a node, in `DIRECTIONS` order. */
export function freeNeighbours(lattice: Lattice, from: number): number[] {
  const out: number[] = [];
  for (const dir of DIRECTIONS) {
    const i = neighbour(lattice, from, dir);
    if (isFree(lattice, i)) out.push(i);
  }
  return out;
}

export function resetLattice(lattice: Lattice) {
  lattice.owner.fill(-1);
  lattice.free = lattice.nodes.map((n) => n.index);
  lattice.freePos = Int32Array.from(lattice.nodes, (n) => n.index);
  lattice.occupiedCount = 0;
}

/** Manhattan distance between two cells; 1 for every legal step. */
export function manhattan(a: Coord3, b: Coord3): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z);
}
