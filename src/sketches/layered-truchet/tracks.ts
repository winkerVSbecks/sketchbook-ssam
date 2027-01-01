import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { cuspPalette } from '../../colors/cusphanger';
import { makePattern, makeRides, placeWalkers } from './tracks-system';
import type { Arc } from './tracks-system';

/**
 * Moving lines: nalee walkers riding the lanes of a layered truchet pattern. The tiles stay still.
 * Every tile lays one fan of lanes over another, so a walker goes over some and under others.
 * The pattern and the walkers' rules are in the system file.
 *
 * `?seed=` picks the pattern and the walkers, `?style=` solid or sleepers, `?colours=` mono or cusp.
 */

const query = new URLSearchParams(window.location.search);
const config = {
  seed: Number(query.get('seed') ?? 16),
  size: Number(query.get('size') ?? 5),
  lanes: Number(query.get('lanes') ?? 4),
  maxTile: Number(query.get('maxTile') ?? 2),
  fill: Number(query.get('fill') ?? 0.45),
  distance: Number(query.get('distance') ?? 40),
  style: query.get('style') ?? 'solid',
  colours: query.get('colours') ?? 'mono',
  hue: Number(query.get('hue') ?? 30),
  // How much of a walker is hidden where a lane passes over it.
  cover: Number(query.get('cover') ?? 0.78),
  band: Number(query.get('band') ?? 0.74),
};

const MARGIN = 72;
const INKS = 4;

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
  pane.addBinding(config, 'size', { min: 3, max: 8, step: 1 });
  pane.addBinding(config, 'lanes', { options: { 2: 2, 4: 4, 6: 6, 8: 8 } });
  pane.addBinding(config, 'maxTile', { min: 1, max: 4, step: 1, label: 'largest tile' });
  pane.addBlade({ view: 'separator' });
  pane.addBinding(config, 'style', { options: { solid: 'solid', sleepers: 'sleepers' } });
  pane.addBinding(config, 'fill', { min: 0, max: 1, step: 0.05 });
  pane.addBinding(config, 'distance', { min: 10, max: 120, step: 5, label: 'speed' });
  pane.addBlade({ view: 'separator' });
  pane.addBinding(config, 'colours', { options: { mono: 'mono', 'cusp hanger': 'cusp' } });
  const hue = pane.addBinding(config, 'hue', { min: 0, max: 359, step: 1 });
  pane.addBinding(config, 'band', { min: 0.3, max: 1, step: 0.02, label: 'lane width' });
  pane.addBinding(config, 'cover', { min: 0, max: 1, step: 0.02 });
  hue.disabled = config.colours === 'mono';
  pane.on('change', () => {
    ({ pattern, rides } = build());
    paints = config.colours === 'mono' ? MONO : cuspPaints(config.hue);
    hue.disabled = config.colours === 'mono';
  });

  const strokeArc = ({ cx, cy, r }: Arc, from: number, to: number, offset = 0) => {
    context.beginPath();
    context.arc(cx, cy, Math.max(0, r + offset), from, to);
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
    const rail = 1.25 / scale;
    const { band, cover, style } = config;

    context.save();
    context.translate(
      Math.round((width - (x0 + x1) * scale) / 2),
      Math.round((height - (y0 + y1) * scale) / 2)
    );
    context.scale(scale, scale);
    context.lineCap = 'butt';

    const pieces = placeWalkers(rides, playhead);
    pattern.fans.forEach((fan) => {
      // The bed of each lane first. It is not quite opaque: what passes below shows through.
      fan.arcs.forEach((arc) => {
        context.globalAlpha = cover;
        context.strokeStyle = paints.ground;
        context.lineWidth = band;
        strokeArc(arc, arc.from, arc.to);
        context.globalAlpha = 1;
        context.strokeStyle = paints.rail;
        context.lineWidth = rail;
        strokeArc(arc, arc.from, arc.to, band / 2);
        strokeArc(arc, arc.from, arc.to, -band / 2);

        pieces.get(arc)?.forEach(({ from, to, walker, sleepers }) => {
          // Clear a whole lane first, so a walker passing over another is cut out from it.
          context.strokeStyle = paints.ground;
          context.lineWidth = 1;
          strokeArc(arc, from, to);
          context.strokeStyle = paints.inks[walker.ink];
          if (style === 'solid') {
            context.lineWidth = band;
            strokeArc(arc, from, to);
            return;
          }
          context.lineWidth = rail * 1.6;
          strokeArc(arc, from, to, band / 2);
          strokeArc(arc, from, to, -band / 2);
          context.lineWidth = rail * 3;
          sleepers.forEach((angle) => {
            const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
            const [near, far] = [arc.r - band / 2, arc.r + band / 2];
            context.beginPath();
            context.moveTo(arc.cx + cos * near, arc.cy + sin * near);
            context.lineTo(arc.cx + cos * far, arc.cy + sin * far);
            context.stroke();
          });
        });
      });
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
  duration: 12_000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch as Sketch<'2d'>, settings);
