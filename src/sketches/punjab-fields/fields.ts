/**
 * Fields of Punjab: farmland from straight above. Drag or scroll it, or pinch to zoom, to see more.
 * One tilted lattice covers the land; `layout.ts` cuts it into plots, a canvas of
 * it at a time, and `land.ts` sets those side by side.
 *
 * Each plot is filled by its own Nalee system (`fills.ts`), seeded by the plot's
 * place, so it looks the same however it came into view. Under its lines each
 * plot is solid in a deeper shade of their colour, so bare dirt shows only in the
 * bunds and along the ways. About one crop plot in eight is a canola field:
 * yellow lines on dark olive, thick with square blossoms (`canolaFieldPalette`);
 * the other crop plots take the green colours. About one green plot in six is
 * speckled: mottled with flecks, thick in places and thin in others; about one
 * plain green plot in eight is patchy, its lines lighter (or darker) in a
 * rectangle or two. About one plain green plot in five has a light strip along
 * one long side, by a way or an earth plot where it can: lime lines on a mid
 * green, with a broken rim of yellow flecks and now and then a few short broken
 * rows of them inside the plot. Only there do the light greens and yellows show
 * outside the canola. Roads are filled too, by finer lines that keep turning.
 * Laneways are too narrow.
 *
 * `overlays.ts` lays roads, laneways, bushes and trees over them, the plants as
 * stacks of cubes (`voxels.ts`), and on about one plain green or earth plot in
 * twelve a low dome of hay, or a pair, near a corner or an edge. About one in
 * thirty of the small plots by a road or laneway is a farmstead (`pind.ts`): a
 * yard of bare earth inside a brick wall, with big flat-roofed houses toward the
 * way (`pind-draw.ts`), and no hay on or beside it. Each of these,
 * the shadows and the three field textures can be hidden from the panel's
 * layers folder, which starts from the table in `layers.ts`.
 * With the grow-in on, everything keeps one clock: every plot's solid comes up
 * and its lines draw from the start to the finish of the growth, whatever its
 * size or place, as do the roads and laneways; trees, bushes and hay mounds rise
 * all at once, with their shadows, in the last third. A tile that comes into
 * view part way is as grown as the rest.
 * `panel.ts` changes the seed, turns the grow-in on and off, shows and hides
 * layers, and zooms and moves the view; `gestures.ts` does so from the canvas.
 * The panel's camera folder sets the view drifting (`drift.ts`) round the view
 * the user has set, back where it began at the end of each loop. Its `glide`, the
 * default, is one steady aerial shot: round an ellipse laid along the roads at a
 * constant pace, pushing in to half-way round and pulling out again; `wander` is
 * a seeded noise loop. Changing the move eases from one to the other. The lines and plants
 * stay as the user's own zoom has them, so the breathing scales them like a
 * camera and rebuilds none; only new land drifting into view is built.
 * `zoom.ts` says how the lines change with the zoom: they are redrawn for
 * the new size, not scaled.
 */
import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import { clamp } from '../../ui';
import type { Pt } from '../../ui';
import type { DomainToWorld } from '../nalee';
import {
  blendOffsets,
  createDrift,
  createGlide,
  DRIFT_DEFAULTS,
  DRIFT_RANGES,
  driftedView,
  widestView,
  growthAt,
  loopsPerRun,
  MOVE_BLEND_SECONDS,
  phaseAfterChange,
  RUN_SECONDS,
} from './drift';
import type { DriftMove, DriftOffset, DriftParams, DriftPath } from './drift';
import { attachGestures } from './gestures';
import type { View } from './gestures';
import { createLand } from './land';
import type { LandTile } from './land';
import { createTiltedLattice } from './layout';
import { layerNames, LAYERS, paintSteps, startingLayers } from './layers';
import type { LayerSwitches, PaintStep } from './layers';
import { createOverlays, drawShadowLayer, plantGrowth } from './overlays';
import type { Overlays } from './overlays';
import { createPanel } from './panel';
import { chooseFarmsteads, withYards } from './pind';
import { drawFarmsteads } from './pind-draw';
import type { PanelParams } from './panel';
import {
  boundsOf,
  buildNow,
  createFillWorkers,
  drawPatch,
  isPlainGround,
  LINE_REACH,
  overlap,
  patchesToBuild,
  plotPatches,
  roadPatches,
  yardPatch,
} from './patches';
import type { Bounds, FillWorkers, Patch } from './patches';
import { fieldsPalette, overlayPalette, yardPlot } from './palette';
import { lineFit, plantSize, ZOOM } from './zoom';

