import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { cuspPalette } from '../../../colors/cusphanger';
import type { Ground } from '../../../colors/cusphanger';
import { createButton, createDrift, createShell, createToggleGroup, icons } from '../../../ui';
import type { Camera, SceneView } from '../../../ui';

/**
 * A pattern with a secret: a page of nalee in one ink, which looks like a
 * single pattern but is several closed lines. Which line is which draws a
 * composition of plain shapes, and only the loupe can tell them apart.
 *
 * 1. Walkers fill a square grid of cells without knowing about the shapes, so
 *    the texture gives nothing away.
 * 2. Their paths are cut into short pieces and a whole piece goes to the shape
 *    that most of it lies in. The shapes' edges follow the walkers.
 * 3. The pieces that belong to one shape are joined into a tree, and the line
 *    is the outline of that tree: one closed line through every node, four to
 *    a cell. Nothing joins two shapes, and that is the whole secret.
 *
 * Toolbar: light or dark ground, the loupe, everything shown at once, a drifting loupe (its path
 * loops, for recording) and new colours. What the window leaves out is in `config`.
 */

const config = {
  seed: 2,
  // cells along one side; the line passes twice through each
  cells: 76,
  margin: 36,
  // line width as a fraction of the distance between lines
  weight: 0.42,
  // chance per step that a walker turns although the way ahead is free
  turnChance: 0.06,
  shapes: 3,
  // longest piece of a walker's path; longer pieces fray the shapes' edges more
  disguise: 4,
  ground: 'light' as Ground,
  hue: 290,
  hueAngle: 72,
  saturation: 0.8,
  coolWarm: 0,
  paletteSeed: 7,
  magnification: 2,
  loupeSize: 0.25,
};

type Pt = [number, number];

/* ---- The shapes ---- */

type Shape = (x: number, y: number) => boolean;
const GROUND = 0;

/** Position is in units of the page, -0.5 to 0.5. */
function makeShape(kind: number): Shape {
  const cx = Random.range(-0.22, 0.22);
  const cy = Random.range(-0.22, 0.22);
  const angle = Random.range(0, Math.PI * 2);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const turned =
    (inside: Shape): Shape =>
    (x, y) =>
      inside((x - cx) * cos + (y - cy) * sin, (y - cy) * cos - (x - cx) * sin);

  switch (kind % 5) {
    case 0: {
      const r = Random.range(0.2, 0.26);
      return (x, y) => Math.hypot(x - cx, y - cy) < r;
    }
    case 1: {
      const half = Random.range(0.07, 0.09);
      return turned((u, v) => Math.abs(v) < half && Math.abs(u) < 0.42);
    }
    case 2: {
      const r = Random.range(0.13, 0.16);
      return turned((u, v) =>
        [0, 1, 2].every((k) => {
          const a = (k * Math.PI * 2) / 3;
          return u * Math.cos(a) + v * Math.sin(a) < r;
        }),
      );
    }
    case 3: {
      const half = Random.range(0.13, 0.16);
      return turned((u, v) => Math.max(Math.abs(u), Math.abs(v)) < half);
    }
    default: {
      const r = Random.range(0.2, 0.24);
      return (x, y) => Math.abs(Math.hypot(x - cx, y - cy) - r) < 0.05;
    }
  }
}

/** Which shape each cell is in: 0 is the ground, later shapes cover earlier ones. */
function compose(n: number): number[] {
  let best: number[] = [];
  let bestScore = -1;
  for (let attempt = 0; attempt < 40; attempt++) {
    const shapes = Array.from({ length: config.shapes }, (_, i) => makeShape(i));
    const region: number[] = [];
    const full = shapes.map(() => 0);
    const seen = shapes.map(() => 0);
    for (let i = 0; i < n * n; i++) {
      const x = ((i % n) + 0.5) / n - 0.5;
      const y = (Math.floor(i / n) + 0.5) / n - 0.5;
      let top = GROUND;
      // a border of ground, so no shape is cut off by the edge of the page
      const clear = Math.max(Math.abs(x), Math.abs(y)) < 0.46;
      shapes.forEach((inside, k) => {
        if (!inside(x, y)) return;
        full[k]++;
        if (clear) top = k + 1;
      });
      if (top) seen[top - 1]++;
      region.push(top);
    }
    // the most hidden shape should still be recognisable
    const score = Math.min(...seen.map((s, k) => s / full[k]));
    if (score > bestScore) {
      best = region;
      bestScore = score;
    }
    if (score > 0.7) break;
  }
  return best;
}

