/**
 * The Desk: what changed since the last visit, and what needs doing. It shows commands and copies
 * them; nothing here renders, uploads, labels or schedules.
 */
import { useEffect, useState } from 'react';
import type { StaleSketch } from '../data/status.ts';
import {
  Button,
  Code,
  ContactSheet,
  CountBar,
  EmptyState,
  LinkThrough,
  List,
  Numeral,
  Rail,
  Row,
  Specimen,
} from '../system/index.ts';
import { fetchDesk, type DeskData } from './api.ts';
import {
  activity,
  archiveItem,
  atlasItem,
  labelsItem,
  plural,
  postDay,
  queueItem,
  REASONS,
  rendersSince,
  renderStamp,
  sinceLabel,
  type Command,
  type Item,
} from './desk.ts';
import { useFresh } from './use-fresh.ts';
import './desk.css';

const SHOWN_RENDERS = 16;
const SHOWN_SKETCHES = 8;

const renderHref = (name: string) => `/renders#${encodeURIComponent(name)}`;

function Thumb({ name }: { name: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <span className="desk-no-thumb">No preview</span>
  ) : (
    <img
      src={`/thumbs/${encodeURIComponent(name)}`}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

const COPY_LABEL = { idle: 'Copy', copied: 'Copied', failed: 'Not copied' };

function CommandLine({ text, note }: Command) {
  const [state, setState] = useState<keyof typeof COPY_LABEL>('idle');
  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => setState('idle'), 2000);
    return () => clearTimeout(timer);
  }, [state]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
  };
  return (
    <div className="desk-command">
      <div className="desk-command-line">
        <Code>{text}</Code>
        <Button onClick={copy} aria-label={`Copy ${text}`}>
          {COPY_LABEL[state]}
        </Button>
      </div>
      {note && <p>{note}</p>}
      <span className="desk-spoken" role="status">
        {state === 'idle' ? '' : COPY_LABEL[state]}
      </span>
    </div>
  );
}

function Says({ item }: { item: Item }) {
  return (
    <>
      <p className="sys-lead">{item.says}</p>
      {item.commands.map((command) => (
        <CommandLine key={command.text} {...command} />
      ))}
    </>
  );
}

function StaleSketches({ sketches }: { sketches: StaleSketch[] }) {
  const [all, setAll] = useState(false);
  const hidden = sketches.length - SHOWN_SKETCHES;
  return (
    <>
      <List label="Sketches to archive">
        {(all ? sketches : sketches.slice(0, SHOWN_SKETCHES)).map(({ id, reason }) => (
          <Row key={id} meta={REASONS[reason]}>
            {id.replace(/^sketches\//, '')}
          </Row>
        ))}
      </List>
      {hidden > 0 && (
        <Button aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show ${hidden} more`}
        </Button>
      )}
    </>
  );
}

function NewRenders({ status, names }: DeskData) {
  const { since } = status.renders;
  if (!since) {
    return <p className="sys-lead">First visit. New renders are counted from here on.</p>;
  }
  const label = sinceLabel(since.at, status.now);
  const fresh = rendersSince(names, since.at);
  if (fresh.length === 0) {
    return <p className="sys-lead">Nothing new since your last visit, {label}.</p>;
  }
  return (
    <>
      <Numeral
        value={fresh.length}
        label={`new ${fresh.length === 1 ? 'render' : 'renders'} since ${label}`}
      />
      <ContactSheet label="New renders">
        {fresh.slice(0, SHOWN_RENDERS).map((name) => (
          <Specimen key={name} title={renderStamp(name)} href={renderHref(name)}>
            <Thumb name={name} />
          </Specimen>
        ))}
      </ContactSheet>
      {fresh.length > SHOWN_RENDERS && (
        <LinkThrough href={renderHref(fresh.at(-1)!)}>See all from the first →</LinkThrough>
      )}
    </>
  );
}

function Loaded(data: DeskData) {
  const { status, names, keepers } = data;
  const upcoming = status.queue?.upcoming ?? [];
  const months = activity(names, keepers, new Date(status.now));
  const busiest = Math.max(...months.map((m) => m.renders));
  const total = months.reduce((sum, m) => sum + m.renders, 0);
  const kept = months.reduce((sum, m) => sum + m.kept, 0);
  const stale = status.archive?.stale ?? [];
  return (
    <>
      <section className="desk-section">
        <Rail>New renders</Rail>
        <NewRenders {...data} />
      </section>
      <div className="desk-columns">
        <section className="desk-section">
          <Rail>To archive</Rail>
          <Says item={archiveItem(status)} />
          {stale.length > 0 && <StaleSketches sketches={stale} />}
        </section>
        <section className="desk-section">
          <Rail>Atlas</Rail>
          <Says item={atlasItem(status)} />
        </section>
        <section className="desk-section">
          <Rail>Series labels</Rail>
          <Says item={labelsItem(status)} />
        </section>
      </div>
      <section className="desk-section">
        <Rail>Next posts</Rail>
        <Says item={queueItem(status)} />
        {upcoming.length > 0 && (
          <ContactSheet label="Next posts">
            {upcoming.map(({ name, publishAt }) => (
              <Specimen key={publishAt + name} title={postDay(publishAt)} href={renderHref(name)}>
                <Thumb name={name} />
              </Specimen>
            ))}
          </ContactSheet>
        )}
      </section>
      <section className="desk-section">
        <Rail>Activity by month</Rail>
        {total === 0 ? (
          <p className="sys-lead">No renders in the last twelve months.</p>
        ) : (
          <>
            <p className="sys-lead">
              {plural(total, 'render')} in twelve months. The filled part is the{' '}
              {plural(kept, 'keeper')}.
            </p>
            <div>
              {months.map((m) => (
                <CountBar
                  key={m.key}
                  label={m.label}
                  value={m.renders}
                  share={m.kept}
                  max={busiest}
                />
              ))}
            </div>
          </>
        )}
      </section>
    </>
  );
}

export function Desk() {
  const { data, failed, retry } = useFresh(fetchDesk);
  return (
    <main className="sys desk">
      <h1 className="desk-spoken">Desk</h1>
      {data ? (
        <Loaded {...data} />
      ) : (
        failed && (
          <EmptyState
            title="The Desk did not load"
            action={<Button onClick={retry}>Try again</Button>}
          >
            The companion server did not answer. Check that it is still running.
          </EmptyState>
        )
      )}
    </main>
  );
}
