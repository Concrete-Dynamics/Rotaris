## A terminal restore case reads the host's own environment, so it is red wherever the host already matches the product

`packages/agent-tools/src/terminal/terminal.pty-04.test.ts` — "PD-TOOLS-001 (OQ-134): a reset restores the snapshot of the
last command the product saw complete, so a soft-paused command that completed unseen is not in it" — is **red on an
unmodified tree**, alone and in the full gate, on this host. It was met on 2026-11-30 while gating a change that touches
no terminal code (`PD-CONFIG-015` / `PD-TOOLS-023` / `PD-ORCH-025`, which move four shipped defaults).

It fails at its third assertion, `expect(r.text).toContain('were restored')`, in about 9.1 s, deterministically — three
runs alone and one in the full `pnpm check`, and three more in the primary checkout at `497559be`, which is `main`:

```
AssertionError: expected 'The soft-paused command `sleep 8` had…' to contain 'were restored'
… the terminal session was forcibly restarted to terminate the process tree, and shell state (working directory,
variables, aliases, background jobs) was lost. There was no earlier shell state to restore.
```

Nothing about the product's behaviour is wrong here. `ForegroundSession.restoreState()` asks
`restoreCommand(backend, snap, { cwd, env: this.deps.env })` what the snapshot holds that the spawn environment does not,
and that function returns **null** when the two agree on every variable and on the directory
(`packages/agent-tools/src/terminal/foreground.ts:1054`), which the product then reports as "There was no earlier shell
state to restore" (`:217`). The shell is spawned with the product's own overrides on top of `deps.env`
(`:1247` — `{ ...this.deps.env, ...NO_PAGER, TERM: 'dumb', PSModuleAnalysisCachePath: '' }`, with `NO_PAGER` at `:777`).
**Where the host's own environment already carries those exact values, the snapshot and `deps.env` agree and there is
genuinely nothing to re-apply.** This host does:

```
$ env | grep -E '^(PAGER|GIT_PAGER|TERM)='      # PAGER=cat  GIT_PAGER=cat  TERM=dumb
$ cat /proc/1/environ … (the values come from the login session, not the product)
```

The case builds its session from `process.env` verbatim (`terminal.pty-04.test.ts:18`), so it inherits them, and its
`were restored` assertion is really an assertion about the host. **Demonstrated**, same tree, same minute:

| Invocation | Result |
| --- | --- |
| `npx vitest run …/terminal.pty-04.test.ts` (host env as it stands) | red (3 of 3) |
| `env -u PAGER -u GIT_PAGER npx vitest run …/terminal.pty-04.test.ts` | **green** |
| the other thirteen `terminal.pty-NN.test.ts` files beside it, in the gate | green |

Unsetting the two pagers and nothing else is enough — with them absent, `restoreCommand`'s first loop emits
`export PAGER=cat` and the plan is non-empty, which is the state every other host is in.

**Not a product defect, and not this change's.** The product's sentence is truthful in both cases; what differs is what
the host hands the test. No requirement is contradicted: `PD-TOOLS-001` says the reset re-applies the snapshot, and a
snapshot identical to the spawn environment re-applies, correctly, nothing. The note is filed rather than a requirement
read as broken.

**Repaired**, 2026-11-30, in the change that met it: the case builds its session's environment with the four keys the
product forces at spawn removed, so the snapshot always holds something `deps.env` does not and the restore is
non-trivial on every host — which is the condition the case needs in order to test anything at all. The case's own
subject (an unseen completion is not in the snapshot, and the restored snapshot does not hold its variable) is
unchanged, and the following assertion (`[]` rather than `[set]`) is untouched. The general shape is worth keeping:
**a case that reads `process.env` and then asserts on a sentence the product composes by *differencing* against that
environment is testing the host.** The sibling fixtures (`terminal.test-support.ts`'s `tool`, `posixSession`,
`backendSession`) build their environments the same way and are exposed to the same thing; none asserts on a restore
sentence after a reset, so none is red today.

## Specs

- None contradicted. `PD-TOOLS-001` (a reset re-applies the snapshot) and `REQ-TOOLS-099` (what a reset loses) are met in
  both readings; the defect is the harness's, which is why no requirement is named as unmet.

## Relevant files

- `packages/agent-tools/src/terminal/terminal.pty-04.test.ts` — the case at 17–53; its session environment at 18.
- `packages/agent-tools/src/terminal/foreground.ts` — `restoreState` at 2154 and its `status: 'none'` at 2156; the
  "no earlier shell state" sentence at 217; `restoreCommand`'s null rule at 1054; `NO_PAGER` at 777; the forced spawn
  environment at 1247.
- `packages/agent-tools/src/terminal/terminal.test-support.ts` — `tool`, `posixSession` and `backendSession`, which read
  `process.env` the same way and are exposed to the same host dependence.
- `docs/archive/defects/a-hard-timeout-reset-can-lose-the-restored-variable-under-load.md` — the note that pinned this
  case's subject (OQ-134); it is about the snapshot's age, not about the host's environment.
