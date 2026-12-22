# Open questions — Spikes, and the questions raised since (39 of 39)

Part 72 of 72 of the [open-questions record](../open-questions.md), which indexes every part. Holds OQ-563; OQ-562 archived in [the archive](../../archive/architecture/open-questions/72-spikes-and-later-questions-39.md).

- OQ-562 — May an attached ACP client answer the questions of its own session's run, as it may answer its approvals?; ruled 2026-12-20; [archived](../../archive/architecture/open-questions/72-spikes-and-later-questions-39.md#oq-562)

<a id="oq-563"></a>

**OQ-563 — Does an improvement run get a worktree of its own, as every other new session of a Git project does?** *([`PD-GIT-007`](../../product/directives/pd-git-007.md#pd-git-007) clauses 1, 2 and 4, REQ-LIBRARY-060; [`PD-GIT-006`](../../product/directives/pd-git-006.md#pd-git-006), [`PD-GIT-008`](../../product/directives/pd-git-008.md#pd-git-008). Raised 2026-12-22 by the review of PD-GIT-007.)*

**What is open.** Clause 1 speaks of a session "a person starts", and a person starts an improvement run from the Library;
clause 2 leaves out "the product's internal sessions", and the run is one the product composes. Neither names it. The run is
started by `improvements.start` (`apps/desktop/src/main/commands/improvements.ts`), which asks the run host directly.

**What such a run writes, all in the project folder.** Before the agent acts: the approved verification-gate proposals, into the
workspace's `.rotaris/agents.yaml`; and a rollback point, a commit under a ref of its own that no branch reaches. Then the agent
carries out the other approved proposals with its ordinary tools. Their kinds are documentation, `AGENTS.md`, workspace notes,
configuration, tools, dependencies, personas and prompts, persona memory (`.rotaris/persona_memory/<persona>.md`) and preflight
checks. `.rotaris/` is usually ignored by Git, so part of this work is in no worktree and in no commit. Rolling back compares
the project folder with the rollback point and restores the folder.

**What the build proceeds under.** The run stays as it was: in the project folder, whatever else runs there, with no start
snapshot. Its changes stand among the user's own, and the review and the landing of PD-GIT-006 and PD-GIT-008 have no snapshot
to compare them with.

**What decides it.** The owner chooses between: (a) the folder, as now, with the rollback as the way back; (b) the folder, with a
start snapshot, so the changes can be reviewed; (c) a worktree, reviewed and landed as any session's, for which the ignored
`.rotaris/` files need a rule of their own and the rollback has to follow the landing. Open.
