/** One entry of a gallery, opened under its strip to be moved, dated and written about. */
import { useState } from 'react';
import { Button, Panel, Setting, TextLink } from '../system/index.ts';
import { useCopied, type Galleries } from './client.ts';
import { plates } from './corpus.ts';
import type { Entry, EntryField, Gallery } from './model.ts';
import { SavedText } from './saved-text.tsx';

export type EntryPanelProps = {
  gallery: Gallery;
  entry: Entry;
  /** the sketches or page behind it; empty when it is missing */
  shows: string[];
  change: Galleries['change'];
  /** Reports why a move was refused, or null once made. */
  onNotice: (message: string | null) => void;
  onRemove: () => void;
};

export function EntryPanel(props: EntryPanelProps) {
  const { gallery, entry, shows, change, onNotice, onRemove } = props;
  const { id, entries } = gallery;
  const { path } = entry;
  const [caption, setCaption] = useState(entry.caption ?? '');
  const [removing, setRemoving] = useState(false);
  const { copied, copy } = useCopied();
  const at = entries.indexOf(entry);
  const missing = shows.length === 0;
  const worksId = shows.find((s) => plates.has(s));

  const move = async (before: string | null) =>
    onNotice(await change({ op: 'move', id, path, before }));
  const text = (field: EntryField) => ({
    draftKey: `${id} ${path} ${field}`,
    saved: entry[field] ?? '',
    onSave: (value: string, was: string) =>
      change({ op: 'set-entry', id, path, field, value, was }),
  });

  const remove = (
    <Button
      onClick={() => {
        // Its words go with it, so ask once more when there are any.
        if (!removing && (entry.note || caption)) setRemoving(true);
        else onRemove();
      }}
    >
      {removing ? 'Remove, with its text?' : 'Remove'}
    </Button>
  );

  if (missing) {
    return (
      <Panel title={path} actions={remove}>
        <p>
          Nothing in the repo has this path any more. If it was renamed, correct the path in
          galleries.json; its date, note and caption are still there.
        </p>
      </Panel>
    );
  }
  return (
    <Panel
      title={path}
      actions={
        <>
          <Button disabled={at === 0} onClick={() => void move(entries[at - 1]?.path ?? null)}>
            Earlier
          </Button>
          <Button
            disabled={at === entries.length - 1}
            onClick={() => void move(entries[at + 2]?.path ?? null)}
          >
            Later
          </Button>
          {remove}
          <Button disabled={!caption} onClick={() => copy(caption)}>
            {copied !== null && copied === caption ? 'Copied' : 'Copy caption'}
          </Button>
        </>
      }
    >
      <SavedText label="Date" kind="date" {...text('date')} />
      <SavedText label="Private note" {...text('note')} />
      <SavedText label="Caption" kind="lines" onText={setCaption} {...text('caption')} />
      {worksId && (
        <Setting label="See">
          <div className="gal-see">
            <TextLink href={`/works#sel=${encodeURIComponent(worksId)}`}>In Works</TextLink>
          </div>
        </Setting>
      )}
    </Panel>
  );
}
