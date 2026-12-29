#!/bin/bash

# Required parameters:
# @raycast.schemaVersion 1
# @raycast.title Companion
# @raycast.mode compact
# @raycast.packageName Sketchbook

# Optional parameters:
# @raycast.icon images/icon.png
# @raycast.description Start the Sketchbook Companion (:5180), or stop it if Raycast started it

# Takes the route to open once it is up (default: the Desk). `companion` is an
# npm script that runs another, so its arguments need a `--` of their own.
exec "$(dirname "$0")/_service.sh" companion 5180 companion -- --open "${1:-/}"
