/**
 * Tractors: one or two per scene, each harvesting one plot by driving along
 * its own Nalee lines. Pure: nothing here draws (`tractor-draw.ts` does).
 *
 * Which plots. `tractorSites` gathers the crop plots (canola or drawn green)
 * near the middle of the land's first view, leaving out farmsteads and any
 * plot with a tree or bush standing on its edge, so nothing tall stands over
 * the tractor. `placeTractors` picks one or two of them, seeded by the scene:
 * at most `MOST_TRACTORS` in the whole land, so never more in view, at any
 * zoom or pan, and near enough the middle that the first view usually has
 * both.
 *
 * The route. `tractorRoute` orders the lines of the fill a plot is drawn with
 * into one drive, a lattice step at a time: from a corner of the plot onto the
 * nearest line, along it round its corners, and where it ends, or runs into
 * what is already harvested, a short hop (never more than `LONGEST_HOP` lines)
 * onto the next, so the tractor only leaves its lines to turn into another.
 * Boxed in by its own harvest it backs up over the lines it has driven, which
 * harvests nothing, to the last place with more in reach (a retrace). The
 * lines are rebuilt as the zoom changes (`zoom.ts`), so the route is made for
 * whichever fill is drawn, and the tractor is placed by its share of the
 * route, not by a distance: the same moment is about the same share of the
 * field at any zoom, as near as the routes at each zoom cover it alike.
 *
 * The clock. A tractor's share runs from `from` at playhead 0 to `to` at the
 * end of ssam's run, the same 120 s loop the camera drift uses (`RUN_SECONDS`),
 * and starts again at the restart: so a still at playhead 0 is already part
 * harvested. It drives at about `SPEED` along the lines.
 * Everything behind its nose is harvested: `harvestAt` says which lines, and
 * how much of the one it is on.
 *
 * Everything is in plan cells from the fill's corner, as the fill is.
 */
import Random from 'canvas-sketch-util/random';
import type { DomainToWorld } from '../nalee';
import { RUN_SECONDS } from './drift';
import { buildFill } from './fills';
import type { Fill, FillLine, FillSpec } from './fills';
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
 * the larger fields, so it has the room to drive and is not forever turning.
 */
export const LEAST_SIDE = 24;
/** Nor two plots this close, in plan cells, so two tractors never meet. */
const TRACTOR_GAP = 12;
/** A hop from one line to the next is at most this many lines' spacing. */
export const LONGEST_HOP = 3;
/**
 * Boxed in by its own harvest, a tractor drives back over its lines at most
 * this far, in plan cells, to find more; past that the route ends.
 */
export const LONGEST_RETRACE = 400;
/**
 * A plot whose route, at the plan's own spacing, drives less than this share
 * of its lines is passed over.
 */
const LEAST_COVER = 0.45;
/** Share of its route a tractor has driven at playhead 0, picked per tractor. */
export const STARTS: [number, number] = [0.25, 0.4];
/**
 * How fast a tractor drives, in plan cells a second along its route at the
 * plan's own spacing: about its own length every two
 * seconds. One on a small plot slows so as not to finish before the run does.
 */
export const SPEED = 3;
/** The most of its route a tractor drives by the end of the run. */
export const LAST_SHARE = 0.97;

/** A plot a tractor may work, and how far its middle is from the middle of the first view. */
export interface TractorSite {
  patch: Patch;
  distance: number;
}

/** A tractor: the plot it works, by its place on the land's lattice, and its clock. */
export interface Tractor extends LatticeRect {
  /** `x,y` of its plot on the land's lattice: a patch made again later has the same. */
  key: string;
  /** Shares of its route driven at playhead 0 and at the end of the run. */
  from: number;
  to: number;
  /** The corner of the plot it set out from, clockwise from the top left. */
  corner: number;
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
 * passing over any whose route at the plan's own spacing would leave much of
 * the plot undriven, or that lies too near one already taken. Each sets out
 * from the corner whose route drives the most, and its clock is fitted to
 * that route at `SPEED` over a run of `runSeconds`.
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
    const from = Random.createRandom(`${seed}/tractor/${plotKey(patch)}`).range(...STARTS);
    // It sets out from the corner whose route drives the most of the plot.
    const { spec } = patch.fitAt(1);
    const fill = buildFill(spec);
    const routes = [0, 1, 2, 3].map((corner) =>
      tractorRoute(fill, cornerOf(patch, corner), stepsOf(spec)),
    );
    const covers = routes.map(({ cover }) => cover);
    const corner = covers.indexOf(Math.max(...covers));
    if (covers[corner] < LEAST_COVER) continue;
    taken.push({
      key: plotKey(patch),
      x: patch.x,
      y: patch.y,
      w: patch.w,
      h: patch.h,
      from,
      to: Math.min(LAST_SHARE, from + (SPEED * runSeconds) / routes[corner].length),
      corner,
    });
  }
  return taken;
}