/** The seed the panel starts from. */
const SEED = 'punjab';
/** Where the panel's switch starts: true grows the picture in, false shows it finished at once. */
const ANIMATE = false;
/** Angle of the whole patchwork, in degrees. */
const TILT = 35;
/**
 * The glide's long axis, in radians: the lattice's y axis, along which each
 * tile's first and longest road runs, so the camera tracks along the grain on
 * the ellipse's long sides and sweeps across it at the ends.
 */
const GLIDE_AXIS = ((TILT + 90) * Math.PI) / 180;
/** The widest view built ahead is this far along the drift's path, so land it heads for is ready. */
const AHEAD_SECONDS = 2;
/**
 * Spacing of the plan in canvas units: plots, ways and plants are laid out on
 * this lattice, so it sets their size.
 */
const PLAN_CELL = 4;
/**
 * How far the middle of the view moves from where it starts, in canvases at zoom
 * 1 each way: 2 gives land five canvases across. The land itself goes on, so no
 * bare edge shows however far the view is zoomed out.
 */
const PAN_REACH = 2;
/** Plots this close outside the view, in canvas units at zoom 1, have their lines built ahead. */
const READY_MARGIN = 400;
/** How much is planted, 0 to 1: the share of boundary stretches and plot corners with trees or bushes. */
const PLANTING_DENSITY = 0.06;
/** Room for a tree and its long shadow, in plan cells: plants this far off may reach into view. */
const PLANT_REACH = 16;

