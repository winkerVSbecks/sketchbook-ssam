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
 * way (`pind-draw.ts`), and no hay on or beside it.
 * One or two crop plots near the middle of the first view are being harvested
 * (`tractor.ts`): a red tractor with a white canopy (`tractor-draw.ts`), towing
 * nothing, drives straight up and down the plot, row after row, and the
 * rows it has driven are stubble. Its plot is filled with straight rows
 * instead of Nalee's lines, and is harvested in the same place at every zoom.
 * It goes by the run's playhead over the 120 s run, part way through the field
 * at its start, so even the finished picture is redrawn each frame while a
 * tractor is in view.
 * Each of these, the shadows and the three field textures can be hidden from
 * the panel's layers folder, which starts from the table in `layers.ts`.
 * With the grow-in on, everything keeps one clock: every plot's solid comes up
 * and its lines draw from the start to the finish of the growth, whatever its
 * size or place, as do the roads and laneways; trees, bushes and hay mounds rise
 * all at once, with their shadows, in the last third. A tile that comes into
 * view part way is as grown as the rest.
 * `panel.ts` changes the seed, turns the grow-in on and off, shows and hides
 * layers, and zooms and moves the view; `gestures.ts` does so from the canvas.
 * The panel's camera folder sets the view drifting (`drift.ts`) round the view
 * the user has set, on a loop. Its `glide`, the default, is one steady aerial
 * shot: a drone flying forward, straight up the screen at a constant speed,
 * while the zoom follows one of three paths (push in 0.25 → 2 → 1 by default);
 * at the end of each loop it starts again from the bottom at its first zoom, a
 * plain cut. Across that range the lines are built for the nearest of a few
 * zooms (`GLIDE_STAGES`), the next one ahead of need (the start's, before the
 * cut) and kept spare until it is reached, and drawn as wide as the zoom shown
 * calls for. The wander comes back where it began at the end of each loop. `wander` is a seeded
 * noise loop round the user's own zoom; its lines and plants stay as that zoom
 * has them, so its breathing scales them like a camera and rebuilds none.
 * Changing the move eases from one to the other.
 * In the glide, when the last zoom move starts, ਪਿੰਡ ਦਾ ਨਕਸ਼ਾ (map of the village)
 * fades in whole over a second in white pixel letters fixed to the screen
 * (`title.ts`), held to the loop's end; the camera folder's `title` turns it off,
 * and its `title style` sets the phrase in a font (`font`, the default) or in the
 * pixel letters (`pixel`), same size and timing.
 * The camera folder's `widescreen` lays Black Stallion bars over the top and
 * bottom (`widescreen.ts`), leaving a centred 2.39:1 opening, in exports and
 * video too; a mask only, with or without drift, and nothing is rebuilt.
 * A video export (ssam's record hotkey) starts from the top of the drift's
 * loop, and with the drift off it records the glide anyway, turning it off
 * again after; a glide's take is one loop long, start to last frame, its title
 * fading in at the last zoom move, and every frame is fully built before it is
 * recorded (`take.ts`). The panel's export folder sets the take's frame rate
 * (30 or 60) and size (1080 or 2160 pixels a side), for video only.
 * Afterwards the live view starts its run again, at its own sharpness.
 * The panel's `format` shows it square (1080 × 1080, the default) or as an
 * Instagram Reel (1080 × 1920), live and in every export, without a reload
 * (`format.ts`). The land is the same in both, laid out on the square: the
 * reel is a taller window onto it, centred on the same point at the same
 * scale, so it shows more land above and below. The title keeps its size, in
 * the middle of the frame; the widescreen bars are the square's only.
 * `zoom.ts` says how the lines change with the zoom: they are redrawn for
 * the new size, not scaled.
 * The camera folder's `trailer` makes a 10 s loop (`trailer.ts`), the title
 * on whole and the mist holding its amount, at one of two paces. `slow`, the
 * default: the camera flies straight up at the zoom set, at the 60 s glide's
 * speed, over the ordinary land, and over the loop's last second the picture
 * dissolves into the lead-in to its first frame, both still flying, the mist
 * and tractors with them. `seamless`: it flies one period a loop over land
 * that repeats along the flight (on a 34.48° tilt, every 1844 units or a
 * whole number of times that, so a frame never shows the same land twice),
 * the mist comes round and the tractors start again each loop. Either way a
 * video take is that one loop.
 */
import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import { clamp } from '../../ui';
import type { Pt } from '../../ui';
import type { DomainToWorld } from '../nalee';
import {
  blendViews,
  createDrift,
  createGlide,
  DRIFT_DEFAULTS,
  DRIFT_RANGES,
  driftedView,
  glideStage,
  widestView,
  growthAt,
  loopsPerRun,
  MOVE_BLEND_SECONDS,
  phaseAfterChange,
  RUN_SECONDS,
} from './drift';
import type { DriftMove, DriftParams, DriftPath, ZoomPath } from './drift';
import { attachGestures } from './gestures';
import type { View } from './gestures';
import { createLand } from './land';
import type { LandTile } from './land';
import { createTiltedLattice } from './layout';
import type { Plot } from './layout';
import { layerNames, LAYERS, paintSteps, startingLayers } from './layers';
import type { LayerSwitches, PaintStep } from './layers';
import { createOverlays, drawShadowLayer, plantGrowth } from './overlays';
import type { Overlays } from './overlays';
import {
  coverageAt,
  createLoopedMist,
  createMist,
  createMistLayer,
  MIST_DEFAULTS,
  mistCellPixels,
  mistCells,
  splitMist,
} from './mist';
import type { DeviceRect, MistParams } from './mist';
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
  patchesToPrepare,
  plotPatches,
  roadPatches,
  straighten,
  yardPatch,
} from './patches';
import type { Bounds, FillJob, FillWorkers, Patch, PatchHarvest } from './patches';
import {
  fieldsPalette,
  mistTone,
  overlayPalette,
  stubble,
  tractorTones,
  yardPlot,
} from './palette';
import {
  DEFAULT_TITLE_STYLE,
  drawFontTitle,
  drawTitle,
  TITLE_STYLES,
  titleLayout,
  titleOpacityAt,
} from './title';
import type { TitleScratch, TitleStyle } from './title';
import {
  harvestOf,
  placeTractors,
  plotKey,
  RIG,
  rigPose,
  siteArea,
  tractorShare,
  tractorSites,
} from './tractor';
import type { Tractor } from './tractor';
import { drawRigs } from './tractor-draw';
import type { RigDrawing } from './tractor-draw';
import {
  EXPORT_DEFAULTS,
  EXPORT_FPS,
  EXPORT_SIZES,
  runPlayheadAt,
  takeCamera,
  takePixelRatio,
  takeSeconds,
} from './take';
import {
  DEFAULT_FORMAT,
  FORMATS,
  FRAME_SIZES,
  hasWidescreen,
  LAND,
  sizeLabel,
  viewOrigin,
  visibleBounds,
} from './format';
import type { Format } from './format';
import {
  bandCopies,
  bandRowsFor,
  createTrailerLand,
  DEFAULT_PACE,
  enterTrailer,
  GLIDE_PACE_SECONDS,
  leaveTrailer,
  loopShare,
  periodUnits,
  slowAhead,
  slowClock,
  slowPictures,
  slowView,
  TRAILER_PACES,
  TRAILER_SECONDS,
  TRAILER_TILT,
  trailerFlight,
  trailerTitleOpacity,
  trailerTurn,
} from './trailer';
import type { Flight, TrailerPace } from './trailer';
import { drawWidescreen } from './widescreen';
import { lineFit, plantSize, ZOOM } from './zoom';

