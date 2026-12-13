[Product directives](../directives.md) › PD-CONFIG-018

<a id="pd-config-018"></a>

### PD-CONFIG-018 — Settings › Review is the one view of the verification suite and of what a run is kept to at the end: the checks, the judgments and gates, and the improvement loop

1. **The page.** Settings › Review SHALL hold, in this order, the checks (clause 2), the judgments and gates (clause 3) and
   the improvement loop with its analysis timeout (PD-CONFIG-012 clause 1, unchanged). [PD-CONFIG-012](pd-config-012.md#pd-config-012)
   clause 1's inventory for Review — "the improvement loop and its timeout" — is **extended and not displaced**: both
   controls stand as they stood, under their own heading, at the foot of the page. Review is neither the Requirements
   board's review pane (which reviews a RUN and its evidence) nor the Library's proposal list: it is the configuration a
   run is held to, read from one place.
2. **The checks.** One row per entry of `verifier.checks`, in the file's order, each drawn from the one gate schema of
   REQ-CONFIG-145 (REQ-LIBRARY-009 (c): there is no second, improvement-specific gate schema). The columns SHALL be the
   check's name (the row's head), its command, its declared role, its effect — `blocking` or `advisory`, and the row
   says which and never the word alone — and its limit in whole seconds. A role the file does not state SHALL read as
   **unstated** and never as `other` (REQ-CONFIG-145's "deliberately unstated"), and a check's working directory and
   failure pattern SHALL be that row's own explanation behind its control, not further columns (PD-CONFIG-012 clause 4).
   The empty state SHALL tell REQ-CONFIG-056's three values apart in words: a configuration that states no checks and one
   that states an empty list are two different sentences, because the first says nothing and the second says the gate
   has nothing to run against.
3. **The judgments and gates.** The five fields of REQ-CONFIG-140..144 SHALL each stand as one row — its resolved value,
   and where the whole section is unstated the requirement's own default: On or Off for the completion gate
   (REQ-CONFIG-140) and for the authoring switch (REQ-CONFIG-142); whole seconds, or **no suite budget** for
   REQ-CONFIG-141's stated `null`; whole seconds for the probe budget (REQ-CONFIG-143); and a whole number, zero
   included, for the repair passes (REQ-CONFIG-144). Each row carries its own explanation. The page SHALL draw no
   control over any of them: they are the configuration file's (clause 6 names the writers that reach the section),
   and a control there would be a second way to state a rule the gate lives by.
4. **The act a calibration would be.** *(Not built — clause 5. These sentences are fixed now so that the surface which
   eventually draws the act does not have to invent its rules.)* Calibrating the gate SHALL be an act of a **role**, not
   of a person: the probe is a capability a role holds and a run exercises, and a person pressing a control is not the
   same thing as a role granted the capability, so no screen becomes the place the gate is calibrated from and no user
   preference is a permission to do it. The state a calibration produces SHALL be written by the tool that owns it; a
   user SHALL NOT edit the gate's state, and no screen SHALL offer an edit of it. A calibration SHALL NOT change what a
   run **already in flight** is held to: that run keeps the gate it started under, and a calibration takes effect at the
   next run's start. A probe the permission policy **refuses** SHALL leave the state **unchanged** — no verdict, no
   error and no note overwrites the state that was there, and the refusal is reported without being recorded as one.
5. **What is not built, named.** Calibrating the gate is **not built**: there is no probe runner (the probe capability
   of REQ-TOOLS-159), no writer of a gate's state and no event recording one. The page SHALL therefore draw **no
   calibration action**, and SHALL state in words, where the direction drew the action, that a calibration is not built.
   It SHALL draw no header figure of coverage, no count of roles a suite covers, no "not covered" status and no
   attention mark on the navigation entry for this page: every one of those is a claim nothing in the build writes, and
   the build states what it does. The approved direction's one filled action, "Gate kalibrieren", is **departed from
   deliberately** and this clause is the departure; the direction is kept beside the build
   (`docs/design/mockup/settings-review/04-entwurf.html`).
6. **The section is read at last.** `@rotaris/config` SHALL read the `verifier:` section — REQ-CONFIG-139's
   three-valued suite, the five judgments of REQ-CONFIG-140..144 and every entry of REQ-CONFIG-145 — and project it into
   the snapshot Settings consumes (`ConfigSnapshot.verifier`), so the screen names a section and never a file
   (REQ-CONFIG-279). Until this directive `SECTION_KEYS` **declared** the key and no load path read it: REQ-LIBRARY-063's
   gate application (`writeVerifierSection`) — the section's dedicated writer — wrote a section that no reader, no
   screen and no run host ever saw. This directive adds no writer and this page writes none of it — the suite is
   authored by editing the configuration file, and the empty state names that file (REQ-CONFIG-437). The section is
   not sealed to that one writer: `configure set`'s scoped per-field write reaches it as it reaches every key the class
   table admits — a `verifier:` key is an authority key, so where a user is present the set asks them and where none is
   it is refused, and the `never` and `unknown` classes are refused in any case (PD-CONFIG-014) — and the desktop's
   `config.setField` patch write reaches it too. A fault in an entry SHALL be a load error naming that entry
   (REQ-CONFIG-146/147), which is what those requirements already say and what nothing enforced while nothing read the
   section. Every whole number the shared section reader reads SHALL be held to the safe range —
   `Number.isSafeInteger`, the predicate the snapshot schemas that carry these values themselves enforce
   (`z.number().int()`) — so a file stating a whole number past it fails the load, naming the key and the range,
   `verifier:` not alone. The third independent review round (2026-12-13) measured this over every key the reader
   reads — 61: the `agents.yaml` sections' 53 and the 8 whole-number keys one `models.yml` entry carries — at the
   base and at the head. At `2**53` the load refuses all 61, naming the key and the range; at `2**53 - 1` every key
   without a smaller bound of its own still loads. At the base, 13 of the 61 were refused only later, at the
   projection — the file loaded and the snapshot schema refused it — so for those the refusal now moves earlier and
   the load names the key and the range in its own words: `checkpoints.max_per_session`; `runtime.max_children`,
   `runtime.max_active_children`, `runtime.max_depth`, `runtime.max_iterations`, `runtime.child_timeout`,
   `runtime.improvement_collector_timeout`, `runtime.retrospective_timeout`, `runtime.event_retention_per_session`;
   `circuit_breaker.review_interval_tool_calls`, `circuit_breaker.review_interval_messages`;
   `display.tool_result_max_lines`, `display.tool_input_max_lines`. For 42 more of the 61 the load's refusal is
   **new** — the base's load accepted the value and its projection passed it — `verifier.probe_timeout` among them,
   where the section had no reader and no projection at all before this directive, with `verifier.suite_timeout` and
   `verifier.max_repair_attempts`; `requirements.scheduling.{max_concurrent_units, max_concurrent_requirements,
   queue_limit}`, `requirements.human_in_the_loop.answer_timeout_minutes`,
   `requirements.execution.{retry_limit, unit_timeout_minutes, decomposition.max_units}`;
   `compressor.{timeout_seconds, default_threshold, chars_per_token, preserve_recent_turns}`;
   `runtime.{message_limit, child_stall_timeout, llm_response_timeout, model_timeout, tool_call_timeout,
   summary_timeout, shell_command_timeout, shell_background_timeout, auto_retries_transient, auto_retries_validation,
   relentless_max_cycles, task_consecutive_retry_limit, relentless_audit_timeout}`;
   `circuit_breaker.{tool_call_threshold, message_count_threshold, max_recent_events, max_transcript_chars,
   repetition_threshold, cycle_threshold}`; `personas.<role>.stall_timeout`; and the 8 whole-number keys of a
   `models.yml` entry (`max_input_tokens`, `max_output_tokens`, `context_compression_threshold`, `timeout`,
   `num_retries`, `top_k`, `seed`, `max_parallel`). The remaining 6 refused `2**53` at the load before this
   directive too, by their own upper bound — `compressor.threshold_percentage`, `advisor.max_uses`,
   `runtime.shell_max_background_sessions`, `runtime.terminal_stream_interval_ms`,
   `runtime.terminal_stream_buffer_kb`, `runtime.memory_diagnostics_top_frames` — and they refuse it still, the
   message now naming the safe range.

   > *Corrected before landing (the independent review of this slice, 2026-12-12): this clause read "**There is no
   > second writer**" and named only `writeVerifierSection`. That was false of the runtime — the generic configuration
   > writes reach the section too — and the sentence now names them. The page writes none of it
   > either way, and its read path is unchanged.*

   > *Corrected before landing (the second independent review round of this slice, 2026-12-13): the correction above
   > read "the generic configuration writes reach every key" — true only of the classes the write path admits, the
   > `never` and `unknown` classes refused — and this clause read "as every configuration key is" and "(a `verifier:`
   > key is an authority key and always asks the user, PD-CONFIG-014)" — the set asks only where a user is present and
   > is refused where none is (`packages/agent-tools/src/policy.ts` decides `ask` on attendance and `deny` without it).
   > All now say so, and the clause also names the sharpening this slice gave the shared section reader: a whole number
   > past the safe range fails the load, moved earlier where a snapshot schema carries the field and a new refusal at
   > the load for `requirements.scheduling.queue_limit`, which none carries yet.*

   > *Corrected before landing (the third independent review round of this slice, 2026-12-13): the clause's
   > sharpening paragraph read `verifier.probe_timeout` as a field whose snapshot schema carried the value — "the
   > file used to load and the projection was refused" — but the base projected no `verifier:` section at all, so
   > nothing refused it then and its refusal, like `verifier.suite_timeout`'s and `verifier.max_repair_attempts`',
   > is new. It named `requirements.scheduling.queue_limit` as the one new refusal, where the round's per-key
   > measurement finds 42 — `requirements.scheduling.max_concurrent_units`, `compressor.timeout_seconds` and
   > `runtime.model_timeout` among them — and three fields as moved, where it finds 13. The paragraph now carries
   > the measurement, and the reading it replaced stays above it, as this record keeps a falsified reason beside
   > its replacement.*
