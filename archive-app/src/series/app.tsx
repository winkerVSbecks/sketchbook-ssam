/**
 * One series, end to end: its plates, every render by day, kin, threads, colour systems and
 * posts. Read-only but for starring a keeper. Renders show as thumbnails; an original file loads
 * only when it is opened in the viewer.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { usePlaceKeys, type Shortcut } from '../app/keys.ts';
import { useCopy } from '../atlas/drawer.tsx';
import { runCommand, thumbUrl } from '../atlas/model.ts';
import { useRunner, type Runner } from '../atlas/runner.ts';
import { AddToGallery } from '../galleries/add-to-gallery.tsx';
import type { Plate, Render, SeriesSummary } from '../data/work.ts';
import {
  Button,
  Code,
  ContactSheet,
  EmptyState,
  formatCount,
  Frame,
  List,
  Rail,
  Row,
  Specimen,
  TextLink,
  ToggleGroup,
} from '../system/index.ts';
import { useKeepers, useSeries, type Keepers } from './data.ts';
import { activeDays, postLine, rendersByDay, timeOf, type Slide } from './model.ts';
import { PlayError } from './play-error.tsx';
import { Colours, inAtlas, KinSheet, Threads } from './relations.tsx';
import { PlaySign, Star, Thumb } from './thumb.tsx';
import { Viewer, type Copy } from './viewer.tsx';

type Open = (slides: Slide[], start: number) => void;

const count = (n: number, one: string) => `${formatCount(n)} ${one}${n === 1 ? '' : 's'}`;

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="series-section">
      <Rail>{title}</Rail>
      {children}
    </section>
  );
}

type HeaderProps = {
  series: SeriesSummary;
  kept: number;
  latest: Plate | undefined;
  runner: Runner;
  clipboard: Copy;
};

function Header({ series, kept, latest, runner, clipboard }: HeaderProps) {
  const days = activeDays(series);
  const counts: [href: string, text: string][] = [
    ['#plates', count(series.plates.length, 'plate')],
    ['#renders', count(series.renders.length, 'render')],
    ['#renders', count(kept, 'keeper')],
    ['#posts', count(series.posts.length, 'post')],
  ];
  return (
    <header className="series-head">
      <div className="series-head-text">
        {series.label && (
          <p className="sys-numeral">
            <span className="sys-numeral-value">{series.label}</span>
          </p>
        )}
        <h1 className="sys-title">{series.id}</h1>
        {days && <p>{days[0] === days[1] ? days[0] : `${days[0]} to ${days[1]}`}</p>}
        <ul className="series-counts" aria-label="Counts">
          {counts.map(([href, text]) => (
            <li key={text}>
              <TextLink href={href}>{text}</TextLink>
            </li>
          ))}
        </ul>
        {latest && (
          <div className="series-run">
            {series.plates.length > 1 && (
              <p>Run the newest plate, {latest.name}. Open any plate below to run that one.</p>
            )}
            <List label="Copy the run command">
              <Row
                meta={clipboard.copied === runCommand(latest.id) ? 'copied' : 'copy'}
                onClick={() => clipboard.copy(runCommand(latest.id))}
              >
                {runCommand(latest.id)}
              </Row>
            </List>
            <div className="series-actions">
              <Button
                title="Run sketch (⌥-click to restart the sketch server)"
                disabled={runner.busy !== null}
                onClick={(e) => void runner.run(latest.id, e.altKey)}
              >
                {runner.busy === 'starting' ? 'Starting' : 'Play'}
              </Button>
              <AddToGallery path={latest.id} />
              {runner.server && (
                <Button disabled={runner.busy !== null} onClick={() => void runner.stop()}>
                  Stop the sketch server
                </Button>
              )}
            </div>
            <PlayError runner={runner} id={latest.id} />
            {runner.error?.id === null && (
              <p role="alert">Could not stop it. {runner.error.message}</p>
            )}
          </div>
        )}
      </div>
      {latest?.image && (
        <Frame title={latest.label} aspect={`${latest.image.width} / ${latest.image.height}`}>
          <img src={thumbUrl(latest.image.url, 1000)} alt={`${latest.name}, the newest plate`} />
        </Frame>
      )}
    </header>
  );
}

function Plates({ plates, onOpen }: { plates: Plate[]; onOpen: Open }) {
  if (plates.length === 0) {
    return (
      <EmptyState title="Nothing archived">
        These renders name a series with no sketch in the archive. <Code>npm run archive</Code> adds
        its sketches if they are still in the repo.
      </EmptyState>
    );
  }
  const slides = plates.map((plate): Slide => ({ kind: 'plate', plate }));
  return (
    <ContactSheet label="Plates, oldest first">
      {plates.map((plate, i) => (
        <Specimen
          key={plate.id}
          code={plate.label}
          title={plate.name}
          onClick={() => onOpen(slides, i)}
        >
          {plate.image ? (
            <img src={thumbUrl(plate.image.url, 480)} alt="" loading="lazy" decoding="async" />
          ) : (
            <span className="sys-label">No image</span>
          )}
        </Specimen>
      ))}
    </ContactSheet>
  );
}

type RendersProps = { renders: Render[]; keepers: Keepers; onOpen: Open };

function Renders({ renders, keepers, onOpen }: RendersProps) {
  const [show, setShow] = useState<'all' | 'keepers'>('all');
  const shown = useMemo(
    () => (show === 'all' ? renders : renders.filter((r) => keepers.kept.has(r.name))),
    [show, renders, keepers.kept],
  );
  const days = useMemo(() => rendersByDay(shown), [shown]);
  if (renders.length === 0) {
    return (
      <EmptyState title="No renders yet">
        No file in output/ is labelled with this series. Exports made since the last labelling run
        do not show here until <Code>npm run tag:output</Code> has read them. It calls a paid API.
      </EmptyState>
    );
  }
  const slides = shown.map((render): Slide => ({ kind: 'render', render }));
  const at = new Map(shown.map((r, i) => [r.name, i]));
  return (
    <>
      <div className="series-tools">
        <ToggleGroup
          label="Show"
          options={[
            { value: 'all', label: `All ${formatCount(renders.length)}` },
            { value: 'keepers', label: `Keepers ${formatCount(keepers.kept.size)}` },
          ]}
          value={show}
          onChange={setShow}
        />
      </div>
      {days.length === 0 && (
        <EmptyState title="No keepers yet">Open a render and press s to star it.</EmptyState>
      )}
      <div className="series-days">
        {days.map((day) => (
          <section key={day.key} className="series-day" aria-label={day.key}>
            <h3 className="sys-label">
              {day.key}
              <span>{count(day.renders.length, 'render')}</span>
            </h3>
            <div className="series-thumbs">
              {day.renders.map((render) => {
                const kept = keepers.kept.has(render.name);
                const when = render.ts === null ? render.name : timeOf(render.ts);
                return (
                  <button
                    key={render.name}
                    type="button"
                    className="series-thumb"
                    title={render.name}
                    aria-label={[day.key, when, render.kind, kept && 'keeper']
                      .filter(Boolean)
                      .join(', ')}
                    onClick={() => onOpen(slides, at.get(render.name) ?? 0)}
                  >
                    <Thumb name={render.name} />
                    {kept && (
                      <span className="series-sign series-sign-kept">
                        <Star filled />
                      </span>
                    )}
                    {render.kind === 'video' && (
                      <span className="series-sign series-sign-video">
                        <PlaySign />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

function Posts({ series, onOpen }: { series: SeriesSummary; onOpen: Open }) {
  if (series.posts.length === 0) {
    return (
      <EmptyState title="Never posted">
        No render labelled with this series has been picked, queued or sent.
      </EmptyState>
    );
  }
  const byName = new Map(series.renders.map((r) => [r.name, r]));
  return (
    <div className="series-posts">
      <List label="Posts">
        {series.posts.map((post, i) => {
          const render = byName.get(post.name);
          return (
            <Row
              key={`${post.draftId}-${post.name}-${i}`}
              code={render && <Thumb name={render.name} />}
              meta={postLine(post)}
              onClick={render && (() => onOpen([{ kind: 'render', render }], 0))}
            >
              {post.name}
              {!post.onDisk && ' (no longer in output/)'}
            </Row>
          );
        })}
      </List>
    </div>
  );
}

function SeriesView({ series }: { series: SeriesSummary }) {
  const keepers = useKeepers(series);
  const runner = useRunner();
  const clipboard = useCopy(series.id);
  const [viewing, setViewing] = useState<{ slides: Slide[]; start: number } | null>(null);
  const open: Open = (slides, start) => setViewing({ slides, start });
  const openPlate = (id: string) => {
    const start = series.plates.findIndex((p) => p.id === id);
    if (start >= 0)
      open(
        series.plates.map((plate): Slide => ({ kind: 'plate', plate })),
        start,
      );
  };
  return (
    <>
      <Header
        series={series}
        kept={keepers.kept.size}
        latest={series.plates.at(-1)}
        runner={runner}
        clipboard={clipboard}
      />
      <Section id="plates" title="Plates">
        <Plates plates={series.plates} onOpen={open} />
      </Section>
      <Section id="renders" title="Renders by day">
        <Renders renders={series.renders} keepers={keepers} onOpen={open} />
      </Section>
      {inAtlas(series) ? (
        <>
          {' '}
          <Section id="kin" title="Kin">
            <KinSheet series={series} />
          </Section>
          <Section id="threads" title="Threads">
            <Threads series={series} onOpenPlate={openPlate} />
          </Section>
          <Section id="colours" title="Colour systems">
            <Colours series={series} />
          </Section>
        </>
      ) : (
        <Section id="atlas" title="Kin, threads and colours">
          <EmptyState title="Not in the Atlas yet">
            The atlas-synthesis skill reads new sketches once they are archived.
          </EmptyState>
        </Section>
      )}
      <Section id="posts" title="Posts">
        <Posts series={series} onOpen={open} />
      </Section>
      {viewing && (
        <Viewer
          {...viewing}
          keepers={keepers}
          runner={runner}
          clipboard={clipboard}
          onClose={() => setViewing(null)}
        />
      )}
    </>
  );
}

/** All of them answer in the viewer: open a plate or render first. */
const SHORTCUTS: Shortcut[] = [
  [['→', 'j'], 'next plate or render, once one is open'],
  [['←', 'k'], 'previous plate or render'],
  [['s'], 'star the open render as keeper'],
  [['space'], 'play / pause video'],
  [['esc'], 'close the open plate or render'],
];

export function SeriesPage({ id }: { id: string }) {
  usePlaceKeys(SHORTCUTS);
  const { loaded, retry } = useSeries(id);
  const name = id.replace(/^sketches\//, '');
  return (
    <main className="sys series">
      {loaded.state === 'ready' && <SeriesView series={loaded.series} />}
      {loaded.state === 'unknown' && (
        <>
          <h1 className="sys-title series-lone-title">{name}</h1>
          <EmptyState
            title="Nothing here yet"
            action={<TextLink href="/works">See every series in Works</TextLink>}
          >
            No sketch of this series is archived and no render is labelled with it.
          </EmptyState>
        </>
      )}
      {loaded.state === 'failed' && (
        <>
          <h1 className="sys-title series-lone-title">{name}</h1>
          <EmptyState
            title="Could not load this series"
            action={<Button onClick={retry}>Try again</Button>}
          >
            {loaded.message}
          </EmptyState>
        </>
      )}
    </main>
  );
}
