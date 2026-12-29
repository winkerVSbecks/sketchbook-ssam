import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  Button,
  Code,
  ContactSheet,
  CountBar,
  Dialog,
  EmptyState,
  Field,
  Frame,
  KeyHint,
  LinkThrough,
  List,
  Masthead,
  Nav,
  Numeral,
  Panel,
  Placard,
  PlateNumber,
  Rail,
  Row,
  Setting,
  Specimen,
  Table,
  TextArea,
  TextInput,
  TextLink,
  ToggleGroup,
  Wipe,
} from './primitives.tsx';
import type { Column } from './primitives.tsx';
import './styleguide.css';

const places = [
  { id: 'desk', label: 'Desk', href: '#desk' },
  { id: 'renders', label: 'Renders', href: '#renders' },
  { id: 'works', label: 'Works', href: '#works' },
  { id: 'series', label: 'Series', href: '#series' },
  { id: 'posts', label: 'Posts', href: '#posts' },
];

const inks = [
  { name: 'Ink Black', hex: '#000000', ground: '--sys-ink', type: '--sys-paper' },
  { name: 'Gallery White', hex: '#FFFFFF', ground: '--sys-paper', type: '--sys-ink' },
  { name: 'Tube Black', hex: '#030712', ground: '--sys-tube', type: '--sys-paper' },
];

const voices = [
  { name: 'Recursive', use: 'Text', family: '--sys-text' },
  { name: 'Departure Mono', use: 'Labels and numbers', family: '--sys-label' },
  { name: 'MEK Sans', use: 'Wordmark and large numerals', family: '--sys-display' },
];

type Sample = { id: string; n: number; name: string; works: number; keepers: number };

// Placeholder figures: the specimen never reads the archive.
const samples: Sample[] = [
  { id: 'punjab-fields', n: 1, name: 'punjab-fields', works: 24, keepers: 61 },
  { id: 'nalee', n: 2, name: 'nalee', works: 18, keepers: 40 },
  { id: 'domain-polygon', n: 3, name: 'domain-polygon', works: 9, keepers: 12 },
];

const columns: Column<Sample>[] = [
  {
    key: 'n',
    label: 'No.',
    render: ({ n }) => <PlateNumber n={n} prefix="S" digits={3} />,
  },
  { key: 'name', label: 'Series', render: ({ name }) => name },
  { key: 'works', label: 'Works', numeric: true, render: ({ works }) => works },
  { key: 'keepers', label: 'Keepers', numeric: true, render: ({ keepers }) => keepers },
];

function Section({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section className="sys-guide-section">
      <Rail>{title}</Rail>
      <p className="sys-guide-note">{note}</p>
      {children}
    </section>
  );
}

const scale = [
  { role: 'Identity', set: '30/45', token: '--sys-type-identity', line: 'Plates & proofs' },
  { role: 'Title', set: '28/38', token: '--sys-type-title', line: 'Folding a line in half' },
  { role: 'Subtitle', set: '22/32', token: '--sys-type-subtitle', line: 'What the pen does next' },
  { role: 'Lead', set: '18/28', token: '--sys-type-lead', line: 'A ruler, a rule, a machine.' },
  { role: 'Text', set: '16/26', token: '--sys-type-text', line: 'Each sheet is drawn once.' },
  { role: 'Row title', set: '16/24', token: '--sys-type-row', line: 'A dry pen is a texture' },
  {
    role: 'Label',
    set: '14/20',
    token: '--sys-type-label',
    line: 'WORKS ON PAPER',
    tracking: 'var(--sys-tracking)',
  },
  { role: 'Caption', set: '14/17.5', token: '--sys-type-caption', line: 'TIDE TABLE' },
  { role: 'Code', set: '12/16', token: '--sys-type-code', line: 'D07' },
];

