import {
  Action,
  ActionPanel,
  Color,
  Icon,
  Toast,
  Widget,
  getPreferenceValues,
  open,
  openExtensionPreferences,
  showToast,
} from '@raycast/api';
import { useCallback, useEffect, useState } from 'react';

import {
  COMPANION,
  NO_COUNTS,
  PLACES,
  expandHome,
  isSketchbook,
  readCounts,
  readState,
  start,
  stop,
  urlOf,
  type Counts,
  type Place,
  type PlaceId,
  type ServiceState,
} from '../services';

const POLL_MS = 2000;
const COUNTS_POLL_MS = 30_000;

/** `hint` says what a click on the power row does. */
const POWER: Record<ServiceState, { icon: Icon; color: Color; hint: string; hintIcon: Icon }> = {
  off: { icon: Icon.Circle, color: Color.SecondaryText, hint: 'Start', hintIcon: Icon.Play },
  starting: { icon: Icon.CircleProgress50, color: Color.Yellow, hint: 'Stop', hintIcon: Icon.Stop },
  running: { icon: Icon.CircleFilled, color: Color.Green, hint: 'Stop', hintIcon: Icon.Stop },
  external: { icon: Icon.CircleFilled, color: Color.Green, hint: 'Open', hintIcon: Icon.Globe },
};

const PLACE_ICONS: Record<PlaceId, Icon> = {
  desk: Icon.House,
  renders: Icon.Image,
  works: Icon.AppWindowGrid2x2,
  posts: Icon.Calendar,
  galleries: Icon.Layers,
};

/** What a place's row says at its end, if anything. */
function countOf(id: PlaceId, { newRenders, queueDays }: Counts): string | undefined {
  if (id === 'renders' && newRenders !== null) return `${newRenders} new`;
  if (id === 'posts' && queueDays !== null) {
    return `${queueDays} ${queueDays === 1 ? 'day' : 'days'} left`;
  }
}

/** Runs a change under a toast that ends with what `change` answers. */
async function withToast(title: string, change: () => Promise<string>) {
  const toast = await showToast({ style: Toast.Style.Animated, title });
  try {
    toast.title = await change();
    toast.style = Toast.Style.Success;
  } catch (error) {
    toast.style = Toast.Style.Failure;
    toast.title = `${title} failed`;
    toast.message = error instanceof Error ? error.message : String(error);
  }
}

export default function Servers() {
  const repo = expandHome(getPreferenceValues<{ repo: string }>().repo);
  const found = isSketchbook(repo);
  const [state, setState] = useState<ServiceState>();
  /** Undefined until first read. */
  const [counts, setCounts] = useState<Counts>();

  const refresh = useCallback(async () => setState(await readState(repo, COMPANION)), [repo]);

  useEffect(() => {
    if (!found) return;
    let timer: NodeJS.Timeout;
    let stopped = false;
    const poll = async () => {
      await refresh();
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    };
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [found, refresh]);

  // Apart from the state, so a slow answer never holds up the switch.
  const isUp = state === 'running' || state === 'external';
  useEffect(() => {
    if (!isUp) {
      setCounts(undefined);
      return;
    }
    let timer: NodeJS.Timeout;
    let stopped = false;
    const poll = async () => {
      const next = await readCounts(COMPANION);
      if (stopped) return;
      setCounts(next);
      timer = setTimeout(poll, COUNTS_POLL_MS);
    };
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [isUp]);

  if (!found) {
    return (
      <Widget.List
        isLoading={false}
        actions={
          <ActionPanel>
            <Action
              title="Set Sketchbook Folder"
              icon={Icon.Gear}
              onAction={openExtensionPreferences}
            />
          </ActionPanel>
        }
      >
        <Widget.EmptyState title="Sketchbook not found" subtitle="Set its folder in preferences" />
      </Widget.List>
    );
  }

  const turnOff = async () => {
    await withToast(`Stopping ${COMPANION.title}`, async () =>
      (await stop(repo, COMPANION))
        ? `Stopped ${COMPANION.title}`
        : `${COMPANION.title} had already stopped`,
    );
    await refresh();
  };

  /** Opens a place, starting the server first if it is off. */
  const visit = async ({ title, path }: Place) => {
    // The row can be a poll behind, so decide on the state as it is now.
    const now = await readState(repo, COMPANION);
    if (now === 'running' || now === 'external') {
      await open(urlOf(COMPANION, path));
      return;
    }
    if (now === 'starting') {
      await showToast({
        title: `${COMPANION.title} is still starting`,
        message: 'Try again shortly',
      });
      return;
    }
    await withToast(`Starting ${COMPANION.title}`, async () =>
      (await start(repo, COMPANION, path))
        ? `Started ${COMPANION.title}, ${title} opens when ready`
        : `${COMPANION.title} had already changed`,
    );
    await refresh();
  };

  const visitAction = (place: Place) => (
    <Action
      key={place.id}
      title={`Open ${place.title}`}
      icon={PLACE_ICONS[place.id]}
      onAction={() => visit(place)}
    />
  );

  const [desk] = PLACES;
  const power = state && POWER[state];
  // A server started in a terminal can't be stopped from here, so its row opens it instead.
  const canStop = state === 'running' || state === 'starting';

  return (
    <Widget.List
      // A background refresh ends at the first render that isn't loading, so wait for the counts.
      isLoading={!state || (isUp && !counts)}
      layout={Widget.List.Layout.Rows}
      actions={<ActionPanel>{PLACES.map(visitAction)}</ActionPanel>}
    >
      {power && (
        <Widget.List.Item
          id={COMPANION.name}
          title={COMPANION.title}
          icon={{ source: power.icon, tintColor: power.color }}
          accessories={[{ text: power.hint, icon: power.hintIcon }]}
          actions={
            <ActionPanel>
              <Action
                title={`${power.hint} ${COMPANION.title}`}
                icon={power.hintIcon}
                onAction={canStop ? turnOff : () => visit(desk)}
              />
            </ActionPanel>
          }
        />
      )}
      {power &&
        PLACES.map((place) => {
          const text = countOf(place.id, counts ?? NO_COUNTS);
          return (
            <Widget.List.Item
              key={place.id}
              id={place.id}
              title={place.title}
              icon={{ source: PLACE_ICONS[place.id], tintColor: Color.SecondaryText }}
              accessories={text ? [{ text }] : []}
              actions={<ActionPanel>{visitAction(place)}</ActionPanel>}
            />
          );
        })}
    </Widget.List>
  );
}
