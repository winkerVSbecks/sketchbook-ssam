import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { cuspPalette } from '../../colors/cusphanger';
import { createPacking } from './packing';
import type { Stroke, Vec2 } from './packing';
import city from './postal.json';

// One Toronto postal area (the first three characters of a postal code) on a grid. Its real
// streets go down first, main roads before local ones, as thick strokes with a gap around them.
// Shorter strokes then fill the blocks, taking their direction from the street beside them.
// A ring marks a street that ends without meeting another.
//
// References:
//   - Lu Xinjian, City DNA: https://mymodernmet.com/abstract-paintings-city-dna-lu-xinjian
//   - Kazuo Nakamura
//
// Streets © OpenStreetMap contributors (ODbL), via Overture Maps. See scripts/toronto-streets.py,
// which also explains how the areas were worked out; their edges are approximate.

/** Seeds of the versions worth keeping. */
const saved = {
  M2H: '43',
  M9A: '47',
  M6H: '49',
  M4K: '42',
};

const config = {
  /** Set to a seed, such as `saved.M2H`, to open on that version. Empty opens on a new one. */
  seed: '',
  /** A postal area such as 'M5V'. Empty picks one at random. */
  code: '',
  /** Fill the blocks with generated strokes. Off, only the real streets are drawn. */
  fill: true,
  /** Cells across the grid, and cells of ground outside it. */
  cells: 24,
  margin: 1,
  /** Cells kept clear between the area and the edge of the grid. */
  clear: 0.5,
  gridLine: 1.2,
  /** Stroke width, and the gap between strokes. */
  stroke: 3.8,
  gap: 1.8,
  /** Shortest and longest filling stroke, in stroke spacings. */
  length: [2, 11] as [number, number],
  /** Chance that a filling stroke crosses its neighbour's direction. */
  cross: 0.25,
  /** Chance that a filling stroke turns a corner where it ends. */
  bend: 0.15,
};

const SIZE = 1080;
/** Areas with fewer streets than this are single towers or parks. */
const FEWEST_STREETS = 80;

type Area = { outline: number[][]; streets: number[][] };

const areas = city.areas as Record<string, Area>;

const pairs = (flat: number[]): Vec2[] =>
  Array.from({ length: flat.length / 2 }, (_, i) => [flat[i * 2], flat[i * 2 + 1]]);

const cellSize = () => SIZE / (config.cells + config.margin * 2);

/** Puts an area's coordinates in the middle of the grid, as large as it allows. */
function placeIn({ outline }: Area): (point: Vec2) => Vec2 {
  const corners = outline.flatMap(pairs);
  const extent: Vec2 = [
    Math.max(...corners.map(([x]) => x)),
    Math.max(...corners.map(([, y]) => y)),
  ];
  const scale = (SIZE - 2 * cellSize() * (config.margin + config.clear)) / Math.max(...extent);
  return ([x, y]) => [
    SIZE / 2 + (x - extent[0] / 2) * scale,
    SIZE / 2 + (y - extent[1] / 2) * scale,
  ];
}

type Street = { rank: number; points: Vec2[] };

/** Distance from a point to the nearest part of a line. */
function distanceTo([x, y]: Vec2, points: Vec2[]): number {
  const parts = points.slice(1).map(([bx, by], i) => {
    const [ax, ay] = points[i];
    const [dx, dy] = [bx - ax, by - ay];
    const t = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1);
    const along = Math.min(1, Math.max(0, t));
    return Math.hypot(ax + dx * along - x, ay + dy * along - y);
  });
  return Math.min(...parts);
}

/** Ends of local streets that meet no other street and don't leave the area. */
function deadEnds(streets: Street[], outline: Vec2[][]): Vec2[] {
  const edges = outline.map((ring) => [...ring, ring[0]]);
  return streets
    .filter(({ rank }) => rank === 1)
    .flatMap((street) => {
      const others = streets.filter((other) => other !== street).map(({ points }) => points);
      const { points } = street;
      const [first, last] = [points[0], points[points.length - 1]];
      if (distanceTo(first, [last, last]) < 1) return [];
      return [first, last].filter((end) =>
        [...others, ...edges].every((line) => distanceTo(end, line) > config.stroke),
      );
    });
}

/** Everything the seed and the settings decide, worked out from the start each time. */
function compose() {
  Random.setSeed(config.seed);
  const code =
    config.code ||
    Random.pick(Object.keys(areas).filter((c) => areas[c].streets.length >= FEWEST_STREETS));
  const area = areas[code];
  console.log('seed:', config.seed, code);

  const palette = cuspPalette({ count: 3 });
  const inks = [palette.tiers.high[0], palette.tiers.mid[1], palette.tiers.low[2]].map(
    (s) => s.css,
  );

  const place = placeIn(area);
  const outline = area.outline.map((ring) => pairs(ring).map(place));
  const streets = area.streets
    .map(([rank, ...flat]): Street => ({ rank, points: pairs(flat).map(place) }))
    .sort((a, b) => a.rank - b.rank);

  const pitch = config.stroke + config.gap;
  const packing = createPacking(outline, {
    size: SIZE,
    pitch,
    // The panel can push either end past the other.
    length: [Math.min(...config.length), Math.max(...config.length)],
    cross: config.cross,
    bend: config.bend,
  });
  const ringRadius = pitch * 0.9;
  const turningCircles = deadEnds(streets, outline).filter((end) =>
    packing.addRing(end, ringRadius),
  );
  streets.forEach(({ points }) => packing.addStreet(points));
  packing.fill();

  const inkOf = ({ kind }: Stroke) =>
    kind === 'street' ? Random.pick([inks[0], inks[0], inks[1]]) : Random.pick(inks);
  // The filling is always worked out, so that a seed's streets keep their colours without it.
  const strokes = packing.strokes.map((stroke) => ({ ...stroke, ink: inkOf(stroke) }));

  return { code, palette, inks, strokes, turningCircles, ringRadius };
}