/** The seed the panel starts from. */
const SEED = 'punjab';
/** Where the panel's switch starts: true grows the picture in, false shows it finished at once. */
const ANIMATE = false;
/** Angle of the whole patchwork, in degrees. */
const TILT = 35;
/**
 * The glide builds ahead for where it will be this many seconds on: the land it
 * heads for, and the lines for the next of `GLIDE_STAGES` before it gets there.
 */
const GLIDE_AHEAD_SECONDS = 4;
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
  /** The plots of its farmsteads: no tractor works one. */
  farmsteads: Plot[];
}

/** What is drawn within some bounds. */
interface Content {
  tiles: SceneTile[];
  plots: Patch[];
  roads: Patch[];
}

/** How a scene draws a view, beyond the view itself. */
interface DrawOptions {
  /** Zoom whose line widths and plant size are drawn, scaled to the view's zoom; the view's own if left out. */
  fitZoom?: number;
  /** Zoom whose lines are built for the view; `fitZoom` if left out. */
  buildZoom?: number;
  /** A wider view (the wander's widest) whose lines are built after the view's, at `buildZoom`. */
  ahead?: View;
  /** A view soon to be shown, and the zoom its lines will be built for then: built last and kept spare. */
  prepare?: { view: View; zoom: number };
  /** Where the run is, 0 to 1 (ssam's playhead): it sets how far the tractors have got. */
  time?: number;
  /**
   * Redraw only round the plots a tractor is on, clipped to them, over the
   * picture already there: what moves when nothing else does.
   */
  tractorsOnly?: boolean;
  /** Where the mist's clock is, 0 to 1, if it is on (`mist.ts`); left out, there is no mist. */
  mistTurn?: number;
  /** The mist holds the amount set and does not burn off (the slow trailer's). */
  mistHeld?: boolean;
  /**
   * Draw on this context, the canvas's size, instead of the canvas's own: the
   * slow trailer's incoming picture, so the canvas strokes each line once a frame.
   */
  target?: CanvasRenderingContext2D;
  /**
   * The trailer's camera (`trailer.ts`), in a trailer scene only: the frame is
   * drawn at its origin, a copy of the band for each period that shows.
   */
  flight?: Flight;
}

