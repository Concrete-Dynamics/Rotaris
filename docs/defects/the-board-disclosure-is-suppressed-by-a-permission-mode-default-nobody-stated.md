## The board-run disclosure is suppressed by a permission-mode default the user never stated

`apps/desktop/src/workspace-service/delivery.ts` decides whether a release is "unattended" by comparing
`runtime.permission_mode`, read off the resolved configuration snapshot, against the literal `autonomous`. Two facts
follow from it: `disclosed()` (`:176`) treats a launch as already disclosed, and `permissionsOf()` (`:178`) hands the
run the workspace's own permission mode rather than the permissive mode a disclosure grants.

The comparison is sound only while `autonomous` is a value a user must choose. It was, under the shipped default `ask`.
`PD-TOOLS-023` makes `autonomous` the shipped default, and from that moment the resolved value can no longer tell a
workspace **nobody configured** from one whose owner **chose autonomous** — both resolve to `autonomous`. A workspace
with no `runtime.permission_mode` anywhere in either scope is therefore read as having opted in to unattended work:

- its board-run release state arrives as `accepted` and no disclosure is shown, where `REQ-TRACE-472` requires the
  first action that would start a run to declare its permissions, the worktree it is confined to, and a way to abandon
  it, and where `REQ-TRACE-474` excuses the disclosure only "where the workspace already opted in to unattended work";
- its board runs take `permissions: 'workspace'` — the resolved `autonomous` — rather than the `permissive` the
  disclosure grants (`REQ-TRACE-472`'s audit sentence: "The permissions the run was actually granted SHALL be written
  onto its session record").

Neither is visible in the default change's own diff, and neither failed before it: the difference between the stated
value and the resolved value was unobservable while the two coincided. It was found by a test failing, not by reading —
five tests in `apps/desktop/src/workspace-service/delivery.test.ts` (`REQ-TRACE-472/482/464`, `REQ-TRACE-472/482`,
`REQ-TRACE-478/472` twice, `REQ-TRACE-472`) that had encoded the "opted in is an act" reading and broke the moment the
default moved.

**Repaired**, 2026-11-30, in the change that made the default: `workspaceUnattended()` now asks
`statingFileOf('runtime.permission_mode', …)` whether a scope file **states** the key, and only a workspace that states
it and resolves to `autonomous` counts as unattended. `PD-TOOLS-023` clause 5 records the rule and
`delivery.test.ts` holds the two cases apart, so the pair cannot silently converge again. The general shape is worth
keeping in view: **anywhere the resolved configuration is asked to stand for a user's decision, a shipped default that
now equals the decision value dissolves that distinction.** `packages/ui/src/settings/ConfigSettings.tsx`'s
`autonomous` confirmation (REQ-CHAT-009, REQ-TOOLS-077) is the next place the same question is worth asking: it is
raised only on a *change* to `autonomous`, so a user the default puts there is never shown it.

## Specs

- `REQ-TRACE-472` — the elevation never happens without disclosure; the permissions actually granted are written onto
  the session record. Both were silently unmet for a workspace stating no mode.
- `REQ-TRACE-474` — "SHALL say **nothing** where the workspace already opted in to unattended work". The opt-in was
  read off the resolved value rather than off a file, so a workspace that opted into nothing was excused the
  disclosure.
- `PD-TOOLS-023` clause 5 — the rule this repair implements, minted with it.
- Related and *not* a defect: `REQ-SANDBOX-107`'s advisory names `ask` as the shipped default in its own text, so its
  stated reason is partly spent; its behaviour is unchanged, and the sentence is left as the record of why the advisory
  advises rather than blocks (`PD-TOOLS-023`, "Why, and what it costs").

## Relevant files

- `apps/desktop/src/workspace-service/delivery.ts` — `workspaceUnattended()`, and the `workspaceStatesPermissionMode`
  flag `loadConfig()` sets; `disclosed()` and `permissionsOf()` are the two readers.
- `apps/desktop/src/workspace-service/delivery.test.ts` — the two tests holding "states nothing" and "states
  `autonomous`" apart from each other.
- `packages/config/src/load.ts` — `statingFileOf`, which answers null when no scope file states a path; the signal the
  comparison replaced.
- `docs/product/directives/pd-tools-023.md` — clause 5, and the "Why, and what it costs" paragraph.