/** A tile of land with all that is drawn on it. */
interface SceneTile {
  plots: Patch[];
  /** `plots` with each farmstead's yard in place of its plot. */
  yarded: Patch[];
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
   * Draws what the view holds, at a growth of 0 to 1, with the lines and plants
   * `fitZoom` calls for (the view's own zoom if left out), scaled to the view's
   * zoom as they are. Returns whether all of it, and the land around it, has the
   * lines it should. `ahead`, a wider view (the drift's widest), has its lines
   * built after those, so a zoom out finds them ready.
   */
  draw(growth: number, view: View, fitZoom?: number, ahead?: View): boolean;
  /** Builds all that shows before returning. */
  finish(view: View, fitZoom?: number): void;
}

/**
 * The scene reads `layers` each time it draws, so a switch takes effect at the
 * next frame, with nothing rebuilt.
 */
function createScene(
  props: SketchProps,
  seed: string,
  workers: FillWorkers,
  layers: LayerSwitches,
): Scene {
  const { context, width, height, pixelRatio } = props;
  const fieldPalette = fieldsPalette();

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
    const plots = plotPatches(tile, toWorld, fieldPalette);
    const farmsteads = chooseFarmsteads(tile.seed, tile.layout, fieldPalette);
    const scene: SceneTile = {
      plots,
      yarded: withYards(plots, tile, farmsteads, (plot) =>
        yardPatch(plot, tile, toWorld, yardPlot),
      ),
      roads: roadPatches(tile, toWorld, overlayPalette),
      overlays: createOverlays({
        seed: tile.seed,
        layout: tile.layout,
        toWorld: tileToWorld,
        cell: PLAN_CELL,
        palette: overlayPalette,
        plants: 'blocks',
        timing: 'together',
        hay: tile.layout.plots.filter((plot) => isPlainGround(plot, tile.seed, fieldPalette)),
        pind: {
          farmsteads,
          shown: () => layers.pind,
          layer: drawFarmsteads({
            farmsteads,
            toWorld: tileToWorld,
            cell: PLAN_CELL,
            tones: overlayPalette.pind,
            shadow: overlayPalette.shadow,
            grows: (y) => plantGrowth('together', y, rows),
          }),
        },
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
    const reach: Bounds = {
      x: area.x - LINE_REACH,
      y: area.y - LINE_REACH,
      w: area.w + 2 * LINE_REACH,
      h: area.h + 2 * LINE_REACH,
    };
    // Both ways round, as the land is tilted to the bounds.
    const within = (patch: Patch) => overlap(patch.bounds, bounds) && overlap(patch, reach);
    return {
      tiles,
      plots: tiles.flatMap(({ plots, yarded }) => (layers.pind ? yarded : plots).filter(within)),
      roads: tiles.flatMap(({ roads }) => roads.filter(within)),
    };
  };

  const paint = ({ tiles, plots, roads }: Content, growth: number, zoom: number) => {
    const fit = lineFit(zoom);
    const plants = plantSize(zoom);
    // Every plant's shadow comes before the plants, as one layer, so none falls on a plant.
    const paintStep = (step: PaintStep) => {
      switch (step.draw) {
        case 'overlay':
          tiles.forEach(({ overlays }) => overlays[step.layer](context, growth, plants));
          return;
        case 'roadLines':
          roads.forEach((patch) => drawPatch(context, patch, toWorld, growth, fit));
          return;
        case 'plots':
          plots.forEach((patch) => drawPatch(context, patch, toWorld, growth, fit, step.textures));
          return;
        case 'shadows':
          drawShadowLayer(context, overlayPalette.blockShadowAlpha, (scratch) =>
            tiles.forEach(({ overlays }) =>
              overlays.shadows(scratch, context, growth, plants, step.layers),
            ),
          );
      }
    };
    paintSteps(layers).forEach(paintStep);
  };

  // Whole device pixels, so nothing shimmers as it moves.
  const snap = (v: number) => Math.round(v * pixelRatio) / pixelRatio;
  /** Where the land's origin falls on the canvas: the zoom holds the middle still. */
  const originOf = ({ pan, zoom }: View): Pt => ({
    x: snap((width / 2) * (1 - zoom) - pan.x * zoom),
    y: snap((height / 2) * (1 - zoom) - pan.y * zoom),
  });
  const inView = (view: View, margin = 0) => {
    const origin = originOf(view);
    return load({
      x: -origin.x / view.zoom - margin,
      y: -origin.y / view.zoom - margin,
      w: width / view.zoom + 2 * margin,
      h: height / view.zoom + 2 * margin,
    });
  };
  /** What needs new lines for this zoom, from the middle of the view out. Hidden roads wait. */
  const toBuild = ({ plots, roads }: Content, { pan }: View, zoom: number) => {
    const [middleX, middleY] = [width / 2 + pan.x, height / 2 + pan.y];
    const shown = layers.roads ? [...plots, ...roads] : plots;
    return patchesToBuild(shown, lineFit(zoom).spacing)
      .map((patch) => {
        const { x, y, w, h } = patch.bounds;
        return { patch, distance: Math.hypot(x + w / 2 - middleX, y + h / 2 - middleY) };
      })
      .sort((a, b) => a.distance - b.distance)
      .map(({ patch }) => patch);
  };

  return {
    draw: (growth, view, fitZoom = view.zoom, ahead) => {
      const shown = inView(view);
      const missing = [
        ...toBuild(shown, view, fitZoom),
        ...toBuild(inView(view, READY_MARGIN), view, fitZoom),
        ...(ahead ? toBuild(inView(ahead, READY_MARGIN), view, fitZoom) : []),
      ];
      workers.want(missing);

      context.fillStyle = fieldPalette.ground;
      context.fillRect(0, 0, width, height);
      context.save();
      const origin = originOf(view);
      context.translate(origin.x, origin.y);
      context.scale(view.zoom, view.zoom);
      paint(shown, growth, fitZoom);
      context.restore();
      return missing.length === 0;
    },
    finish: (view, fitZoom = view.zoom) => buildNow(toBuild(inView(view), view, fitZoom)),
  };
}

export const sketch = (props: SketchProps) => {
  const { wrap, canvas, width, height } = props;
  const params: PanelParams = { seed: SEED, animate: ANIMATE };
  const layers = startingLayers();
  const pan: Pt = { x: 0, y: 0 };
  /** The view the user has set: the pad, slider and gestures move it; the drift wanders round it. */
  const view: View = { pan, zoom: 1 };
  const drift: DriftParams = { ...DRIFT_DEFAULTS };
  const paths = (seed: string): Record<DriftMove, DriftPath> => ({
    glide: createGlide(seed, GLIDE_AXIS),
    wander: createDrift(seed),
  });
  let driftPaths = paths(params.seed);
  /** Loops a run at the loop length drawn, and the phase that carried the view over the last change. */
  let driftLoops = loopsPerRun(drift.loopSeconds);
  let driftPhase = 0;
  /** The playhead last drawn, so an export catches the drift where it is. */
  let playheadNow = 0;
  /** Whether the finished picture is already on the canvas, with nothing left to draw. */
  let settled = false;
  /** A change of move under way: the offset it eases from, and the playhead it started at. */
  interface MoveBlend {
    from: (playhead: number) => DriftOffset;
    startedAt: number;
  }
  /** The move drawn, which `drift.move` may have just left, and any easing from the last. */
  let shownMove = drift.move;
  let blend: MoveBlend | null = null;
  /** How far through its easing a change of move is at `playhead`, 0 to 1 (and on, once done). */
  const blendShare = ({ startedAt }: MoveBlend, playhead: number) => {
    const turn = playhead - startedAt;
    return ((turn - Math.floor(turn)) * RUN_SECONDS) / MOVE_BLEND_SECONDS;
  };
  /** The drift's offset for a move, eased in from `easing`'s if one is under way. */
  const offsetOf =
    (move: DriftMove, easing: MoveBlend | null) =>
    (playhead: number): DriftOffset => {
      const to = driftPaths[move](playhead, driftLoops, driftPhase);
      return easing ? blendOffsets(easing.from(playhead), to, blendShare(easing, playhead)) : to;
    };
  const driftAt = (playhead: number) => offsetOf(shownMove, blend)(playhead);

  /** Has the loop draw again, or draws at once if it is paused. */
  const redraw = () => {
    settled = false;
    if (wrap.states.paused) props.render();
  };

  const workers = createFillWorkers(redraw);
  let scene = createScene(props, params.seed, workers, layers);
  scene.finish(view);

  const reach: Pt = { x: PAN_REACH * width, y: PAN_REACH * height };
  const driftLimits = { size: { x: width, y: height }, reach, zoomRange: ZOOM };
  /** The view drawn at a playhead: the user's own, or with the drift on, wandering round it. */
  const shownView = (playhead: number): View =>
    drift.drift
      ? driftedView(view, driftAt(playhead), drift, driftLimits)
      : view;
  /** With the drift on, the widest it can show a little way ahead on its path, built ahead. */
  const aheadView = (playhead: number): View | undefined =>
    drift.drift
      ? widestView(view, driftAt(playhead + AHEAD_SECONDS / RUN_SECONDS), drift, driftLimits)
      : undefined;
  /**
   * A new loop length carries on from where the drift is, with no jump, and still
   * closes the run; a new move eases over from the old one.
   */
  const onCamera = () => {
    if (drift.move !== shownMove) {
      blend = { from: offsetOf(shownMove, blend), startedAt: playheadNow };
      shownMove = drift.move;
    }
    const loops = loopsPerRun(drift.loopSeconds);
    if (loops !== driftLoops) {
      driftPhase = phaseAfterChange(playheadNow, driftLoops, driftPhase, loops);
      driftLoops = loops;
    }
    redraw();
  };
  /** Moves the view, as far as it goes. */
  const panTo = ({ x, y }: Pt) => {
    pan.x = clamp(x, -reach.x, reach.x);
    pan.y = clamp(y, -reach.y, reach.y);
    panel.refreshPan();
    redraw();
  };

  const viewTo = (next: View) => {
    view.zoom = next.zoom;
    panel.refreshZoom();
    panTo(next.pan);
  };

  /** Draws again: from bare ground if the picture grows in, otherwise finished. */
  const restart = () => {
    settled = false;
    if (!params.animate) {
      props.render();
      return;
    }
    // The run starts again from 0, so the drift does too.
    driftPhase = 0;
    blend = null;
    if (wrap.states.paused) props.togglePlay();
    wrap.states.timeResetted = true;
  };

  const panel = createPanel({
    params,
    onSeed: () => {
      panTo({ x: 0, y: 0 });
      scene = createScene(props, params.seed, workers, layers);
      driftPaths = paths(params.seed);
      restart();
    },
    onAnimate: restart,
    layers: {
      shown: layers,
      labels: Object.fromEntries(layerNames().map((name) => [name, LAYERS[name].label])),
      onChange: redraw,
    },
    zoom: { view, ...ZOOM, onZoom: redraw },
    pan: {
      value: pan,
      reach,
      onPan: redraw,
      onReset: () => viewTo({ pan: { x: 0, y: 0 }, zoom: 1 }),
    },
    camera: { params: drift, ...DRIFT_RANGES, onChange: onCamera },
  });

  const detachGestures = attachGestures(canvas, {
    getSize: () => [width, height],
    getView: () => view,
    zoomRange: ZOOM,
    onView: viewTo,
  });

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      panel();
      detachGestures();
      workers.dispose();
      wrap.dispose();
    });
    import.meta.hot.accept(() => wrap.hotReload());
  }

  // An export asked for from outside (/export, the archive) gets the finished
  // picture, however early it comes, framed where the drift is if it is on.
  // `exportFrame` saves the canvas as it stands.
  // With animate on, the shared runner (`src/index.ts`) also writes a second,
  // part-grown export about two seconds later.
  import.meta.hot?.on('mcp:export', () => {
    const shown = shownView(playheadNow);
    scene.finish(shown, view.zoom);
    scene.draw(1, shown, view.zoom);
    props.exportFrame();
  });

  wrap.render = ({ playhead }: SketchProps) => {
    playheadNow = playhead;
    if (blend && blendShare(blend, playhead) >= 1) blend = null;
    if (params.animate || drift.drift) {
      // The grow-in takes `GROWN_SECONDS` of the 120 s run, then holds.
      const growth = params.animate ? growthAt(playhead) : 1;
      // Lines and plants for the user's zoom: the drift's breathing scales them like
      // a camera, and rebuilds none.
      scene.draw(growth, shownView(playhead), view.zoom, aheadView(playhead));
    } else if (!settled) {
      settled = scene.draw(1, view);
    }
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  // The loop always runs, so the panel can start the grow-in; a finished picture skips its frames.
  animate: true,
  // 120 s: a whole number of drift loops at every loop length, so a video export
  // this long closes on itself (1 loop at 120 s, 3 at 40 s, 12 at 10 s).
  duration: RUN_SECONDS * 1000,
  framesFormat: ['mp4'],
  playFps: 60,
  exportFps: 60,
};

ssam(sketch as Sketch<'2d'>, settings);
