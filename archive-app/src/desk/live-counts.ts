import type { LiveCount } from '../system/index.ts';
import { fetchStatus } from './api.ts';
import { useFresh } from './use-fresh.ts';

const load = () => fetchStatus({ record: false });

/** The masthead's counts, in every place. Empty until loaded; never marks a visit. */
export function useLiveCounts(): LiveCount[] {
  const { data } = useFresh(load);
  if (!data) return [];
  const { renders, queue } = data;
  return [
    ...(renders.since ? [{ label: 'new', value: renders.since.count, href: '/' }] : []),
    ...(queue ? [{ label: 'queue days', value: queue.daysLeft, href: '/posts' }] : []),
  ];
}
