## PTY-04 can report no earlier shell state at the first reset

On 2026-12-20, while verifying RQ-20261220-8VF7SE, the Linux gate failed twice at `terminal.pty-04.test.ts:43`; the verifier also saw it in a focused rerun. The reset had exit code 124 and `session_reset`, but said "There was no earlier shell state to restore" instead of "were restored". The terminal subtree was unchanged and all 43 improvement-collector tests passed in both gates.

A focused run on a disposable archive of unmodified HEAD `9aba9c0b4414` passed (1 test, 15.82 s, exit 0) on Ubuntu 26.04, `/bin/sh` resolving to `dash`, Node 24.18.0 and pnpm 11.9.0. It used a private copy of the installed dependencies and a private `TMPDIR`; it was not a full-gate baseline. The failure was not reproduced in that comparison and the trigger is unknown. The separate `terminal.pty-01.test.ts:190` red belongs to [the existing handshake-cancel note](a-cancel-during-the-first-calls-handshake-can-read-as-cancelled-before-the-command-completed.md).

The first command only prints `ready`; the test does not check its result or deliberately change any restorable state before starting the soft-pause sequence. `restoreState` reports `none` both when no usable snapshot was captured and when a valid snapshot produces no restore operations. The failed text alone cannot distinguish the two. A future diagnostic should record the `ready` outcome, whether capture succeeded, and whether the restore plan was empty, without logging environment values.

## Specs

`PD-TOOLS-001` (OQ-134): restore the last observed completed command's shell state, not the state left by a command that completed unseen. The failed assertion does not establish that the product lost any restorable state.

## Relevant files

- [`terminal.pty-04.test.ts`](../../packages/agent-tools/src/terminal/terminal.pty-04.test.ts#L25) — unchecked setup call and the first reset assertion.
- [`foreground.ts`](../../packages/agent-tools/src/terminal/foreground.ts#L2129) — best-effort capture and the two `none` branches.
