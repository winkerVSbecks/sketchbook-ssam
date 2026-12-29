/** The browser's side of `galleries.json`: what it holds now, and changes to it. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Change } from './model.ts';
import type { GalleriesReply, GalleriesView } from './server/store.ts';

export type Galleries = {
  view: GalleriesView | null;
  /** why there is nothing to show, once loading has failed */
  error: string | null;
  /** Makes one change. Gives why it was refused, or null when it was written. */
  change: (change: Change) => Promise<string | null>;
  reload: () => void;
};

export const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function request(init?: RequestInit): Promise<GalleriesReply> {
  const res = await fetch('/api/galleries', init);
  const data = (await res.json()) as Partial<GalleriesView> & { error?: string };
  if (data.file === undefined) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as GalleriesReply;
}

export function useGalleries(): Galleries {
  const [state, setState] = useState<Pick<Galleries, 'view' | 'error'>>({
    view: null,
    error: null,
  });
  /** Only the newest answer counts: a slow read must not undo what a write has shown. */
  const asked = useRef(0);

  const show = useCallback((turn: number, reply: GalleriesReply) => {
    if (turn !== asked.current) return;
    setState(reply.file ? { view: reply, error: null } : { view: null, error: reply.error });
  }, []);

  const reload = useCallback(() => {
    const turn = ++asked.current;
    request().then(
      (reply) => show(turn, reply),
      (err: unknown) => {
        if (turn === asked.current) setState((s) => ({ ...s, error: messageOf(err) }));
      },
    );
  }, [show]);

  // The file is also edited by hand, so look again on every return to the window.
  useEffect(() => {
    reload();
    window.addEventListener('focus', reload);
    return () => window.removeEventListener('focus', reload);
  }, [reload]);

  const change = useCallback(
    async (next: Change) => {
      const turn = ++asked.current;
      try {
        const reply = await request({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(next),
          // A field saves as it loses focus, which may be because the page is closing.
          keepalive: true,
        });
        show(turn, reply);
        return reply.error ?? null;
      } catch (err) {
        return messageOf(err);
      }
    },
    [show],
  );

  return { ...state, change, reload };
}

/** Copies text, and remembers which was copied last until something else is shown. */
export function useCopied(): { copied: string | null; copy: (text: string) => void } {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = useCallback((text: string) => {
    navigator.clipboard.writeText(text).then(
      () => setCopied(text),
      () => setCopied(null),
    );
  }, []);
  return { copied, copy };
}
