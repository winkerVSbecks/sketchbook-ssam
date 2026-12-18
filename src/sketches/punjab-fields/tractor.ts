/**
 * Tractors: one or two per scene, each harvesting one plot by driving straight
 * up and down it, row after row. Pure: nothing here draws (`tractor-draw.ts`
 * does).
 *
 * Which plots. `tractorSites` gathers the crop plots (canola or drawn green)
 * near the middle of the land's first view, leaving out farmsteads and any
 * plot with a tree or bush standing on its edge, so nothing tall stands over
 * the tractor. `placeTractors` picks one or two of them, seeded by the scene:
 * at most `MOST_TRACTORS` in the whole land, so never more in view, at any
 * zoom or pan, and near enough the middle that the first view usually has
 * both. A plot with a tractor is filled with straight rows along its long side
 * instead of Nalee's lines (`straight` in `fills.ts`), so it is worked as a
 * field is.
 *
 * The route. `rowRoute` drives the rows of the plot at the plan's own spacing
 * (its fill at zoom 1), in order from one long edge: the whole length of a
 * row, a short turn at its end onto the next, and back down that one. The rows
 * nearest the edges are driven a little in, so the tractor's body stays on the
 * plot. This one route serves every zoom: the tractor is in the same place
 * whatever lines are drawn, and `harvestOf` reads off which of the lines drawn
 * now lie in the rows it has driven, so the same share of the field, from the
 * same edge, is stubble at every zoom, to within a row.
 *
 * The clock. A tractor's share runs from `from` at playhead 0 to `to` at the
 * end of ssam's run, the same 120 s loop the camera drift uses (`RUN_SECONDS`),
 * and starts again at the restart: so a still at playhead 0 is already part
 * harvested. It drives at about `SPEED` along its route.
 *
 * Everything is in plan cells from the plot's corner, as its fill is.
 */
import Random from 'canvas-sketch-util/random';
import type { DomainToWorld } from '../nalee';
import { RUN_SECONDS } from './drift';
import type { FillLine, FillSpec } from './fills';
import type { LandTile } from './land';
import type { LatticeRect, Plot } from './layout';
import type { Patch } from './patches';

/** Tractors in the whole land: so never more than this in view. */
export const MOST_TRACTORS = 2;
/** Chance that a scene has a second tractor. */
const SECOND_TRACTOR = 0.7;
/**
 * Tractors work plots whose middle is this near the middle of the land's
 * first view, in canvas units: inside a 1080 canvas at zoom 1, and far enough
 * out that most scenes have a field as large as `LEAST_SIDE` asks.
 */
export const TRACTOR_REACH = 500;
/**
 * No tractor works a plot narrower than this either way, in plan cells: only
 * the larger fields, so its runs are long.
 */
export const LEAST_SIDE = 24;
/** Nor two plots this close, in plan cells, so two tractors never meet. */
const TRACTOR_GAP = 12;
/** Share of its route a tractor has driven at playhead 0, picked per tractor. */
export const STARTS: [number, number] = [0.25, 0.4];
/**
 * How fast a tractor drives, in plan cells a second along its route: about its
 * own length every two seconds. One on a small plot slows so as not to finish
 * before the run does.
 */
export const SPEED = 3;
/** The most of its route a tractor drives by the end of the run. */
export const LAST_SHARE = 0.97;

/** A plot a tractor may work, and how far its middle is from the middle of the first view. */
export interface TractorSite {
  patch: Patch;
  distance: number;
}

/** A tractor: the plot it works, by its place on the land's lattice, its route and its clock. */
export interface Tractor extends LatticeRect {
  /** `x,y` of its plot on the land's lattice: a patch made again later has the same. */
  key: string;
  /** Shares of its route driven at playhead 0 and at the end of the run. */
  from: number;
  to: number;
  /** The corner of the plot it set out from, clockwise from the top left. */
  corner: number;
  route: Route;
}

/** A tile's plots as the scene has them, and its farmsteads' plots. */
export interface SiteSource {
  tile: LandTile;
  plots: Patch[];
  farmsteads: Plot[];
}

/**
 * The lattice the sites are sought in, round `middle` on the lattice, for
 * plan cells `cell` canvas units across: every tile holding the middle of a
 * plot within `reach` touches it.
 */
