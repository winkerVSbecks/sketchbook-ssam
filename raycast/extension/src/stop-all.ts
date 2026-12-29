import { getPreferenceValues, showHUD } from '@raycast/api';

import { COMPANION, RETIRED, expandHome, isSketchbook, stop } from './services';

export default async function StopAll() {
  const repo = expandHome(getPreferenceValues<{ repo: string }>().repo);
  if (!isSketchbook(repo)) {
    await showHUD('Sketchbook not found: set its folder in preferences');
    return;
  }
  const servers = [COMPANION, ...RETIRED];
  const stopped = await Promise.all(servers.map((server) => stop(repo, server)));
  const titles = servers.filter((_, i) => stopped[i]).map(({ title }) => title);
  await showHUD(titles.length ? `Stopped ${titles.join(', ')}` : 'Nothing to stop');
}
