## Settings offers a model, a reasoning level and a prompt for Intent Classifier that no run reads

Settings › Personas draws a model picker and a reasoning control on the `intent-classifier` row, and Settings › Instructions
offers that persona a role-prompt editor. None of the three reaches a run. The classifier picks its model from the
`small_model`, `fallback_model` and `default_summary_model` slots alone, asks for no reasoning level and no tools, and
sends its own fixed prompt. A value saved there is written to the file and has no effect. Found by reading the code while
planning the Settings rework of [RQ-20261222-M3K8TW](../../product/request-records/rq-20261222-m3k8tw.md); the engine is right
and stays as it is.

## Specs

REQ-ORCH-009 selects the classification model from the three slots in that order, before any role's overrides are in
scope, so the engine follows the specification. The settings surface offers controls for values the run never reads,
which REQ-CONFIG-338 (the role table's interactive Model and Reasoning cells) did not foresee for this persona.
[`PD-CONFIG-011`](../../product/directives/pd-config-011.md#pd-config-011) revision 2 has the row stand under Small and draw no
control, and [`PD-CONFIG-017`](../../product/directives/pd-config-017.md#pd-config-017) revision 2 hides its prompt editor.

## Relevant files

- `apps/desktop/src/run-host/configuration.ts` — `classifierSlotsOf` reads only small, fallback and summary.
- `packages/engine/src/intent/classifier.ts` — `selectSlot` is slot-only; the request carries `thinking: 'unset'` and `tools: []`, and the prompt is `CLASSIFIER_SYSTEM_PROMPT`.
- `packages/config/src/defaults.ts`, `packages/config/src/local-model.ts` — a file can state `personas.intent-classifier.model`; nothing reads it.
- `packages/ui/src/settings/ConfigSettings.tsx` — `PersonasSettings` draws the model and reasoning controls for every role.
- `packages/ui/src/settings/InstructionsFlow.tsx` — the role-prompt editor is offered for every role.

## The Instructions half — repaired 2026-12-23 (PD-CONFIG-017 revision 2)

Settings › Instructions no longer offers `intent-classifier` a prompt editor: chosen there, the order strip says the
persona is told only Rotaris's own fixed classification prompt, and the Role prompt section says the prompt is fixed and
draws no field. The Personas half, the model and reasoning controls on the row, stands; the note stays open for it.

## The Personas half — repaired 2026-12-23 (PD-CONFIG-011 revision 2)

Settings › Personas stands the `intent-classifier` row under Small whatever its file states, and the row draws no
control: its Model cell reads "Small, then Fallback, then Summaries" with a link to the model slots on Models, and its
Reasoning cell reads "No level requested". A value a file already states stays in the file, unread, and the page offers
no way to write another. `packages/ui/src/settings/personas-table.test.ts` holds it ("intent-classifier stands under
Small with no control even when its model is set"). The engine is unchanged. With both halves repaired the note is ready for
`docs/archive/defects/`.