/* ---- The lines ---- */

const SIDES = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

interface Line {
  points: Pt[];
  path: Path2D;
  shape: number;
}

function neighbour(n: number, cell: number, side: number): number {
  const x = (cell % n) + SIDES[side][0];
  const y = Math.floor(cell / n) + SIDES[side][1];
  return x < 0 || y < 0 || x >= n || y >= n ? -1 : y * n + x;
}

/** nalee walkers over the whole page: they keep going, bounce once, then take any free way. */
function walk(n: number): number[][] {
  const taken = new Uint8Array(n * n);
  const paths: number[][] = [];
  const starts = Random.shuffle(Array.from({ length: n * n }, (_, i) => i)) as number[];
  for (const start of starts) {
    if (taken[start]) continue;
    taken[start] = 1;
    const heading = Random.rangeFloor(4);
    const back = (heading + 2) % 4;
    const path = [start];
    for (;;) {
      const at = path[path.length - 1];
      const free = [0, 1, 2, 3].filter((s) => {
        const to = neighbour(n, at, s);
        return to >= 0 && !taken[to];
      });
      if (!free.length) break;
      let side: number = Random.pick(free);
      if (!Random.chance(config.turnChance)) {
        if (free.includes(heading)) side = heading;
        else if (free.includes(back)) side = back;
      }
      const to = neighbour(n, at, side);
      taken[to] = 1;
      path.push(to);
    }
    paths.push(path);
  }
  return paths;
}

/** Cells of one region that touch, as lists. */
function patches(n: number, region: number[]): number[][] {
  const seen = new Uint8Array(n * n);
  const found: number[][] = [];
  for (let i = 0; i < region.length; i++) {
    if (seen[i]) continue;
    seen[i] = 1;
    const patch = [i];
    for (const at of patch) {
      for (let s = 0; s < 4; s++) {
        const to = neighbour(n, at, s);
        if (to < 0 || seen[to] || region[to] !== region[at]) continue;
        seen[to] = 1;
        patch.push(to);
      }
    }
    found.push(patch);
  }
  return found;
}

/** Hand patches too small to be part of the composition to whatever surrounds them. */
function absorb(n: number, region: number[]) {
  const least = n * n * 0.012;
  for (const patch of patches(n, region).sort((a, b) => a.length - b.length)) {
    if (patch.length >= least) return;
    const votes = new Map<number, number>();
    for (const at of patch) {
      for (let s = 0; s < 4; s++) {
        const to = neighbour(n, at, s);
        if (to < 0 || region[to] === region[at]) continue;
        votes.set(region[to], (votes.get(region[to]) ?? 0) + 1);
      }
    }
    if (!votes.size) continue;
    const [winner] = [...votes].reduce((a, b) => (b[1] > a[1] ? b : a));
    patch.forEach((at) => (region[at] = winner));
  }
}

