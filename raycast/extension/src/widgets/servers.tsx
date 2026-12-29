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

/** `hint` says what a click on the row does. */
const STATUS: Record<ServiceState, { icon: Icon; color: Color; hint: string; hintIcon?: Icon }> = {
  off: { icon: Icon.Circle, color: Color.SecondaryText, hint: 'Start', hintIcon: Icon.Play },
  starting: { icon: Icon.CircleProgress50, color: Color.Yellow, hint: 'Starting' },
  running: { icon: Icon.CircleFilled, color: Color.Green, hint: 'Open', hintIcon: Icon.Globe },
  external: { icon: Icon.CircleFilled, color: Color.Green, hint: 'Open', hintIcon: Icon.Globe },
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

  const power = async (service: Service, to: 'on' | 'off') => {
    const toast = await showToast({
      style: Toast.Style.Animated,
      title: `${to === 'on' ? 'Starting' : 'Stopping'} ${service.title}`,
    });
    try {
      const ran = await setPower(repo, service, to);
      toast.style = Toast.Style.Success;
      if (!ran) toast.title = `${service.title} had already changed`;
      else if (to === 'off') toast.title = `Stopped ${service.title}`;
      else toast.title = `Started ${service.title}, opens when ready`;
    } finally {
      await refresh();
    }
  };

  const visit = async (service: Service) => {
    // The row can be a poll behind, so decide on the state as it is now.
    const state = await readState(repo, service);
    if (state === 'off') return power(service, 'on');
    if (state === 'starting') {
      await showToast({
        title: `${service.title} is still starting`,
        message: 'Try again shortly',
      });
      return;
    }
    await open(serviceUrl(service));
  };

  const rows = states ? SERVICES.map((service, i) => ({ service, state: states[i] })) : [];

  const visitAction = ({ service, state }: (typeof rows)[number]) => (
    <Action
      key={service.name}
      title={`${state === 'off' ? 'Start' : 'Open'} ${service.title}`}
      icon={state === 'off' ? Icon.Play : Icon.Globe}
      onAction={() => visit(service)}
    />
  );

  // A row has one click, so Stop lives in the card's action panel. The first action
  // here is what Enter runs, so Stop must never lead.
  return (
    <Widget.List
      isLoading={!states}
      layout={Widget.List.Layout.Rows}
      actions={
        <ActionPanel>
          <ActionPanel.Section>{rows.map(visitAction)}</ActionPanel.Section>
          <ActionPanel.Section>
            {rows
              .filter(({ state }) => state === 'running' || state === 'starting')
              .map(({ service }) => (
                <Action
                  key={service.name}
                  title={`Stop ${service.title}`}
                  icon={Icon.Stop}
                  onAction={() => power(service, 'off')}
                />
              ))}
          </ActionPanel.Section>
        </ActionPanel>
      }
    >
      {rows.map((row) => {
        const { icon, color, hint, hintIcon } = STATUS[row.state];
        return (
          <Widget.List.Item
            key={row.service.name}
            id={row.service.name}
            title={row.service.title}
            icon={{ source: icon, tintColor: color }}
            accessories={[{ text: hint, icon: hintIcon }]}
            actions={<ActionPanel>{visitAction(row)}</ActionPanel>}
          />
        );
      })}
    </Widget.List>
  );
}