7. **What this directive does not add.** No command family, no `session.*` command, no `session.start` field and no
   configuration key: evaluated under [R-135](../requests.md#r-135), the inbound MCP surface is untouched and `config`
   stays `withheld` in `packages/contracts/src/inbound-ledger.ts` (REQ-MCP-124). The two controls this page writes are
   the improvement ones REQ-CONFIG-256's list already names, written through the runtime save as they were; nothing else
   on the page writes anything.

**Why, and what it costs.** The owner approved the drawn direction `04-entwurf` of Settings › Review
([R-155](../requests.md#r-155)): the checks table and the judgments and gates on ONE page beside the improvement loop
that was already there, so an operator reads what a run will be kept to without opening a YAML file — and so the
"Prüfungen" that decide a run's completion stop being a section nothing in the build reads. The three directions
against which it was chosen (`01-coverage-matrix`, `02-run-pipeline`, `03-rules-workbench`) draw figures that need a
runtime this build does not have, and they are kept beside the choice.

What it costs:

- **The page states more than it can do.** Every judgment is a readout and the one action the direction drew does not
  exist; a reader who wants the gate calibrated gets words and not a control. That is the record's own rule — a control
  that looks live and does nothing is worse than no control — and the cost is real and is named on the page.
- **Two rules disagree about a skipped check, and the page says so instead of choosing.** A blocking check the suite
  budget never let start leaves the completion gate unsatisfied (REQ-ORCH-116, REQ-ORCH-124), while REQ-CONFIG-141 reads
  a skipped check as withholding nothing at all; both are live and no ruling settles them, so the suite-budget row names
  both readings and takes neither as the fact, and the pair is raised as
  [`OQ-558`](../../architecture/open-questions/71-spikes-and-later-questions-38.md#oq-558), which asks which of the two
  governs and leaves that to a ruling rather than to this directive. For the same reason the page says in words where the five judgments
  stand that **no suite runs yet** — nothing in this build executes a check or puts a gate to a run — rather than
  leaving a present-tense rule to read as a suite that has already run, as clause 5 names the calibration that is not
  built.
- **One requirement names one writer, and this build reaches the section by four paths.** REQ-TOOLS-160 gives the
  verification-gate check set exactly one writer — a capability outside the public tool surface, taking the reason for
  the change, declining in three named cases and recorded under REQ-TOOLS-190 — and this build has no such capability:
  the section is written by the configuration file under the user's hand, by REQ-LIBRARY-063's gate application
  (`writeVerifierSection`), by `configure set` and by the desktop's `config.setField` patch write, and none of the four
  carries the capability's rules. The divergence is recorded as
  [the defect note](../../defects/the-verification-gates-check-set-has-more-writers-than-its-one-capability.md), and
  which writers the requirement governs — the capability's proposed writes alone, with the approved application and the
  user's own edits outside it, or every one of the four — is raised as
  [`OQ-559`](../../architecture/open-questions/71-spikes-and-later-questions-38.md#oq-559), which asks it and leaves the
  ruling out of this directive.
- **The section becomes load-bearing.** A malformed `verifier:` entry that a file has carried unread since the key was
  declared now **refuses the load**, because REQ-CONFIG-146's errors have a reader at last. The remedy is the one the
  fatal report prints: correct the named entry and load again.
- **The snapshot grows a field.** `ConfigSnapshot.verifier` is optional, because a snapshot that carries no
  configuration at all is not a configuration error; a screen reading an older projection falls back to the requirement's
  defaults rather than to an empty page.
- **No origin is reported for these six.** PD-CONFIG-012 clause 5 shows where a value comes from only where the snapshot
  reports it (the runtime mapping's keys, the slots, the roles), and the `verifier:` projection does not carry the two
  files' raw mappings; the page therefore tells a default from a stated value only through the values themselves.
- **The direction's columns are not kept whole, and its figures are dropped.** The working directory and the failure
  pattern become a row's explanation rather than two more columns (the Settings brief's one-field-to-a-row discipline,
  [R-097](../requests.md#r-097)),
  and the coverage header, the role-gap count and the "not covered" row are not drawn at all (clause 5).
- **The improvement loop stays where it is.** PD-CONFIG-012 clause 1 puts it on this page, and a directive that moved it
  to Delegation would have to displace that clause; the draft direction draws neither, and the record wins over the
  draft.
- **Disjoint cases on shared requirements (OQ-237).** On `REQ-CONFIG-464`, this directive adds the suite to the values
  the screen **declines to author** — a check list is a file edit whose empty state names the file, as a tool server and
  a lifecycle hook are — disjoint from [PD-CONFIG-016](pd-config-016.md#pd-config-016) (a persona's `tools` and
  `delegates_to` from the Delegation matrix) and from [PD-CONFIG-015](pd-config-015.md#pd-config-015) (the three
  per-role permission fields). On `REQ-CONFIG-256`, the page's only writes are the two `runtime:` keys PD-CONFIG-003
  already placed here, disjoint from `PD-CONFIG-015` and [PD-WORKSPACE-002](pd-workspace-002.md#pd-workspace-002). On
  `REQ-CONFIG-056`, the three-valued suite of `verifier.checks` is the value this directive makes visible on a screen,
  disjoint from `checkpoints.enabled` and `hooks.entries`, which the surfaces that own them draw.

> **Extends:** REQ-CONFIG-056, REQ-CONFIG-146, REQ-CONFIG-464

*Raised by the owner, 2026-12-12, approving the `04-entwurf` direction of `docs/design/mockup/settings-review/` for
Settings › Review; logged as [R-155](../requests.md#r-155). Assigned `PD-CONFIG-018` against this branch's base
(`PD-CONFIG-016`): `PD-CONFIG-017` is the Instructions slice's, on the slice that lands first. Minted by the agent
that built it under the owner's standing delegation [R-098](../requests.md#r-098).*
