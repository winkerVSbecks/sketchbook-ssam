#!/bin/bash

# Required parameters:
# @raycast.schemaVersion 1
# @raycast.title Sketchbook Status
# @raycast.mode inline
# @raycast.refreshTime 10s
# @raycast.packageName Sketchbook

# Optional parameters:
# @raycast.icon images/icon.png
# @raycast.description Whether the Sketchbook Companion is running

# Read-only: never starts or stops anything, so it is safe on a refresh timer.
state="$(cd "$(dirname "$0")/.." && pwd)/.raycast"

green=$'\e[32m'
yellow=$'\e[33m'
dim=$'\e[90m'
reset=$'\e[0m'

# <label> <pid name> <port>
status() {
  local label=$1 name=$2 port=$3 pgid
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    echo -n "${green}● $label${reset}"
    return
  fi
  pgid=$(cat "$state/$name.pid" 2>/dev/null)
  if [[ -n $pgid ]] && kill -0 -- "-$pgid" 2>/dev/null; then
    # Started but not listening yet.
    echo -n "${yellow}◐ $label${reset}"
  else
    echo -n "${dim}○ $label${reset}"
  fi
}

status 'Companion' companion 5180
echo
