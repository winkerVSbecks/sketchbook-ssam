import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { cuspPalette } from '../../colors/cusphanger';
import city from './blocks.json';
import { slice } from './slicing';
import type { Rect } from './slicing';

// Toronto without its map. Each rectangle is a real city block that keeps its area and, as
// nearly as the packing allows, its proportions; where it was is discarded. Most of the
// city follows one grid, so blocks on the grid stay bare ground and only those that turn away
// from it are coloured, by the direction they turn, and cut in two along that direction.
//
// Streets © OpenStreetMap contributors (ODbL), via Overture Maps. See scripts/toronto-streets.py.

/** Seeds of the versions worth keeping. */
const saved = {
  light: '101',
  bright: '105',
  dark: '106',
};

const config = {
  /** Set to a seed, such as `saved.light`, to redraw that version. Empty draws a new one. */
  seed: '',
  /** How many neighbouring blocks to take. */
  blocks: 90,
  /** Blocks turned less than this many degrees count as on the grid. */
  tolerance: 5,
  /** Neighbourhoods are redrawn until this share of their blocks is off the grid. */
  offGridShare: [0.25, 0.55],
  /** The most of the canvas one block may take. */
  largest: 0.2,
  /** Street width, as a fraction of the canvas width. */
  street: 0.008,
  /** Blocks that would come out narrower than this many streets are left out. */
  narrowest: 2.5,
  hues: 3,
  /** How an off-grid block shows its direction: 'flat' colour, or 'cut' in two along it. */
  style: 'cut' as 'flat' | 'cut',
  /** Tries at finding a better arrangement. */
  steps: 150000,
};

type Block = { x: number; y: number; area: number; aspect: number; turn: number };

const seed = config.seed || Random.getRandomSeed();
Random.setSeed(seed);

const blocks = city.blocks.map(([x, y, area, aspect, turn]): Block => ({ x, y, area, aspect, turn }));

const palette = cuspPalette({ count: config.hues });

const offGrid = ({ turn }: Block) => Math.abs(turn) > config.tolerance;
/** The turn as 0 to 90, so that slight turns either way sit at opposite ends. */
const heading = ({ turn }: Block) => (turn + 90) % 90;

/** Every off-grid heading in the city, in order. Hue goes by rank, so each gets equal use. */
const headings = blocks
  .filter(offGrid)
  .map(heading)
  .sort((a, b) => a - b);

/** An off-grid block's two tones. */
function tonesOf(block: Block): [string, string] {
  const rank = headings.indexOf(heading(block)) / headings.length;
  const hue = Math.floor(rank * palette.hues.length);
  return [palette.tiers.mid[hue].css, palette.tiers.low[hue].css];
}

function neighbourhood(): Block[] {
  const centre = Random.pick(blocks);
  const distance = ({ x, y }: Block) => Math.hypot(x - centre.x, y - centre.y);
  return [...blocks].sort((a, b) => distance(a) - distance(b)).slice(0, config.blocks);
}

/** Whether enough of it leaves the grid, and no one block takes over. */
function isMixed(candidate: Block[]): boolean {
  const share = candidate.filter(offGrid).length / candidate.length;
  const total = candidate.reduce((sum, { area }) => sum + area, 0);
  const largest = Math.max(...candidate.map(({ area }) => area));
  const [min, max] = config.offGridShare;
  return share >= min && share <= max && largest / total <= config.largest;
}

let neighbours = neighbourhood();
while (!isMixed(neighbours)) neighbours = neighbourhood();

const total = neighbours.reduce((sum, { area }) => sum + area, 0);
neighbours = neighbours.filter(({ area, aspect }) => {
  const width = Math.sqrt((area / total) * aspect);
  return Math.min(width, width / aspect) > config.narrowest * config.street;
});

console.log('seed:', seed);

export const sketch = ({ wrap, context, width, height, ...props }: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => wrap.dispose());
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  // Half a street larger all round, so the outermost streets fall off the canvas.
  const street = config.street * width;
  const bounds = { x: -street / 2, y: -street / 2, w: width + street, h: height + street };
  const tiles = slice(neighbours, bounds, config.steps).map(({ x, y, w, h }) => ({
    x: x + street / 2,
    y: y + street / 2,
    w: w - street,
    h: h - street,
  }));

  /** Repaints the part of a tile below a line through its centre, turned as the block is. */
  function cut({ x, y, w, h }: Rect, turn: number, color: string) {
    const reach = w + h;
    context.save();
    context.beginPath();
    context.rect(x, y, w, h);
    context.clip();
    context.translate(x + w / 2, y + h / 2);
    // Canvas angles run clockwise. Tall blocks are cut lengthways too.
    context.rotate((-turn * Math.PI) / 180 + (h > w ? Math.PI / 2 : 0));
    context.fillStyle = color;
    context.fillRect(-reach, 0, reach * 2, reach);
    context.restore();
  }

  wrap.render = ({ width, height }: SketchProps) => {
    // The streets are what shows between the blocks.
    context.fillStyle = palette.tiers.high[0].css;
    context.fillRect(0, 0, width, height);

    tiles.forEach((tile, i) => {
      const block = neighbours[i];
      const [tone, cutTone] = offGrid(block) ? tonesOf(block) : [palette.bg.css];
      context.fillStyle = tone;
      context.fillRect(tile.x, tile.y, tile.w, tile.h);
      if (cutTone && config.style === 'cut') cut(tile, block.turn, cutTone);
    });
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: false,
  attributes: { colorSpace: 'display-p3' },
};

ssam(sketch as Sketch<'2d'>, settings);