/** Stands in for a work: ruled squares, so the specimen needs no image. */
const plate = (turn: number) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 90"><path fill="#fff" d="M0 0h90v90H0z"/><g fill="none" stroke="#000" stroke-width="2" transform="rotate(${turn * 90} 45 45)">${[10, 22, 34, 46, 58, 70, 82].map((r) => `<circle r="${r}"/>`).join('')}</g></svg>`,
  )}`;

/** The three states a link can be in; hover or tab to see the second. */
function Links() {
  return (
    <div className="sys-guide-links">
      <span>
        <TextLink href="#prose">pen plotter</TextLink>
      </span>
      <span>
        <TextLink href="#code">
          <Code>seed(7)</Code>
        </TextLink>
      </span>
      <Nav
        label="Example"
        current="index"
        places={[
          { id: 'index', label: 'Index', href: '#index' },
          { id: 'plates', label: 'Plates', href: '#plates' },
        ]}
      />
      <LinkThrough href="#proofs">See the proofs →</LinkThrough>
    </div>
  );
}

type Paper = 'a5' | 'a4' | 'a3';

function PlotSettings({ id }: { id: string }) {
  const [paper, setPaper] = useState<Paper>('a5');
  return (
    <>
      <p>The pen needs about forty minutes. Leave the lid open and the cat elsewhere.</p>
      <Setting code="S01" label="Paper">
        <ToggleGroup<Paper>
          label="Paper"
          value={paper}
          onChange={setPaper}
          options={[
            { value: 'a5', label: 'A5' },
            { value: 'a4', label: 'A4' },
            { value: 'a3', label: 'A3' },
          ]}
        />
      </Setting>
      <Setting code="S02" label="Seed" htmlFor={id}>
        <TextInput id={id} defaultValue="40417" autoComplete="off" />
      </Setting>
      <Setting code="S03" label="Note" htmlFor={`${id}-note`}>
        <TextArea id={`${id}-note`} defaultValue={'Black pen first.\nThen the blue.'} />
      </Setting>
    </>
  );
}

type Grouping = 'day' | 'series' | 'month';

/** Every primitive, drawn by the real components on their own ground. */
export function Styleguide() {
  const [grouping, setGrouping] = useState<Grouping>('day');
  const [picked, setPicked] = useState('nalee');
  const [plotting, setPlotting] = useState(false);
  const most = Math.max(...samples.map(({ works }) => works));

  return (
    <div className="sys sys-guide">
      <Masthead
        wordmark="Sketchbook"
        href="#top"
        places={places}
        current="works"
        counts={[
          { label: 'new', value: 38, href: '#renders' },
          { label: 'days queued', value: 6, href: '#posts' },
        ]}
      />
      <main className="sys-guide-body">
        <Placard as="h1">Style guide</Placard>
        <p className="sys-guide-lead">
          Three inks, three voices, one interaction. Colour and motion come from the work. Figures
          on this page are placeholders.
        </p>

        <Section title="Inks" note="Nothing in the chrome uses another colour.">
          <div className="sys-guide-grid">
            {inks.map(({ name, hex, ground, type }) => (
              <div
                key={name}
                className="sys-guide-swatch sys-label"
                style={{ background: `var(${ground})`, color: `var(${type})` }}
              >
                {name}
                <br />
                {hex}
              </div>
            ))}
          </div>
        </Section>

        <Section title="Voices" note="Hierarchy comes from size and placement, never weight.">
          <List>
            {voices.map(({ name, use, family }) => (
              <li key={name}>
                <p className="sys-guide-voice" style={{ fontFamily: `var(${family})` }}>
                  {name}
                </p>
                <div className="sys-row">
                  <span className="sys-row-body">
                    <span className="sys-row-title">{use}</span>
                    <span style={{ fontFamily: `var(${family})` }}>0123456789</span>
                  </span>
                </div>
              </li>
            ))}
          </List>
        </Section>

        <Section title="Type scale" note="Every size in use, largest first.">
          <List>
            {scale.map(({ role, set, token, line, tracking }) => (
              <Row key={role} code={set} meta={role}>
                <span style={{ font: `var(${token})`, letterSpacing: tracking }}>{line}</span>
              </Row>
            ))}
          </List>
        </Section>

        <Section
          title="Numerals"
          note="A large numeral heads each place. A plate number names a work."
        >
          <Numeral value={1204} label="Works" />
          <div
            className="sys-guide-line"
            style={{ marginTop: '2rem', paddingLeft: 'var(--sys-axis)' }}
          >
            <PlateNumber n={7} />
            <PlateNumber n={446} />
            <PlateNumber n={12} prefix="S" digits={3} />
          </div>
        </Section>

        <Section
          title="Controls"
          note="Hover or tab to a control and it inverts. What is chosen stays filled; the keyboard adds an underline."
        >
          <div className="sys-guide-line">
            <ToggleGroup<Grouping>
              label="Group by"
              value={grouping}
              onChange={setGrouping}
              options={[
                { value: 'day', label: 'Day' },
                { value: 'series', label: 'Series' },
                { value: 'month', label: 'Month' },
              ]}
            />
            <Button>Copy command</Button>
            <Button disabled>Unavailable</Button>
            <span>
              Read the <TextLink href="https://varun.ca/colophon/">colophon</TextLink> for the
              source of these rules.
            </span>
          </div>
          <div className="sys-guide-line">
            <KeyHint keys={['/']}>Search</KeyHint>
            <KeyHint keys={['g', 'r']}>Go to Renders</KeyHint>
            <KeyHint keys={['esc']}>Step back</KeyHint>
          </div>
        </Section>

        <Section
          title="Links"
          note="Links swap at once. Only a label that leads through to more fills by a wipe."
        >
          <Links />
          <div className="sys-on-tube">
            <Links />
          </div>
        </Section>

        <Section title="Frame" note="Work hangs in a window. The frame sits on the grid edge.">
          <div className="sys-guide-grid">
            <Frame title="Titled" aspect="1 / 1" footer="Footer row">
              {null}
            </Frame>
            <Frame aspect="1 / 1">{null}</Frame>
            <Frame title="A long title is cut to one line, however long it runs" aspect="1 / 1">
              {null}
            </Frame>
          </div>
        </Section>

        <Section
          title="Contact sheet"
          note="Hover fills the caption. The keyboard fills the mat as well."
        >
          <ContactSheet label="Plates">
            {['Tide table', 'Seed drill', 'Loose weave'].map((title, i) => (
              <Specimen
                key={title}
                code={<PlateNumber n={i + 1} prefix="D" digits={2} />}
                title={title}
                href="#plate"
              >
                <img src={plate(i)} alt="" />
              </Specimen>
            ))}
            <Specimen code="D04" title="All plates" href="#plates">
              <Wipe>31 plates →</Wipe>
            </Specimen>
          </ContactSheet>
        </Section>

        <Section title="List" note="A row is a link, a button or plain text.">
          <List label="Series">
            {samples.map(({ id, n, name, works }) => (
              <Row
                key={id}
                code={<PlateNumber n={n} prefix="S" digits={3} />}
                meta={`${works} works`}
                current={id === picked}
                onClick={() => setPicked(id)}
              >
                {name}
              </Row>
            ))}
          </List>
        </Section>

        <Section title="Table" note="A linked row is one tab stop, and inverts whole.">
          <Table
            columns={columns}
            rows={samples}
            rowKey={({ id }) => id}
            rowHref={({ id }) => `#${id}`}
          />
        </Section>

        <Section
          title="Count bars"
          note="Length is the count. With a pick, the solid part is the pick's share of it."
        >
          <div className="sys-guide-grid">
            <div>
              {samples.map(({ id, name, works }) => (
                <CountBar
                  key={id}
                  label={name}
                  value={works}
                  max={most}
                  pressed={id === picked}
                  onClick={() => setPicked(id)}
                />
              ))}
            </div>
            <div>
              {samples.map(({ id, name, works }, i) => (
                <CountBar key={id} label={name} value={works} max={most} share={i * 4} />
              ))}
            </div>
          </div>
        </Section>

        <Section title="Field" note="One ruled row. The name fills while you type.">
          <form className="sys-guide-narrow" onSubmit={(event) => event.preventDefault()}>
            <Field label="Email" type="email" action={<Button type="submit">Subscribe</Button>} />
          </form>
        </Section>

        <Section title="Panel and dialog" note="Settings share one set of columns.">
          <div className="sys-guide-narrow">
            <Panel
              title="Plot this plate"
              actions={
                <>
                  <Button>Cancel</Button>
                  <Button onClick={() => setPlotting(true)}>Open as dialog →</Button>
                </>
              }
            >
              <PlotSettings id="panel-seed" />
            </Panel>
          </div>
          {plotting && (
            <Dialog
              title="Plot this plate"
              onClose={() => setPlotting(false)}
              actions={<Button onClick={() => setPlotting(false)}>Close</Button>}
            >
              <PlotSettings id="dialog-seed" />
            </Dialog>
          )}
        </Section>

        <Section title="Empty state" note="Says what is missing and what would fill it.">
          <EmptyState title="No keepers yet" action={<Button>Open Renders</Button>}>
            Press <KeyHint keys={['s']} /> on a render to star it, or run{' '}
            <Code>npm run archive -- --dry-run</Code> to see what is waiting.
          </EmptyState>
        </Section>
      </main>
    </div>
  );
}
