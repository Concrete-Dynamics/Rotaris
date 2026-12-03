## Outcome: repaired 2026-12-03

`session.resume`'s handler raises every refusal but `session.run-active`, which it answers and leaves to the renderer
(`apps/desktop/src/main/commands/session.ts`; the test beside it). Found by PD-WORKSPACE-012's first execution, where main
asks a new window to follow the session it has just started there.

## Focusing a session whose run is live raises a "could not be loaded" error notice

A window that focuses a session whose run is already executing in this application (a background session, a session
the project chat started, a session main started for the window) sends `session.resume`. The engine answers
`run-active`, the renderer reads that as a focus switch and follows the session, as it should, and main's handler
raised the refusal as a persistent error notice all the same: "The session could not be loaded — Session … is already
active in this application." The session is on screen and running under an error that says it could not be loaded.

## Specs

REQ-MONITOR-249 and REQ-MONITOR-252: focusing another session, idle or live in the background, stays available while a
run is active. A focus that succeeded raises no error (REQ-NOTIFY-003: a notice reports an outcome that happened).

## Relevant files

- `apps/desktop/src/main/commands/session.ts`: `session.resume` raised every refusal.
- `apps/desktop/src/renderer/main.tsx`: `openSession` treats `session.run-active` as a focus switch.
- `packages/engine/src/sessions.ts`: the `run-active` refusal.
