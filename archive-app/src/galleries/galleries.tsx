/** The Galleries place: every named set in `galleries.json`, to look at, open live and edit. */
import { useState } from 'react';
import { Button, Code, EmptyState, Field, Numeral } from '../system/index.ts';
import { useGalleries } from './client.ts';
import { GallerySection } from './gallery-section.tsx';
import './galleries.css';

/** Parser and network messages come without a full stop; more text follows them here. */
const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

export function GalleriesPlace() {
  const { view, error, change, reload } = useGalleries();
  const [title, setTitle] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const create = async () => {
    if (!title.trim()) return;
    const refused = await change({ op: 'create', title });
    setNotice(refused);
    if (refused === null) setTitle('');
  };

  if (!view) {
    return (
      <main className="sys gal">
        {error !== null && (
          <EmptyState
            title="The galleries cannot be shown."
            action={<Button onClick={reload}>Read it again</Button>}
          >
            {sentence(error)} The app leaves the file alone until it can read it.
          </EmptyState>
        )}
      </main>
    );
  }

  const { galleries } = view.file;
  return (
    <main className="sys gal">
      <header className="gal-top">
        <Numeral
          value={galleries.length}
          label={galleries.length === 1 ? 'gallery' : 'galleries'}
        />
        <div>
          <p>
            Named sets of sketches, in order. They live in <Code>galleries.json</Code>, which you
            can also edit by hand.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void create();
            }}
          >
            <Field
              label="New gallery"
              placeholder="Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              action={<Button type="submit">Create</Button>}
            />
          </form>
          {(notice ?? error) && <p role="alert">{notice ?? error}</p>}
        </div>
      </header>
      {galleries.map((gallery) => (
        <GallerySection
          key={gallery.id}
          gallery={gallery}
          resolved={view.resolved}
          change={change}
        />
      ))}
    </main>
  );
}
