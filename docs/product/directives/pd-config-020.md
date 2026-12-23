[Product directives](../directives.md) › PD-CONFIG-020

<a id="pd-config-020"></a>

### PD-CONFIG-020 — Settings › Models names each slot by its job, shows what it inherits, and removes a workspace override

1. **Names.** The eight editable slots SHALL stand in two groups, *Persona tiers* (Large, Medium, Small) and *Background
   work* (Fallback, Summaries, Improvement analysis, Retrospective, Advisor).
   - Each carries a display name, its key in the mono face, and a purpose. A tier's purpose counts the personas that
     follow it, Intent Classifier excluded.
   - A background slot's purpose states when it runs from the settings that decide it.
2. **Inheritance.** A slot no layer states SHALL show the model it takes and "Inherited from {slot}", and its reasoning
   where that follows too, by the one stand-in rule the loader, the run host and the page read. A dependant's stored level
   is never cleared by another slot's change; the row says when its model does not offer it.
3. **Removal.** A slot whose value the workspace states SHALL offer Remove override.
   - Save deletes that key from the workspace file, and the slot's reasoning key where its reasoning follows, which the
     row states before Save.
   - Until Save the row shows what applies after it, and a run reads the saved value.
   - Leave as configured keeps the stored value. A global value is shown and not removed here.
4. **Repair at the slot.** Under a slot's model the row SHALL state, from that provider row's health:
   - "Not authenticated" or "Error", with the row's own sign-in action;
   - "Checking…";
   - or "No provider serves this model" with Choose a model, where the model is not configured or names a provider the
     list does not hold.
   - "Not checked", "Healthy" and a model naming no sign-in provider draw nothing. Opening the page starts no check.
5. **Sign-in at the provider.** A provider the models use whose sign-in is not stored SHALL say so in its row, "Not signed
   in" beside its status word, which stays the health REQ-NOTIFY-200 defines ("Not signed in · Not checked").
   - A referential message that says only that a model's sign-in provider is not authenticated (REQ-CONFIG-083) SHALL then
     stand at that row and not under "Unresolved references". Which message is of that kind is the configuration's own
     record, never read from the sentence.
   - A synthetic copy the loader registers (REQ-CONFIG-081) adds no message where its original's stands.
   - Every other message keeps its place and its words. The run host, the application log and a run's refusal keep the
     loader's whole list.
6. **Inbound MCP surface.** Evaluated under [R-135](../requests.md#r-135): no command family, `session.*` command or
   `session.start` field is added; the removal travels as the desktop save that exists, and the sign-in record rides the
   configuration snapshot `config.read` already answers, so `config` stays `withheld` in
   `packages/contracts/src/inbound-ledger.ts` (REQ-MCP-124).

**Why, and what it costs.** The owner asked for the Models page to be rethought and chose two of three drawn proposals
together, "ja 1 und 2 zusammen." All eight slots were named only by their configuration key: no word said what a slot
drives, which personas follow it, or that Fallback and Summaries take Small's model when nothing states them. An
override could be changed and never removed, since Save drops an empty pick and nothing deletes a slot key. And a slot
whose provider was not signed in said so only in the provider list above it. Built, the page opened on one line of
configuration language per model a provider not signed in serves, the loader's synthetic copies among them, above the
card that names who needs that provider: the answer stood below the fold at 1000×680.

What it costs:

- **Every slot row is two lines**, as drawn: the name with its key over the purpose, and the picker over the origin line;
  the detail stands under the purpose only while the page explains. A slot following another shows the model it takes
  alone in its closed picker, and "Leave as configured" names it in the opened list. Fewer rows stand above the fold than
  a one-line row would allow; the providers no model uses go behind one control (`PD-CONFIG-002` revision 2) to give the
  space back. *Until 2026-12-23 this said "Every slot row is four lines: name and key, purpose, the detail shown while
  the page explains, and the origin line." Built that way a row stood 95 px against the drawings' 66.*
- **A sign-in reference is learnt at the provider**: its words are not read in full on this page where the provider's row
  says "Not signed in". It is listed as before where no row says so: a provider no model uses, one the list does not hold,
  a list not read.
- **`null` changes meaning in the save**: a null slot now deletes the workspace key where it used to be written as a
  literal `null`. No other sender sends one.
- **A removal is not live**: a run started before Save still reads the saved override, and the row says what applies
  after Save rather than now.
- **A global override is read-only here**: slots save to the workspace file only, so a value stated globally is shown
  with its origin and changed in that file.
- **Disjoint cases on shared requirements (OQ-237).** On `REQ-CONFIG-256`, this directive deletes a slot key the user
  removed, and its reasoning companion where that follows; an empty selection still leaves the key alone. That is
  disjoint from `PD-WORKSPACE-002` (`instructions.overrides`), `PD-CONFIG-003` (`runtime.child_timeout`,
  `runtime.improvement_collector_timeout`), `PD-CONFIG-015` (per-role `permission_mode`, `read_only`,
  `can_publish_artifacts`) and `PD-SESSION-006` (the six session-store keys), and from the role edits `PD-CONFIG-016`
  and `PD-CONFIG-017` extend it with.

> **Narrows:** REQ-CONFIG-256
> **Extends:** REQ-CONFIG-330

The case narrowed, stated exhaustively. REQ-CONFIG-256: a slot the user removed on Settings › Models has its workspace key
deleted, and its reasoning companion where the slot's reasoning follows its stand-in; every other written key, and the
rule that an empty selection leaves the existing key alone, govern as written. REQ-CONFIG-330's three columns and their
accessible names stand; this directive adds the groups, the name and purpose in the slot cell, and the origin line and
the repair line under the model. Clause 5 also narrows one sentence of `PD-LIBRARY-002` revision 6, "The messages reach
the log and Settings › Models' 'Unresolved references'": a message clause 5 places at its provider's row reaches Settings
› Models there, and a synthetic copy's is not shown where its original's stands; the log receives every message as written.
The back-pointer stands under that sentence.

*Raised by the owner, 2026-12-22, choosing Models proposals 1 and 2 together; logged as
[RQ-20261222-M3K8TW](../request-records/rq-20261222-m3k8tw.md). Assigned `PD-CONFIG-020` against this branch's base
(`PD-CONFIG-019`). Pull request #260 holds `PD-CONFIG-020` too; whichever of the two lands second takes the next free
identifier, as this repository's landing-order rule provides.*