interface Scene {
  /**
   * Draws what the view holds, at a growth of 0 to 1. Returns whether all of it,
   * and the land around it, has the lines it should.
   */
  draw(growth: number, view: View, options?: DrawOptions): boolean;
  /** Builds all that shows, at `buildZoom` (the view's own if left out), before returning. */
  finish(view: View, buildZoom?: number, flight?: Flight): void;
  /** Whether the last draw had a tractor in it, which moves with the playhead. */
  moving(): boolean;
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
  /** The frame shown, in canvas units: read each time, as the format can change it. */
  frame: Pt,
  /** The panel's mist settings, read each time it draws. */
  mistParams: MistParams,
  /**
   * Trailer mode's land (`trailer.ts`): it repeats every `bandRows` rows of
   * tiles down the screen, on its own tilt, and its mist loops with it. Left
   * out, the usual land.
   */
  trailer?: { bandRows: number },
): Scene {
  /** Where the scene draws: the canvas's context, unless a draw names another. */
  let context = props.context;
  // The plan is laid on the square in every format, so a seed is the same land.
  const { x: width, y: height } = LAND;
  const fieldPalette = fieldsPalette();

  const tilt = trailer ? TRAILER_TILT : (TILT * Math.PI) / 180;
  const { cols, rows, toWorld } = createTiltedLattice({ width, height, cell: PLAN_CELL, tilt });
  const toLattice = (x: number, y: number): Point => {
    const [originX, originY] = toWorld(0, 0);
    const [u, v] = [(x - originX) / PLAN_CELL, (y - originY) / PLAN_CELL];
    return [u * Math.cos(tilt) + v * Math.sin(tilt), v * Math.cos(tilt) - u * Math.sin(tilt)];
  };
  const periodic =
    trailer &&
    createTrailerLand({
      seed,
      cols,
      bandRows: trailer.bandRows,
      cell: PLAN_CELL,
      plantingDensity: PLANTING_DENSITY,
    });
  const land = periodic || createLand({ seed, cols, rows, plantingDensity: PLANTING_DENSITY });

  /** The tractors by their plots, once placed: their plots are filled with straight rows. */
  let tractorOn = new Map<string, Tractor>();
  const sceneTiles = new WeakMap<LandTile, SceneTile>();
  const sceneTile = (tile: LandTile): SceneTile => {
    const made = sceneTiles.get(tile);
    if (made) return made;
    const tileToWorld: DomainToWorld = (x, y) => toWorld(tile.x + x, tile.y + y);
    const plots = plotPatches(tile, toWorld, fieldPalette);
    // A tile dropped and made again has its tractor's plot straightened again.
    plots.filter((patch) => tractorOn.has(plotKey(patch))).forEach(straighten);
    const farmsteads = chooseFarmsteads(tile.seed, tile.layout, fieldPalette);
    const scene: SceneTile = {
      farmsteads: farmsteads.map(({ plot }) => plot),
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

  // The tractors: one or two crop plots near the middle of the first view (`tractor.ts`).
  const sources = land
    .tilesIn(siteArea(toLattice(width / 2, height / 2), PLAN_CELL))
    .map((tile) => {
      const { plots, farmsteads } = sceneTile(tile);
      return { tile, plots, farmsteads };
    });
  const tractors = placeTractors(seed, tractorSites(sources, toWorld, [width / 2, height / 2]));
  tractorOn = new Map(tractors.map((tractor) => [tractor.key, tractor]));
  // Their plots were made before they were placed; none has lines yet.
  sources.forEach(({ plots }) =>
    plots.filter((patch) => tractorOn.has(plotKey(patch))).forEach(straighten),
  );
  /** How far along its route a tractor is at `time`. */
  const along = (tractor: Tractor, time: number) =>
    tractorShare(tractor, time) * tractor.route.length;
  const harvestFor = (patch: Patch, time: number): PatchHarvest | undefined => {
    const tractor = tractorOn.get(plotKey(patch));
    if (!tractor) return undefined;
    return {
      of: (fill) => harvestOf(tractor.route, along(tractor, time), fill.lines),
      colors: stubble,
    };
  };
  /** The rigs on the plots in view, posed at `time`, risen as far as the plants. */
  const rigsIn = (plots: Patch[], growth: number, time: number, size: number): RigDrawing[] => {
    const { delay, span } = plantGrowth('together', 0, rows);
    const grown = Math.min(1, Math.max(0, (growth - delay) / span));
    return plots.flatMap((patch) => {
      const tractor = tractorOn.get(plotKey(patch));
      if (!tractor || !patch.fill || tractor.route.legs.length === 0) return [];
      const pose = rigPose(tractor.route, along(tractor, time), size);
      return [{ pose, at: tractor, grown }];
    });
  };
  const rigLayer = drawRigs({
    toWorld,
    cell: PLAN_CELL,
    tones: tractorTones,
    shadow: overlayPalette.shadow,
  });
  let drewTractors = false;
  const mist = periodic ? createLoopedMist(seed, periodic.periodUnits) : createMist(seed);
  // One for each pass: rewriting a canvas already drawn from this frame would
  // stall the frame until the drawing so far is done.
  const mistLayer = createMistLayer(mistTone.color, mistTone.alpha);
  const mistThinLayer = createMistLayer(mistTone.color, mistTone.alpha);
  /**
   * The mist over a view drawn at `origin`, its squares sized for `zoom`: lays
   * what goes under the tall things and hands back the thin veil over them,
   * which leaves `clear` (the tractors) alone.
   */
  const drawMist = (
    view: View,
    origin: Pt,
    zoom: number,
    turn: number,
    clear: DeviceRect[],
    held = false,
  ) => {
    const { pixelRatio, canvas } = props;
    // The trailer's mist does not burn off: it holds the amount set.
    const steady = periodic || held;
    const level = mist.levelFor(steady ? mistParams.amount : coverageAt(mistParams.amount, turn));
    const cell = mistCellPixels(zoom, pixelRatio);
    const cells = mistCells(mist, level, turn, {
      width: canvas.width,
      height: canvas.height,
      cell,
      origin: { x: origin.x * pixelRatio, y: origin.y * pixelRatio },
      scale: view.zoom * pixelRatio,
    });
    const { low, high } = splitMist(cells, cell, clear);
    mistLayer(context, low, cell);
    return () => mistThinLayer(context, high, cell);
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

  /**
   * What one paint covers: the content of the view, or in trailer mode one
   * copy of the band, with `enter` setting the context's transform for it.
   */
  interface PaintCopy {
    content: Content;
    enter?: () => void;
  }

  const paint = (
    copies: PaintCopy[],
    growth: number,
    zoom: number,
    time: number,
    /** Lays the mist, if there is any, clear of `clear`; hands back its thin veil. */
    mistOver?: (clear: DeviceRect[]) => () => void,
  ) => {
    const fit = lineFit(zoom);
    const plants = plantSize(zoom);
    const steps = paintSteps(layers, { mist: mistOver !== undefined });
    const drawsTractors = steps.some(({ draw }) => draw === 'tractors');
    const painted = copies.map((copy) => ({
      ...copy,
      rigs: drawsTractors ? rigsIn(copy.content.plots, growth, time, plants) : [],
    }));
    drewTractors = painted.some(({ rigs }) => rigs.length > 0);
    let mistThin: (() => void) | undefined;
    /** Each copy in turn, entered: so every layer is whole before the next starts. */
    const each = (draw: (content: Content, rigs: RigDrawing[]) => void) =>
      painted.forEach(({ content, enter, rigs }) => {
        enter?.();
        draw(content, rigs);
      });
    // Every plant's shadow comes before the plants, as one layer, so none falls on a plant.
    const paintStep = (step: PaintStep) => {
      switch (step.draw) {
        case 'overlay':
          each(({ tiles }) =>
            tiles.forEach(({ overlays }) => overlays[step.layer](context, growth, plants)),
          );
          return;
        case 'roadLines':
          each(({ roads }) =>
            roads.forEach((patch) => drawPatch(context, patch, toWorld, growth, fit)),
          );
          return;
        case 'plots':
          each(({ plots }) =>
            plots.forEach((patch) => {
              const harvest = step.harvest ? harvestFor(patch, time) : undefined;
              drawPatch(context, patch, toWorld, growth, fit, step.textures, harvest);
            }),
          );
          return;
        case 'shadows':
          drawShadowLayer(context, overlayPalette.blockShadowAlpha, (scratch) =>
            each(({ tiles }, rigs) => {
              tiles.forEach(({ overlays }) =>
                overlays.shadows(scratch, context, growth, plants, step.layers),
              );
              if (step.tractors) rigLayer.cast(scratch, context, rigs, plants);
            }),
          );
          return;
        case 'tractors':
          each((_, rigs) => rigLayer.body(context, rigs, plants));
          return;
        case 'mist': {
          // The tractors' room, from every copy at its own place on the frame.
          const clear = painted.flatMap(({ enter, rigs }) => {
            enter?.();
            return rigLayer.reach(context, rigs, plants);
          });
          mistThin = mistOver?.(clear);
          return;
        }
        case 'mistThin':
          mistThin?.();
      }
    };
    steps.forEach(paintStep);
  };

  // Whole device pixels, so nothing shimmers as it moves. Read each time: a
  // video take may draw at another pixel ratio than the live view.
  const snap = (v: number) => Math.round(v * props.pixelRatio) / props.pixelRatio;
  /** Where the land's origin falls on the frame: the zoom holds the middle still. */
  const originOf = (view: View): Pt => {
    const { x, y } = viewOrigin(view, frame);
    return { x: snap(x), y: snap(y) };
  };
  const inView = (view: View, margin = 0, origin = originOf(view)) =>
    load(visibleBounds(view, frame, margin, origin));
  /**
   * Trailer mode: the band's copies that show in the frame `flight` draws, in
   * order down the land, each at its own origin (a whole number of periods
   * lower) with the band's land that shows through it.
   */
  const flightCopies = (view: View, { origin, step }: Flight, margin = 0) => {
    if (!periodic) return [];
    const { x, y, w, h } = visibleBounds(view, frame, margin, origin);
    const rowsOf = [toLattice(x, y), toLattice(x + w, y), toLattice(x, y + h)];
    const ys = [...rowsOf, toLattice(x + w, y + h)].map(([, row]) => row);
    const band = periodic.period.y;
    return bandCopies(Math.min(...ys), Math.max(...ys), band, PLANT_REACH + LINE_REACH + 1)
      .map((k) => {
        const at: Pt = { x: origin.x, y: origin.y + k * step };
        return { origin: at, content: inView(view, margin, at) };
      })
      .filter(({ content }) => content.tiles.length > 0);
  };
  /** Each patch once: the band's copies share them. */
  const once = <T>(items: T[]) => [...new Set(items)];
  /** Nearest the middle of the view first. */
  const byDistance = <T>(items: T[], patchOf: (item: T) => Patch, { pan }: View) => {
    const [middleX, middleY] = [width / 2 + pan.x, height / 2 + pan.y];
    return items
      .map((item) => {
        const { x, y, w, h } = patchOf(item).bounds;
        return { item, distance: Math.hypot(x + w / 2 - middleX, y + h / 2 - middleY) };
      })
      .sort((a, b) => a.distance - b.distance)
      .map(({ item }) => item);
  };
  const shownPatches = ({ plots, roads }: Content) => (layers.roads ? [...plots, ...roads] : plots);
  /** What needs new lines for this zoom, from the middle of the view out. Hidden roads wait. */
  const toBuild = (content: Content, view: View, zoom: number) =>
    byDistance(patchesToBuild(shownPatches(content), lineFit(zoom).spacing), (p) => p, view);
  /** What has no lines kept for a zoom it will soon be drawn at, from the middle out. */
  const toPrepare = (content: Content, view: View, zoom: number): FillJob[] =>
    byDistance(
      patchesToPrepare(shownPatches(content), lineFit(zoom).spacing),
      ({ patch }) => patch,
      view,
    );

  return {
    draw: (
      growth,
      view,
      {
        fitZoom = view.zoom,
        buildZoom = fitZoom,
        ahead,
        prepare,
        time = 0,
        tractorsOnly,
        mistTurn,
        mistHeld,
        flight,
        target,
      } = {},
    ) => {
      context = target ?? props.context;
      const origin = flight?.origin ?? originOf(view);
      const all = inView(view, 0, origin);
      // Round each plot a tractor is on, wide enough for the tractor overhanging
      // its edge, its height and its shadow, in whole device pixels so the
      // clipped redraw meets the picture round it without a seam.
      const margin = 3 * RIG.body * PLAN_CELL * plantSize(fitZoom);
      const clips = tractorsOnly
        ? all.plots
            .filter((patch) => tractorOn.has(plotKey(patch)))
            .map(({ bounds: { x, y, w, h } }) => {
              const { pixelRatio } = props;
              const device = (v: number, o: number) => (v * view.zoom + o) * pixelRatio;
              const x0 = Math.floor(device(x - margin, origin.x));
              const y0 = Math.floor(device(y - margin, origin.y));
              const x1 = Math.ceil(device(x + w + margin, origin.x));
              const y1 = Math.ceil(device(y + h + margin, origin.y));
              return {
                x: x0 / pixelRatio,
                y: y0 / pixelRatio,
                w: (x1 - x0) / pixelRatio,
                h: (y1 - y0) / pixelRatio,
              };
            })
        : [];
      const near = (patch: Patch) =>
        clips.some((clip) => {
          const { x, y, w, h } = patch.bounds;
          const [cx, cy] = [(clip.x - origin.x) / view.zoom, (clip.y - origin.y) / view.zoom];
          const [cw, ch] = [clip.w / view.zoom, clip.h / view.zoom];
          return x < cx + cw && x + w > cx && y < cy + ch && y + h > cy;
        });
      const shown = clips.length
        ? { ...all, plots: all.plots.filter(near), roads: all.roads.filter(near) }
        : all;
      const copies = flight ? flightCopies(view, flight) : [{ origin, content: shown }];
      const missing = flight
        ? once(
            [...copies, ...flightCopies(view, flight, READY_MARGIN)].flatMap(({ content }) =>
              toBuild(content, view, buildZoom),
            ),
          )
        : [
            ...toBuild(shown, view, buildZoom),
            ...toBuild(inView(view, READY_MARGIN), view, buildZoom),
            ...(ahead ? toBuild(inView(ahead, READY_MARGIN), view, buildZoom) : []),
          ];
      const prepared = prepare
        ? toPrepare(inView(prepare.view, READY_MARGIN), prepare.view, prepare.zoom)
        : [];
      workers.want(missing, prepared);

      context.save();
      if (clips.length) {
        context.beginPath();
        clips.forEach(({ x, y, w, h }) => context.rect(x, y, w, h));
        context.clip();
      }
      context.fillStyle = fieldPalette.ground;
      context.fillRect(0, 0, frame.x, frame.y);
      // In trailer mode each copy of the band sets its own transform from the
      // frame's, at an origin a whole number of device pixels lower than the
      // last: so the same copy one period on lands on the same pixels.
      const frameTransform = context.getTransform();
      const enter = (at: Pt) => () => {
        context.setTransform(frameTransform);
        context.translate(at.x, at.y);
        context.scale(view.zoom, view.zoom);
      };
      if (!flight) {
        context.translate(origin.x, origin.y);
        context.scale(view.zoom, view.zoom);
      }
      // The squares follow the zoom the lines are built for, so they change size
      // when the lines do, not at every step of a glide's zoom.
      const mistOver =
        mistParams.mist && mistTurn !== undefined && !clips.length
          ? (clear: DeviceRect[]) => drawMist(view, origin, buildZoom, mistTurn, clear, mistHeld)
          : undefined;
      paint(
        flight
          ? copies.map(({ origin: at, content }) => ({ content, enter: enter(at) }))
          : [{ content: shown }],
        growth,
        fitZoom,
        time,
        mistOver,
      );
      context.restore();
      return missing.length === 0;
    },
    finish: (view, buildZoom = view.zoom, flight) =>
      buildNow(
        flight
          ? once(flightCopies(view, flight).flatMap(({ content }) => toBuild(content, view, buildZoom)))
          : toBuild(inView(view), view, buildZoom),
      ),
    moving: () => drewTractors,
  };
}

export const sketch = (props: SketchProps) => {
  const { wrap, canvas } = props;
  // The land's size: the pan, its reach and the drift are measured on it in every format.
  const { x: width, y: height } = LAND;
  const params: PanelParams = { seed: SEED, animate: ANIMATE };
  /** The panel's format, and the frame it gives in canvas units (`format.ts`). */
  const shape: { format: Format } = { format: DEFAULT_FORMAT };
  const frame: Pt = { ...FRAME_SIZES[shape.format] };
  const layers = startingLayers();
  const pan: Pt = { x: 0, y: 0 };
  /** The view the user has set: the pad, slider and gestures move it; the drift wanders round it. */
  const view: View = { pan, zoom: 1 };
  /**
   * The camera folder's settings: the drift's, whether the glide shows its title,
   * and whether widescreen bars mask the frame.
   */
  const drift: DriftParams & { title: boolean; titleStyle: TitleStyle; widescreen: boolean } = {
    ...DRIFT_DEFAULTS,
    title: true,
    titleStyle: DEFAULT_TITLE_STYLE,
    widescreen: false,
  };
  /** A video take's frame rate and size, from the panel's export folder (`take.ts`). */
  const exportOptions = { ...EXPORT_DEFAULTS };
  /** The panel's mist: on at the start, at amount 0.15. */
  const mistParams: MistParams = { ...MIST_DEFAULTS };
  /** The camera folder's `trailer`, off at the start, and its `pace` (`trailer.ts`). */
  const trailer: { trailer: boolean; pace: TrailerPace } = { trailer: false, pace: DEFAULT_PACE };
  /** The camera and mist settings from before trailer mode, put back when it goes off. */
  let beforeTrailer: ReturnType<typeof enterTrailer<typeof drift, MistParams>> | null = null;
  /** The glide on each zoom path: the same for every seed. */
  const glides = Object.fromEntries(
    Object.values(DRIFT_RANGES.zoomPath).map((path) => [path, createGlide(path)]),
  ) as Record<ZoomPath, DriftPath>;
  let wander = createDrift(params.seed);
  /** A move, and for the glide which zoom path. */
  interface Shot {
    move: DriftMove;
    zoomPath: ZoomPath;
  }
  const shotOf = ({ move, zoomPath }: DriftParams): Shot => ({ move, zoomPath });
  const sameShot = (a: Shot, b: Shot) =>
    a.move === b.move && (a.move !== 'glide' || a.zoomPath === b.zoomPath);
  /** Loops a run at the loop length drawn, and the phase that carried the view over the last change. */
  let driftLoops = loopsPerRun(drift.loopSeconds);
  let driftPhase = 0;
  /** The playhead last drawn, so an export catches the drift where it is. */
  let playheadNow = 0;
  /** Whether the finished picture is already on the canvas, with nothing left to draw. */
  let settled = false;
  /**
   * Whether the finished picture is on the canvas, all but the tractors, which
   * move: then only round them is drawn again.
   */
  let whole = false;
  /** A change of move under way: the view it eases from, and the playhead it started at. */
  interface MoveBlend {
    from: (playhead: number) => View;
    startedAt: number;
  }
  /** The shot drawn, which the panel may have just left, and any easing from the last. */
  let shownShot = shotOf(drift);
  let blend: MoveBlend | null = null;
  /** How far through its easing a change of move is at `playhead`, 0 to 1 (and on, once done). */
  const blendShare = ({ startedAt }: MoveBlend, playhead: number) => {
    const turn = playhead - startedAt;
    return ((turn - Math.floor(turn)) * RUN_SECONDS) / MOVE_BLEND_SECONDS;
  };
  const offsetAt = ({ move, zoomPath }: Shot, playhead: number) =>
    (move === 'glide' ? glides[zoomPath] : wander)(playhead, driftLoops, driftPhase);

  /** The off-page canvas the `font` style is set on, made the first time it is needed. */
  let titleScratch: TitleScratch | null = null;
  const scratchOf = (): TitleScratch => {
    if (titleScratch) return titleScratch;
    const scratchCanvas = document.createElement('canvas');
    const scratchContext = scratchCanvas.getContext('2d');
    if (!scratchContext) throw new Error('no 2d context for the title');
    return (titleScratch = { canvas: scratchCanvas, context: scratchContext });
  };
  /**
   * Where the mist's burn-off is at `playhead`, 0 to 1: on the glide's loop
   * while it glides, as the title is, so each loop (and a one-loop take) burns
   * it off whole and the cut back to thick comes with the glide's own cut;
   * otherwise on the run.
   */
  const mistTurnAt = (playhead: number) => {
    if (!drift.drift || shownShot.move !== 'glide') return playhead;
    const turn = driftLoops * playhead + driftPhase;
    return turn - Math.floor(turn);
  };

  /** The title over the frame at `playhead`, as faded in as it is; nothing outside the glide. */
  const drawTitleAt = (playhead: number) =>
    drawTitleWith(
      titleOpacityAt(
        { ...drift, ...shownShot },
        driftLoops * playhead + driftPhase,
        RUN_SECONDS / driftLoops,
      ),
    );
  /** The title over the frame, in the panel's style, at `opacity`. */
  const drawTitleWith = (opacity: number) => {
    // Laid out at the pixel ratio drawn, which a take may change.
    const title = titleLayout(frame.x, frame.y, props.pixelRatio);
    if (drift.titleStyle === 'font') {
      if (opacity > 0) drawFontTitle(props.context, scratchOf(), title, props.pixelRatio, opacity);
    } else drawTitle(props.context, title, opacity);
  };

  /**
   * The widescreen bars, if on, over the frame just drawn: after the land, before
   * the title, which sits inside the opening. A mask only: the view is not changed.
   * The square's only: in the reel they do nothing.
   */
  const drawBars = () =>
    drawWidescreen(
      props.context,
      frame.x,
      frame.y,
      props.pixelRatio,
      drift.widescreen && hasWidescreen(shape.format),
    );

  /** Has the loop draw again, or draws at once if it is paused. */
  const redraw = () => {
    settled = false;
    whole = false;
    if (wrap.states.paused) props.render();
  };

  const workers = createFillWorkers(redraw);
  let scene = createScene(props, params.seed, workers, layers, frame, mistParams);
  scene.finish(view);
  /** Trailer mode's scenes, one for each number of rows a period, made when first needed. */
  const trailerScenes = new Map<number, Scene>();
  const trailerScene = (bandRows: number) => {
    const made = trailerScenes.get(bandRows);
    if (made) return made;
    const next = createScene(props, params.seed, workers, layers, frame, mistParams, { bandRows });
    trailerScenes.set(bandRows, next);
    return next;
  };
  /**
   * Trailer mode's frame at `playhead`: the flight one period a loop
   * (`trailer.ts`) over land with as many rows a period as keep the frame from
   * showing any twice; finished, with the mist holding still in amount and
   * coming round each loop, the tractors starting their run again each loop,
   * and the title on at full strength. With `finished`, every line it shows is
   * built first.
   */
  const drawTrailer = (playhead: number, finished: boolean) => {
    if (trailer.pace === 'slow') {
      drawSlow(playhead, finished);
      return;
    }
    const bandRows = bandRowsFor(frame.y, view.zoom, PLAN_CELL);
    const trailerView = trailerScene(bandRows);
    const turn = trailerTurn(playhead, RUN_SECONDS);
    const period = periodUnits(bandRows, PLAN_CELL);
    const flight = trailerFlight(view, frame, turn, period, props.pixelRatio);
    const shown: View = { pan: view.pan, zoom: flight.zoom };
    if (finished) trailerView.finish(shown, flight.zoom, flight);
    const share = loopShare(turn);
    trailerView.draw(1, shown, {
      flight,
      time: (share * TRAILER_SECONDS) / RUN_SECONDS,
      mistTurn: share,
    });
    drawBars();
    drawTitleWith(trailerTitleOpacity(drift.title));
  };
  /**
   * The off-page canvas a slow trailer's dissolve draws its incoming picture
   * on, made the first time it is needed and kept the canvas's size. Its
   * context draws as the canvas's does (only `canvas` differs, and the scene
   * reads no more of that than its size).
   */
  let dissolveScratch: OffscreenCanvas | null = null;
  const scratchFor = () => {
    const scratch = (dissolveScratch ??= new OffscreenCanvas(canvas.width, canvas.height));
    if (scratch.width !== canvas.width) scratch.width = canvas.width;
    if (scratch.height !== canvas.height) scratch.height = canvas.height;
    const held = scratch.getContext('2d') as unknown as CanvasRenderingContext2D | null;
    return held && { scratch, held };
  };
  /**
   * One picture of the slow trailer: the flight `at` seconds along it over the
   * ordinary land, at the user's zoom, the mist held at its amount with its
   * wind at the 60 s glide's pace, the tractors on the picture's own clock.
   */
  const drawSlowPicture = (at: number, finished: boolean, target?: CanvasRenderingContext2D) => {
    const shown = slowView(view, at);
    const clock = slowClock(at);
    if (finished) scene.finish(shown);
    scene.draw(1, shown, {
      ahead: slowView(view, slowAhead(at, GLIDE_AHEAD_SECONDS)),
      time: clock / RUN_SECONDS,
      mistTurn: clock / GLIDE_PACE_SECONDS,
      mistHeld: true,
      target,
    });
  };
  /**
   * The slow trailer's frame at `playhead` (`slowPictures`): the flight at the
   * 60 s glide's pace and, over its last second, the lead-in to its first frame
   * dissolving in over it. The incoming picture is drawn on a scratch canvas,
   * taken off it as a bitmap and laid over the outgoing at its weight: on a
   * GPU such a frame costs about a fifth more than one picture (Chrome, Apple
   * M5 Pro, square and reel at zoom 1 and 0.25). Headless Chrome's software
   * GPU takes ten times one picture over it: archive renders only, not takes.
   * The bars and the title go on once, on top, so they neither dissolve nor
   * double.
   */
  const drawSlow = (playhead: number, finished: boolean) => {
    const [outgoing, incoming] = slowPictures(trailerTurn(playhead, RUN_SECONDS));
    const { context } = props;
    const off = incoming && scratchFor();
    if (off) {
      off.held.setTransform(context.getTransform());
      drawSlowPicture(incoming.at, finished, off.held);
    }
    drawSlowPicture(outgoing.at, finished);
    if (incoming && off) {
      const picture = off.scratch.transferToImageBitmap();
      context.save();
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.globalAlpha = incoming.weight;
      context.drawImage(picture, 0, 0);
      context.restore();
      picture.close();
    }
    drawBars();
    drawTitleWith(trailerTitleOpacity(drift.title));
  };
  /**
   * Trailer mode on sets the title on, keeping every camera and mist setting
   * as it was; off puts them all back, and the camera with them.
   */
  const onTrailer = () => {
    if (trailer.trailer) beforeTrailer = enterTrailer(drift, mistParams);
    else if (beforeTrailer) {
      leaveTrailer(drift, mistParams, beforeTrailer);
      beforeTrailer = null;
      shownShot = shotOf(drift);
      blend = null;
      driftLoops = loopsPerRun(drift.loopSeconds);
    }
    panel.refreshAll();
    redraw();
  };

  const reach: Pt = { x: PAN_REACH * width, y: PAN_REACH * height };
  const driftLimits = { size: { x: width, y: height }, reach, zoomRange: ZOOM };
  /** The view a move shows round the user's, eased in from `easing`'s if one is under way. */
  const viewOf =
    (shot: Shot, easing: MoveBlend | null) =>
    (playhead: number): View => {
      const to = driftedView(view, offsetAt(shot, playhead), drift, driftLimits);
      return easing ? blendViews(easing.from(playhead), to, blendShare(easing, playhead)) : to;
    };
  /** The view drawn at a playhead: the user's own, or with the drift on, moving round it. */
  const shownView = (playhead: number): View =>
    drift.drift ? viewOf(shownShot, blend)(playhead) : view;
  /**
   * Whether the lines follow the zoom shown, built in stages: in the glide, and
   * while easing to or from it, as its zoom is its own. Otherwise they keep to
   * the user's zoom and the drift scales them like a camera.
   */
  const staged = () => shownShot.move === 'glide' || blend !== null;
  /** How the drift's frame at `playhead`, showing `shown`, is drawn and what is built ahead. */
  const driftDraw = (playhead: number, shown: View): DrawOptions => {
    if (!staged()) {
      return {
        fitZoom: view.zoom,
        ahead: widestView(view, offsetAt(shownShot, playhead), drift, driftLimits),
      };
    }
    const buildZoom = glideStage(shown.zoom);
    const soon = shownView(playhead + GLIDE_AHEAD_SECONDS / RUN_SECONDS);
    const soonZoom = glideStage(soon.zoom);
    return soonZoom === buildZoom
      ? { fitZoom: shown.zoom, buildZoom, ahead: soon }
      : { fitZoom: shown.zoom, buildZoom, prepare: { view: soon, zoom: soonZoom } };
  };
  /**
   * A new loop length carries on from where the drift is, with no jump, and still
   * closes the run; a new move or zoom path eases over from the old one.
   */
  const onCamera = () => {
    if (!sameShot(shotOf(drift), shownShot)) {
      blend = { from: viewOf(shownShot, blend), startedAt: playheadNow };
      shownShot = shotOf(drift);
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

  /**
   * Resizes the canvas to the format's frame and draws it again: ssam's
   * `update` sizes the canvas (clearing it) and renders at once, so the
   * picture is marked unfinished first, and a resize event has ssam fit the
   * new shape into the page. Nothing is rebuilt but what the taller frame shows.
   */
  const onFormat = () => {
    Object.assign(frame, FRAME_SIZES[shape.format]);
    settled = false;
    whole = false;
    props.update({ dimensions: [frame.x, frame.y] });
    window.dispatchEvent(new Event('resize'));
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
    whole = false;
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
      scene = createScene(props, params.seed, workers, layers, frame, mistParams);
      trailerScenes.clear();
      wander = createDrift(params.seed);
      restart();
    },
    onAnimate: restart,
    layers: {
      shown: layers,
      labels: Object.fromEntries(layerNames().map((name) => [name, LAYERS[name].label])),
      onChange: redraw,
    },
    mist: { params: mistParams, onChange: redraw },
    zoom: { view, ...ZOOM, onZoom: redraw },
    pan: {
      value: pan,
      reach,
      onPan: redraw,
      onReset: () => viewTo({ pan: { x: 0, y: 0 }, zoom: 1 }),
    },
    camera: {
      params: drift,
      ...DRIFT_RANGES,
      glides: ['glide'],
      titleStyles: TITLE_STYLES,
      onChange: onCamera,
    },
    export: { params: exportOptions, fps: EXPORT_FPS, size: EXPORT_SIZES },
    format: {
      params: shape,
      options: FORMATS,
      widescreen: FORMATS.filter(hasWidescreen),
      sizeLabel: (format, size) => sizeLabel(format as Format, size),
      onChange: onFormat,
    },
    trailer: { params: trailer, paces: TRAILER_PACES, onChange: onTrailer, onPace: redraw },
  });

  const detachGestures = attachGestures(canvas, {
    getSize: () => [frame.x, frame.y],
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
    if (trailer.trailer) {
      drawTrailer(playheadNow, true);
      props.exportFrame();
      return;
    }
    const shown = shownView(playheadNow);
    const options = drift.drift ? driftDraw(playheadNow, shown) : {};
    scene.finish(shown, options.buildZoom ?? options.fitZoom ?? view.zoom);
    scene.draw(1, shown, { ...options, time: playheadNow, mistTurn: mistTurnAt(playheadNow) });
    drawBars();
    drawTitleAt(playheadNow);
    props.exportFrame();
  });

  // Headless proofs only, on the dev server: the trailer's frame at `seconds` on
  // the run's clock, not wrapped (10 is one loop on, not 0 again), fully built,
  // with the loop paused so nothing draws over it before it is read; it hands
  // back how long the draw took, in milliseconds. `trailerSetup` sets what the
  // panel would: trailer on, its pace, the format, zoom, mist and tractors.
  if (import.meta.env.DEV) {
    const trailerFrameAt = (seconds: number) => {
      if (!wrap.states.paused) props.togglePlay();
      const started = performance.now();
      drawTrailer(seconds / RUN_SECONDS, true);
      return performance.now() - started;
    };
    interface TrailerSetup {
      pace?: TrailerPace;
      format?: Format;
      zoom?: number;
      mist?: number;
      tractors?: boolean;
    }
    const trailerSetup = ({ pace, format, zoom, mist, tractors }: TrailerSetup) => {
      if (!trailer.trailer) {
        trailer.trailer = true;
        onTrailer();
      }
      if (pace) trailer.pace = pace;
      if (format && format !== shape.format) {
        shape.format = format;
        onFormat();
      }
      if (zoom !== undefined) view.zoom = zoom;
      if (mist !== undefined) Object.assign(mistParams, { mist: mist > 0, amount: mist });
      if (tractors !== undefined) layers.tractors = tractors;
      panel.refreshAll();
    };
    Object.assign(window, { __punjabFields: { trailerFrameAt, trailerSetup } });
  }

  // A video export (ssam's record hotkey) starts the drift from the top of its
  // loop: ssam has just set its clock back to 0, so with the phase and any
  // easing between moves cleared, the take opens on the glide's first frame (or
  // the wander's). With the drift off, the take turns the glide on for itself,
  // at the panel's zoom path and loop length, and turns it off again after. A
  // glide take is one loop long: ssam's `duration` is the loop until the take
  // ends (`take.ts`), and the title fades in at the last zoom move as it does live.
  // The export folder's fps and size apply to the take only: ssam's `exportFps`,
  // and a pixel ratio that makes the canvas that many device pixels across.
  /**
   * What a take changed, to put back when it ends: ssam's duration, its export
   * frame rate and the pixel ratio before the take, and the camera if it was off.
   */
  interface TakeChanges {
    duration: boolean;
    exportFps: number;
    pixelRatio: number;
    camera: Pick<DriftParams, 'drift' | 'move'> | null;
  }
  let takeChanges: TakeChanges | null = null;
  wrap.preExport = () => {
    // A trailer take is one loop, `TRAILER_SECONDS` from its first frame, and
    // leaves the camera alone: trailer mode has its own.
    if (trailer.trailer) {
      takeChanges = {
        duration: true,
        exportFps: props.exportFps,
        pixelRatio: props.pixelRatio,
        camera: null,
      };
      props.update({ duration: TRAILER_SECONDS * 1000 });
      props.update({
        exportFps: exportOptions.fps,
        pixelRatio: takePixelRatio(exportOptions.size, frame.x),
      });
      return;
    }
    const camera = takeCamera(drift);
    takeChanges = {
      duration: false,
      exportFps: props.exportFps,
      pixelRatio: props.pixelRatio,
      camera: camera === drift ? null : { drift: drift.drift, move: drift.move },
    };
    Object.assign(drift, camera);
    // The panel shows the glide on while the take records it.
    if (takeChanges.camera) panel.refreshCamera();
    driftPhase = 0;
    blend = null;
    shownShot = shotOf(drift);
    const seconds = takeSeconds(drift);
    if (seconds !== RUN_SECONDS) {
      takeChanges.duration = true;
      props.update({ duration: seconds * 1000 });
    }
    // Last: a new pixel ratio resizes the canvas and draws it again at once.
    // The size is the frame's width, so the take is `exportPixels` in either format.
    props.update({
      exportFps: exportOptions.fps,
      pixelRatio: takePixelRatio(exportOptions.size, frame.x),
    });
  };
  // ssam starts its clock again from 0 when a take ends; the run goes back to
  // its length, the frame rate and pixel ratio to the live view's, and a glide
  // turned on for the take goes off, back to the user's view.
  wrap.postExport = () => {
    if (!takeChanges) return;
    const { exportFps, pixelRatio } = takeChanges;
    if (takeChanges.duration) props.update({ duration: RUN_SECONDS * 1000 });
    if (takeChanges.camera) {
      Object.assign(drift, takeChanges.camera);
      panel.refreshCamera();
      shownShot = shotOf(drift);
      blend = null;
    }
    takeChanges = null;
    // The canvas is cleared as it is resized back, so the whole picture is drawn again.
    settled = false;
    whole = false;
    props.update({ exportFps, pixelRatio });
    redraw();
  };

  wrap.render = ({ time, recording }: SketchProps) => {
    // The run's playhead, read off ssam's time so a one-loop take keeps the run's scale.
    const playhead = runPlayheadAt(time);
    playheadNow = playhead;
    // Trailer mode: every frame is drawn, and a take's fully built first.
    if (trailer.trailer) {
      drawTrailer(playhead, recording);
      return;
    }
    if (blend && blendShare(blend, playhead) >= 1) blend = null;
    // The mist moves and burns off, so with it on every frame is drawn.
    if (params.animate || drift.drift || mistParams.mist) {
      // The grow-in takes `GROWN_SECONDS` of the 120 s run, then holds.
      const growth = params.animate ? growthAt(playhead) : 1;
      const shown = shownView(playhead);
      const options = drift.drift ? driftDraw(playhead, shown) : {};
      // ssam records a frame once it is drawn, at its own pace, not the
      // workers': build what the frame shows here, at the zoom it calls for,
      // so no recorded frame has a plot missing or lines of another density.
      if (recording) scene.finish(shown, options.buildZoom ?? options.fitZoom ?? view.zoom);
      scene.draw(growth, shown, { ...options, time: playhead, mistTurn: mistTurnAt(playhead) });
      drawBars();
      drawTitleAt(playhead);
    } else if (!settled) {
      // Finished, it is drawn once, unless a tractor is in view: that moves with
      // the playhead, and only round it is drawn again.
      whole = scene.draw(1, view, { time: playhead, tractorsOnly: whole });
      settled = whole && !scene.moving();
      drawBars();
    }
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  // The loop always runs, so the panel can start the grow-in; a finished picture skips its frames.
  animate: true,
  // 120 s: a whole number of drift loops at every loop length, so the run closes
  // on itself (1 loop at 120 s, 3 at 40 s, 12 at 10 s). A glide's video export
  // (the drift off records the glide too) shortens it to one loop (`take.ts`).
  duration: RUN_SECONDS * 1000,
  framesFormat: ['mp4'],
  playFps: 60,
  exportFps: 60,
};

ssam(sketch as Sketch<'2d'>, settings);
