/**
 * The layers of the Fields picture that can be shown or hidden, in one table:
 * each has its label in the panel and whether it starts shown. A new layer is
 * one entry here, and a step in `paintSteps` that draws it. Labels are one
 * short word, so none wraps in the panel.
 *
 *   roads, laneways  the dark ways; a road's turning lines go with it
 *   trees, bushes    the block plants
 *   hay              the straw domes on plain plots
 *   pind             the farmsteads: yard, wall, buildings and tree ring, with
 *                    their shadows; off, their plots are the fields they would be
 *   shadows          every block's shadow, as one layer
 *   canola           the square blossoms on canola fields
 *   speckles         the speckled fields' flecks and the patchy fields' rectangles
 *   edges            the light strips along one side of some green plots
 *   tractors         the one or two tractors, their shadows and the stubble
 *                    behind them; off, their plots are whole again
 *
 * A texture left off keeps its plots' lines and solids, in their own colours.
 */
import type { BlockLayerName } from './overlays';
import type { Texture, TextureSwitches } from './patches';

interface LayerEntry {
  label: string;
  shown: boolean;
}

export const LAYERS = {
  roads: { label: 'roads', shown: true },
  laneways: { label: 'laneways', shown: true },
  trees: { label: 'trees', shown: true },
  bushes: { label: 'bushes', shown: true },
  hayMounds: { label: 'hay', shown: true },
  pind: { label: 'pind', shown: true },
  shadows: { label: 'shadows', shown: true },
  canola: { label: 'canola', shown: true },
  speckles: { label: 'speckles', shown: true },
  edges: { label: 'edges', shown: true },
  tractors: { label: 'tractors', shown: true },
} satisfies Record<string, LayerEntry>;

export type LayerName = keyof typeof LAYERS;

/** Which layers are shown. The panel's checkboxes write to it. */
export type LayerSwitches = Record<LayerName, boolean>;

/** The layer names in the table's order. */
export const layerNames = () => Object.keys(LAYERS) as LayerName[];

/** A fresh set of switches, as the table starts them. */
export const startingLayers = (): LayerSwitches =>
  Object.fromEntries(layerNames().map((name) => [name, LAYERS[name].shown])) as LayerSwitches;

/** An overlay drawn whole, by its layer's name. */
type OverlayLayer = 'roads' | 'laneways' | BlockLayerName;

/** One thing drawn, in the order the picture is painted. */
export type PaintStep =
  | { draw: 'overlay'; layer: OverlayLayer }
  /** The roads' turning lines. */
  | { draw: 'roadLines' }
  /** The plots, with what the tractors have harvested if `harvest`. */
  | { draw: 'plots'; textures: Required<TextureSwitches>; harvest: boolean }
  /** The shadows of these block layers, and of the tractors if `tractors`, as one layer. */
  | { draw: 'shadows'; layers: BlockLayerName[]; tractors: boolean }
  /** The tractors. */
  | { draw: 'tractors' }
  /** The mist (`mist.ts`): over the ground, its lines and the shadows, under all that stands. */
  | { draw: 'mist' };

const BLOCK_LAYERS: BlockLayerName[] = ['bushes', 'hayMounds', 'pind', 'trees'];
const TEXTURES: Texture[] = ['canola', 'speckles', 'edges'];

/** What is painted besides the layers. */
export interface PaintOptions {
  /** The mist, laid after the shadows; left out or false, the steps are as they were. */
  mist?: boolean;
}

/**
 * What is painted, in order, with these layers shown: the ways under their
 * lines, the plots with their harvest, every shadow, the mist if it is on, the
 * tractors, then the blocks, nearest last. So the mist lies low: it covers the
 * ground, its lines, the ways and the shadows, while the tractors and every
 * block (trees, bushes, hay and the farmsteads) stand up through it.
 */
export function paintSteps(shown: LayerSwitches, { mist = false }: PaintOptions = {}): PaintStep[] {
  const overlay = (layer: OverlayLayer): PaintStep[] =>
    shown[layer] ? [{ draw: 'overlay', layer }] : [];
  const blocks = BLOCK_LAYERS.filter((layer) => shown[layer]);
  const textures = Object.fromEntries(
    TEXTURES.map((texture) => [texture, shown[texture]]),
  ) as Required<TextureSwitches>;
  const { tractors } = shown;
  return [
    ...overlay('laneways'),
    ...overlay('roads'),
    ...(shown.roads ? [{ draw: 'roadLines' } as const] : []),
    { draw: 'plots', textures, harvest: tractors },
    ...(shown.shadows && (blocks.length || tractors)
      ? [{ draw: 'shadows', layers: blocks, tractors } as const]
      : []),
    ...(mist ? [{ draw: 'mist' } as const] : []),
    // Under the plants: where a tree's crown reaches over a field, the tractor drives beneath it.
    ...(tractors ? [{ draw: 'tractors' } as const] : []),
    ...blocks.flatMap(overlay),
  ];
}
