/** The left column: the whole catalogue as counted lists, any row of which can be picked. */
import { useMemo, useState, type ReactNode } from 'react';
import { Button, CountBar, List, Rail, Row } from '../system/index.ts';
import type { CatalogueNode } from './catalogue.ts';
import { data, INSIGHT_KIND, systemUses } from './corpus.ts';
import { countByMonth, monthSpan, samePick, type LedgerPick } from './model.ts';

const months = monthSpan(data.nodes);
const corpusByMonth = countByMonth(data.nodes);
const monthMax = Math.max(1, ...corpusByMonth.values());
const clusterMax = Math.max(1, ...data.clusters.map((c) => c.count));
const usesOf = (key: string) => systemUses.get(key) ?? 0;
const systemsByUse = [...data.colorSystems].sort((a, b) => usesOf(b.key) - usesOf(a.key));
const systemMax = Math.max(1, ...systemUses.values());

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="atlas-section">
      <Rail>{title}</Rail>
      {children}
    </section>
  );
}

type FoldProps = {
  id: string;
  title: string;
  count: number;
  forceOpen: boolean;
  children: ReactNode;
};

/** A section whose rows fold away; remembered across visits. */
function Fold({ id, title, count, forceOpen, children }: FoldProps) {
  const storeKey = `atlas.fold.${id}`;
  const [open, setOpen] = useState(() => localStorage.getItem(storeKey) === 'open');
  const shown = open || forceOpen;
  const toggle = () => {
    setOpen(!shown);
    localStorage.setItem(storeKey, shown ? 'closed' : 'open');
  };
  return (
    <section className="atlas-section">
      <h2 className="atlas-fold">
        <Button aria-expanded={shown} onClick={toggle}>
          <span aria-hidden="true">{shown ? '−' : '+'}</span>
          {title}
          <span>{count}</span>
        </Button>
      </h2>
      {shown && children}
    </section>
  );
}

const height = (n: number) => ({ height: `${(n / monthMax) * 100}%` });

type HistogramProps = { nodes: CatalogueNode[]; pick: LedgerPick; onPick: (p: LedgerPick) => void };

/** Sketches per month: outlined for everything, solid for the part that is picked. */
function Histogram({ nodes, pick, onPick }: HistogramProps) {
  const picked = useMemo(() => countByMonth(nodes), [nodes]);
  return (
    <div className="atlas-hist" role="group" aria-label="Sketches per month">
      <div className="atlas-hist-bars">
        {months.map((month) => {
          const all = corpusByMonth.get(month) ?? 0;
          const part = picked.get(month) ?? 0;
          const active = pick.kind === 'month' && pick.month === month;
          return (
            <button
              key={month}
              type="button"
              className="sys-invert"
              title={`${month.replace('-', '.')} · ${all} sketch${all === 1 ? '' : 'es'}`}
              aria-label={`${month}, ${all} sketches`}
              aria-pressed={active}
              disabled={all === 0}
              onClick={() => onPick(active ? { kind: 'all' } : { kind: 'month', month })}
            >
              {all > 0 && <span className="atlas-hist-all" style={height(all)} />}
              {part > 0 && <span className="atlas-hist-part" style={height(part)} />}
            </button>
          );
        })}
      </div>
      <div className="atlas-hist-years" aria-hidden="true">
        {months.map((month, i) =>
          month.endsWith('-01') ? (
            <span key={month} style={{ left: `${(i / months.length) * 100}%` }}>
              {month.slice(0, 4)}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

export type LedgerProps = {
  pick: LedgerPick;
  /** the sketches the pick stands for */
  nodes: CatalogueNode[];
  onPick: (p: LedgerPick) => void;
};

export function Ledger({ pick, nodes, onPick }: LedgerProps) {
  // How the pick spreads over the lists it did not come from.
  const share = (kind: LedgerPick['kind'], isIn: (n: CatalogueNode) => boolean) =>
    pick.kind === 'all' || pick.kind === kind ? undefined : nodes.filter(isIn).length;
  const toggle = (p: LedgerPick) => onPick(samePick(pick, p) ? { kind: 'all' } : p);

  return (
    <nav className="atlas-ledger" aria-label="Catalogue">
      <CountBar
        label="All sketches"
        value={data.nodes.length}
        max={data.nodes.length}
        share={pick.kind === 'all' ? undefined : nodes.length}
        pressed={pick.kind === 'all'}
        onClick={() => onPick({ kind: 'all' })}
      />

      <Section title="Made">
        <Histogram nodes={nodes} pick={pick} onPick={onPick} />
      </Section>

      <Section title="Cluster">
        {data.clusters.map((c) => (
          <CountBar
            key={c.key}
            label={c.name}
            value={c.count}
            max={clusterMax}
            share={share('cluster', (n) => n.cluster === c.key)}
            pressed={pick.kind === 'cluster' && pick.key === c.key}
            onClick={() => toggle({ kind: 'cluster', key: c.key })}
          />
        ))}
      </Section>

      <Fold
        id="threads"
        title="Threads"
        count={data.threads.length}
        forceOpen={pick.kind === 'thread'}
      >
        <List label="Threads">
          {data.threads.map((t) => (
            <Row
              key={t.key}
              meta={t.members.length}
              current={pick.kind === 'thread' && pick.key === t.key}
              onClick={() => toggle({ kind: 'thread', key: t.key })}
            >
              {t.name}
            </Row>
          ))}
        </List>
      </Fold>

      <Fold
        id="insights"
        title="Insights"
        count={data.insights.length}
        forceOpen={pick.kind === 'insight'}
      >
        <List label="Insights">
          {data.insights.map((insight, index) => (
            <Row
              key={`${insight.title}-${index}`}
              meta={INSIGHT_KIND[insight.kind] ?? insight.kind}
              current={pick.kind === 'insight' && pick.index === index}
              onClick={() => toggle({ kind: 'insight', index })}
            >
              {insight.title}
            </Row>
          ))}
        </List>
      </Fold>

      <Section title="Colour system">
        {systemsByUse.map((s) => (
          <CountBar
            key={s.key}
            label={s.name}
            value={usesOf(s.key)}
            max={systemMax}
            share={share('system', (n) => n.colorSystems.includes(s.key))}
            pressed={pick.kind === 'system' && pick.key === s.key}
            onClick={() => toggle({ kind: 'system', key: s.key })}
          />
        ))}
      </Section>
    </nav>
  );
}