function buildLines(size: number): Line[] {
  const n = config.cells;
  const region = compose(n);

  const pieces: number[][] = [];
  for (const path of walk(n)) {
    for (let i = 0; i < path.length; ) {
      const length = Random.rangeFloor(Math.ceil(config.disguise / 2), config.disguise + 1);
      pieces.push(path.slice(i, i + length));
      i += length;
    }
  }
  for (const piece of pieces) {
    const middle = region[piece[Math.floor(piece.length / 2)]];
    piece.forEach((at) => (region[at] = middle));
  }
  absorb(n, region);

  // Kruskal inside each region. The pieces go in first, then whatever joins them.
  const parent = region.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  // every cell starts as its own clockwise loop of four nodes
  const next = Int32Array.from({ length: n * n * 4 }, (_, i) => (i & ~3) | ((i + 1) & 3));
  const join = (a: number, side: number) => {
    const b = neighbour(n, a, side);
    if (b < 0 || region[a] !== region[b] || find(a) === find(b)) return;
    parent[find(a)] = find(b);
    // opens the two sides that face each other and splices the loops
    const facing = (side + 2) % 4;
    next[a * 4 + side] = b * 4 + ((facing + 1) % 4);
    next[b * 4 + facing] = a * 4 + ((side + 1) % 4);
  };
  for (const piece of pieces) {
    for (let i = 1; i < piece.length; i++) {
      join(
        piece[i - 1],
        SIDES.findIndex((_, s) => neighbour(n, piece[i - 1], s) === piece[i]),
      );
    }
  }
  const joins = Array.from({ length: n * n * 2 }, (_, i) => [i >> 1, 1 + (i & 1)]);
  for (const [a, side] of Random.shuffle(joins) as number[][]) join(a, side);

  const cell = (size - config.margin * 2) / n;
  const node = (id: number): Pt => {
    const at = id >> 2;
    const k = id & 3;
    return [
      config.margin + ((at % n) + (k === 1 || k === 2 ? 0.75 : 0.25)) * cell,
      config.margin + (Math.floor(at / n) + (k > 1 ? 0.75 : 0.25)) * cell,
    ];
  };
  const seen = new Uint8Array(next.length);
  const lines: Line[] = [];
  for (let start = 0; start < next.length; start++) {
    if (seen[start]) continue;
    const points: Pt[] = [];
    for (let at = start; !seen[at]; at = next[at]) {
      seen[at] = 1;
      points.push(node(at));
    }
    lines.push({ points, path: rounded(points), shape: region[start >> 2] });
  }
  return lines;
}

/** The closed line with its corners turned into curves. */
function rounded(points: Pt[]): Path2D {
  const path = new Path2D();
  const between = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  path.moveTo(...between(points[points.length - 1], points[0]));
  points.forEach((p, i) =>
    path.quadraticCurveTo(...p, ...between(p, points[(i + 1) % points.length])),
  );
  path.closePath();
  return path;
}

