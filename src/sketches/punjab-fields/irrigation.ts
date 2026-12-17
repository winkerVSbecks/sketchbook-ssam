import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { clamp } from '../../ui/types';
import { createNaleeSystem, makeDomain } from '../nalee';
import type { DomainToWorld } from '../nalee';
import { walkerToPaths } from '../nalee/walker';
import { attachGestures } from './gestures';
import type { View } from './gestures';
import { createIrrigationPlan } from './irrigation-plan';
import type { Area, Parcel } from './irrigation-plan';
import { createPanel } from './panel';
import type { PanelParams } from './panel';
import { lineFit, ZOOM } from './zoom';

const config = {
  seed: import.meta.env.VITE_IRRIGATION_SEED ?? 'punjab',
  animate: false,
  panReach: 2,
  grownAt: 0.7,
  growthSpan: 0.38,
  fillBudgetMs: 5,
  pitchStepsPerOctave: 12,
};

interface Run {
  color: string;
  path: Path2D;
  length: number;
}

interface Furrows {
  resolution: number;
  pitch: number;
  runs: Run[];
  completed: Map<string, Path2D>;
}

function buildFurrows(plot: Parcel, resolution: number): Furrows {
  const pitch = plot.pitch * lineFit(resolution).spacing;
  const across = plot.w >= plot.h;
  const [length, breadth] = across ? [plot.w, plot.h] : [plot.h, plot.w];
  const longSteps = Math.max(1, Math.ceil(length / pitch));
  const rows = Math.max(1, Math.round(breadth / pitch));
  const along = length / longSteps;
  const toWorld: DomainToWorld = (i, j) => {
    const a = (i - 0.5) * along;
    const b = ((j / 2 + 0.5) * breadth) / rows;
    return plot.toWorld(plot.x + (across ? a : b), plot.y + (across ? b : a));
  };
  // Each alternate row is only a turnaround. The path can plough along a row or turn at its end.
  const grid = [longSteps + 1, (rows - 1) * 2];
  const domain = makeDomain(grid, toWorld).filter(
    ({ x, y }) => y % 2 === 0 || x === (y % 4 === 1 ? grid[0] : 0),
  );

  Random.setSeed(plot.seed);
  const system = createNaleeSystem(
    domain,
    {
      resolution: grid,
      size: pitch,
      stepSize: pitch * (1 - plot.weight),
      walkerCount: 1,
      flat: true,
      quiet: true,
      padding: 0,
      pathStyle: 'solidStyle',
    },
    toWorld,
    plot.colors.lines,
    plot.colors.underlay,
  );

  const completed = new Map<string, Path2D>();
  const runs = system.walkers.flatMap((walker) =>
    walkerToPaths(walker).map((points): Run => {
      const path = new Path2D();
      const [x, y] = points[0];
      const [nx, ny] = points[1] ?? [x + 1, y];
      const [lx, ly] = points[points.length - 1];
      const [px, py] = points[points.length - 2] ?? [x - 1, y];
      const start = toWorld(x + (x - nx) / 2, y + (y - ny) / 2);
      const end = toWorld(lx + (lx - px) / 2, ly + (ly - py) / 2);
      path.moveTo(...start);
      let length = 0;
      let previous = start;
      for (const point of [...points.map(([i, j]) => toWorld(i, j)), end]) {
        length += Math.hypot(point[0] - previous[0], point[1] - previous[1]);
        path.lineTo(...point);
        previous = point;
      }

      const color = walker.color;
      const layer = completed.get(color) ?? new Path2D();
      layer.addPath(path);
      completed.set(color, layer);
      return { color, path, length };
    }),
  );
  return { resolution, pitch, runs, completed };
}

function drawParcel(
  ctx: CanvasRenderingContext2D,
  plot: Parcel,
  furrows: Furrows | undefined,
  growth: number,
  zoom: number,
): void {
  const time = clamp((growth - plot.delay) / config.growthSpan, 0, 1);
  if (time === 0) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, time * 4);
  ctx.fillStyle = plot.colors.underlay;
  ctx.fill(plot.outline);
  if (furrows) {
    ctx.clip(plot.outline);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const fit = lineFit(zoom);
    ctx.lineWidth = Math.min(
      furrows.pitch * 0.8,
      Math.max(fit.leastWidth * 2, plot.pitch * fit.spacing * fit.coverage * plot.weight),
    );
    if (time === 1) {
      for (const [color, path] of furrows.completed) {
        ctx.strokeStyle = color;
        ctx.stroke(path);
      }
    } else {
      for (const { color, path, length } of furrows.runs) {
        ctx.strokeStyle = color;
        ctx.setLineDash([length * time, length * 2]);
        ctx.stroke(path);
      }
    }
  }
  ctx.restore();
}

