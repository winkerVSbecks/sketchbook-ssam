# Raycast widget for the sketchbook servers

Status: approved 2026-12-28

## Intent

See which of Archive Site, Light Table and Atlas are running, turn them on or off, and open them, all
from Raycast's Root Search.

- **Non-goals:** publishing to the Raycast Store; replacing the script commands in `raycast/`.
- **Anti-goals:** stopping a server that was started in a terminal.

## Constraints

- A widget list item has one click action, so a row cannot hold both a link and a switch.
- Widgets need an extension. This one is private and local, in `raycast/extension/`, with its own
  dependencies.
- The user picks the widget's size. Six rows need half width; narrower cards page.

## Approaches

1. **Two columns (picked by Varun).** Left opens (starting first if off), right stops or starts.
2. One column, Stop in the action panel: fits any width, but Stop is hidden.
3. Every click toggles, Open in the action panel: opening is the more common wish.

## Revision, 2026-12-28: one column of switches

After trying the two columns, Varun asked for one, and then for the row itself to be the switch
(approach 3): Stop hidden in the action panel read as broken. A click starts a server (its page opens
when ready) or stops it. Opening a running one is in the action panel. A server started in a terminal
can only be opened, so its row does that. This replaces the two columns and `BROWSER=none` below.

## Design

- States: off, starting (our process group is alive, port closed), running, and external (port open,
  not started by `_service.sh`). External can be opened but not stopped.
- Starting and stopping run the existing `toggle-*.sh` scripts. They are toggles, so the state is read
  again right before each call and nothing runs if it no longer matches the button.
- The servers open the browser themselves once ready. Start sets `BROWSER=none`; the left column
  does not.
- State is polled every 2s while visible, every minute while Raycast is hidden.
