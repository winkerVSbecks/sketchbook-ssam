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
  SERVICES,
  expandHome,
  isSketchbook,
  readState,
  serviceUrl,
  setPower,
  type Service,
  type ServiceState,
} from '../services';

const POLL_MS = 2000;

const STATUS: Record<ServiceState, { icon: Icon; color: Color; label: (s: Service) => string }> = {
  off: { icon: Icon.Circle, color: Color.SecondaryText, label: () => 'off' },
  starting: { icon: Icon.CircleProgress50, color: Color.Yellow, label: () => 'starting' },
  running: { icon: Icon.CircleFilled, color: Color.Green, label: (s) => `:${s.port}` },
  external: { icon: Icon.CircleFilled, color: Color.Green, label: (s) => `:${s.port}` },
};

export default function Servers() {
  const repo = expandHome(getPreferenceValues<{ repo: string }>().repo);
  const found = isSketchbook(repo);
  const [states, setStates] = useState<ServiceState[]>();

  const refresh = useCallback(async () => {
    setStates(await Promise.all(SERVICES.map((service) => readState(repo, service))));
  }, [repo]);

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

  const power = async (service: Service, to: 'on' | 'off', openWhenReady = false) => {
    const toast = await showToast({
      style: Toast.Style.Animated,
      title: `${to === 'on' ? 'Starting' : 'Stopping'} ${service.title}`,
    });
    try {
      const ran = await setPower(repo, service, to, { openWhenReady });
      toast.style = Toast.Style.Success;
      if (!ran) toast.title = `${service.title} had already changed`;
      else if (to === 'off') toast.title = `Stopped ${service.title}`;
      else toast.title = `Started ${service.title}${openWhenReady ? ', opens when ready' : ''}`;
    } finally {
      await refresh();
    }
  };

  const visit = async (service: Service) => {
    // The row can be a poll behind, so decide on the state as it is now.
    const state = await readState(repo, service);
    if (state === 'off') return power(service, 'on', true);
    if (state === 'starting') {
      await showToast({
        title: `${service.title} is still starting`,
        message: 'Try again shortly',
      });
      return;
    }
    await open(serviceUrl(service));
  };

  const rows = SERVICES.map((service, i) => ({ service, state: states?.[i] ?? 'off' }));

  return (
    <Widget.List isLoading={!states} layout={Widget.List.Layout.Rows}>
      {states &&
        rows.map(({ service, state }) => (
          <Widget.List.Item
            key={`${service.name}-open`}
            id={`${service.name}-open`}
            title={service.title}
            icon={{ source: STATUS[state].icon, tintColor: STATUS[state].color }}
            accessories={[{ text: STATUS[state].label(service) }]}
            actions={
              <ActionPanel>
                <Action
                  title={
                    state === 'off' ? `Start and Open ${service.title}` : `Open ${service.title}`
                  }
                  icon={Icon.Globe}
                  onAction={() => visit(service)}
                />
              </ActionPanel>
            }
          />
        ))}
      {states &&
        rows.map(({ service, state }) => {
          const id = `${service.name}-power`;
          if (state === 'external') {
            return (
              <Widget.List.Item key={id} id={id} title="Running in terminal" icon={Icon.Terminal} />
            );
          }
          const to = state === 'off' ? 'on' : 'off';
          const title = `${to === 'on' ? 'Start' : 'Stop'} ${service.title}`;
          const icon = to === 'on' ? Icon.Play : Icon.Stop;
          return (
            <Widget.List.Item
              key={id}
              id={id}
              title={title}
              icon={icon}
              actions={
                <ActionPanel>
                  <Action title={title} icon={icon} onAction={() => power(service, to)} />
                </ActionPanel>
              }
            />
          );
        })}
    </Widget.List>
  );
}
