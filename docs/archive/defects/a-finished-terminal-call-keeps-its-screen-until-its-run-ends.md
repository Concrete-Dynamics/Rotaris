## A finished terminal call keeps its screen until its run ends

`ForegroundSession.execute` (`packages/agent-tools/src/terminal/foreground.ts`) added a listener to the run's cancel signal for
every call and never removed it. The listener closes over the call's scope, and with it over the call's emulated screen, the
held output and its timers. `screen.dispose()` was called, but the object stayed reachable. The signal is the run's: an agent
works under one for hours and hundreds of calls, so the run host kept the screen of every command any running agent had made.

Met on 2026-12-25 (Linux, eight sessions, up to seventeen agents at work): the run host grew by 400 to 800 MB an hour and had to
be restarted before its V8 heap was full, twice that day. A sampling heap profile taken every 15 minutes named the
allocation: what was alive under `newScreen` grew from 11.9 MB at 18:20 to 217.9 MB at 19:51 on the V8 heap, and the memory
outside it, where the cells of a screen lie, from 65 MB to 608 MB. Everything else together grew by about 80 MB.

## Specs

- REQ-TOOLS-097 bounds what a call's capture may retain; nothing says for how long. No requirement is contradicted by what a
  call returns.
- ADR-0021: the run host holds one emulator per live stream. The screens held here were neither live nor streams.

## Relevant files

- `packages/agent-tools/src/terminal/foreground.ts` — `execute`, the call's `clear`.
- `packages/agent-tools/src/terminal/emulator.ts` — the screen that was held.

## Outcome (2026-12-25) — repaired

The listener has a name and goes with the call's timers, in the one place that runs however the call ended. A case in
`terminal.pty-01.test.ts` ends calls by success, by failure and by their timeout under one signal and finds no listener left
on it; on the code before it finds one after the first call. `runRaw`, the session's own round trips, already removed its own.
