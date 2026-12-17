/**
 * Fields of Punjab: farmland from straight above. Drag it to see more.
 * One tilted lattice covers the land; `layout.ts` cuts it into plots, a canvas of
 * it at a time, and `land.ts` sets those side by side.
 *
 * Each plot is filled by its own Nalee system (`fills.ts`), seeded by the plot's
 * place, so it looks the same however it came into view. Under its lines each
 * plot is solid in a deeper shade of their colour, so bare dirt shows only in the
 * bunds and along the ways. Roads are filled too, by finer lines that keep
 * turning. Laneways are too narrow.
 *
 * `overlays.ts` lays roads, laneways, bushes and trees over them; `LAYERS` turns each off.
 * `panel.ts` changes the seed, turns the grow-in on and off and moves the view.
 */
import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import { attachPointer, clamp } from '../../ui';
import type { PointerTarget, Pt } from '../../ui';
import type { DomainToWorld } from '../nalee';
import { createLand } from './land';
import type { LandTile } from './land';
import { createTiltedLattice } from './layout';
import { createOverlays } from './overlays';
import type { Overlays } from './overlays';
import { createPanel } from './panel';
import type { PanelParams } from './panel';
import {
  boundsOf,
  buildNow,
  createFillWorkers,
  drawPatch,
  overlap,
  plotPatches,
  roadPatches,
} from './patches';
import type { Bounds, FillWorkers, Patch } from './patches';
import { fieldPalette, overlayPalette } from './palette';

/** The seed the panel starts from. */
const SEED = 'punjab';
/** Where the panel's switch starts: true grows the picture in, false shows it finished at once. */
const ANIMATE = false;
/** Angle of the whole patchwork, in degrees. */
const TILT = 35;
/**
 * Spacing of the plan in canvas units: plots, ways and plants are laid out on
 * this lattice, so it sets their size.
 */
const PLAN_CELL = 4;
/**
 * How far the view moves from where it starts, in canvases each way: 2 gives land
 * five canvases across. The land itself goes on, so no bare edge ever shows.
 */
const PAN_REACH = 2;
/** Plots this close outside the view, in canvas units, have their lines built ahead. */
const READY_MARGIN = 400;
/** How much is planted, 0 to 1: the share of boundary stretches and plot corners with trees or bushes. */
const PLANTING_DENSITY = 0.06;
/** Switch a layer off here. A plant's shadow goes with it. */
const LAYERS = {
  roads: true,
  laneways: true,
  bushes: true,
  trees: true,
};

/** The picture is finished at this playhead and holds for the rest of the loop. */
const GROWN_AT = 0.7;
/** Room for a tree and its shadow, in plan cells: plants this far off may reach into view. */
const PLANT_REACH = 8;

/** A tile of land with all that is drawn on it. */
interface SceneTile {
  plots: Patch[];
  roads: Patch[];
  overlays: Overlays;
}

/** What is drawn within some bounds. */
interface Content {
  tiles: SceneTile[];
  plots: Patch[];
  roads: Patch[];
}

interface Scene {
  /**
   * Draws what the view holds at `pan`, at a growth of 0 to 1. Returns whether all
   * of it, and the land around it, is built.
   */
  draw(growth: number, pan: Pt): boolean;
  /** Builds all that shows at `pan` before returning. */
  finish(pan: Pt): void;
}

const missingIn = ({ plots, roads }: Content) => [...plots, ...roads].filter(({ fill }) => !fill);

function createScene(props: SketchProps, seed: string, workers: FillWorkers): Scene {
  const { context, width, height, pixelRatio } = props;

  const tilt = (TILT * Math.PI) / 180;
  const { cols, rows, toWorld } = createTiltedLattice({ width, height, cell: PLAN_CELL, tilt });
  const toLattice = (x: number, y: number): Point => {
    const [originX, originY] = toWorld(0, 0);
    const [u, v] = [(x - originX) / PLAN_CELL, (y - originY) / PLAN_CELL];
    return [u * Math.cos(tilt) + v * Math.sin(tilt), v * Math.cos(tilt) - u * Math.sin(tilt)];
  };
  const land = createLand({ seed, cols, rows, plantingDensity: PLANTING_DENSITY });

  const sceneTiles = new WeakMap<LandTile, SceneTile>();
  const sceneTile = (tile: LandTile): SceneTile => {
    const made = sceneTiles.get(tile);
    if (made) return made;
    const tileToWorld: DomainToWorld = (x, y) => toWorld(tile.x + x, tile.y + y);
    const scene: SceneTile = {
      plots: plotPatches(tile, toWorld, fieldPalette),
      roads: LAYERS.roads ? roadPatches(tile, toWorld, overlayPalette) : [],
      overlays: createOverlays({
        seed: tile.seed,
        layout: tile.layout,
        toWorld: tileToWorld,
        cell: PLAN_CELL,
        palette: overlayPalette,
      }),
    };
    sceneTiles.set(tile, scene);
    return scene;
  };

  const load = (bounds: Bounds): Content => {
    const { x, y, w, h } = bounds;
    const corners = [toLattice(x, y), toLattice(x + w, y), toLattice(x + w, y + h)];
    const area = boundsOf([...corners, toLattice(x, y + h)]);
    const tiles = land
      .tilesIn({
        x: area.x - PLANT_REACH,
        y: area.y - PLANT_REACH,
        w: area.w + 2 * PLANT_REACH,
        h: area.h + 2 * PLANT_REACH,
      })
      .map(sceneTile);
    // Both ways round, as the land is tilted to the bounds. A cell's grace for line width.
    const within = (patch: Patch) =>
      overlap(patch.bounds, bounds) &&
      overlap(patch, { x: area.x - 1, y: area.y - 1, w: area.w + 2, h: area.h + 2 });
    return {
      tiles,
      plots: tiles.flatMap(({ plots }) => plots.filter(within)),
      roads: tiles.flatMap(({ roads }) => roads.filter(within)),
    };
  };

  const paint = ({ tiles, plots, roads }: Content, growth: number) => {
    const drawOverlay = (layer: keyof Overlays) => {
      if (LAYERS[layer]) tiles.forEach(({ overlays }) => overlays[layer](context, growth));
    };
    drawOverlay('laneways');
    drawOverlay('roads');
    roads.forEach((patch) => drawPatch(context, patch, toWorld, growth));
    plots.forEach((patch) => drawPatch(context, patch, toWorld, growth));
    drawOverlay('bushes');
    drawOverlay('trees');
  };

  // Whole device pixels, so nothing shimmers as it moves.
  const snap = (v: number) => Math.round(v * pixelRatio) / pixelRatio;
  const inView = ({ x, y }: Pt, margin = 0) =>
    load({
      x: snap(x) - margin,
      y: snap(y) - margin,
      w: width + 2 * margin,
      h: height + 2 * margin,
    });

  return {
    draw: (growth, pan) => {
      const shown = inView(pan);
      const missing = [...missingIn(shown), ...missingIn(inView(pan, READY_MARGIN))];
      workers.want(missing);

      context.fillStyle = fieldPalette.ground;
      context.fillRect(0, 0, width, height);
      context.save();
      context.translate(-snap(pan.x), -snap(pan.y));
      paint(shown, growth);
      context.restore();
      return missing.length === 0;
    },
    finish: (pan) => buildNow(missingIn(inView(pan))),
  };
}