/** A fill's spacing across and down, in plan cells. */
export const stepsOf = (spec: FillSpec): Point =>
  spec.kind === 'road' ? [spec.spacing, spec.spacing] : [spec.w / spec.columns, spec.h / spec.rows];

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

/** One stretch of a route: along a line of the fill, or a hop between two lines. */
export interface Leg {
  /** Index of its line in `Fill.lines`, or -1 for a hop. */
  line: number;
  /**
   * The stretch of its line it covers, as shares of the line's length from its
   * first corner, low first, whichever way it is driven.
   */
  span: [number, number];
  /** Whether it drives its line from the last corner towards the first. */
  reversed: boolean;
  /** Its corners in the order driven, as x, y, x, y, ... */
  points: number[];
  /** How far along the route it starts, and its length. */
  start: number;
  length: number;
  /** A way back over lines already driven, to more to harvest: it harvests nothing. */
  retrace?: boolean;
}

export interface Route {
  legs: Leg[];
  length: number;
  /** Share of the fill's line length it drives. */
  cover: number;
}

/** A piece of a line from one node of the lattice to the next. */
interface Piece {
  line: number;
  span: [number, number];
  points: [number, number, number, number];
  length: number;
}

/**
 * Every line cut at every node it passes, with the stretch of its line each
 * piece covers. `steps` is the fill's spacing across and down.
 */
function piecesOf(lines: FillLine[], [stepX, stepY]: Point): Piece[] {
  return lines.flatMap(({ points, length }, line) => {
    const pieces: Piece[] = [];
    let along = 0;
    for (let i = 2; i < points.length; i += 2) {
      const [ax, ay, bx, by] = [points[i - 2], points[i - 1], points[i], points[i + 1]];
      const run = Math.hypot(bx - ax, by - ay);
      const count = Math.max(1, Math.round(Math.abs(bx - ax) / stepX + Math.abs(by - ay) / stepY));
      for (let k = 0; k < count && run > 0 && length > 0; k++) {
        const [t0, t1] = [k / count, (k + 1) / count];
        pieces.push({
          line,
          span: [(along + t0 * run) / length, Math.min(1, (along + t1 * run) / length)],
          points: [
            ax + (bx - ax) * t0,
            ay + (by - ay) * t0,
            ax + (bx - ax) * t1,
            ay + (by - ay) * t1,
          ],
          length: run / count,
        });
      }
      along += run;
    }
    return pieces;
  });
}

/**
 * The drive through a fill's lines from `start`, a lattice step at a time:
 * always on to the nearest end of a piece of line not yet driven. That is the
 * next piece of the same line while there is one, round its corners, or else
 * a piece beside it in the next row, so the tractor works across the plot row
 * by row as the lines lead it. It never hops more than `LONGEST_HOP` lines:
 * boxed in by its own harvest, it drives back over its lines (a retrace) to the
 * last place with more in reach, and ends there if that is more than
 * `LONGEST_RETRACE` plan cells back. `steps` is the fill's spacing across and down;
 * pieces one after another along a line are one leg.
 */
