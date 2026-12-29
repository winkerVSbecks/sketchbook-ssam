/**
 * A text of `galleries.json`, edited in place and saved when its field is left. What is typed
 * survives a refused save, a reload of the file and a visit to another place, until it is saved
 * or given up.
 */
import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { Button, Setting, TextInput } from '../system/index.ts';

type Draft = { value: string; was: string; refused?: string };

/** Unsaved text by field. Outside React, so leaving the place does not lose it. */
const drafts = new Map<string, Draft>();

window.addEventListener('beforeunload', (e) => {
  if (drafts.size > 0) e.preventDefault();
});

/** Forget what was typed for an entry or gallery that is gone. */
export function dropDrafts(prefix: string): void {
  for (const key of drafts.keys()) if (key.startsWith(prefix)) drafts.delete(key);
}

export type SavedTextProps = {
  /** names the text across the whole file */
  draftKey: string;
  label: string;
  /** what the file holds now */
  saved: string;
  kind?: 'line' | 'lines' | 'date';
  /** Gives why it was refused, or null once written. */
  onSave: (value: string, was: string) => Promise<string | null>;
  /** The text as it stands, saved or not. */
  onText?: (value: string) => void;
};

export function SavedText(props: SavedTextProps) {
  const { draftKey, label, saved, kind = 'line', onSave, onText } = props;
  const id = useId();
  const [draft, setDraftState] = useState(() => drafts.get(draftKey));
  const value = draft?.value ?? saved;

  const setDraft = (next: Draft | undefined) => {
    if (next) drafts.set(draftKey, next);
    else drafts.delete(draftKey);
    setDraftState(next);
  };

  useEffect(() => onText?.(value), [onText, value]);

  const save = async (from: Draft) => {
    if (from.value === from.was) return setDraft(undefined);
    const refused = await onSave(from.value, from.was);
    // Typing went on while it was being saved: what was saved is the new starting point.
    const now = drafts.get(draftKey);
    if (now && now.value !== from.value) {
      return setDraft(refused === null ? { value: now.value, was: from.value } : now);
    }
    return setDraft(refused === null ? undefined : { ...from, refused });
  };

  const field = {
    id,
    value,

    onChange: (e: { target: { value: string } }) =>
      setDraft({ value: e.target.value, was: draft?.was ?? saved, refused: draft?.refused }),
    // After a refusal, only the buttons below decide which text wins.
    onBlur: () => {
      if (draft && draft.refused === undefined) void save(draft);
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      const done = e.key === 'Escape' || (e.key === 'Enter' && (kind !== 'lines' || e.metaKey));
      if (done && !e.nativeEvent.isComposing) e.currentTarget.blur();
    },
  };

  return (
    <Setting label={label} htmlFor={id}>
      {kind === 'lines' ? (
        <textarea className="sys-input gal-lines" rows={3} {...field} />
      ) : (
        <TextInput type={kind === 'date' ? 'date' : 'text'} {...field} />
      )}
      {draft?.refused !== undefined && (
        <div className="gal-refused" role="alert">
          <p>Not saved. {draft.refused}</p>
          <Button onClick={() => void save({ value: draft.value, was: saved })}>Save mine</Button>
          <Button onClick={() => setDraft(undefined)}>Use the file’s</Button>
        </div>
      )}
    </Setting>
  );
}
