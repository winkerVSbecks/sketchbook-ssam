/**
 * Draws a tractor and its trailer (`tractor.ts` places them) in the language
 * of the farmstead buildings (`pind-draw.ts`): flat-topped boxes in the block
 * plants' projection, each level up moving a top as far right and up as a
 * block level does, west sides lit and south sides in shade, every corner on a
 * whole device pixel, and shadows cast the blocks' way and length into the one
 * shadow layer. Unlike the buildings the boxes are square to the way the rig
 * faces, not to the lattice, so it turns as it drives.
 *
 * The tractor, seen from above: a red bonnet ahead, big dark rear tyres either
 * side of the seat with small front ones, and a white canopy on posts over the
 * rear. The trailer: a wooden bed on two tyres, heaped with straw, with a few
 * sacks at the front, and a drawbar to the hitch.
 */
import type { DomainToWorld } from '../nalee';
import { convexHull } from './pind-draw';
import type { Tones, TractorTones } from './palette';
import type { RigPose } from './tractor';
import { RIG } from './tractor';
import { EDGE, RISE, SHADOW_ANGLE, SHADOW_SLOPE } from './voxels';

/**
 * A box of the rig, in its part's own frame, in plan cells at plant size 1:
 * `ahead` runs from the back to the front along the way it faces, from the
 * part's middle, `side` across it, and it stands from `base` to `top` levels.
 */
interface Part {
  of: 'tractor' | 'trailer';
  ahead: [number, number];
  side: [number, number];
  base: number;
  top: number;
  tones: keyof TractorTones;
}

/** Both tyres of a pair, either side. */
const pair = (part: Omit<Part, 'side'>, side: [number, number]): Part[] => [
  { ...part, side },
  { ...part, side: [-side[1], -side[0]] },
];

const HALF_BODY = RIG.body / 2;
const HALF_TRAILER = RIG.trailer / 2;

/** The rig's boxes, each in the frame of the tractor or of the trailer. */
const PARTS: Part[] = [
  // Trailer: drawbar to the hitch, tyres, bed, then its load of straw and sacks.
  {
    of: 'trailer',
    ahead: [HALF_TRAILER - 0.3, HALF_TRAILER + RIG.hitch + 0.4],
    side: [-0.15, 0.15],
    base: 0.5,
    top: 1,
    tones: 'tyres',
  },
  ...pair({ of: 'trailer', ahead: [-0.8, 0.8], base: 0, top: 1.6, tones: 'tyres' }, [1, 1.3]),
  {
    of: 'trailer',
    ahead: [-HALF_TRAILER, HALF_TRAILER - 0.3],
    side: [-1.05, 1.05],
    base: 0,
    top: 1.2,
    tones: 'bed',
  },
  {
    of: 'trailer',
    ahead: [-HALF_TRAILER + 0.3, 1],
    side: [-0.85, 0.85],
    base: 1.2,
    top: 2.6,
    tones: 'straw',
  },
  { of: 'trailer', ahead: [1.2, 1.9], side: [-0.85, -0.1], base: 1.2, top: 2, tones: 'sacks' },
  { of: 'trailer', ahead: [1.2, 1.9], side: [0.1, 0.85], base: 1.2, top: 2, tones: 'sacks' },
  // Tractor: small front tyres, big rear ones, the long red bonnet and the
  // seat between the rear fenders, then the white canopy over the seat.
  ...pair({ of: 'tractor', ahead: [1.2, 2.1], base: 0, top: 1.2, tones: 'tyres' }, [0.55, 0.95]),
  ...pair(
    { of: 'tractor', ahead: [-HALF_BODY, -0.9], base: 0, top: 2.4, tones: 'tyres' },
    [0.75, 1.3],
  ),
  { of: 'tractor', ahead: [-0.6, HALF_BODY], side: [-0.5, 0.5], base: 0, top: 1.8, tones: 'body' },
  { of: 'tractor', ahead: [-2.3, -0.4], side: [-0.8, 0.8], base: 0, top: 2, tones: 'body' },
  {
    of: 'tractor',
    ahead: [-2.2, -0.7],
    side: [-0.75, 0.75],
    base: 2.9,
    top: 3.3,
    tones: 'canopy',
  },
];

/** A box placed: its footprint on the ground in exact device pixels, and its levels. */
interface Placed {
  of: Part['of'];
  ground: Point[];
  base: number;
  top: number;
  tones: Tones;
}

export interface RigDrawing {
  /** The pose of the rig, and the corner its route is measured from on the land's lattice. */
  pose: RigPose;
  at: { x: number; y: number };
  /** How grown it is, 0 to 1: it rises with the plants. */
  grown: number;
}

interface RigConfig {
  /** The land's lattice to canvas units. */
  toWorld: DomainToWorld;
  /** Lattice spacing in canvas units. */
  cell: number;
  tones: TractorTones;
  shadow: string;
}

/**
 * Draws rigs, and casts their shadows. Both expect the context in canvas units
 * as the land is drawn; they set the transform aside and draw in device pixels.
 */
