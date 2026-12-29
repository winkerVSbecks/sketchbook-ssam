import { getPreferenceValues, showHUD } from '@raycast/api';

import { SERVICES, expandHome, isSketchbook, setPower } from './services';

export default async function StopAll() {
  const repo = expandHome(getPreferenceValues<{ repo: string }>().repo);
  if (!isSketchbook(repo)) {
    await showHUD('Sketchbook not found: set its folder in preferences');
    return;
  }
  const stopped = await Promise.all(SERVICES.map((service) => setPower(repo, service, 'off')));
  const titles = SERVICES.filter((_, i) => stopped[i]).map(({ title }) => title);
  await showHUD(titles.length ? `Stopped ${titles.join(', ')}` : 'Nothing to stop');
}