export function tractorRoute(
  { lines, step }: Pick<Fill, 'lines' | 'step'>,
  start: Point,
  steps: Point = [step, step],
): Route {
  const pieces = piecesOf(lines, steps);
  const total = pieces.reduce((sum, piece) => sum + piece.length, 0);
  // Pieces by the lattice nodes they end at, on a grid of nodes, so the
  // nearest are found among a few nodes round the tractor.
  const [stepX, stepY] = steps;
  const cells = pieces.flatMap(({ points: [ax, ay, bx, by] }) => [
    [Math.round(ax / stepX), Math.round(ay / stepY)],
    [Math.round(bx / stepX), Math.round(by / stepY)],
  ]);
  const minI = Math.min(0, ...cells.map(([i]) => i));
  const minJ = Math.min(0, ...cells.map(([, j]) => j));
  const across = Math.max(0, ...cells.map(([i]) => i)) - minI + 1;
  const down = Math.max(0, ...cells.map(([, j]) => j)) - minJ + 1;
  /** For each piece, the nodes at its first and last ends. */
  const ends = cells.map(([i, j]) => (j - minJ) * across + i - minI);
  const byNode: number[][] = Array.from({ length: across * down }, () => []);
  ends.forEach((node, k) => byNode[node].push(k >> 1));
  const alive = new Uint8Array(pieces.length).fill(1);
  let remaining = pieces.length;
  const longest = LONGEST_HOP * step;
  const reach = Math.ceil(longest / Math.min(stepX, stepY)) + 1;
  /** Pieces not yet driven at a node, besides `except`. */
  const freeAt = (node: number, except: number) => {
    let free = 0;
    for (const k of byNode[node]) if (k !== except && alive[k]) free++;
    return free;
  };
  type Choice = { piece: number; reversed: boolean; distance: number };
  /**
   * The next piece from `at`. Setting out, the nearest of all. After that the
   * nearest within `LONGEST_HOP`, by whole steps, and among those (Warnsdorff's
   * rule) the one that leaves the tractor where the fewest pieces are left to
   * drive, so it clears a corner as it passes rather than leaving it to box it
   * in later. With `any`, only whether there is one.
   */
  const nearest = (at: Point, first: boolean, any = false): Choice | undefined => {
    let best: Choice | undefined;
    let bestSteps = Infinity;
    let bestFree = Infinity;
    const offer = (k: number, reversed: boolean) => {
      const [ax, ay, bx, by] = pieces[k].points;
      const [fx, fy] = reversed ? [bx, by] : [ax, ay];
      const distance = Math.hypot(fx - at[0], fy - at[1]);
      if (first) {
        if (!best || distance < best.distance) best = { piece: k, reversed, distance };
        return;
      }
      if (distance > longest + 1e-9) return;
      const wholeSteps = distance < 1e-9 ? 0 : Math.ceil(distance / step - 1e-9);
      if (wholeSteps > bestSteps) return;
      const free = freeAt(ends[2 * k + (reversed ? 0 : 1)], k);
      const wins =
        !best ||
        wholeSteps < bestSteps ||
        free < bestFree ||
        (free === bestFree && distance < best.distance);
      if (wins) {
        best = { piece: k, reversed, distance };
        [bestSteps, bestFree] = [wholeSteps, free];
      }
    };
    if (first) {
      alive.forEach((on, k) => {
        if (!on) return;
        offer(k, false);
        offer(k, true);
      });
      return best;
    }
    const [ni, nj] = [Math.round(at[0] / stepX) - minI, Math.round(at[1] / stepY) - minJ];
    for (let dj = -reach; dj <= reach; dj++) {
      const j = nj + dj;
      if (j < 0 || j >= down) continue;
      for (let di = -reach; di <= reach; di++) {
        const i = ni + di;
        if (i < 0 || i >= across) continue;
        const node = j * across + i;
        for (const k of byNode[node]) {
          if (!alive[k]) continue;
          // A piece is offered from the end at this node.
          offer(k, ends[2 * k] !== node);
          if (any && best) return best;
        }
      }
    }
    return best;
  };

  const legs: Leg[] = [];
  let at = start;
  let length = 0;
  let driven = 0;
  /** Every node reached, in order, and how far along the route. */
  const trail: { at: Point; s: number }[] = [];
  while (remaining > 0) {
    const best = nearest(at, legs.length === 0);
    if (!best) {
      // Boxed in by what is already harvested: back the way it came, over the
      // lines, to the last place with more in reach, if that is near enough.
      let back = trail.length - 2;
      while (back >= 0 && length - trail[back].s <= LONGEST_RETRACE) {
        if (nearest(trail[back].at, false, true)) break;
        back--;
      }
      if (back < 0 || length - trail[back].s > LONGEST_RETRACE) break;
      const way = retraced(legs, trail[back].s, length);
      way.forEach((leg) => {
        legs.push({ ...leg, start: length });
        length += leg.length;
      });
      at = trail[back].at;
      continue;
    }
    const piece = pieces[best.piece];
    const [ax, ay, bx, by] = piece.points;
    const [fx, fy, tx, ty] = best.reversed ? [bx, by, ax, ay] : [ax, ay, bx, by];
    const last = legs[legs.length - 1];
    const joins =
      last &&
      !last.retrace &&
      best.distance <= 1e-9 &&
      last.line === piece.line &&
      last.reversed === best.reversed &&
      Math.abs(best.reversed ? last.span[0] - piece.span[1] : piece.span[0] - last.span[1]) < 1e-9;
    if (joins) {
      last.points.push(tx, ty);
      last.span = best.reversed ? [piece.span[0], last.span[1]] : [last.span[0], piece.span[1]];
      last.length += piece.length;
    } else {
      if (legs.length > 0 && best.distance > 1e-9) {
        legs.push({
          line: -1,
          span: [0, 0],
          reversed: false,
          points: [at[0], at[1], fx, fy],
          start: length,
          length: best.distance,
        });
        length += best.distance;
      }
      legs.push({
        line: piece.line,
        span: [...piece.span],
        reversed: best.reversed,
        points: [fx, fy, tx, ty],
        start: length,
        length: piece.length,
      });
    }
    length += piece.length;
    driven += piece.length;
    alive[best.piece] = 0;
    remaining--;
    at = [tx, ty];
    trail.push({ at, s: length });
  }
  return { legs, length, cover: total > 0 ? driven / total : 0 };
}

