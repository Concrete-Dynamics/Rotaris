[Product directives](../directives.md) › PD-CONFIG-011

<a id="pd-config-011"></a>

### PD-CONFIG-011 — what stands first inside a Settings category, and what stands once

*Revision 2 (2026-12-22, [RQ-20261222-M3K8TW](../request-records/rq-20261222-m3k8tw.md)) — clauses 2 and 3, and clause 4's
Trigger column and heading. Revision 1 is quoted where it is replaced.*

Four arrangements inside the Settings categories, none of which adds or removes a category, a control or a stored value
(revision 2 adds one control, the Undo of a pending change):

1. **Models: the providers stand before the model slots.** The category SHALL draw the providers card first, the model slots under a "Model slots" heading second, and Dictation third.
2. **Personas: grouped by what a persona follows — revision 2.** The role table SHALL have three columns, Persona, Model, Reasoning.
   - Its rows stand under Large, Medium, Small and Own model, each heading naming the tier's model and counting its
     personas, bound to its rows for assistive technology.
   - The Persona cell holds the display name, the identifier in the mono face beneath it, and the tool list the files
     state where they state one; that list is the Tools cell `PD-CONFIG-001` names.
   - Under each value a line states its origin, with Remove override where the origin is the edit scope; a pending change
     says where it lands and can be undone.
   - The model picker offers first Inherited (with its tier) where no layer states the model, or Unset at the value's
     origin; then Large, Medium and Small tier, each with its model; then every specific model.
   - Intent Classifier stands under Small, states the slots it uses and draws no control.

   > *Revision 1 said, and no longer governs:* "**Personas: the role's name stands once.** The role table SHALL have five
   > columns in this order: Persona, Model, Reasoning, Scope, Tools. The Persona cell holds the role's identifier in the
   > mono face."
3. **The playbook catalogue — revision 2.** The playbook catalogue stands on Settings › Instructions, each slot closed as
   before: a disclosure, closed when the page opens, whose summary line names the slot and counts its variants; opened, it
   lists every variant identifier and its text.

   > *Revision 1 said, and no longer governs:* "**Personas: the playbook catalogue is closed until asked for.** Each slot
   > SHALL be a disclosure, closed when the category opens, …" — the catalogue stood on Personas.
4. **Skills: a skill is one entry.** The table SHALL have five columns in this order: Skill, Source, Trigger, Invocation, Load. The Skill cell holds the skill's name, its description and the path of its `SKILL.md`, each on a line of its own; the description keeps its tooltip and accessible description, and the path keeps REQ-WORKSPACE-149's elision with the full path as its tooltip and accessible description.
   *Revision 2:* the Trigger column stands only while a listed skill states a trigger, and on Settings › Instructions the
   skills stand under that page's "Skills" heading, which takes the place of the header card's title; the "Enable skills"
   toggle with its accessible name and description, and the two header actions, stand as before.

**Why, and what it costs.** The owner asked for the Settings page and every tab in it to be reworked, "information architecture, ux, ui", with functionality preserved ([R-105](../requests.md#r-105)). Each clause answers a measurement of the built view on `131d02cb`:

- *Providers first.* A slot can only name a model a provider serves, and the notice that sends a person to this category says "No model provider is authenticated yet". Under the seven slot rows the providers began 470 px down the body at 1400×900 and below the fold at the minimum window. Cost: a person who comes to change a slot scrolls past six provider rows.
- *The name once.* "Persona" and "Role" printed the same identifier in two columns for all fifteen roles: the built view has no second name to show. With six columns the table needed 683 px of a 645 px body at 1000×680, so the category scrolled sideways, which the `settings-body` layout contract forbids. Cost: if a persona ever carries a display name distinct from its role, the column returns by a revision of this clause.
- *The catalogue closed.* The eight slots stood 1 300 px under the role table at 1400×900, each headed in the mono face at 24 px, above the 20 px of the view's own title. It is reference text read when writing an override. Cost: one press before a slot's text can be read or searched in the page.
- *One entry.* Seven columns needed 862 px of the 645 px body at the minimum window, and at 1400×900 a description ran eight lines in a 280 px column beside a path cut mid-word. Cost: the description shows three lines until its row is pointed at or holds focus; its whole text remains the cell's accessible description.

**Why revision 2, and what it costs.** The owner asked for Personas to be rethought and chose the third of three drawn
proposals. The picker offered the tiers as `small_model`, `medium_model` and `large_model` without their models, and twelve
of fourteen personas followed a tier without the page saying which. The Tools column was empty in fourteen of fourteen
rows, and an identifier stood where a name belongs. Intent Classifier offered a model and a reasoning control that no run
reads: it classifies with Small, then Fallback, then Summaries, and asks for no level. The catalogue moves to
Instructions, where the playbook is one of the parts an agent is told (`PD-CONFIG-017` revision 2). What it costs:
"Inherited" stands in most rows and the heading says which tier; a pending tier choice leaves its row in the saved group
until Save; the reasoning a tier's model actually uses is not reported by the configuration, so "Default" stays a word;
and a reader looking for the catalogue on Personas finds it on Instructions, as Find does. Inbound MCP surface, under
[R-135](../requests.md#r-135): no command family, `session.*` command or `session.start` field is added, and `config`
stays `withheld` (REQ-MCP-124).

> **Narrows:** REQ-CONFIG-338, REQ-CONFIG-339, REQ-CONFIG-341, REQ-WORKSPACE-067
> **Extends:** REQ-CONFIG-329, REQ-ORCH-026

The cases narrowed, stated exhaustively. REQ-CONFIG-338: the number of columns, the "Role" column, and (revision 2) the
Scope and Tools columns, whose content stands as the origin line under each value and the tool line under the
identifier; that Model and Reasoning are interactive, and that the tool list is read-only as `PD-CONFIG-001` narrows it,
govern as written. REQ-CONFIG-339 (revision 2): the picker's first entry, the three tiers labelled "{Large|Medium|Small}
tier" with their models in place of the slot names, and the group headings; that tiers precede the specific models and
that a role may target either govern as written. REQ-CONFIG-341 (revision 2): the Scope column becomes a line under each
value and its Unset action reads "Remove override", with the pending line and Undo beside it; the origin vocabulary, the
precedence chain, the rule that the action appears only where the origin equals the edit scope, its accessible name, and
that the edit scope survives Discard govern as written. REQ-WORKSPACE-067: that Path and Description are columns of their
own, and (revision 2) that Trigger is a column while no listed skill states one and that the header card is titled
"Portable skills"; every cell's content, tooltip, accessible description and label governs as written, as do the toggle
and its two actions. REQ-CONFIG-329 fixes no order for its two cards and REQ-ORCH-026 requires that every slot, variant
identifier and text be listed, which an opened disclosure does; this directive adds the order and the closed first state,
and (revision 2) the page that lists them.

*Raised by the owner, 2026-11-18, in conversation; logged as [R-105](../requests.md#r-105). Minted by the agent that built it (`claude-fable-5-2`) under the owner's words in that request ("you have full control at what you want to do there") and the standing delegation [R-098](../requests.md#r-098). The owner worded the request; the agent worded this directive.*

*Revision 2, 2026-12-22: the owner chose Personas proposal 3 and Instructions proposal 1; logged as
[RQ-20261222-M3K8TW](../request-records/rq-20261222-m3k8tw.md).*
