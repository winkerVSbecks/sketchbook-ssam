import Random from 'canvas-sketch-util/random';

// Fills a rectangle with smaller ones by slicing it straight across, again and again, the way
// a treemap does. Every tile keeps its share of the area exactly. Its proportions can only be
// approximated, so simulated annealing looks for the slicing that distorts them least.

export type Rect = { x: number; y: number; w: number; h: number };
export type Tile = {
  /** Relative size. */
  area: number;
  /** Wanted width / height. */
  aspect: number;
};

type Node = {
  parent: Node | null;
  area: number;
  /** Index of the tile, for leaves. */
  tile: number;
  /** Whether the two children sit side by side; otherwise they are stacked. */
  sideBySide: boolean;
  children: [Node, Node] | null;
};

const leaf = (area: number, tile: number): Node => ({
  parent: null,
  area,
  tile,
  sideBySide: false,
  children: null,
});

function join(a: Node, b: Node): Node {
  const node: Node = {
    parent: null,
    area: a.area + b.area,
    tile: -1,
    sideBySide: Random.boolean(),
    children: [a, b],
  };
  a.parent = node;
  b.parent = node;
  return node;
}

/** Joins the two smallest pieces until one is left, so big tiles hang near the root. */
function initialTree(tiles: Tile[]): { root: Node; nodes: Node[] } {
  const nodes = tiles.map(({ area }, i) => leaf(area, i));
  const open = [...nodes];
  while (open.length > 1) {
    open.sort((a, b) => b.area - a.area);
    const node = join(open.pop()!, open.pop()!);
    nodes.push(node);
    open.push(node);
  }
  return { root: open[0], nodes };
}

function contains(node: Node, other: Node): boolean {
  for (let n: Node | null = other; n; n = n.parent) if (n === node) return true;
  return false;
}

function updateAreas(node: Node | null) {
  for (let n = node; n?.children; n = n.parent) n.area = n.children[0].area + n.children[1].area;
}

/** Swaps two branches, neither inside the other. */
function swap(a: Node, b: Node) {
  const pa = a.parent!;
  const pb = b.parent!;
  const ia = pa.children![0] === a ? 0 : 1;
  const ib = pb.children![0] === b ? 0 : 1;
  pa.children![ia] = b;
  pb.children![ib] = a;
  a.parent = pb;
  b.parent = pa;
  updateAreas(pa);
  updateAreas(pb);
}

function place(node: Node, x: number, y: number, w: number, h: number, out: Rect[]) {
  if (!node.children) {
    const rect = out[node.tile];
    rect.x = x;
    rect.y = y;
    rect.w = w;
    rect.h = h;
    return;
  }
  const [a, b] = node.children;
  const share = a.area / node.area;
  if (node.sideBySide) {
    place(a, x, y, w * share, h, out);
    place(b, x + w * share, y, w * (1 - share), h, out);
  } else {
    place(a, x, y, w, h * share, out);
    place(b, x, y + h * share, w, h * (1 - share), out);
  }
}

/** Slices `bounds` into one rectangle per tile, in the order of `tiles`. */
export function slice(tiles: Tile[], bounds: Rect, steps: number): Rect[] {
  const { root, nodes } = initialTree(tiles);
  const rects = tiles.map((): Rect => ({ x: 0, y: 0, w: 0, h: 0 }));
  const wanted = tiles.map(({ aspect }) => Math.log(aspect));

  const distortion = () => {
    place(root, bounds.x, bounds.y, bounds.w, bounds.h, rects);
    return rects.reduce((sum, { w, h }, i) => sum + (Math.log(w / h) - wanted[i]) ** 2, 0);
  };

  let current = distortion();
  for (let step = 0; step < steps; step++) {
    const heat = 2 * (0.005 / 2) ** (step / steps);
    const a = Random.pick(nodes);
    const b = Random.pick(nodes);
    let undo: () => void;
    if (Random.chance(0.3)) {
      if (!a.children) continue;
      a.sideBySide = !a.sideBySide;
      undo = () => (a.sideBySide = !a.sideBySide);
    } else {
      if (contains(a, b) || contains(b, a)) continue;
      swap(a, b);
      undo = () => swap(a, b);
    }
    const next = distortion();
    if (next <= current || Random.chance(Math.exp((current - next) / heat))) current = next;
    else undo();
  }
  distortion();
  return rects;
}
