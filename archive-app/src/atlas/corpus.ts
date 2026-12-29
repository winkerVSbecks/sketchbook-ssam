/** The catalogue on screen, and the lookups every column of it shares. */
import rawArchive from '../../archive.json';
import rawAtlas from '../../atlas.json';
import type { Archive } from '../types.ts';
import { buildCatalogue, type CatalogueNode } from './catalogue.ts';
import type { AtlasData } from './model.ts';

export const data = buildCatalogue(rawArchive as Archive, rawAtlas as unknown as AtlasData);

export const nodesById = new Map(data.nodes.map((n) => [n.id, n]));

/** Sketches importing each colour system. */
export const systemUses = new Map(
  data.colorSystems.map((s) => [
    s.key,
    data.nodes.filter((n) => n.colorSystems.includes(s.key)).length,
  ]),
);

const kin = new Map<string, { id: string; w: number }[]>();
for (const [a, b, w] of data.edges) {
  kin.set(a, [...(kin.get(a) ?? []), { id: b, w }]);
  kin.set(b, [...(kin.get(b) ?? []), { id: a, w }]);
}
for (const list of kin.values()) list.sort((x, y) => y.w - x.w);

/** Similar sketches from other series, closest first. */
export const kinOf = (id: string): CatalogueNode[] =>
  (kin.get(id) ?? []).flatMap((k) => nodesById.get(k.id) ?? []);

export const INSIGHT_KIND: Record<string, string> = {
  'unexplored-combination': 'combine',
  'technique-transfer': 'transfer',
  'abandoned-thread': 'revive',
  'deepen-series': 'deepen',
  bridge: 'bridge',
  'scale-shift': 'scale',
  'series-opportunity': 'series',
  'outlier-worth-revisiting': 'outlier',
};
