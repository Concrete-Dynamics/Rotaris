## An external edit of the project configuration does not reach the status strip

While the application stayed open, the project's `.rotaris/agents.yaml` was set to `permission_mode: restricted`
from outside. The status strip kept naming `mode: ask`; the next run was stricter than shown, never looser. The
window re-read configuration only on mount and on `config:changed`, which only the application's own writes send.

## Specs

- `REQ-CONFIG-014` — every load re-reads the configuration from disk, with no cache.
- `REQ-CONFIG-420` — after a refresh, the screen shows values changed outside it.

## Relevant files

- `apps/desktop/src/renderer/session-view.ts` — `useConfigSnapshot` reads again when the window regains focus.
- `apps/desktop/src/renderer/next-run.ts` — `watchConfigOnFocus`.
