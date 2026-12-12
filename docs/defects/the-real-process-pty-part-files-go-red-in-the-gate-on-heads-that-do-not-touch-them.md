## The real-process PTY part files go red in the gate on heads that do not touch them

`packages/agent-tools/src/terminal/terminal.pty-01..14.test.ts` hold the real-PTY cases. They were spread over part
files on 2026-11-20 by the `test-suite-speed` change (until then they stood in `terminal.test.ts`), and
`REAL_PROCESS_SUITES` in `vitest.config.ts` runs them one file at a time, after every other test file. They are the
family that goes red in a `gate (pnpm check)` job on the hosted Windows runner, on heads that change nothing under
`packages/agent-tools/`:

| When | Run, `gate (pnpm check)` on the hosted Windows runner | Head | Red |
| --- | --- | --- | --- |
| 2026-11-25 | [45689258952](https://github.com/Concrete-Dynamics/Rotaris/actions/runs/45689258952), push, `feat/mcp-inbound-surface-listener` | — | `terminal.pty-05.test.ts`, 1 failed |
| 2026-11-30 | [46372692046](https://github.com/Concrete-Dynamics/Rotaris/actions/runs/46372692046), push, `feat-release-owner-cli` | — | `terminal.pty-06.test.ts`, 1 failed |
| 2026-12-03 | [47155921532](https://github.com/Concrete-Dynamics/Rotaris/actions/runs/47155921532), push to `main` | — | `terminal.pty-06.test.ts`, 1 failed |
| 2026-12-08 | [48167696289](https://github.com/Concrete-Dynamics/Rotaris/actions/runs/48167696289), push to `main` | `bbff63d3` | `terminal.pty-06.test.ts`, 1 failed |
| 2026-12-12 | [49005785775](https://github.com/Concrete-Dynamics/Rotaris/actions/runs/49005785775), push, `feat/ui-delegation` | `083cd9db` (PR #186) | `terminal.pty-06.test.ts`, 1 failed; the `pull_request` run [49005793057](https://github.com/Concrete-Dynamics/Rotaris/actions/runs/49005793057) of the same head passed the gate |
| 2026-12-12 | [49011043943](https://github.com/Concrete-Dynamics/Rotaris/actions/runs/49011043943), pull_request, `feat/ui-initialization` | `90b9bae6` (PR #187) | `terminal.pty-06.test.ts`, 1 failed; the `push` run [49011038207](https://github.com/Concrete-Dynamics/Rotaris/actions/runs/49011038207) of the same head passed the gate |

Five of the six are one case of `terminal.pty-06.test.ts` — "the window's interrupt ends a running ping and a running
node at once; the call itself runs out its cap, and the reset restores the shell's state", in the group
"OQ-168 / OQ-147 / OQ-10 on PowerShell and ConPTY" — with the same `AssertionError: ping: expected null to be true`
at `terminal.pty-06.test.ts:158` (`expect(gone, kind).toBe(true)`), on four different heads between 2026-11-30 and
2026-12-12. That case has a sighting of its own on this runner already: 2026-11-20, run `44799479879`, branch
`test-suite-speed`, carried by
[the PowerShell interrupt cases of the terminal suite still fail alone on the hosted Windows runner](the-powershell-interrupt-cases-of-the-terminal-suite-still-fail-alone-on-the-hosted-windows-runner.md).
This note does not re-argue that case; what it records is that the red is not one sighting, and not the change's.

The 2026-11-25 red is one case of `terminal.pty-05.test.ts` at line 144 (`expect(output(aaa.text)).toBe('AAA')`
read `'(no output)'`) — the swallowed-command symptom
[on-windows-a-command-written-in-the-same-tick-as-a-c-c-is-swallowed.md](on-windows-a-command-written-in-the-same-tick-as-a-c-c-is-swallowed.md)
carries — in the case "REQ-TOOLS-098/127 (A10, OQ-147, OQ-168): on PowerShell a poll at once after C-c is OQ-168's soft
pause, and the next calls report the end once, each with its own output".

**Not the change.** Neither pull request touches the family: `gh pr view 186 --json files` names twenty-two paths and
187's twenty-six, none under `packages/agent-tools/` (#186 is settings, config, contracts and UI; #187 is the
desktop's initialization raster, contracts and UI). On 2026-12-12 each red fell on one run of a head whose twin run —
same commit, same workflow, `push` beside `pull_request` — passed the gate: one tree, two verdicts. The rule the
repository reads that by is the archived gate note's, "The gate is right to go red"
([the Windows gate goes red on a different test each time, on one tree](../archive/defects/the-windows-gate-goes-red-on-a-different-test-each-time-on-one-tree.md)):
a test that reports a failure has failed, and the defect is that the same tree is not judged the same way twice.

**Also on Linux, and a different case.** `terminal.pty-01.test.ts`'s handshake-cancel case (its assertion at line
190) read the whole-call text where the case expects "cancelled by the run before the command was written, so it never
ran": twice in seven `pnpm check` runs on a developer's Ubuntu host on 2026-11-24, and once on this host on
2026-12-12, inside a `pnpm test` that was red on 17 files and 37 cases. That case is written
`it.runIf(process.platform === 'linux' && shell?.kind === 'posix')`, so it cannot be the case behind a red on the
Windows runner; its sightings and its own history are
[a cancel during the first call's handshake can read as cancelled before the command completed](a-cancel-during-the-first-calls-handshake-can-read-as-cancelled-before-the-command-completed.md).

**Why it matters.** This repository treats the gate as evidence, so a red inside a family the change does not reach
reads like a content failure: the slice stops, the branch is held, and the same investigation — is this mine? — is
paid again by every slice whose gate lands on it. On 2026-12-12 two settings slices paid it within the hour.

**The cause is not identified, and this note names none.** What is evidenced is the shape: the same case, on the same
runner image (`windows-2025-vs2026`), red on heads it does not reach, with its twin run green on the same commit, and
a family of part files whose cases drive real process trees and real interrupts through ConPTY against fixed bounds.
Whether the product's interrupt leaves the ping alive for the reading, or the case reads `tasklist` before the runner
has finished terminating the tree, is not decided here: the assertion alone (`gone` still `null` at 2 000 ms) cannot
tell those two apart.

**What a repair needs first.** A reading that makes the next red diagnosable rather than merely red: the runner's load
at the moment, what the session reported in the failed call's own text beside the assertion, which pid and command
line survived, and how long the case's timers (2 000 ms to the interrupt, 1 000 ms to the reading, the call's 6 s cap)
took against the host. The process-death reading of
[the PTY process-death assertions that flake on a loaded host](the-pty-process-death-assertions-flake-on-a-loaded-host.md)
is the neighbouring question, and whether its `/proc`-aware reading is the right one for this case has not been
measured.

## Specs

None contradicted as far as is known. What the two cases hold is `REQ-TOOLS-096`, `REQ-TOOLS-097`, `REQ-TOOLS-098`,
`REQ-SHELL-092` and `REQ-SHELL-093`, with OQ-168's ruling on the soft pause; the gate's meaning as evidence is
`AGENTS.md`'s ("Defects noticed along the way"). A red here is the harness's reading until the product's behaviour is
shown to differ from what the case asserts.

## Relevant files

- `packages/agent-tools/src/terminal/terminal.pty-06.test.ts` — the ping-and-node interrupt case (at 142, the
  assertion at `:158`) inside the "OQ-168 / OQ-147 / OQ-10 on PowerShell and ConPTY" group.
- `packages/agent-tools/src/terminal/terminal.pty-05.test.ts` — the A10 soft-pause case (`it.runIf(PS)` at 130, the
  `AAA` read at `:144`).
- `packages/agent-tools/src/terminal/terminal.pty-01.test.ts` — the handshake-cancel case (`it.runIf` on Linux at 174,
  the "never ran" text at `:190`).
- `packages/agent-tools/src/terminal/foreground.ts` — the interrupt and tree-kill path the cases drive; `killTree` is
  what "gone" is asked about.
- `vitest.config.ts` — `REAL_PROCESS_SUITES`, which runs the part files one at a time, after every other file.
- `.github/workflows/ci.yml` — the `gate (pnpm check)` job on `windows-latest`.
- `docs/defects/the-powershell-interrupt-cases-of-the-terminal-suite-still-fail-alone-on-the-hosted-windows-runner.md` — the pty-06 case's earlier sighting on the same runner.
- `docs/defects/the-pty-process-death-assertions-flake-on-a-loaded-host.md` — the process-death reading this family shares.
- `docs/defects/a-cancel-during-the-first-calls-handshake-can-read-as-cancelled-before-the-command-completed.md` — the pty-01 case's own note.