export const sketch = (props: SketchProps) => {
  const { wrap, canvas, width, height } = props;
  const params: PanelParams = { seed: SEED, animate: ANIMATE };
  /** Where the view is on the land, from where it starts, in canvas units. */
  const pan: Pt = { x: 0, y: 0 };
  /** Whether the finished picture is already on the canvas, with nothing left to draw. */
  let settled = false;

  /** Has the loop draw again, or draws at once if it is paused. */
  const redraw = () => {
    settled = false;
    if (wrap.states.paused) props.render();
  };

  const workers = createFillWorkers(redraw);
  const createFinished = () => {
    const made = createScene(props, params.seed, workers);
    made.finish(pan);
    return made;
  };
  let scene = createFinished();

  const reach: Pt = { x: PAN_REACH * width, y: PAN_REACH * height };
  /** Moves the view, as far as it goes. */
  const panTo = ({ x, y }: Pt) => {
    pan.x = clamp(x, -reach.x, reach.x);
    pan.y = clamp(y, -reach.y, reach.y);
    panel.refreshPan();
    redraw();
  };

  /** Draws again: from bare ground if the picture grows in, otherwise finished. */
  const restart = () => {
    settled = false;
    if (!params.animate) {
      props.render();
      return;
    }
    if (wrap.states.paused) props.togglePlay();
    wrap.states.timeResetted = true;
  };

  const panel = createPanel({
    params,
    onSeed: () => {
      panTo({ x: 0, y: 0 });
      scene = createFinished();
      restart();
    },
    onAnimate: restart,
    pan: {
      value: pan,
      reach,
      onPan: redraw,
      onReset: () => panTo({ x: 0, y: 0 }),
    },
  });

  /** Where the pointer took hold, and where the view was then. */
  let held: { at: Pt; pan: Pt } | undefined;
  const dragging: PointerTarget = {
    pointerDown: (at) => {
      held = { at, pan: { ...pan } };
      return false;
    },
    pointerMove: (at) => {
      if (!held) return false;
      // The land follows the pointer, so the view goes the other way.
      panTo({ x: held.pan.x + held.at.x - at.x, y: held.pan.y + held.at.y - at.y });
      return false;
    },
    pointerUp: () => {
      held = undefined;
      return false;
    },
    cursorAt: () => (held ? 'grabbing' : 'grab'),
  };
  const detachPointer = attachPointer(canvas, dragging, () => [width, height]);

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      panel();
      detachPointer();
      workers.dispose();
      wrap.dispose();
    });
    import.meta.hot.accept(() => wrap.hotReload());
  }

  // An export asked for from outside (/export, the archive) gets the finished
  // picture, however early it comes. `exportFrame` saves the canvas as it stands.
  // With animate on, the shared runner (`src/index.ts`) also writes a second,
  // part-grown export about two seconds later.
  import.meta.hot?.on('mcp:export', () => {
    scene.finish(pan);
    scene.draw(1, pan);
    props.exportFrame();
  });

  wrap.render = ({ playhead }: SketchProps) => {
    if (params.animate) {
      scene.draw(Math.min(1, playhead / GROWN_AT), pan);
    } else if (!settled) {
      settled = scene.draw(1, pan);
    }
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  // The loop always runs, so the panel can start the grow-in; a finished picture skips its frames.
  animate: true,
  duration: 8_000,
  framesFormat: ['mp4'],
  playFps: 60,
  exportFps: 60,
};

ssam(sketch as Sketch<'2d'>, settings);
