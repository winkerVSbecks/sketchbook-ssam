/** What the Series page works out from `/api/series/<id>`. Pure TypeScript (no Node or DOM). */
import type { Plate, Post, Render, SeriesSummary } from '../data/work.ts';
import { parseName } from '../review/model.ts';

export type RenderDay = {
  /** "2026.05.17", or "undated" */
  key: string;
  renders: Render[];
};

/** One day after another in the order given: newest first, undated last. */
export function rendersByDay(renders: Render[]): RenderDay[] {
  const days: RenderDay[] = [];
  for (const render of renders) {
    const key = parseName(render.name).dayKey;
    const last = days.at(-1);
    if (last?.key === key) last.renders.push(render);
    else days.push({ key, renders: [render] });
  }
  return days;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "2026.05.17", in local time like the filenames. */
export function dayOf(time: string | number): string {
  const d = new Date(time);
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}

export function timeOf(ts: number): string {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** First and last day anything of the series was made: a sketch committed or a render exported. */
export function activeDays({ plates, renders }: SeriesSummary): [string, string] | null {
  const times = [
    ...plates.map((p) => Date.parse(p.created)),
    ...renders.flatMap((r) => (r.ts === null ? [] : [r.ts])),
  ];
  return times.length > 0 ? [dayOf(Math.min(...times)), dayOf(Math.max(...times))] : null;
}

const POST_STATE: Record<Post['state'], string> = {
  sent: 'Sent',
  scheduled: 'Scheduled',
  approved: 'Approved, not queued',
  picked: 'Waiting for an answer',
  declined: 'Declined',
};

/** Posts from before the queue file have no date, so say so rather than leave a gap. */
export function postLine({ state, publishAt }: Post): string {
  if (publishAt) return `${POST_STATE[state]} ${dayOf(publishAt)}`;
  return state === 'sent' ? 'Sent, date not recorded' : POST_STATE[state];
}

/** Something the viewer can show large. */
export type Slide = { kind: 'plate'; plate: Plate } | { kind: 'render'; render: Render };

export const slideKey = (slide: Slide): string =>
  slide.kind === 'plate' ? slide.plate.id : slide.render.name;
