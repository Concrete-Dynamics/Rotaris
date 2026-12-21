# Archived open questions — Spikes, and the questions raised since (39 of 39)

The ruled, closed, resolved and withdrawn entries of [part 72](../../../architecture/open-questions/72-spikes-and-later-questions-39.md) of the [open-questions record](../../../architecture/open-questions.md), each moved here whole, under its own anchor, by `pnpm archive:migrate` (`tools/archive/migrate.mjs`); the part keeps one index line for each. Only the script writes here ([the archive](../../../README.md#the-archive)).

<a id="oq-562"></a>

**OQ-562 — May an attached ACP client answer the questions of its own session's run, as it may answer its approvals?** *(REQ-MCP-125, REQ-TOOLS-059, REQ-EVENTS-178; [`PD-MCP-006`](../../../product/directives/pd-mcp-006.md#pd-mcp-006) clause 7. Raised 2026-12-16 while building the ACP server mode for issue #193, [RQ-20261216-S40P20](../../../product/request-records/rq-20261216-s40p20.md).)*

**What is open.** The owner ruled on 2026-12-16 that an attached ACP client "may answer tool approval prompts within existing workspace rights; on disconnect existing policy applies". A run also asks its user QUESTIONS (`ask_questions`, a stepper of options and free text), and `REQ-MCP-125` reserves both halves — "every approval and every question" — to a person at the desktop. Issue #193 itself asks whether prompt-pipeline parts that assume a person at the keyboard, "for example elicitation flows", need an ACP equivalent. ACP v1 has one, stable since 2026-07-24: `elicitation/create` in form mode, for a client that declared `elicitation.form`. Whether the ruling on approvals reaches questions is not stated, and an answer to a question is not a permission: it is content the run acts on.

**What the build proceeds under.** The conservative reading: a question stays the desktop's. While a client holds a session, the run's question is presented at the desktop as before, the client is told in a session update that the run waits for an answer there, and a client's answer is refused. The whole elicitation path is built and tested — the bridge turns a question into a flat form (one enum or string field per step, a free-text field beside a choice that allows one) and an accepted form into the desktop's `answerQuestion`, a declined one into `cancelQuestions`, first settle wins, a question settled at the desktop withdrawn with `$/cancel_request` — and is switched off in main (`AcpSessionsDeps.clientAnswersQuestions`, not passed by the wiring).

**What decides it.** One ruling of the owner: whether clause 7's permission extends to the run's questions, on the same terms (the desktop presents them too, first answer wins, the desktop's policy on disconnect), or stays with approvals. A yes is one line in `apps/desktop/src/main/index.ts` and a revision of `PD-MCP-006` clause 7 with a note at `REQ-MCP-125`. Not ruled here: the builder is not the orchestrator.

**Ruled by the owner 2026-12-20.** “Allow forms, with the first desktop or client answer winning”.
[PD-MCP-006 revision 2](../../../product/directives/pd-mcp-006.md) governs. The holder must advertise form support.