/**
 * The route from `to` back to `from` along it, as legs that drive it the other
 * way round, each marked as a retrace. Their `start` is left for the caller.
 */
function retraced(legs: Leg[], from: number, to: number): Leg[] {
  return legs
    .filter((leg) => leg.start < to && leg.start + leg.length > from)
    .map((leg): Leg => {
      const points = clip(
        leg.points,
        Math.max(0, from - leg.start),
        Math.min(leg.length, to - leg.start),
      );
      const back: number[] = [];
      for (let i = points.length - 2; i >= 0; i -= 2) back.push(points[i], points[i + 1]);
      let length = 0;
      for (let i = 2; i < back.length; i += 2) {
        length += Math.hypot(back[i] - back[i - 2], back[i + 1] - back[i - 1]);
      }
      return { ...leg, reversed: !leg.reversed, points: back, length, retrace: true };
    })
    .filter(({ length }) => length > 0)
    .reverse();
}

/** The stretch of a polyline from `from` to `to` along it. */
function clip(points: number[], from: number, to: number): number[] {
  const out: number[] = [];
  let along = 0;
  for (let i = 2; i < points.length; i += 2) {
    const [ax, ay, bx, by] = [points[i - 2], points[i - 1], points[i], points[i + 1]];
    const segment = Math.hypot(bx - ax, by - ay);
    const [t0, t1] = [(from - along) / segment, (to - along) / segment];
    if (segment > 0 && t1 > 0 && t0 < 1) {
      const [a, b] = [Math.max(0, t0), Math.min(1, t1)];
      if (out.length === 0) out.push(ax + (bx - ax) * a, ay + (by - ay) * a);
      out.push(ax + (bx - ax) * b, ay + (by - ay) * b);
    }
    along += segment;
  }
  return out;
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

/** What a tractor `s` along its route has harvested. */
export interface Harvest {
  /** Runs harvested from end to end. */
  full: Leg[];
  /** The run it is on, and how far along it it has got. */
  partial?: { leg: Leg; done: number };
  /** For each line, the stretches harvested, as shares of its length from its first corner. */
  spans: Map<number, [number, number][]>;
  /** Length of line harvested, in plan cells. */
  length: number;
}

/** Everything behind `s` along the route: whole legs, and the one it is on as far as it has got. */
export function harvestAt({ legs }: Route, s: number): Harvest {
  const full: Leg[] = [];
  const spans = new Map<number, [number, number][]>();
  const add = (line: number, span: [number, number]) => {
    const list = spans.get(line) ?? [];
    spans.set(line, list);
    list.push(span);
  };
  let partial: Harvest['partial'];
  let length = 0;
  for (const leg of legs) {
    if (leg.start >= s) break;
    if (leg.line < 0 || leg.retrace) continue;
    if (leg.start + leg.length <= s) {
      full.push(leg);
      add(leg.line, leg.span);
      length += leg.length;
      continue;
    }
    const done = s - leg.start;
    const [a, b] = leg.span;
    const reached = (b - a) * (leg.length > 0 ? done / leg.length : 0);
    partial = { leg, done };
    add(leg.line, leg.reversed ? [b - reached, b] : [a, a + reached]);
    length += done;
  }
  return { full, partial, spans, length };
}

/** Whether a blossom `opens` along `line` (`BlossomGroup`) is on a harvested stretch. */
export const isHarvested = (harvest: Harvest, line: number, opens: number) =>
  !!harvest.spans.get(line)?.some(([a, b]) => opens >= a - 1e-9 && opens <= b + 1e-9);

/** The corners of a leg up to `done` along it. */
export function legUpTo({ points }: Leg, done: number): number[] {
  const out = [points[0], points[1]];
  let left = done;
  for (let i = 2; i < points.length && left > 0; i += 2) {
    const [ax, ay, bx, by] = [points[i - 2], points[i - 1], points[i], points[i + 1]];
    const segment = Math.hypot(bx - ax, by - ay);
    const t = segment > 0 ? Math.min(1, left / segment) : 1;
    out.push(ax + (bx - ax) * t, ay + (by - ay) * t);
    left -= segment;
  }
  return out;
}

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
 * back (a retrace setting out along the line just driven) is taken as half a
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