export const siteArea = ([x, y]: Point, cell: number, reach = TRACTOR_REACH): LatticeRect => {
  const cells = Math.ceil(reach / cell) + 1;
  return { x: x - cells, y: y - cells, w: 2 * cells, h: 2 * cells };
};

export const plotKey = ({ x, y }: { x: number; y: number }) => `${x},${y}`;

/**
 * The plots near `middle` (canvas units, at zoom 1) a tractor may work: crop
 * plots at least `LEAST_SIDE` across, not farmsteads, with nothing planted on
 * their edges. Nearest first, then by place, whatever order the tiles came in.
 */
export function tractorSites(
  sources: SiteSource[],
  toWorld: DomainToWorld,
  middle: [number, number],
  reach = TRACTOR_REACH,
): TractorSite[] {
  const sites = sources.flatMap(({ tile, plots, farmsteads }) => {
    const farms = new Set(
      farmsteads.map((plot) => plotKey({ x: tile.x + plot.x, y: tile.y + plot.y })),
    );
    const planted = tile.layout.plantings.map(({ x, y }) => ({ x: tile.x + x, y: tile.y + y }));
    return plots.flatMap((patch): TractorSite[] => {
      if (patch.kind !== 'crop' || Math.min(patch.w, patch.h) < LEAST_SIDE) return [];
      if (farms.has(plotKey(patch))) return [];
      // Plants stand on plot edges, never inside: one on this plot's edge is by its lines.
      const touches = planted.some(
        ({ x, y }) =>
          x >= patch.x && x <= patch.x + patch.w && y >= patch.y && y <= patch.y + patch.h,
      );
      if (touches) return [];
      const [cx, cy] = toWorld(patch.x + patch.w / 2, patch.y + patch.h / 2);
      const distance = Math.hypot(cx - middle[0], cy - middle[1]);
      return distance <= reach ? [{ patch, distance }] : [];
    });
  });
  const unique = new Map(sites.map((site) => [plotKey(site.patch), site]));
  return [...unique.values()].sort(
    (a, b) => a.distance - b.distance || plotKey(a.patch).localeCompare(plotKey(b.patch)),
  );
}

/**
 * One or two of the sites, seeded by the scene: shuffled, then taken in turn,
 * passing over any that lies too near one already taken. Each sets out from a
 * corner picked by its plot, and its clock is fitted to its route at `SPEED`
 * over a run of `runSeconds`.
 */
export function placeTractors(
  seed: string,
  sites: TractorSite[],
  runSeconds = RUN_SECONDS,
): Tractor[] {
  const rng = Random.createRandom(`${seed}/tractors`);
  const count = rng.chance(SECOND_TRACTOR) ? MOST_TRACTORS : 1;
  const order = rng.shuffle(
    [...sites].sort((a, b) => plotKey(a.patch).localeCompare(plotKey(b.patch))),
  );
  const taken: Tractor[] = [];
  for (const { patch } of order) {
    if (taken.length >= count) break;
    if (taken.some((other) => gapBetween(other, patch) < TRACTOR_GAP)) continue;
    const own = Random.createRandom(`${seed}/tractor/${plotKey(patch)}`);
    const from = own.range(...STARTS);
    const corner = own.rangeFloor(0, 4);
    const route = rowRoute(patch.fitAt(1).spec, corner);
    taken.push({
      key: plotKey(patch),
      x: patch.x,
      y: patch.y,
      w: patch.w,
      h: patch.h,
      from,
      to: Math.min(LAST_SHARE, from + (SPEED * runSeconds) / route.length),
      corner,
      route,
    });
  }
  return taken;
}

/** Cells between two rectangles, 0 if they touch or overlap. */
const gapBetween = (a: LatticeRect, b: LatticeRect) =>
  Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w), a.y - (b.y + b.h), b.y - (a.y + a.h));

/** A corner of a plot, clockwise from the top left, in plan cells from its own corner. */
export const cornerOf = ({ w, h }: { w: number; h: number }, corner: number): Point =>
  (
    [
      [0, 0],
      [w, 0],
      [w, h],
      [0, h],
    ] as Point[]
  )[corner % 4];

/**
 * The share of its route a tractor has driven at a playhead: from `from` at 0
 * to `to` at the end of the run, then back to `from` as the run restarts.
 */
export const tractorShare = ({ from, to }: Pick<Tractor, 'from' | 'to'>, playhead: number) =>
  from + (to - from) * (playhead - Math.floor(playhead));

