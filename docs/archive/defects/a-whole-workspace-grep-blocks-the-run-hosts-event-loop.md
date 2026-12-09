## A whole-workspace grep blocks the run host's event loop

`grep` and `glob` (`packages/agent-tools/src/tools/search.ts`) walked the workspace with `readdirSync` and `statSync`, and `grep`
read every file with `readFileSync`. The run host runs every session's tools on one event loop, so for the length of a walk
nothing else it does moves: other sessions' model streams, their token samples, their tool results, and every request main
sends it. The repair of the same fault in the cross-file EDIT call's walk
(`docs/archive/defects/a-cross-file-edit-calls-tree-walk-blocks-the-run-hosts-event-loop.md`, fin38) did not reach the
search tools.

Met by the owner on 2026-12-09, packaged 0.1.0rc12 on Windows, two sessions running in `C:\dev\Rotaris` (one in an isolated
worktree): opening the other session in the Sessions browser failed with "no reply to session.resume within 10000 ms". Read
from a copy of the workspace store (nothing on the machine changed): the worktree session's `grep` for `threshold_percentage`
with no `paths` ran from 11:47:54.272 to 11:48:43.759 UTC (49,487 ms), and in that window neither session recorded a single
event and both sessions' token samplers stopped and resumed within 11 ms of each other (a 56.6 s gap each), so the one loop was
held. The other session's `grep` for `ds41` with no `paths` had held it 36.1 s at 11:34. Scoped greps over the same tree took
5 ms to 6.6 s. Each long walk was followed 2 to 3 s later by a model stream's socket reset (`ECONNRESET`, `UND_ERR_SOCKET`),
retried by the dispatch layer. Reproducing the switch in a cloud container with two scripted sessions running (one on
`/new worktree`) did not fail: the switch itself is sound, and fails only while the loop is held.

## Specs

- REQ-TOOLS-138..141 define what the search tools return, not how long they may hold the host; no requirement is contradicted
  by what they return.
- REQ-MONITOR-249/252/258: focusing another session stays available while a run is active. A held loop takes that away for
  the length of the walk, and main's 10 s bound on `session.resume` turns it into an error.
- REQ-ORCH-089 / REQ-MONITOR-117: a stalled run host makes every other agent look stalled.

## Relevant files

- `packages/agent-tools/src/tools/search.ts` — `walkFiles`, `grepTool`, `globTool`.
- `apps/desktop/src/main/commands/session.ts` — main's `session.resume`, bounded at 10 s.
- `packages/shell/src/process-link.ts` — the bound's error text.

## Outcome (2026-12-09) — repaired

`walkFiles` is asynchronous: each listing, status and read goes through `node:fs/promises`, the files read
`SEARCH_READ_BATCH` (64) at a time across directories and handed over in the order the synchronous walk gave, and a
directory's subdirectory listings asked for together. `grep` has each file's bytes read in the walk's batch, and a named file
the same way, through one open handle whose own size is checked against the 2 MiB bound (`readSearchable`), so a file
swapped or grown between the check and the read is never read past it. What the tools return is unchanged: the same pruning, the same order, the same `max_matches` stop.
Pinned by `packages/agent-tools/src/tools/search-walk.test.ts`: a whole-workspace `grep` and `glob` over 600 files let the event
loop turn while they run (0 turns before the repair, red), at most one batch of reads is in flight, the matches come in
directory order with `node_modules` and a gitignored directory unread, and `max_matches` stops in that order.

**Measured** (vitest, a whole-workspace `grep` with no match over this repository's own checkout, 4 CPUs, warm cache, two runs
each): the synchronous walk took 237 and 201 ms with the loop held for all of it; the asynchronous walk took 730 and 721 ms
with the longest stall 10.4 and 7.9 ms. So on a warm Linux cache a whole-workspace search costs about three times the wall time
and no longer holds the host. The owner's case is bound by per-file I/O on Windows, where the batch's reads proceed together;
its wall time there is not measured.
