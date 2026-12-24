## A continued session keeps the sandbox mode its row was created with
`sessions.sandbox_mode` is written when the session is created and never moved. A prompt, resume, retry or continue
runs under the configuration then in force and rewrites `sandboxed` and `sandbox_backend`, so after a configuration
change one row can read `workspace-write` beside `sandboxed = 0`, or `off` beside a confined run. A launch override is
likewise not carried into a later run. Found by reading the code on 2026-12-24; not reproduced by a run.
## Specs
No requirement found that says the column follows later runs; REQ-SANDBOX-122 rules the mode's sources.
## Relevant files
- `packages/store/src/dal.ts`: the session upsert leaves `sandbox_mode` as inserted.
- `packages/engine/src/sessions.ts`: writes the column only when the session is created.