/** One stretch of a route, or of a harvest: a straight run along a row, or a turn between two. */
export interface Leg {
  /**
   * On a route, the row it drives, counted in the order driven, or -1 for a
   * turn. In a harvest, the index of its line in `Fill.lines`.
   */
  line: number;
  /** Its corners in the order driven, as x, y, x, y, ... */
  points: number[];
  /** How far along the route it starts, and its length. */
  start: number;
  length: number;
}

/** How a route lies across its plot, for reading the harvest off any lines drawn there. */
export interface RowPlan {
  /** Whether the rows run along x. */
  alongX: boolean;
  /** The plot's short side, and the spacing of the rows across it. */
  short: number;
  step: number;
  /** Rows driven: one between each two steps of the spacing across. */
  rows: number;
  /** Whether the first row is the one by the far long edge, at the plot's largest across. */
  fromFar: boolean;
}

export interface Route {
  legs: Leg[];
  length: number;
  plan: RowPlan;
}

/** The tractor's half width, in plan cells at plant size 1: its rear tyres' outer sides. */
export const RIG_HALF_WIDTH = 1.3;

/**
 * The drive up and down a plot filled at `spec`'s spacing from `corner`: the
 * rows along its long side from the long edge at that corner, each the whole
 * length the lines run (a step in from either end), from the end at that
 * corner first and then turn about, with a turn straight across from the end
 * of one to the start of the next. The outer rows are driven at least
 * `RIG_HALF_WIDTH` in from the edge, so the tractor's body stays on the plot.
 */
export function rowRoute(
  { w, h, columns, rows }: Pick<FillSpec, 'columns' | 'rows'> & { w: number; h: number },
  corner: number,
): Route {
  const alongX = w >= h;
  const [long, short] = alongX ? [w, h] : [h, w];
  const [alongCount, acrossCount] = alongX ? [columns, rows] : [rows, columns];
  const [alongStep, step] = [long / alongCount, short / acrossCount];
  const [cornerX, cornerY] = cornerOf({ w, h }, corner);
  const [cornerAlong, cornerAcross] = alongX ? [cornerX, cornerY] : [cornerY, cornerX];
  const fromFar = cornerAcross > 0;
  const ends: [number, number] =
    cornerAlong > 0 ? [long - alongStep, alongStep] : [alongStep, long - alongStep];
  const xy = (along: number, across: number) => (alongX ? [along, across] : [across, along]);
  const inset = Math.min(RIG_HALF_WIDTH, short / 2);
  const count = acrossCount - 1;
  const legs: Leg[] = [];
  let length = 0;
  for (let k = 0; k < count; k++) {
    const j = fromFar ? count - k : k + 1;
    const across = Math.min(short - inset, Math.max(inset, j * step));
    const [a, b] = k % 2 === 0 ? ends : [ends[1], ends[0]];
    const last = legs.at(-1);
    if (last) {
      const points = [...last.points.slice(-2), ...xy(a, across)];
      const turn = Math.hypot(points[2] - points[0], points[3] - points[1]);
      legs.push({ line: -1, points, start: length, length: turn });
      length += turn;
    }
    const run = Math.abs(b - a);
    legs.push({
      line: k,
      points: [...xy(a, across), ...xy(b, across)],
      start: length,
      length: run,
    });
    length += run;
  }
  return { legs, length, plan: { alongX, short, step, rows: count, fromFar } };
}

/** A place on a route, and the way it runs there (a unit vector). */
export interface RoutePoint {
  at: Point;
  heading: Point;
  /** The leg it is on. */
  leg: number;
}

/**
 * The place `s` along a route. Before its start it runs on back the way the
 * first leg sets out, and past its end on the way the last finishes, so the
 * back of the tractor has somewhere to be as it sets out.
 */
export function pointAlong({ legs, length }: Route, s: number): RoutePoint {
  if (legs.length === 0) return { at: [0, 0], heading: [1, 0], leg: -1 };
  if (s <= 0) {
    const { at, heading } = segmentAt(legs[0].points, 0);
    return { at: [at[0] + heading[0] * s, at[1] + heading[1] * s], heading, leg: 0 };
  }
  if (s >= length) {
    const last = legs.length - 1;
    const { at, heading } = segmentAt(legs[last].points, legs[last].length);
    const past = s - length;
    return { at: [at[0] + heading[0] * past, at[1] + heading[1] * past], heading, leg: last };
  }
  const index = Math.max(
    0,
    legs.findIndex((leg) => s <= leg.start + leg.length),
  );
  return { ...segmentAt(legs[index].points, s - legs[index].start), leg: index };
}

