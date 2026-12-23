# Agent list, context rings, inspector — brief

**Status:** implemented 2026-12-22, provider quota reading added 2026-12-23; partially verified — component renders of the real markup, shell CSS and `rotaris-dim` tokens at 320 px and 260 px in four states (known, unknown, recorded zero, 1 M tokens with a signed-out provider) measured no horizontal overflow and 24 px rows; the built-app capture of §11 (`pnpm app:drive`, `pnpm ui-review`) is outstanding, and the quota addition has not been built, typechecked or tested
**Written:** 2026-12-22 by `design-ui` for [RQ-20261222-RBX0KK](../../product/request-records/rq-20261222-rbx0kk.md)
**Surface:** the inspector's context, usage, cache and provider block; §7 row "Agent list, context rings, inspector"; mockup section `WORKSPACE` → `inspector`; nearest built code `packages/ui/src/Inspector.tsx`, `packages/engine/src/run/context-metrics.ts`, `packages/engine/src/run/aggregates.ts`; theme `rotaris-dim`

## 1. Authority

- `REQ-MONITOR-052` as narrowed by `PD-MONITOR-011` and `PD-MONITOR-014`, and the panel arrangement of `PD-SHELL-017` clause 4: the inspector keeps its head, identity, controls, tools, artifacts, changes, foot acts, empty state and drawer form.
- `REQ-MONITOR-049`, `REQ-MONITOR-065` (narrowed by `PD-MONITOR-014`), `REQ-MONITOR-080`, `REQ-MONITOR-081`, `REQ-MONITOR-086`, `REQ-MONITOR-087` (narrowed by `PD-MONITOR-014`), `REQ-MONITOR-089` and `REQ-MONITOR-281`: the agent's own context reading, compression threshold and count, and the estimation ratio.
- `REQ-MONITOR-090` as extended by `PD-MONITOR-014`: the inspector's **Compact** action uses the same manual compression path, enablement and reasons as the Run panel's.
- `REQ-PROVIDER-123`..`127`: supported subscription usage readings (Codex and Copilot here; Claude Code's tool credential is never read under `PD-PROVIDER-002`); a percentage clamps to 0–100 and rounds half-up, and the cache percentage follows it. `REQ-PROVIDER-140`/`PD-PROVIDER-002`: the provider row's display name, connection label, optional plan and derived quota windows are the only provider facts drawn; no credential or private account id is shown.
- `REQ-SHELL-149` (colour never the only carrier), `REQ-SHELL-022` (no horizontal overflow at 1000×680), `REQ-SHELL-144`..`168` (the accessibility contract), and `docs/design/README.md` §1 as part 08 revises it: tokens by name, flat surfaces, one family, mono figures.
- Fixed strings of `PD-MONITOR-014`: `Context window`, `Messages & other`, `Workspace files`, `Tool schemas`, `Skills catalog`, `System instructions`, `View context`, `Compact`, `Usage`, `Cache`, `Latest run`, `Session total`. Existing caption strings and `compressionLine` stay as they are (`REQ-MONITOR-052`, `REQ-MONITOR-281`).
- Departures from the mockup and the reference, each forced by §1: the 320 px inspector token (`--rt-inspector-width`) and the existing pane geometry replace the 301 px reference pane; the inspector's `--rt-space-3` inset replaces a 15 px figure (`§1.5`); the 24 px compact row uses `--rt-control-height-compact` (`themes.ts`); the reference's blue/red/green/amber/gray keys map to the categorical data-viz tokens (`--rt-viz-4`, `--rt-viz-6`, `--rt-viz-2`, `--rt-viz-3`) and neutral `--rt-text-tertiary` (`§1.3`), never literal colour; the ring in the mockup's inspector block gives way to the stacked bar (`PD-MONITOR-014` clause 1).
- Provider quota comes only from the provider service's supported readings (Codex and Copilot; the local Claude Code credential is never read). An unavailable or unknown reading stays text, never a zero percentage.

## 2. Journeys that cross it

- **Return and inspect** (04 §4 operator return): open the Workspace with a run; press an agent; the inspector follows or pins it and the context header, bar, rows, usage, cache and provider block show that agent/session. Wait limit: none; the panel renders from the held snapshot. Trust point: the provider's own prompt-token reading heads the bar; category counts are explicitly approximate (`~`) and the caption says the meter is the agent's own, not session-wide. Recover: unpin returns to following (`REQ-MONITOR-053/054`).
- **Switch agent or session**: choosing another agent or another session replaces every figure; no block holds a previous agent's or session's value. Recover: select the first agent again; figures match its record.
- **Inspect the breakdown**: `View context` toggles between the summary (header, bar, actions) and the full breakdown/caption; keyboard Return/Space activates it and focus stays on the control. Recover: activate again.
- **Compact context during a run**: `Compact` dispatches the existing `forceCompression` command while the run is running; disabled with its reason otherwise; pending relabels and disables; acknowledgements and notices are the existing ones (`REQ-CHAT-079`, `REQ-MONITOR-091/093/094`). Recover: the existing refusal wording appears when there are no live conversations.
- **Narrow Workspace**: at 1000×680 the inspector is the existing overlay drawer; the block fits its column, rows keep their 24 px height, values do not overflow, and the drawer keeps its close control and Escape (`REQ-MONITOR-051`, `PD-SHELL-017`).
- **Assistive-technology reader**: the heading names the agent's context window, the bar is a meter with a value text, the rows are a list with label and approximate count in words, the usage table names its rows and columns, and the provider/quota block reads provider, connection, plan and either each quota window's label, percentage and reset detail or its unavailable reason.

## 3. Content model and hierarchy

- **Context window region** (one primary: the used / capacity · percent summary): header line with the `.card-kicker` label left and monospaced summary right; thin stacked bar with unused track and threshold tick; action row with `View context` disclosure and `Compact`; five compact category rows (key, label, right-aligned `~N` or `—`); one estimate note; the existing caption lines and `inspector-compressions` element.
- **Usage and cache region**: column heads `Usage` and `Cache`; two rows `Latest run` and `Session total`; each usage cell is total tokens, each cache cell a whole percent or `—`.
- **Provider and quota region**: provider display name and connection descriptor on the left, plan tag on the right when reported; one quota row with a tinted track, its label, percentage/`—`, and reset/detail line; unavailable reasons are text, never an empty bar alone.
- Disclosed on demand: the category rows and caption behind `View context` (default expanded). Pane relations: all three regions live inside the inspector's existing scrolling body; none floats.

## 4. States

| Region | ideal | empty: first use | empty: cleared | empty: no results | filtered | cannot-show | loading | streaming / partial | error | success | disabled | permission-needed |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Context header + bar | recorded reading: `used / capacity · percent`, segments sized on the bar | no reading: `— / capacity · —`, empty bar, threshold tick | recorded zero: `0 / capacity · 0%`, measured rows `~0` | n/a | n/a | limit 0: 0% and empty bar | no separate spinner; reads the held snapshot | live steps update on record publication | no context error surface | n/a | n/a | n/a |
| Category rows | five rows with `~N` estimates and keys | five rows with `—` and keys, estimate note says unavailable | five rows with `~0` and keys | n/a | n/a | composition absent: `—` | n/a | estimates update with each model step | n/a | n/a | n/a | n/a |
| View context / Compact | `View context` expanded; `Compact` enabled only while a run is `running` and the host is bound | `View context` still toggles; `Compact` disabled with reason | same | n/a | n/a | host absent: `Compact` disabled and described | `Compact` pending reads in-progress and disabled | n/a | compression refusal arrives through the existing acknowledgement/notice path | n/a | `Compact` disabled with stated reason | n/a |
| Usage and cache | two rows with totals and cache `%` or `—`; a recorded zero reads `0 tok` / `0%` | no session or no usage record: dashes for both rows | session with no request: `0 tok` and cache `—` | n/a | n/a | latest run absent: `—`; unknown session total: `—` | n/a | figures follow record updates | n/a | n/a | n/a | n/a |
| Provider and quota | provider name, connection, plan tag when reported; each reported quota window shows label, percentage, track and reset detail | no provider match: provider id or model, descriptor says unavailable | same | n/a | n/a | no quota reading: tinted track, `—`, reason text | n/a | quota follows provider list refresh | provider refusal/malformed payload: unavailable reason text | n/a | n/a | unauthenticated provider: sign-in reason text |

## 5. Interaction

- `View context` is a design-system ghost compact Button with `aria-expanded`, a chevron glyph that turns with the state, and its label as its accessible name; initial focus is not taken; activating it toggles the rows, note and caption in place; focus remains on the button.
- `Compact` is a design-system ghost compact Button; it calls the same `compressNow` host as the Run panel's `Compress context` (`REQ-MONITOR-090`). When no host is bound or the run is not running it is disabled and carries a hidden description naming the reason, like the Run panel's control. Pending relabels to `Compressing…` and disables. No new command or palette entry is added; the existing `run.compress` command remains the palette path.
- Tab order in the block: `View context`, then `Compact`, then the existing inspector controls in their current order. No dialog, no irreversible command without the existing confirmation path, no drag or resize.
- Row switching: pure derived props; local state holds only the disclosure boolean, never telemetry, so changing the shown agent cannot show stale figures.

## 6. Copy

- Labels from `PD-MONITOR-014`: `Context window` (rendered uppercase by `.card-kicker`), `Messages & other`, `Workspace files`, `Tool schemas`, `Skills catalog`, `System instructions`, `View context`, `Compact`, `Usage`, `Cache`, `Latest run`, `Session total`.
- Values: `{used} / {limit} · {percent}%` with the host locale's `toLocaleString()` thousand separators, matching the inspector's existing figures; unknown `— / {limit} · —`; category `~{n}` or `—`; usage `{n} tok` or `—`; cache `{n}%` or `—`. Exact figures are monospaced.
- Estimate note: `Estimated at {ratio} characters per token; header uses the provider's prompt count.` Unavailable: `Estimates appear after the first model step.` Cache hint: `Cached input / input of requests that reported it.` Bounded: ratio is a configured whole number.
- Existing caption strings remain verbatim: `This agent's own context window: {used} of {limit} tokens.`, `Compression at {threshold}% of the limit. Not a session-wide figure.`; unknown variant: `This agent's own context window: no reading yet of {limit} tokens.`; `inspector-compressions` keeps `compressionLine` verbatim.
- Actions: `Compact` with description `Manually compress context for all active agents` (the existing control's description) and reason text from `runHeaderControlReason` or `No run is active.`; pending `Compressing…`.
- Provider line: provider display name (from `ProviderRow`) or the model/provider id when unresolved; connection descriptor `Local tool`, the provider row's `methodLabel`, `Signed in`, or `Not signed in`; plan tag text is the provider-reported plan, unmodified, drawn only while the provider is signed in, preceded for assistive technology by `Plan reported by {provider}:` so the plan itself stays in the accessible name.
- Quota row: reported windows show `{window label}` left and `{percent}%` right, the tinted track filled to that percentage, and the provider-derived reset detail beneath. Unavailable shows `Quota window` / `—` and `Quota unavailable — {reason}` where the reason is `Sign in to {provider} to read its quota.`, `Provider details are unavailable for this model.`, `Claude Code usage is not read through the local tool.`, `No usage reading is available from {provider}.`, or `No provider usage reading is available.` — never a claim that a provider has no window, and never a percentage when none exists.
- No avoided glossary words (no “card”, “pill”, “toast”, “action” for a command, “skill catalog” for the model-facing block is avoided — the agreement-fixed label is `Skills catalog` from the directive).

## 7. Accessibility obligations

- `REQ-SHELL-149`: each category key stands beside its label and count; the warning/failure band changes the summary ink and is stated by the threshold caption, not colour alone; provider/plan and quota reasons are words.
- `REQ-SHELL-144`/`145`/`160`: text and controls use theme tokens; the design system focus ring is uncut; disabled `Compact` uses the disabled token and remains readable.
- Names and roles: the context bar is `role="meter"` with `aria-label="{agent}'s context window"`, `aria-valuemin/max/now` and an `aria-valuetext` that states the used/capacity/percent or the no-reading state plus the compression threshold; the rows are a list whose items are label + approximate count or unavailable; the usage block is a group named `Usage and cache, session-scoped` with row names and value labels; the provider block is a group named `Provider and quota`; `View context` exposes `aria-expanded`; `Compact` is disabled with `aria-describedby` naming its reason.
- Keyboard: both buttons are native buttons through `Button`; no focus trap; focus stays on `View context` after toggling; disabled `Compact` is skipped by Tab.
- Layout: `REQ-SHELL-022` and the drawer form — 1000×680 and 320 px inspector show no horizontal scroll; values wrap or stay whole within their grid tracks; the scrolling body holds vertical growth.

## 8. Composition intent

- Density tier: compact, from the mockup inspector block; the block is a ruled section within the inspector body, its internal dividers use `--rt-divider`; no new card fill.
- Earned surfaces: none; rules and spacing separate the three regions. The stacked track and quota track are fills only because they encode a value (`§1.7`).
- Shared geometry: header label and row labels share one left edge; summary, row counts and cache values share one right edge; usage columns align right; compact rows take `--rt-control-height-compact`.
- `UiLayoutContract`: root of the context block publishes `containment`; the row list publishes `text-fit` on `x`; the summary/values publish `align-x` right with the count column; gaps use `--rt-space-2` and `--rt-space-1` relations (`spacing-token`).
- Give-way: at 1400×900 and above the inspector is the right column (`--rt-inspector-width`); at the 1000×680 floor it is the drawer. Provider name/connection wrap within the left stack; plan tag never shrinks its text; category labels ellipsize with the full label in the row's accessible name; values are `nowrap`; the section's height grows and the inspector body scrolls — no horizontal scroll in the view or drawer.

## 9. Components

- `Inspector.tsx` keeps the inspector and mounts `InspectorContext` (new section component) in place of the old ring section; `ContextRing` remains in the persona window and the hidden empty-state markup.
- Design system: `Button` (compact ghost + icons), `Tag` (neutral plan badge), `layoutContractAttributes`. No raw button/input/table; the stacked bar and quota track are presentational spans with tokens, styled in `shell.css` beside the existing inspector rules.
- Existing components reused: none new in the design system; no component inventory gap beyond the data-viz stacked bar composition recorded in §10.

## 10. Disagreements and gaps

- The reference's 301 px pane, 15 px inset and literal key colours meet §1.5 and §1.3, which forbid literal lengths and colours; resolved by the existing inspector width token, the existing `--rt-space-3` inset, and the categorical `--rt-viz-*` plus neutral tokens.
- The reference's `provider/account` line asks for account identity that `PD-PROVIDER-002` deliberately does not retain (no email/account name); resolved as provider display name plus the real connection descriptor and optional plan, with no private identifier.
- Provider quota reads only the supported subscription sources whose authorization the provider service already holds: Codex (`REQ-PROVIDER-124`) and Copilot (`REQ-PROVIDER-125`), with payload spellings read tolerantly and percentages rounded under `REQ-PROVIDER-127`. Only derived label, percentage and reset detail leave the provider service; no credential reaches a row or the renderer. Claude Code is deliberately not read (`PD-PROVIDER-002`), and other providers have no supported window reader, so both show their explicit unavailable reason.
- Context category counts are estimates from the actual request text and the configured ratio (`REQ-MONITOR-080/081`), not tokenizer-exact counts; the header keeps the provider's real prompt reading and the note states the source.

## 11. Evidence plan

- Capture: `pnpm app:drive` on the built app at `rotaris-dim`, 1440×900 and 1000×680, with a scripted run and a selected agent; `waitFor` `[data-testid="inspector-context"]`, `[data-testid="inspector-context-summary"]`, `[data-testid="inspector-context-rows"]`, `[data-testid="inspector-usage-rows"]`, `[data-testid="inspector-provider"]`; PNGs under `.ui-review/` (git-ignored). `pnpm ui-review -- --iteration=1` provides the standard pack and deterministic report; the inspector states not reached by the pack are captured by `app:drive`.
- Automated evidence: `packages/ui/src/inspector-context.test.ts` (unknown vs zero including session totals, switching agent/provider, cache denominators, compact/view-context controls, provider plan/quota honesty and reported windows), `packages/providers/src/usage.test.ts` and the quota reading case in `packages/providers/src/signin.test.ts` (`REQ-PROVIDER-124/125/127`, no credential in returned rows), `packages/engine/src/run/context-metrics.test.ts` (category estimates, ratio), `packages/engine/src/run/usage-metrics.test.ts` or aggregate tests (latest-run and cache accumulation), existing inspector tests and proofs the plan names.
- Rubric rows to pass: F1 (journeys above), F2 (every state cell), F3 (Tab order, names, focus ring, disabled reason), F4 (copy, exact mono figures), C1–C9 (hierarchy, spacing tokens, alignment, density, surfaces, colour meaning, prose/figure faces, icons, motion), D1–D4 (no generated tells, mockup craft, acting affordances, give-way), O1–O2 (inventory components).
- Must move: the inspector's Context section replaces the ring with the header summary, stacked bar, five rows, disclosure and Compact; the usage/cache and provider/quota regions appear below the two dividers; `--rt-viz-*` keys are painted.
- Must hold: the inspector's pane width and drawer form (`PD-SHELL-017`), the meta line form and timeout line (`REQ-MONITOR-052`, `PD-CONFIG-003`), the tool chips order and count line (`REQ-MONITOR-062`), artifact links, the Changes diff (`PD-MONITOR-011`), the foot's three acts, the empty state, `inspector-compressions` text, and the existing tests `inspector-links.test.ts`, `inspector-changes.test.ts`, `agent-timeout.test.ts`.