function meetsView(plot: Parcel, area: Area): boolean {
  const corners = [
    plot.toWorld(plot.x, plot.y),
    plot.toWorld(plot.x + plot.w, plot.y),
    plot.toWorld(plot.x + plot.w, plot.y + plot.h),
    plot.toWorld(plot.x, plot.y + plot.h),
  ];
  const margin = 14;
  return !(
    corners.every(([x]) => x < area.x) ||
    corners.every(([x]) => x > area.x + area.w) ||
    corners.every(([, y]) => y < area.y - margin) ||
    corners.every(([, y]) => y > area.y + area.h + margin)
  );
}

function createScene({ context, width, height }: SketchProps, seed: string) {
  const plan = createIrrigationPlan(seed, width, height);
  const fills = new Map<Parcel, Furrows>();
  let previous: View | undefined;
  let shown: ReturnType<typeof plan.visible> = [];
  let plots: Parcel[] = [];
  let pending: Parcel[] = [];
  let next = 0;
  let resolution = 1;
  let area: Area = { x: 0, y: 0, w: width, h: height };

  function prepare({ pan, zoom }: View): void {
    if (previous?.zoom === zoom && previous.pan.x === pan.x && previous.pan.y === pan.y) return;
    previous = { zoom, pan: { ...pan } };
    const middleX = width / 2 + pan.x;
    const middleY = height / 2 + pan.y;
    area = {
      x: middleX - width / (2 * zoom),
      y: middleY - height / (2 * zoom),
      w: width / zoom,
      h: height / zoom,
    };
    shown = plan.visible(area);
    plots = shown.flatMap(({ plots }) => plots.filter((plot) => meetsView(plot, area)));
    const visible = new Set(plots);
    for (const plot of fills.keys()) {
      if (!visible.has(plot)) fills.delete(plot);
    }
    const octave = Math.round(Math.log2(zoom) * config.pitchStepsPerOctave);
    resolution = 2 ** (octave / config.pitchStepsPerOctave);
    pending = plots
      .filter((plot) => fills.get(plot)?.resolution !== resolution)
      .map((plot) => {
        const [x, y] = plot.toWorld(plot.x + plot.w / 2, plot.y + plot.h / 2);
        return { plot, distance: Math.hypot(x - middleX, y - middleY) };
      })
      .sort((a, b) => a.distance - b.distance)
      .map(({ plot }) => plot);
    next = 0;
  }

  return (growth: number, view: View, finish = false): boolean => {
    prepare(view);
    const deadline = performance.now() + config.fillBudgetMs;
    while (next < pending.length && (finish || performance.now() < deadline)) {
      const plot = pending[next++];
      fills.set(plot, buildFurrows(plot, resolution));
    }
    context.fillStyle = plan.ground;
    context.fillRect(0, 0, width, height);
    context.save();
    context.scale(view.zoom, view.zoom);
    context.translate(-area.x, -area.y);
    for (const plot of plots) drawParcel(context, plot, fills.get(plot), growth, view.zoom);
    plan.drawWater(context, area, shown);
    context.restore();
    return next === pending.length;
  };
}

export const sketch = (props: SketchProps) => {
  const { wrap, canvas, width, height } = props;
  const params: PanelParams = { seed: config.seed, animate: config.animate };
  const view: View = { pan: { x: 0, y: 0 }, zoom: 1 };
  const reach = { x: config.panReach * width, y: config.panReach * height };
  let draw = createScene(props, params.seed);
  let settled = false;
  let growth = 1;

  const redraw = (): void => {
    settled = false;
    if (wrap.states.paused) props.render();
  };

  const move = ({ pan, zoom }: View): void => {
    view.pan.x = clamp(pan.x, -reach.x, reach.x);
    view.pan.y = clamp(pan.y, -reach.y, reach.y);
    view.zoom = zoom;
    panel.refreshPan();
    panel.refreshZoom();
    redraw();
  };

  const restart = (): void => {
    if (params.animate) {
      wrap.states.timeResetted = true;
      if (wrap.states.paused) props.togglePlay();
    }
    redraw();
  };

  const panel = createPanel({
    params,
    onSeed: () => {
      draw = createScene(props, params.seed);
      restart();
    },
    onAnimate: restart,
    zoom: { view, ...ZOOM, onZoom: redraw },
    pan: {
      value: view.pan,
      reach,
      onPan: redraw,
      onReset: () => move({ pan: { x: 0, y: 0 }, zoom: 1 }),
    },
  });
  const detach = attachGestures(canvas, {
    getSize: () => [width, height],
    getView: () => view,
    zoomRange: ZOOM,
    onView: move,
  });

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      panel();
      detach();
      wrap.dispose();
    });
    import.meta.hot.accept(() => wrap.hotReload());
  }

  import.meta.hot?.on('mcp:export', () => {
    draw(growth, view, true);
    props.exportFrame();
  });

  wrap.render = ({ playhead }: SketchProps) => {
    if (params.animate) {
      growth = Math.min(1, playhead / config.grownAt);
      draw(growth, view);
    } else if (!settled) {
      growth = 1;
      settled = draw(growth, view, wrap.states.paused);
    }
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: 8_000,
  framesFormat: ['mp4'],
  playFps: 60,
  exportFps: 60,
};

ssam(sketch as Sketch<'2d'>, settings);