/** The place `along` a polyline, and the way its segment there runs (a unit vector). */
function segmentAt(points: number[], along: number): { at: Point; heading: Point } {
  let left = along;
  let found: { at: Point; heading: Point } | undefined;
  for (let i = 2; i < points.length; i += 2) {
    const [ax, ay, bx, by] = [points[i - 2], points[i - 1], points[i], points[i + 1]];
    const segment = Math.hypot(bx - ax, by - ay);
    if (segment === 0) continue;
    const heading: Point = [(bx - ax) / segment, (by - ay) / segment];
    const t = Math.min(segment, Math.max(0, left));
    found = { at: [ax + heading[0] * t, ay + heading[1] * t], heading };
    if (left <= segment) return found;
    left -= segment;
  }
  return found ?? { at: [points[0], points[1]], heading: [1, 0] };
}

/** What a tractor `s` along its route has harvested of the lines drawn on its plot. */
export interface Harvest {
  /** The stretches of line harvested, each to be drawn whole; `line` is its index in the lines. */
  stretches: Leg[];
  /** For each line, the stretches harvested, as shares of its length from its first corner. */
  spans: Map<number, [number, number][]>;
  /** Length of line harvested, in plan cells. */
  length: number;
}

/**
 * Where a tractor `s` along its route is in the drive: how many rows it has
 * driven to the end, and on the row it is driving, if any, the end it came in
 * by and how far along the row its nose is.
 */
function progressOf({ legs, length, plan }: Route, s: number) {
  if (s >= length) return { done: legs.filter(({ line }) => line >= 0).length };
  const index = Math.max(
    0,
    legs.findIndex((leg) => s < leg.start + leg.length),
  );
  const leg = legs[index];
  // Rows and turns take turns, a row first.
  if (leg.line < 0) return { done: (index + 1) / 2 };
  const along = (i: number) => leg.points[2 * i + (plan.alongX ? 0 : 1)];
  const on = { row: leg.line, entry: along(0), exit: along(1), t: (s - leg.start) / leg.length };
  return { done: leg.line, on };
}

/**
 * What a tractor `s` along `route` has harvested of `lines`, the straight rows
 * its plot is drawn with at whatever zoom: each line lies across the plot in
 * one of the route's rows (the one nearest it), and is harvested whole if the
 * tractor has driven that row, from the end it came in by as far as its nose
 * if it is driving it now, and not at all otherwise. So the harvest is where
 * the tractor has been, however many lines are drawn.
 */
export function harvestOf(route: Route, s: number, lines: FillLine[]): Harvest {
  const { alongX, step, rows, fromFar } = route.plan;
  const { done, on } = progressOf(route, s);
  const stretches: Leg[] = [];
  const spans = new Map<number, [number, number][]>();
  let length = 0;
  if (rows === 0) return { stretches, spans, length };
  // Along and across a corner of a line, as the rows lie.
  const alongOf = (points: number[], i: number) => points[2 * i + (alongX ? 0 : 1)];
  const acrossOf = (points: number[], i: number) => points[2 * i + (alongX ? 1 : 0)];
  lines.forEach(({ points, length: lineLength }, line) => {
    const last = points.length / 2 - 1;
    const band = Math.min(rows, Math.max(1, Math.round(acrossOf(points, 0) / step)));
    const order = fromFar ? rows - band : band - 1;
    let span: [number, number] | undefined;
    if (order < done) span = [0, 1];
    else if (on && order === on.row) {
      const [a0, a1] = [alongOf(points, 0), alongOf(points, last)];
      const nose = on.entry + (on.exit - on.entry) * on.t;
      const share = a1 === a0 ? 0 : (nose - a0) / (a1 - a0);
      // From the nose back past the end the row was entered by, to the line's end there.
      const fromFirst = on.exit - on.entry > 0 === a1 - a0 > 0;
      const [t0, t1] = fromFirst ? [0, Math.min(1, share)] : [Math.max(0, share), 1];
      if (t1 > t0) span = [t0, t1];
    }
    if (!span) return;
    const at = (t: number) => [
      points[0] + (points[2 * last] - points[0]) * t,
      points[1] + (points[2 * last + 1] - points[1]) * t,
    ];
    const piece = span[0] === 0 && span[1] === 1 ? points : [...at(span[0]), ...at(span[1])];
    const stretch = (span[1] - span[0]) * lineLength;
    stretches.push({ line, points: piece, start: 0, length: stretch });
    spans.set(line, [...(spans.get(line) ?? []), span]);
    length += stretch;
  });
  return { stretches, spans, length };
}