export const sketch = ({
  wrap,
  context,
  canvas,
  width,
  height,
  pixelRatio,
  render,
  ...props
}: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      shell.dispose();
      wrap.dispose();
    });
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  const tools = createToggleGroup({
    items: [
      { id: 'reveal', drawIcon: icons.eye },
      { id: 'drift', drawIcon: icons.loop },
    ],
    exclusive: false,
  });
  const recolour = createButton('colours', icons.shuffle, () => {
    config.paletteSeed = 1 + Math.floor(Math.random() * 999);
  });

  const shell = createShell({
    ctx: context,
    canvas,
    width,
    height,
    pixelRatio,
    modes: [
      { id: 'light', icon: 'ring' },
      { id: 'dark', icon: 'dot' },
    ],
    active: config.ground,
    tools: [tools, recolour],
    loupe: {
      radiusFactor: config.loupeSize,
      magnification: config.magnification,
      steps: [1, 2, 4],
      visible: true,
    },
    params: [
      { id: 'seed', label: 'Seed', min: 1, max: 99, step: 1, value: config.seed },
      { id: 'shapes', label: 'Shapes', min: 1, max: 5, step: 1, value: config.shapes, knobColor: '#8a5cf5' },
      { id: 'disguise', label: 'Disguise', min: 1, max: 20, step: 1, value: config.disguise, knobColor: '#8a5cf5' },
      { id: 'cells', label: 'Cells', min: 30, max: 100, step: 2, value: config.cells },
      { id: 'hue', label: 'Hue', min: 0, max: 360, step: 1, value: config.hue, knobColor: '#e8541e' },
    ],
    panel: { x: width - 288, y: height - 500, width: 190 },
    onChange: () => render(),
  });

  // A square of pattern in the middle of a page that is a little taller than wide
  const { w, h } = shell.inner;
  const top = (h - w) / 2;

  let lines: Line[] = [];
  let laid = '';
  let painted = '';
  let bg = '';
  let ink = '';
  let fills: string[] = [];

  // The pattern never moves, so at the fit view it is drawn once and only the loupe is redrawn
  const page = document.createElement('canvas');
  page.width = w * pixelRatio;
  page.height = h * pixelRatio;
  const pageContext = page.getContext('2d', { colorSpace: 'display-p3' })!;

  const pitch = () => (w - config.margin * 2) / config.cells / 2;
  const revealed = () => tools.isActive('reveal');

  function drawLines(c: CanvasRenderingContext2D, only?: (line: Line) => boolean) {
    c.strokeStyle = ink;
    c.lineWidth = pitch() * config.weight;
    lines.forEach((line) => {
      if (!only || only(line)) c.stroke(line.path);
    });
  }

  /** The page as it is, or as the loupe sees it: each shape's line filled in its own colour. */
  function drawPage(c: CanvasRenderingContext2D, secret: boolean) {
    c.save();
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    c.translate(0, top);
    c.lineJoin = 'round';
    if (!secret) {
      drawLines(c);
      c.restore();
      return;
    }
    drawLines(c, (line) => line.shape === GROUND);
    c.lineWidth = pitch() * 0.75;
    lines.forEach((line) => {
      if (line.shape === GROUND) return;
      c.fillStyle = c.strokeStyle = fills[line.shape - 1];
      c.fill(line.path);
      c.stroke(line.path);
    });
    c.restore();
  }

  function colour() {
    Random.setSeed(config.paletteSeed);
    const { bg: ground, tiers } = cuspPalette({
      hue: config.hue,
      angle: config.hueAngle,
      count: config.shapes + 1,
      saturation: config.saturation,
      coolWarm: config.coolWarm,
      ground: config.ground,
    });
    bg = ground.css;
    // a ring with few hues runs out, and then shapes share a colour
    ink = tiers.high[0].css;
    const others = tiers.mid.length > 1 ? tiers.mid.slice(1) : tiers.mid;
    fills = Array.from({ length: config.shapes }, (_, i) => others[i % others.length].css);
  }

  /** Bring the lines and the page up to the config, doing only what has changed. */
  function build() {
    const { seed, shapes, disguise, cells } = config;
    const now = JSON.stringify([seed, shapes, disguise, cells]);
    const look = JSON.stringify([config, revealed()]);
    if (look === painted) return;
    painted = look;
    if (now !== laid) {
      laid = now;
      Random.setSeed(seed);
      lines = buildLines(w);
    }
    colour();
    pageContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    drawPage(pageContext, revealed());
  }

  const drawScene = (ctx: CanvasRenderingContext2D, cam: Camera, view: SceneView) => {
    ctx.save();
    shell.applyPixels(ctx, cam);
    if (!view.magnified && cam.zoom <= 1) ctx.drawImage(page, 0, 0, w, h);
    else drawPage(ctx, view.magnified || revealed());
    ctx.restore();
  };

  const drift = createDrift(shell, tools);

  wrap.render = ({ playhead }: SketchProps) => {
    // a rebuild is too slow to follow a slider, so it waits for the release
    if (!shell.ui.dragging) {
      Object.assign(config, shell.params.values());
      config.ground = shell.mode as Ground;
      build();
    }
    drift(playhead);
    shell.render(drawScene);
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: 12_000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
  attributes: { colorSpace: 'display-p3' },
};

ssam(sketch as Sketch<'2d'>, settings);
