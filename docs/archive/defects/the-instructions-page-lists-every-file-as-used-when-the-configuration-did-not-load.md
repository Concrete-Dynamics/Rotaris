## The Instructions page lists every file as used when the configuration did not load

When the configuration fails to load, the fatal snapshot lists every instruction file with `enabled: true` and no roles.
Settings › Instructions never reads `loadOk`, so it draws each file switched on, as though a run would read it, and shows
no sign that the configuration it describes did not load. Found by reading the code while planning
[RQ-20261222-M3K8TW](../../product/request-records/rq-20261222-m3k8tw.md).

## Specs

The Models and Personas pages draw a configuration that did not load as such; this page states a per-file outcome the
snapshot cannot support. [`PD-CONFIG-017`](../../product/directives/pd-config-017.md#pd-config-017)
clause 1 requires each part to state only what the snapshot holds, and revision 2 has each file state what the settings
make of it, "Not used" where they make nothing.

## Relevant files

- `packages/config/src/snapshot.ts` — `fatalSnapshot` maps every instruction file to `enabled: true` and `roles: []`.
- `packages/ui/src/settings/InstructionsFlow.tsx`, `instructions-flow.ts`, `Inventories.tsx` — none of them reads `loadOk`.

## Outcome — repaired 2026-12-23 (PD-CONFIG-017 revision 2)

The page reads `loadOk`. A configuration that did not load draws one report at the top, as the Models and Personas pages
do; each file's "By settings" cell reads "Not used", the count "0 used · the configuration did not load", and the order
strip, the Skills section and the role prompt claim nothing the snapshot does not hold. The per-file outcome is
`instructionFileStates` in `packages/contracts/src/instruction-files.ts`, the one rule the run host's
`enabledInstructionFiles` reads too. `packages/ui/src/settings/instructions-flow.test.ts` holds it.
