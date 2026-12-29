/**
 * "Add to gallery", for any place that shows a sketch: a button that opens the list of galleries.
 * `path` is a sketch id, a folder or a page, as in `galleries.json`.
 */
import { useState } from 'react';
import { Button, Dialog, Field, List, Row } from '../system/index.ts';
import { useGalleries } from './client.ts';
import { normalizePath, type Change } from './model.ts';
import './galleries.css';

export type AddToGalleryProps = { path: string };

export function AddToGallery({ path }: AddToGalleryProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Add to gallery</Button>
      {open && (
        // Places listen for keys on `window`; none pressed in here are theirs.
        <div className="gal-picker" onKeyDown={(e) => e.stopPropagation()}>
          <Picker path={path} onClose={() => setOpen(false)} />
        </div>
      )}
    </>
  );
}

function Picker({ path, onClose }: AddToGalleryProps & { onClose: () => void }) {
  const { view, error, change, reload } = useGalleries();
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState('');
  const galleries = view?.file.galleries ?? [];

  const make = async (next: Change, done: string) => {
    const refused = await change(next);
    setStatus(refused ?? done);
    return refused === null;
  };

  return (
    <Dialog
      title="Add to gallery"
      onClose={onClose}
      actions={
        <>
          {!view && error !== null && <Button onClick={reload}>Read it again</Button>}
          <Button onClick={onClose}>Done</Button>
        </>
      }
    >
      <p>{path}</p>
      {view && (
        <>
          <List label="Galleries">
            {galleries.map(({ id, title: name, entries }) => {
              const has = entries.some((e) => normalizePath(e.path) === normalizePath(path));
              return (
                <Row
                  key={id}
                  current={has}
                  meta={has ? 'added' : 'add'}
                  onClick={() =>
                    has
                      ? setStatus(`Already in ${name}.`)
                      : void make({ op: 'add', id, path }, `Added to ${name}.`)
                  }
                >
                  {name}
                </Row>
              );
            })}
          </List>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const name = title.trim();
              if (!name) return;
              const done = `Created ${name} with this in it.`;
              if (await make({ op: 'create', title: name, path }, done)) setTitle('');
            }}
          >
            <Field
              label="New"
              placeholder="Title of a new gallery"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              action={<Button type="submit">Create</Button>}
            />
          </form>
        </>
      )}
      <p role="status">
        {status || error || (view ? 'Pick a gallery.' : 'Reading galleries.json.')}
      </p>
    </Dialog>
  );
}
