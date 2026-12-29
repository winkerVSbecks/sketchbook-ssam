/** One gallery: its plates in order, the ways to open it live, and the entry being edited. */
import { useId, useRef, useState } from 'react';
import {
  Button,
  ContactSheet,
  EmptyState,
  Field,
  List,
  Mark,
  Panel,
  Path,
  Rail,
  Row,
  Specimen,
  TextLink,
} from '../system/index.ts';
import { useCopied, type Galleries } from './client.ts';
import { plates, sized } from './corpus.ts';
import { EntryPanel } from './entry-panel.tsx';
import { isPage, type Entry, type Gallery, type TextField } from './model.ts';
import { dropDrafts, SavedText } from './saved-text.tsx';

/** `sketches/jali/hankin` → `jali/hankin`; `/found-compositions/` → `found-compositions`. */
const shortName = (path: string) => path.replace(/^\/?sketches\/|^\/|\/$/g, '');

/** What stands for an entry: its archived picture, up to four of a folder's, or words. */
function Plates({ path, shows }: { path: string; shows: string[] }) {
  if (shows.length === 0) return <span className="gal-words sys-label">Missing</span>;
  const images = shows.flatMap((id) => plates.get(id)?.image ?? []);
  if (images.length === 0) {
    const words = isPage(path) ? 'Standalone page' : 'Not archived yet';
    return <span className="gal-words sys-label">{words}</span>;
  }
  if (shows.length === 1) return <img src={sized(images[0]!.url, 480)} alt="" loading="lazy" />;
  return (
    <span className="gal-folder">
      {images.slice(0, 4).map(({ url }) => (
        <img key={url} src={sized(url, 240)} alt="" loading="lazy" />
      ))}
    </span>
  );
}

const DEV_SERVER = 'http://localhost:5173';

export type GallerySectionProps = {
  gallery: Gallery;
  resolved: Record<string, string[]>;
  change: Galleries['change'];
};

export function GallerySection({ gallery, resolved, change }: GallerySectionProps) {
  const { id, title, note = '', entries } = gallery;
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const { copied, copy } = useCopied();
  const root = useRef<HTMLElement>(null);
  const optionsId = useId();
  const entry = entries.find((e) => e.path === selected);
  const live = `/gallery.html?set=${id}`;
  const command = `npm run dev -- --open "${live}"`;

  const text = (field: TextField) => ({
    draftKey: `${id} ${field}`,
    onSave: (value: string, was: string) => change({ op: 'set-gallery', id, field, value, was }),
  });

  const add = async () => {
    const path = adding.trim();
    if (!path) return;
    const refused = await change({ op: 'add', id, path });
    setNotice(refused);
    if (refused === null) setAdding('');
  };

  const remove = async ({ path }: Entry) => {
    const refused = await change({ op: 'remove', id, path });
    setNotice(refused);
    if (refused !== null) return;
    dropDrafts(`${id} ${path} `);
    setSelected(null);
    // The button that had focus is gone; stay with this gallery.
    root.current?.querySelector<HTMLElement>('button')?.focus();
  };

  const codeOf = (e: Entry, i: number) =>
    e.date ? e.date.slice(5).replace('-', '.') : String(i + 1).padStart(2, '0');

  return (
    <section className="gal-set" ref={root} aria-label={title}>
      <Rail>{title}</Rail>
      {note && <p className="gal-note">{note}</p>}
      <div className="gal-head">
        <Button aria-expanded={editing} onClick={() => setEditing(!editing)}>
          {editing ? 'Done' : 'Rename or annotate'}
        </Button>
        <TextLink href={`${DEV_SERVER}${live}`} target="_blank" rel="noreferrer">
          Open live
        </TextLink>
        <span>while npm run dev is running, or start it with</span>
        <List label="Command to open it live">
          <Row meta={copied === command ? 'copied' : 'copy'} onClick={() => copy(command)}>
            {command}
          </Row>
        </List>
      </div>

      {editing && (
        <Panel
          title={id}
          actions={
            entries.length === 0 && (
              <Button onClick={async () => setNotice(await change({ op: 'delete', id }))}>
                Delete this gallery
              </Button>
            )
          }
        >
          <SavedText label="Title" saved={title} {...text('title')} />
          <SavedText label="Private note" saved={note} {...text('note')} />
        </Panel>
      )}

      {entries.length === 0 ? (
        <EmptyState title="No entries yet.">
          Add one below, or with Add to gallery on a sketch in Works.
        </EmptyState>
      ) : (
        <ContactSheet label={`${title}, in order`}>
          {entries.map((e, i) => {
            const shows = resolved[e.path] ?? [];
            return (
              <Specimen
                key={e.path}
                code={codeOf(e, i)}
                title={
                  <>
                    {e.path === selected && <Mark on />} <Path>{shortName(e.path)}</Path>
                    {shows.length > 1 && ` (${shows.length})`}
                  </>
                }
                onClick={() => setSelected(e.path === selected ? null : e.path)}
              >
                <Plates path={e.path} shows={shows} />
              </Specimen>
            );
          })}
        </ContactSheet>
      )}

      {notice && (
        <p className="gal-notice" role="alert">
          {notice}
        </p>
      )}

      {entry && (
        <EntryPanel
          key={entry.path}
          gallery={gallery}
          entry={entry}
          shows={resolved[entry.path] ?? []}
          change={change}
          onNotice={setNotice}
          onRemove={() => void remove(entry)}
        />
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <Field
          label="Entry"
          placeholder="Path of a sketch, folder or page"
          list={optionsId}
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
          action={<Button type="submit">Add</Button>}
        />
        <datalist id={optionsId}>
          {adding.length > 1 &&
            [...plates.keys()]
              .filter((path) => path.includes(adding))
              .slice(0, 50)
              .map((path) => <option key={path} value={path} />)}
        </datalist>
      </form>
    </section>
  );
}
