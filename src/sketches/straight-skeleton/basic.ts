import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { cuspPalette } from '../../colors/cusphanger';

// Straight skeleton. Move every edge of a polygon inward at the same speed and its
// corners trace ridges that split it into one facet per edge, like a hip roof.
// The technique is in `facetsOf`.

const config = {
  /** Straight cuts through the canvas; each adds one polygon. */
  cuts: 9,
};

type Vec2 = [number, number];
type Polygon = Vec2[];
/** `direction` is the angle of the edge the facet belongs to, in radians. */
type Facet = { points: Polygon; direction: number };

Random.setSeed(Random.getRandomSeed());
console.log('seed:', Random.getSeed());

const palette = cuspPalette({ count: 3 });
const bg = palette.bg.css;
const colors = [...palette.tiers.mid, ...palette.tiers.low].map((s) => s.css);

/** The part of a convex polygon on the side of the line through `origin` that `normal` points to. */
function clip(polygon: Polygon, origin: Vec2, normal: Vec2): Polygon {
  const side = (p: Vec2) => (p[0] - origin[0]) * normal[0] + (p[1] - origin[1]) * normal[1];
  return polygon.flatMap((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    const sa = side(a);
    const sb = side(b);
    const out: Polygon = sa >= 0 ? [a] : [];
    if (sa >= 0 !== sb >= 0) {
      const t = sa / (sa - sb);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    return out;
  });
}

function area(polygon: Polygon): number {
  return Math.abs(
    polygon.reduce((sum, [x, y], i) => {
      const [nx, ny] = polygon[(i + 1) % polygon.length];
      return sum + (x * ny - nx * y) / 2;
    }, 0),
  );
}

function centre(polygon: Polygon): Vec2 {
  const n = polygon.length;
  return [
    polygon.reduce((sum, p) => sum + p[0], 0) / n,
    polygon.reduce((sum, p) => sum + p[1], 0) / n,
  ];
}

/** Cut the full canvas into irregular convex polygons, always splitting the largest. */
function cutCanvas(width: number, height: number): Polygon[] {
  const polygons: Polygon[] = [
    [
      [0, 0],
      [width, 0],
      [width, height],
      [0, height],
    ],
  ];
  for (let i = 0; i < config.cuts; i++) {
    polygons.sort((a, b) => area(b) - area(a));
    const polygon = polygons.shift()!;
    const angle = Random.range(0, Math.PI * 2);
    const normal: Vec2 = [Math.cos(angle), Math.sin(angle)];
    const c = centre(polygon);
    const wobble = Math.sqrt(area(polygon)) * 0.15;
    const origin: Vec2 = [
      c[0] + Random.range(-wobble, wobble),
      c[1] + Random.range(-wobble, wobble),
    ];
    polygons.push(clip(polygon, origin, normal), clip(polygon, origin, [-normal[0], -normal[1]]));
  }
  return polygons;
}

// Every edge moves inward at the same speed, so a point is swept by whichever edge's line is
// closest. Edge i's facet is the region where that is edge i: start from the whole polygon and,
// for each other edge j, cut away the side of their bisector that is closer to j. Distance to
// an edge's line is p · normal - offset, so the bisector is where the two distances are equal.
// This shortcut only holds for convex polygons, where no edge ever splits another.
function facetsOf(polygon: Polygon): Facet[] {
  const edges = polygon.map((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    const direction = Math.atan2(b[1] - a[1], b[0] - a[0]);
    // The points run clockwise on screen, so a quarter turn clockwise faces inward.
    const normal: Vec2 = [-Math.sin(direction), Math.cos(direction)];
    return { direction, normal, offset: a[0] * normal[0] + a[1] * normal[1] };
  });
  return edges.map((edge, i) => {
    let points = polygon;
    edges.forEach((other, j) => {
      if (i === j) return;
      // Keep p where p · n >= d: closer to `edge` than to `other`.
      const n: Vec2 = [other.normal[0] - edge.normal[0], other.normal[1] - edge.normal[1]];
      const d = other.offset - edge.offset;
      const lengthSq = n[0] ** 2 + n[1] ** 2;
      points = clip(points, [(n[0] * d) / lengthSq, (n[1] * d) / lengthSq], n);
    });
    return { points, direction: edge.direction };
  });
}

/** Edges that face the same way share a colour across the whole canvas. */
function colorFor(direction: number): string {
  const turn = (direction / (Math.PI * 2) + 1) % 1;
  return colors[Math.floor(turn * colors.length) % colors.length];
}

export const sketch = ({ wrap, context, ...props }: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => wrap.dispose());
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  let facets: Facet[] | undefined;

  wrap.render = ({ width, height }: SketchProps) => {
    facets ??= cutCanvas(width, height).flatMap(facetsOf);

    context.fillStyle = bg;
    context.fillRect(0, 0, width, height);

    context.lineWidth = 1;
    context.lineJoin = 'round';
    for (const facet of facets) {
      context.beginPath();
      facet.points.forEach(([x, y]) => context.lineTo(x, y));
      context.closePath();
      context.fillStyle = colorFor(facet.direction);
      context.fill();
      // Same-colour stroke hides the antialiasing seam between neighbours.
      context.strokeStyle = context.fillStyle;
      context.stroke();
    }
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: false,
  attributes: { colorSpace: 'display-p3' },
};

ssam(sketch as Sketch<'2d'>, settings);
