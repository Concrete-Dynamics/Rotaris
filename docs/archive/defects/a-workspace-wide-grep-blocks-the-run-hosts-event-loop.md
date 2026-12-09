## A workspace-wide grep blocks the run host's event loop

`grep` and `glob` (`packages/agent-tools/src/tools/search.ts`) walked the workspace with `readdirSync` and `statSync`, and
`grep` read every file it searched with `readFileSync`. The tools run on the run host's event loop, so for the length of a
scan nothing else the run host does moves: the replies main waits on, every other session's model stream, tool results and
the events the window draws. A `grep` with no `paths` scans the whole workspace, and on the owner's machine that held the
run host for tens of seconds while two sessions ran in `C:\dev\Rotaris` (R-144): opening one of them from the Sessions
dialog answered **"no reply to session.resume within 10000 ms"**, since main waits 10 s for `session.resume`
(`apps/desktop/src/main/commands/session.ts`).

What the store showed, 2026-12-09, packaged 0.1.0rc12 (times UTC):

- `cdb434bd`'s `grep {"pattern":"threshold_percentage","max_matches":120}`, no `paths`, ran 49,487 ms from 11:47:54.272.
  Neither session wrote an event between its `permission.decision` (11:47:54.274) and its `tool.finish` (11:48:43.759), and
  both sessions' token samplers, written every 10 s, paused together for 56.6 s (11:47:47.87 → 11:48:44.45). The other
  session's backlog was flushed 0.6 s after the grep ended.
- `fbd5aae6`'s `grep {"pattern":"ds41","max_matches":50}`, no `paths`, ran 36,100 ms from 11:34:17.646, with no event and no
  token sample in between.
- 2–3 s after each, the model stream met a socket reset (`ECONNRESET` 11:48:46, `UND_ERR_SOCKET` 11:34:55), retried by the
  dispatch layer.
- Scoped greps (`paths` set) took 5 ms to 6.6 s on the same machine in the same hour.

The same defect, in `snapshotTree`, was repaired by fin38
([a-cross-file-edit-calls-tree-walk-blocks-the-run-hosts-event-loop.md](a-cross-file-edit-calls-tree-walk-blocks-the-run-hosts-event-loop.md));
the search walk it borrows `scanExcludes` from was left synchronous.

## Specs

- REQ-TOOLS-138..141: the search tools' results — unchanged by the repair.
- REQ-ORCH-089 / REQ-MONITOR-117: a stalled run host makes other agents' progress look like a stall. No requirement names the
  walk; the 10 s bound on `session.resume` is the desktop's own (`session.ts`).

## Relevant files

- `packages/agent-tools/src/tools/search.ts` — `walkFiles` (was synchronous), `grepTool` (read each file with `readFileSync`),
  `globTool`.
- `apps/desktop/src/main/commands/session.ts` — `session.resume`'s 10 s request to the run host.
- `packages/agent-tools/src/tools/observe.ts` — `snapshotTree`, the walk repaired the same way.

## Outcome (2026-12-09, R-144) — repaired

`walkFiles` is asynchronous: it lists each directory with `readdir` and reads each file's status with `stat` from
`node:fs/promises`, and awaits its callback file by file; `grep` reads each file with `readFile` and skips one it cannot read
(the scan already skipped an unreadable directory). `grep` and `glob` await the walk. What is found is unchanged — the same
pruning, the same order, the same 2 MiB and binary filters, the same `max_matches` stop — only the event loop moves between
reads. Pinned by `packages/agent-tools/src/tools/search-walk.test.ts` (a `setImmediate` chain counts the loop's turns during a
grep with no paths and a whole-workspace glob over 400 files): red on the synchronous walk (0 turns each), green on the
repair; `tools.test.ts` and `observe.test.ts` stay green.

**Measured** on the owner's machine (8 logical CPUs, about 76 % CPU load from the running app and sessions), the repository's
own checkout `C:\dev\Rotaris` (4,775 files once the ignores prune it), `grep threshold_percentage` with no paths, three runs
each, the longest time the loop went unserved read from a `setImmediate` chain: the synchronous walk took 3,729, 3,158 and
1,984 ms with the loop held for all of it; the asynchronous walk took 1,371, 1,535 and 1,551 ms with the longest stall 6.8, 2.5
and 4.0 ms. The 36 and 49 s the product met were the same walk over a tree of the same repository inside the packaged run host while two
sessions ran; why it took ten times longer there is not established, and
the measurement does not reproduce it. Either way the loop was held for the whole walk, and now it is not. No proof drives a
workspace-wide grep against a live session.
