/**
 * When Varun last looked at the Desk. Pure TypeScript (no Node or DOM).
 *
 * Every place loads a fresh page, so one sitting opens the Desk many times. Loads less than
 * `VISIT_GAP_MS` apart are one visit, and "since your last visit" holds still for all of it.
 */
export const VISIT_GAP_MS = 60 * 60_000;

/** ISO times. `since` is the end of the visit before this one; null on the first. */
export type Visit = { since: string | null; seenAt: string | null };

export const NO_VISIT: Visit = { since: null, seenAt: null };

const isTime = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));

/** A missing or damaged file reads as a first visit: losing this costs one count, once. */
export function parseVisit(text: string | null): Visit {
  try {
    const { since, seenAt } = JSON.parse(text ?? '') as Partial<Visit>;
    if (isTime(seenAt)) return { since: isTime(since) ? since : null, seenAt };
  } catch {
    /* a first visit */
  }
  return NO_VISIT;
}

/** The record after the Desk is seen at `now`. */
export function visitAt({ since, seenAt }: Visit, now: Date): Visit {
  const left = seenAt !== null && now.getTime() - Date.parse(seenAt) >= VISIT_GAP_MS;
  return { since: left ? seenAt : since, seenAt: now.toISOString() };
}
