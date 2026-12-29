/**
 * The archive and the Atlas as one list. The archive says which sketches exist, so one archived
 * since the Atlas was last refreshed still shows, without tags; the Atlas says what is known of
 * each. Pure TypeScript (no Node or DOM).
 */
import { catalogueLabel, numberWork, seriesId } from '../data/work.ts';
import { seriesOf } from '../review/attribution.ts';
import type { Archive, SketchEntry } from '../types.ts';
import type { AtlasData, AtlasNode, Cluster } from './model.ts';

const GITHUB_REPO = 'winkerVSbecks/sketchbook-ssam';

/** Cluster of the sketches the Atlas has not read yet. */
export const UNTAGGED: Omit<Cluster, 'count'> = {
  key: 'untagged',
  name: 'Not in the Atlas yet',
  blurb: 'Archived since the Atlas was last refreshed. The atlas-synthesis skill tags them.',
};

export type CatalogueNode = AtlasNode & {
  /** plate number, e.g. "P0446" */
  plate: string;
  /** source file, relative to the repo */
  path: string;
  /** the archived version of the source on GitHub */
  source: string;
  /** the whole series: `id` as in `/series/<id>`, `label` e.g. "S012" */
  home: { id: string; label: string };
};

export type Catalogue = Omit<AtlasData, 'nodes'> & { nodes: CatalogueNode[] };

/** What the archive alone knows of a sketch. */
function untaggedNode(s: SketchEntry): AtlasNode {
  const [folder = s.name, ...rest] = seriesId(s.id).split('/');
  const series = rest.length > 0 ? folder : null;
  return {
    id: s.id,
    name: s.name,
    series,
    seriesLabel: series,
    date: s.firstCommitDate.slice(0, 7),
    created: s.firstCommitDate.slice(0, 10),
    year: s.year,
    url: s.cloudinary?.url ?? '',
    w: s.cloudinary?.width ?? 1,
    h: s.cloudinary?.height ?? 1,
    description: '',
    concepts: [],
    techniques: [],
    forms: [],
    medium: '',
    motion: '',
    palette: '',
    colorSystems: [],
    influences: [],
    system: null,
    notable: null,
    cluster: UNTAGGED.key,
    vision: null,
    metrics: null,
  };
}

/** Oldest first, in plate order. */
export function buildCatalogue(archive: Archive, atlas: AtlasData): Catalogue {
  const known = new Map(atlas.nodes.map((n) => [n.id, n]));
  const entries = new Map(archive.sketches.map((s) => [s.id, s]));
  const { plates, catalogue } = numberWork(archive.sketches);
  const nodes = plates.map((p): CatalogueNode => {
    const entry = entries.get(p.id)!;
    return {
      ...(known.get(p.id) ?? untaggedNode(entry)),
      plate: p.label,
      path: p.path,
      source: `https://github.com/${GITHUB_REPO}/blob/${entry.lastCommitSha || 'main'}/${p.path}`,
      home: { id: seriesId(seriesOf(p.id)), label: catalogueLabel(catalogue.get(p.series)!) },
    };
  });
  const clusters = [...atlas.clusters, { ...UNTAGGED, count: 0 }]
    .map((c) => ({ ...c, count: nodes.filter((n) => n.cluster === c.key).length }))
    .filter((c) => c.count > 0);
  return { ...atlas, nodes, clusters };
}
