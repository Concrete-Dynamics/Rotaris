## A refused playbook catalogue read leaves "Reading the catalogue…" forever

The renderer asks for the playbook catalogue once. When the request is refused it keeps its initial `null`, drops the
reason and never asks again, and Settings › Personas draws `null` as "Reading the catalogue…". The page then says it is
reading for as long as the window stays open, and the reason for the refusal is never shown. Found by reading the code
while planning [RQ-20261222-M3K8TW](../../product/request-records/rq-20261222-m3k8tw.md).

## Specs

REQ-ORCH-026 requires the settings interface to list the catalogue; a refusal leaves it neither listed nor explained,
and the page claims a read that is no longer under way. The catalogue moves to
Instructions under [`PD-CONFIG-011`](../../product/directives/pd-config-011.md#pd-config-011) revision 2, which states the
refusal in words there.

## Relevant files

- `apps/desktop/src/renderer/main.tsx` — `if (r.ok) setPlaybooks(…)`: a refusal leaves `null` and keeps no reason.
- `packages/ui/src/SettingsView.tsx` — draws `null` as "Reading the catalogue…".

## Outcome — repaired 2026-12-23 (PD-CONFIG-011 revision 2 §3, PD-CONFIG-017 revision 2)

The renderer keeps the refusal's reason, and a rejected request's, as `playbooksError`, and the catalogue, now the Playbook
section of Settings › Instructions, says "The catalogue could not be read: <reason>." in place of the reading sentence.
It still asks once per Settings mount; leaving Settings and coming back asks again. `packages/ui/src/settings/instructions-flow.test.ts`
holds the sentence.
