import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { cuspPalette } from '../../colors/cusphanger';
import { cut, makePattern, makeRides, placeWalkers, poseAt } from './tracks-system';
import type { Segment } from './tracks-system';

/**
 * Moving lines: nalee walkers riding layered truchet tiles of mixed sizes. The tiles stay still.
 * Each corner has layers of arcs, and the arcs spiral, so a walker that follows its lane passes
 * through every layer: out of one spiral's eye, across the tiles and into another.
 * The pattern and the walkers' rules are in the system file.
 *
 * `?seed=` picks the pattern and the walkers, `?style=` solid or sleepers, `?colours=` mono or cusp.
 */

const query = new URLSearchParams(window.location.search);
const config = {
  seed: Number(query.get('seed') ?? 21),
  size: Number(query.get('size') ?? 4),
  lanes: Number(query.get('lanes') ?? 6),
  maxTile: Number(query.get('maxTile') ?? 2),
  spiral: query.get('spiral') !== 'false',
  fill: Number(query.get('fill') ?? 0.55),
  distance: Number(query.get('distance') ?? 80),
  style: query.get('style') ?? 'solid',
  colours: query.get('colours') ?? 'mono',
  hue: Number(query.get('hue') ?? 30),
  band: Number(query.get('band') ?? 0.74),
};

const MARGIN = 72;
const INKS = 4;
const SLEEPER_GAP = 0.9;

type Paints = { ground: string; rail: string; inks: string[] };
const MONO: Paints = { ground: '#000000', rail: '#9a9a9a', inks: Array(INKS).fill('#ffffff') };

const cuspPaints = (hue: number): Paints => {
  Random.setSeed(1); // the ground's lightness is drawn at random; keep it put
  const { bg, tiers } = cuspPalette({ hue, ground: 'dark', angle: 72, count: INKS, jitter: 0, targets: { low: 3 } });
  return { ground: bg.css, rail: tiers.low[0].css, inks: tiers.high.map((swatch) => swatch.css) };
};

export const sketch = ({ wrap, context, ...props }: SketchProps) => {
  const pane = new Pane({ title: 'Moving lines' }) as any;
  if (pane.containerElem_) pane.containerElem_.style.zIndex = '1';
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      pane.dispose();
      wrap.dispose();
    });
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  const build = () => {
    const pattern = makePattern(config);
    return { pattern, rides: makeRides(pattern.tracks, { ...config, inks: INKS }) };
  };
  let { pattern, rides } = build();
  let paints = config.colours === 'mono' ? MONO : cuspPaints(config.hue);

  pane.addBinding(config, 'seed', { min: 1, max: 999, step: 1 });
  pane.addBinding(config, 'size', { min: 2, max: 6, step: 1 });
  pane.addBinding(config, 'lanes', { options: { 4: 4, 6: 6, 8: 8 } });
  pane.addBinding(config, 'maxTile', { min: 1, max: 3, step: 1, label: 'largest tile' });
  pane.addBinding(config, 'spiral');
  pane.addBlade({ view: 'separator' });
  pane.addBinding(config, 'style', { options: { solid: 'solid', sleepers: 'sleepers' } });
  pane.addBinding(config, 'fill', { min: 0, max: 1, step: 0.05 });
  pane.addBinding(config, 'distance', { min: 20, max: 160, step: 10, label: 'speed' });
  pane.addBlade({ view: 'separator' });
  pane.addBinding(config, 'colours', { options: { mono: 'mono', 'cusp hanger': 'cusp' } });
  const hue = pane.addBinding(config, 'hue', { min: 0, max: 359, step: 1 });
  pane.addBinding(config, 'band', { min: 0.3, max: 1, step: 0.02, label: 'lane width' });
  hue.disabled = config.colours === 'mono';
  pane.on('change', () => {
    ({ pattern, rides } = build());
    paints = config.colours === 'mono' ? MONO : cuspPaints(config.hue);
    hue.disabled = config.colours === 'mono';
  });

  /** One unbroken stroke along a run of segments. */
  const strokeRun = (run: Segment[]) => {
    context.beginPath();
    run.forEach((segment, i) => {
      if (segment.kind === 'line') {
        if (i === 0) context.moveTo(...segment.from);
        context.lineTo(...segment.to);
        return;
      }
      const { centre, r, start, turn, length } = segment;
      context.arc(...centre, r, start, start + (turn * length) / r, turn < 0);
    });
    context.stroke();
  };

  /** A line straight across the lane, where a segment starts or ends. */
  const strokeAcross = (segment: Segment, end: boolean, width: number) => {
    const { point, heading } = poseAt(segment, end);
    const [dx, dy] = [(-heading[1] * width) / 2, (heading[0] * width) / 2];
    context.beginPath();
    context.moveTo(point[0] - dx, point[1] - dy);
    context.lineTo(point[0] + dx, point[1] + dy);
    context.stroke();
  };

  wrap.render = ({ width, height, playhead }: SketchProps) => {
    context.fillStyle = paints.ground;
    context.fillRect(0, 0, width, height);

    const [x0, y0, x1, y1] = pattern.bounds;
    // A whole number of pixels per lane, so that tiles meet without a seam.
    const scale = Math.floor(
      Math.min((width - MARGIN * 2) / (x1 - x0), (height - MARGIN * 2) / (y1 - y0))
    );
    const rail = 1.5 / scale;
    const { band, style } = config;

    context.save();
    context.translate(
      Math.round((width - (x0 + x1) * scale) / 2),
      Math.round((height - (y0 + y1) * scale) / 2)
    );
    context.scale(scale, scale);
    context.lineCap = 'butt';

    // Each track is a wide stroke with a narrower one of ground inside it, which leaves the rails.
    pattern.tracks.forEach((track) => {
      const run = track.legs.map((leg) => leg.segment);
      context.strokeStyle = paints.rail;
      context.lineWidth = band + rail;
      strokeRun(run);
      context.strokeStyle = paints.ground;
      context.lineWidth = band - rail;
      strokeRun(run);
      if (track.closed) return;
      context.strokeStyle = paints.rail;
      context.lineWidth = rail;
      strokeAcross(run[0], false, band);
      strokeAcross(run[run.length - 1], true, band);
    });

    placeWalkers(rides, playhead).forEach(({ track, from, to, walker, ahead }) => {
      context.strokeStyle = paints.inks[walker.ink];
      if (style === 'solid') {
        context.lineWidth = band;
        strokeRun(cut(track, from, to));
        return;
      }
      // Sleepers are counted back from the head and ride with it.
      context.lineWidth = rail * 3;
      for (let back = 0; back < to - from - 0.02; back += SLEEPER_GAP) {
        const at = ahead ? to - back - 0.02 : from + back;
        strokeAcross(cut(track, at, at + 0.01)[0], false, band);
      }
    });
    context.restore();
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: Math.max(2, Math.ceil(window.devicePixelRatio)),
  attributes: { colorSpace: 'display-p3' },
  animate: true,
  duration: 20_000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch as Sketch<'2d'>, settings);