/** Every setting, and ways to move between versions. Only `onCompose` settings redo the packing. */
function createPanel(onCompose: () => string, onDraw: () => void) {
  const pane = new Pane({ title: 'toronto-postal-code' }) as any;
  pane.containerElem_.style.zIndex = 1;
  const shown = { area: '', saved: '' };

  // Refreshing reports every value that moved as a change, which must not start another round.
  let refreshing = false;
  const show = (code: string) => {
    shown.area = code;
    refreshing = true;
    pane.refresh();
    refreshing = false;
  };
  const recompose = () => show(onCompose());
  const onChange = () => {
    if (!refreshing) recompose();
  };
  const jump = (seed: string) => {
    config.seed = seed;
    config.code = '';
    recompose();
  };

  const version = pane.addFolder({ title: 'version' });
  version.addBinding(shown, 'area', { readonly: true, label: 'drawing' });
  version.addBinding(config, 'seed').on('change', onChange);
  version
    .addBinding(config, 'code', {
      label: 'area',
      options: {
        'from the seed': '',
        ...Object.fromEntries(Object.keys(areas).sort().map((c) => [c, c])),
      },
    })
    .on('change', onChange);
  version
    .addBinding(shown, 'saved', { options: { '–': '', ...saved } })
    .on('change', ({ value }: { value: string }) => {
      if (!value || refreshing) return;
      // Back to the dash, so the same one can be picked again.
      shown.saved = '';
      jump(value);
    });
  version.addButton({ title: 'new version' }).on('click', () => jump(Random.getRandomSeed()));

  const grid = pane.addFolder({ title: 'grid' });
  grid.addBinding(config, 'cells', { min: 4, max: 60, step: 1 }).on('change', onChange);
  grid.addBinding(config, 'margin', { min: 0, max: 4, step: 0.5 }).on('change', onChange);
  grid.addBinding(config, 'clear', { min: 0, max: 4, step: 0.5 }).on('change', onChange);
  grid
    .addBinding(config, 'gridLine', { min: 0, max: 6, step: 0.1, label: 'line' })
    .on('change', onDraw);

  const strokes = pane.addFolder({ title: 'strokes' });
  strokes.addBinding(config, 'fill').on('change', onDraw);
  strokes
    .addBinding(config, 'stroke', { min: 2, max: 16, step: 0.1, label: 'width' })
    .on('change', onChange);
  strokes.addBinding(config, 'gap', { min: 0.5, max: 10, step: 0.1 }).on('change', onChange);
  strokes
    .addBinding(config.length, 0, { min: 1, max: 40, step: 0.5, label: 'shortest' })
    .on('change', onChange);
  strokes
    .addBinding(config.length, 1, { min: 1, max: 40, step: 0.5, label: 'longest' })
    .on('change', onChange);
  strokes.addBinding(config, 'cross', { min: 0, max: 1, step: 0.01 }).on('change', onChange);
  strokes.addBinding(config, 'bend', { min: 0, max: 1, step: 0.01 }).on('change', onChange);

  return { pane, show };
}

export const sketch = ({ wrap, context, ...props }: SketchProps) => {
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

  config.seed ||= Random.getRandomSeed();
  let piece = compose();
  const { pane, show } = createPanel(
    () => {
      piece = compose();
      props.render();
      return piece.code;
    },
    () => props.render(),
  );
  show(piece.code);

  wrap.render = ({ width, height }: SketchProps) => {
    const { palette, inks, turningCircles, ringRadius } = piece;
    const strokes = piece.strokes.filter(({ kind }) => config.fill || kind === 'street');
    const cell = cellSize();

    context.fillStyle = palette.bg.css;
    context.fillRect(0, 0, width, height);

    context.strokeStyle = palette.tiers.mid[0].css;
    context.lineWidth = config.gridLine;
    context.lineCap = 'square';
    context.lineJoin = 'miter';
    context.beginPath();
    for (let i = 0; i <= config.cells; i++) {
      const at = (config.margin + i) * cell;
      const [from, to] = [config.margin * cell, SIZE - config.margin * cell];
      context.moveTo(at, from);
      context.lineTo(at, to);
      context.moveTo(from, at);
      context.lineTo(to, at);
    }
    // A canvas ignores a width of 0 and would keep the last one.
    if (config.gridLine > 0) context.stroke();

    // The gap around every stroke first, then the strokes.
    const draw = (lineWidth: number, ink?: string) => {
      context.lineWidth = lineWidth;
      strokes.forEach((stroke) => {
        context.strokeStyle = ink ?? stroke.ink;
        context.beginPath();
        stroke.points.forEach(([x, y]) => context.lineTo(x, y));
        context.stroke();
      });
      turningCircles.forEach(([x, y]) => {
        context.strokeStyle = ink ?? inks[0];
        context.beginPath();
        context.arc(x, y, ringRadius, 0, Math.PI * 2);
        context.stroke();
      });
    };
    draw(config.stroke + config.gap * 2, palette.bg.css);
    draw(config.stroke);
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [SIZE, SIZE],
  pixelRatio: window.devicePixelRatio,
  animate: false,
  attributes: { colorSpace: 'display-p3' },
};

ssam(sketch as Sketch<'2d'>, settings);
