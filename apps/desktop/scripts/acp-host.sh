#!/bin/sh
# PD-MCP-006 revision 2. Run one ordinary Rotaris host on a private X display.
# Keep the existing instance lock, preference, workspace checks and presenter.
set -eu
if [ "$#" -ne 1 ] || [ ! -d "$1" ]; then
  echo "Usage: $0 WORKSPACE_DIRECTORY" >&2
  exit 2
fi
root=$(CDPATH= cd -- "$(dirname -- "$0")/../../.." && pwd -P)
workspace=$(CDPATH= cd -- "$1" && pwd -P)
if [ ! -f "$root/apps/desktop/out/main/index.js" ]; then
  echo "Run pnpm build in $root first." >&2
  exit 1
fi
unset WAYLAND_DISPLAY
export XDG_SESSION_TYPE=x11
exec xvfb-run -a -s '-screen 0 1600x1000x24 -nolisten tcp' \
  "$root/node_modules/electron/dist/electron" "$root/apps/desktop/out/main/index.js" \
  --ozone-platform=x11 "$workspace" >&2