export function drawRigs({ toWorld, cell, tones, shadow }: RigConfig) {
  /** Each box of a rig, placed on the device, as tall as the rig has grown. */
  const place = (context: CanvasRenderingContext2D, rig: RigDrawing, size: number) => {
    const m = context.getTransform();
    // Device pixels per sprite pixel, as the blocks and buildings have it.
    const unit = Math.max(1, Math.round((cell / EDGE) * m.a * size));
    const device = (x: number, y: number): Point => {
      const [wx, wy] = toWorld(rig.at.x + x, rig.at.y + y);
      return [m.a * wx + m.c * wy + m.e, m.b * wx + m.d * wy + m.f];
    };
    const boxes = PARTS.map((part): Placed => {
      const { middle, heading } = rig.pose[part.of];
      const [hx, hy] = heading;
      const corner = (ahead: number, side: number) =>
        device(
          middle[0] + (hx * ahead - hy * side) * size,
          middle[1] + (hy * ahead + hx * side) * size,
        );
      const [back, front] = part.ahead;
      const [left, right] = part.side;
      return {
        of: part.of,
        ground: [
          corner(back, left),
          corner(front, left),
          corner(front, right),
          corner(back, right),
        ],
        base: part.base * rig.grown,
        top: part.top * rig.grown,
        tones: tones[part.tones],
      };
    });
    return { boxes, unit };
  };

  return {
    body: (context: CanvasRenderingContext2D, rigs: RigDrawing[], size: number) => {
      // Placed while the context is still in canvas units, then drawn without it.
      const placed = rigs.filter(({ grown }) => grown > 0).map((rig) => place(context, rig, size));
      context.save();
      context.setTransform(1, 0, 0, 1, 0, 0);
      placed.forEach(({ boxes, unit }) => {
        // Each of tractor and trailer whole, the farther first; within one,
        // lower parts first, then farther, so nearer and higher cover the rest.
        const groups = (['tractor', 'trailer'] as const).map((of) => {
          const own = boxes.filter((box) => box.of === of);
          return { own, depth: depthOf(own.flatMap(({ ground }) => ground)) };
        });
        groups
          .sort((a, b) => a.depth - b.depth)
          .forEach(({ own }) =>
            own
              .map((box) => ({ box, depth: depthOf(box.ground) }))
              .sort((a, b) => a.box.base - b.box.base || a.depth - b.depth)
              .forEach(({ box }) => drawBox(context, box, unit)),
          );
      });
      context.restore();
    },
    cast: (
      scratch: CanvasRenderingContext2D,
      context: CanvasRenderingContext2D,
      rigs: RigDrawing[],
      size: number,
    ) => {
      scratch.fillStyle = shadow;
      rigs.forEach((rig) => {
        if (rig.grown <= 0) return;
        const { boxes, unit } = place(context, rig, size);
        boxes.forEach(({ ground, top }) => {
          const length = top * SHADOW_SLOPE * EDGE * unit;
          const [sx, sy] = [Math.cos(SHADOW_ANGLE) * length, Math.sin(SHADOW_ANGLE) * length];
          const swept = [...ground, ...ground.map(([x, y]): Point => [x + sx, y + sy])];
          fillPolygon(
            scratch,
            convexHull(swept).map(([x, y]) => [Math.round(x), Math.round(y)]),
          );
        });
      });
    },
  };
}

/**
 * A box: the walls that face the viewer (south and west), between its base
 * and top, then its top. Each level lifts it `RISE` sprite pixels right and up.
 */
function drawBox(
  context: CanvasRenderingContext2D,
  { ground, base, top, tones }: Placed,
  unit: number,
) {
  const lift = (level: number) => Math.round(level * RISE * unit);
  const [low, high] = [lift(base), Math.max(lift(base) + 1, lift(top))];
  const at = ([x, y]: Point, rise: number): Point => [Math.round(x) + rise, Math.round(y) - rise];
  const clockwise = signedArea(ground) > 0;
  ground
    .map((from, i) => {
      const to = ground[(i + 1) % ground.length];
      const [ex, ey] = [to[0] - from[0], to[1] - from[1]];
      // Outward, on the canvas, where y runs down.
      const [nx, ny] = clockwise ? [ey, -ex] : [-ey, ex];
      return { from, to, nx, ny, depth: (from[1] + to[1] - from[0] - to[0]) / 2 };
    })
    // The top moves up and right, so only walls facing down or left show.
    .filter(({ nx, ny }) => ny - nx > 0)
    .sort((a, b) => a.depth - b.depth)
    .forEach(({ from, to, nx, ny }) => {
      context.fillStyle = -nx >= ny ? tones.lit : tones.shade;
      fillPolygon(context, [at(from, low), at(to, low), at(to, high), at(from, high)]);
    });
  context.fillStyle = tones.top;
  fillPolygon(
    context,
    ground.map((point) => at(point, high)),
  );
}

/** Nearer is south and west: larger for a box drawn later, as the blocks have it. */
const depthOf = (ground: Point[]) =>
  ground.reduce((total, [x, y]) => total + y - x, 0) / ground.length;

function fillPolygon(context: CanvasRenderingContext2D, points: Point[]) {
  context.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
  context.closePath();
  context.fill();
}

/** Twice the signed area, positive when the points run clockwise on a canvas (y down). */
const signedArea = (points: Point[]) =>
  points.reduce((total, [x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length];
    return total + x * ny - nx * y;
  }, 0);