/** Whether a blossom `opens` along `line` (`BlossomGroup`) is on a harvested stretch. */
export const isHarvested = (harvest: Harvest, line: number, opens: number) =>
  !!harvest.spans.get(line)?.some(([a, b]) => opens >= a - 1e-9 && opens <= b + 1e-9);

/** The tractor, nose to tail, in plan cells at plant size 1. It tows nothing. */
export const RIG = { body: 5 };

/** Where the tractor stands: its middle and the way it faces (a unit vector). */
export interface RigPose {
  /** The tractor's nose: where the route is. */
  nose: RoutePoint;
  tractor: { middle: Point; heading: Point };
}

/**
 * How far round the tractor eases at a corner, in plan cells of travel at
 * plant size 1, half before the corner and half after.
 */
export const TURN_EASE = 2;

/**
 * The way a route faces, as one unwound angle: each corner adds its turn,
 * left positive, so headings can be averaged across a corner. A turn straight
 * back (a turn with no length, between two rows driven in one place) is taken as half a
 * turn to the left. `starts[i]` is where segment `i` begins along the route,
 * `angles[i]` its angle, and `integrals[i]` the angle integrated from the
 * route's start to `starts[i]`.
 */
interface Turning {
  starts: number[];
  angles: number[];
  integrals: number[];
}

const turnings = new WeakMap<Route, Turning>();

function turningOf(route: Route): Turning {
  const known = turnings.get(route);
  if (known) return known;
  const turning: Turning = { starts: [], angles: [], integrals: [] };
  let at = 0;
  let integral = 0;
  for (const { points, start } of route.legs) {
    at = start;
    for (let i = 2; i < points.length; i += 2) {
      const [dx, dy] = [points[i] - points[i - 2], points[i + 1] - points[i - 1]];
      const segment = Math.hypot(dx, dy);
      if (segment === 0) continue;
      let angle = Math.atan2(dy, dx);
      const last = turning.angles.at(-1);
      if (last !== undefined) {
        let turn = angle - last;
        turn -= 2 * Math.PI * Math.round(turn / (2 * Math.PI));
        if (turn <= -Math.PI + 1e-9) turn = Math.PI;
        angle = last + turn;
        integral += last * (at - turning.starts.at(-1)!);
      }
      turning.starts.push(at);
      turning.angles.push(angle);
      turning.integrals.push(integral);
      at += segment;
    }
  }
  turnings.set(route, turning);
  return turning;
}

/** The unwound angle integrated from the route's start to `s`, held level past either end. */
function angleIntegral({ starts, angles, integrals }: Turning, s: number): number {
  if (starts.length === 0) return 0;
  if (s <= starts[0]) return angles[0] * (s - starts[0]);
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (starts[mid] <= s) low = mid;
    else high = mid - 1;
  }
  return integrals[low] + angles[low] * (s - starts[low]);
}

/**
 * The way the route faces round `s`, averaged over `ease` of travel centred
 * on it: along a straight run exactly the run's way, and through a corner
 * turning steadily from one way to the next.
 */
export function easedHeading(route: Route, s: number, ease = TURN_EASE): Point {
  const turning = turningOf(route);
  if (turning.angles.length === 0) return [1, 0];
  const half = ease / 2;
  const angle = (angleIntegral(turning, s + half) - angleIntegral(turning, s - half)) / (2 * half);
  return [Math.cos(angle), Math.sin(angle)];
}

/**
 * The tractor with its nose `s` along the route: its middle on the route half
 * its length behind, facing the way the route runs there, eased round each
 * corner and hop (`easedHeading`) so it turns rather than snaps. A function
 * of `s` alone, so every frame and export of a playhead agree.
 */
export function rigPose(route: Route, s: number, size = 1): RigPose {
  const nose = pointAlong(route, s);
  const back = s - (RIG.body / 2) * size;
  return {
    nose,
    tractor: {
      middle: pointAlong(route, back).at,
      heading: easedHeading(route, back, TURN_EASE * size),
    },
  };
}
