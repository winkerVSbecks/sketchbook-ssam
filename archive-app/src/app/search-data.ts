/** Loaded with the first search: the archive, the series labels and the files in `output/`. */
import rawArchive from '../../archive.json';
import type { AttributionFile } from '../review/attribution.ts';
import type { Archive } from '../types.ts';
import { dayEntries, workEntries, type Entry } from './search.ts';

const { sketches } = rawArchive as Archive;

/** 10 MB, and changed only by a tagging run, so it is read once. A failure is tried again. */
let works: Promise<Entry[]> | null = null;

function loadWorks(): Promise<Entry[]> {
  works ??= fetch('/api/sketches').then(async (res) => {
    // 404: nothing is labelled yet. 503: the labels are damaged. The archive still stands.
    const { files } = res.ok ? ((await res.json()) as AttributionFile) : { files: {} };
    return workEntries(sketches, files);
  });
  works.catch(() => (works = null));
  return works;
}

async function loadDays(): Promise<Entry[]> {
  const res = await fetch('/api/index');
  if (!res.ok) throw new Error(`/api/index answered ${res.status}`);
  return dayEntries(((await res.json()) as { files: string[] }).files);
}

/** Hands over what is ready first, so a sketch can be found before the labels are read. */
export async function loadEntries(show: (entries: Entry[]) => void): Promise<void> {
  let [work, days]: [Entry[], Entry[]] = [workEntries(sketches, {}), []];
  show(work);
  await Promise.all([
    loadWorks().then((next) => show([...(work = next), ...days])),
    loadDays().then((next) => show([...work, ...(days = next)])),
  ]);
}
