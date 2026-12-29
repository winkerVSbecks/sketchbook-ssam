/** What the Atlas knows of a series: its kin, the threads through it and the colours it uses. */
import { useState } from 'react';
import { UNTAGGED } from '../atlas/catalogue.ts';
import { data, nodesById } from '../atlas/corpus.ts';
import { seriesHref } from '../atlas/drawer.tsx';
import { DEFAULT_VIEW, thumbUrl, viewToHash } from '../atlas/model.ts';
import type { SeriesSummary } from '../data/work.ts';
import { Button, ContactSheet, EmptyState, Specimen, TextLink } from '../system/index.ts';

const KIN_SHOWN = 8;
const SAMPLES_SHOWN = 3;

/** Whether the Atlas has read any of it: until then, "no kin" would only mean "nobody looked". */
export const inAtlas = (series: SeriesSummary): boolean =>
  series.plates.some((p) => {
    const cluster = nodesById.get(p.id)?.cluster;
    return cluster !== undefined && cluster !== UNTAGGED.key;
  });

export function KinSheet({ series }: { series: SeriesSummary }) {
  const [all, setAll] = useState(false);
  if (series.kin.length === 0) {
    return <EmptyState title="No close kin">No other series comes close to it.</EmptyState>;
  }
  const shown = all ? series.kin : series.kin.slice(0, KIN_SHOWN);
  return (
    <>
      <ContactSheet label="Kin, closest first">
        {shown.map((kin) => {
          const node = nodesById.get(kin.via[1]);
          return (
            <Specimen
              key={kin.key}
              code={node?.home.label}
              title={kin.id}
              href={seriesHref(kin.id)}
            >
              {node?.url ? (
                <img src={thumbUrl(node.url, 480)} alt="" loading="lazy" decoding="async" />
              ) : (
                <span className="sys-label">No image</span>
              )}
            </Specimen>
          );
        })}
      </ContactSheet>
      {series.kin.length > KIN_SHOWN && (
        <div className="series-actions">
          <Button aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? `Show the closest ${KIN_SHOWN}` : `Show all ${series.kin.length}`}
          </Button>
        </div>
      )}
    </>
  );
}

type ThreadsProps = { series: SeriesSummary; onOpenPlate: (id: string) => void };

export function Threads({ series, onOpenPlate }: ThreadsProps) {
  if (series.threads.length === 0) {
    return <EmptyState title="In no thread">No thread in the Atlas runs through it.</EmptyState>;
  }
  const own = new Set(series.plates.map((p) => p.id));
  return series.threads.map((thread) => (
    <article key={thread.key} className="series-thread">
      <h3 className="sys-subtitle">
        <TextLink
          href={`/works${viewToHash({ ...DEFAULT_VIEW, pick: { kind: 'thread', key: thread.key } })}`}
        >
          {thread.name}
        </TextLink>
      </h3>
      <p>{thread.note}</p>
      <ol className="series-strand">
        {thread.members.map((id) => {
          const node = nodesById.get(id);
          if (!node) return null;
          const body = (
            <>
              <img src={thumbUrl(node.url, 240)} alt="" loading="lazy" decoding="async" />
              <span>{own.has(id) ? node.plate : node.home.id}</span>
            </>
          );
          return (
            <li key={id}>
              {own.has(id) ? (
                <button
                  type="button"
                  className="series-bead sys-invert"
                  data-own="true"
                  title={`${node.name}, in this series`}
                  onClick={() => onOpenPlate(id)}
                >
                  {body}
                </button>
              ) : (
                <a className="series-bead sys-invert" title={id} href={seriesHref(node.home.id)}>
                  {body}
                </a>
              )}
            </li>
          );
        })}
      </ol>
    </article>
  ));
}

export function Colours({ series }: { series: SeriesSummary }) {
  if (series.colorSystems.length === 0) {
    return (
      <EmptyState title="No shared colour system">
        Its sketches import nothing from src/colors.
      </EmptyState>
    );
  }
  return (
    <ul className="series-colours">
      {series.colorSystems.map(({ key, name, count }) => {
        const system = data.colorSystems.find((s) => s.key === key);
        return (
          <li key={key}>
            <div>
              <h3 className="sys-lead">
                <TextLink
                  href={`/works${viewToHash({ ...DEFAULT_VIEW, pick: { kind: 'system', key } })}`}
                >
                  {name}
                </TextLink>
              </h3>
              <p>
                In {count} of {series.plates.length}{' '}
                {series.plates.length === 1 ? 'plate' : 'plates'}
              </p>
            </div>
            <div className="series-samples" role="img" aria-label={`Sample palettes from ${name}`}>
              {(system?.samples ?? []).slice(0, SAMPLES_SHOWN).map((sample, i) => (
                <span key={i} className="series-sample">
                  {sample.map((colour, j) => (
                    <i key={j} style={{ background: colour }} />
                  ))}
                </span>
              ))}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
