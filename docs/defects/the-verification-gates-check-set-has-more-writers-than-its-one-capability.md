## The verification gate's check set has more writers than its one capability

REQ-TOOLS-160 gives the verification-gate check set exactly one writer — a capability taking the proposed set of
checks and a reason for the change, outside the public tool surface (REQ-TOOLS-003) and available only to the run that
maintains the gate, declining in-band in three named cases, every attempt recorded under REQ-TOOLS-190. This build has
no such capability — `missing_reason`, `invalid_suite`, `requires_proposal` and the REQ-TOOLS-190 entry exist nowhere
outside the specification — while the check set is reached by four paths that are not it: the configuration file under
the user's own hand (PD-CONFIG-018 clause 6 names it as where the suite is authored), REQ-LIBRARY-063's gate
application `writeVerifierSection` (`packages/config/src/writers.ts`), `configure set` (whose class table holds
`verifier` as an authority key, `packages/contracts/src/configuration-keys.ts`), and the desktop's `config.setField`
patch write (`apps/desktop/src/workspace-service/index.ts`). None of the four requires a reason, implements the three
declines, or writes the REQ-TOOLS-190 record.

Noticed by the second independent review round of the Settings › Review slice (2026-12-13, finding R2-2 on PR #191)
while it read PD-CONFIG-018 clause 6 — corrected that round to name the dedicated and the generic writers — against
REQ-TOOLS-160's "exactly one writer". Read from the code, not reproduced: the requirement's capability is unbuilt, so
no execution can exercise it.

## Specs

REQ-TOOLS-160 states the check set "has exactly one writer" and that the capability "and the probe of REQ-TOOLS-159 are
outside the public tool surface (REQ-TOOLS-003) and are available only to the run that maintains the gate";
REQ-TOOLS-190 makes every write and decline recordable. The four paths above write the set with none of that. Whether
the requirement governs only the writes a run proposes through the capability — leaving REQ-LIBRARY-063's approved
application and the user's own edits outside its "one writer" — or every path the build reaches the set by, is not
stated by the requirement, by REQ-LIBRARY-009/063, or by any directive: it is raised as
[OQ-559](../architecture/open-questions/71-spikes-and-later-questions-38.md#oq-559) and not ruled by this note.

## Relevant files

- `packages/config/src/writers.ts` — `writeVerifierSection`, REQ-LIBRARY-063's gate application, writes the section
  from an approved proposal.
- `packages/contracts/src/configuration-keys.ts` — `AUTHORITY_TOP` holds `verifier`; the class table admits every key
  that is not `never` or `unknown` for `configure set`.
- `packages/agent-tools/src/policy.ts` — the `configure` ruling: an authority key's set asks when `env.attended`, and
  with no one to ask it is denied.
- `apps/desktop/src/workspace-service/index.ts` — `config.agentWrite` (the `never`/`unknown` refusal) and
  `config.setField`'s patch write.
- `docs/product/directives/pd-config-018.md` — clause 6 names the dedicated writer and the generic paths; the
  divergence surfaced there.
- `docs/architecture/open-questions/71-spikes-and-later-questions-38.md` — OQ-559, which asks which writers
  REQ-TOOLS-160 governs.
