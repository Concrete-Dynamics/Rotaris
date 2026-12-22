[Product directives](../directives.md) › PD-GIT-005

<a id="pd-git-005"></a>

### PD-GIT-005 — the Git view draws the worktree flow and its band beside the table, and mints no reset

**2026-12-22.** [PD-GIT-008](pd-git-008.md#pd-git-008) decides the integration that clause 4 calls unbuilt; clause 4 stands until it is built.

1. **The flow is an addition.** The Git view keeps REQ-GIT-076's two columns and their four cards, and the worktrees
   table of REQ-GIT-077 with its columns, its multi-row selection and its per-row delete. Beside them, in the same left
   column, the view draws a further region, the **worktree flow**, built from the same `GitViewState` the table reads
   and nothing else. Where the design material drew the flow in the table's place, this clause governs: the table stays,
   and the flow shows the same truth spatially.
2. **One node, one branch, one edge.** The flow shows the base tree as its root node and one node per worktree row. A
   node carries exactly one branch, because a worktree has exactly one checked-out branch (REQ-GIT-010, REQ-GIT-105) and
   a detached checkout is drawn as the literal `detached` (REQ-GIT-148). Every non-base node is joined to the base by
   one edge, *branch on the worktree* — the association the binding records (REQ-GIT-015, REQ-GIT-022) — so no node is
   drawn as holding more than one branch and no branch is drawn on two worktrees.
3. **The flow is a structure, not a canvas.** REQ-TRACE-328's rule is applied to this surface: the flow's nodes are
   focusable controls laid out in named columns, and its edges are an ordered textual list reading source, relation,
   target beside them. The flow SHALL NOT be an absolutely positioned canvas whose edges live in a decorative,
   `aria-hidden` SVG: nothing in it is positioned so that its meaning depends on a pixel, and every node's sentence
   names its branch, its path, its state, its session and its merge status in words. REQ-GIT-084's focus target and
   REQ-GIT-077's multi-row selection apply to the flow's nodes as they do to the table's rows, and the two surfaces
   share one selection, because there is one.
4. **The flow promises nothing the build has not.** The flow's integration control is the header's disabled
   `Merge selected` affordance (REQ-GIT-075) with the same two tooltip texts (REQ-GIT-083), disabled exactly as the
   header's is. The integration engine (REQ-GIT-124..REQ-GIT-136, REQ-GIT-083) is not built here and the flow adds no
   second promise to it. Removal from a node is `worktree.remove` with the two-step confirmation the table's own row
   already uses (REQ-GIT-002, REQ-GIT-079, REQ-GIT-115, REQ-GIT-117, REQ-GIT-151); the flow mints no second removal
   affordance and no second behaviour.
5. **The band.** Above the flow the view draws a metrics band of four tiles, each named: the worktrees (how many, of
   which base and isolated), the base checkout's ahead and behind counts against its **upstream** (REQ-GIT-075, REQ-GIT-105
   — never REQ-GIT-085's against-the-base figures, which the table's own columns already carry), the working tree's
   uncommitted changes (REQ-GIT-107's `+<additions> -<deletions> / <files>`), and the number of checkpoints listed for
   the session the checkpoints card has selected (REQ-GIT-086, REQ-GIT-088). A figure the build has not read stands as
   an em dash (REQ-GIT-112), never as a zero.
6. **What is not drawn.** No control, label or sentence of the flow names a reset, a re-create or any other operation
   that puts a worktree back on its base: this build has no such operation, no requirement states one, and a term the
   specification does not have is not invented (REQ-GIT-002's principle — a worktree this domain created disappears
   only by a confirmed action). The semantics such an operation would have, and the confirmation it would owe, are
   asked as [OQ-561](../../architecture/open-questions.md); nothing is built for it.
7. **What is not changed.** No requirement is superseded: the table's columns, its multi-selection and its per-row
   delete keep their texts and their behaviour, the view stays two columns under `panels/git/state` (REQ-GIT-153), and
   no process, message command, store column or preference key is minted.

**As built.** `worktreeFlow` and `worktreeBand` (`packages/ui/src/git-flow.ts`, pure), drawn by
`packages/ui/src/GitView.tsx` as the `git-flow` region inside the left column; its block sits at the end of
`packages/ui/src/shell.css`. The nodes are buttons under `role="group"`, the edges an ordered list beside them, and the
integration control the header's own disabled `Merge selected`; the removal dialog is the table's, unchanged.

**Why, and what it costs.** The owner approved the existing Git view *plus* the flow the design material drew
("the worktree table stays"), so the flow is a second reading of one state rather than a replacement of it. What it
costs: a second place that can disagree with the table if either stops reading `GitViewState`, which is why both are
built from the one model; and a longer left column, which the card's own scroll already bounds.

> **Narrows:** REQ-GIT-076, REQ-GIT-077

*Asked by the owner on 2026-12-12 ([R-158](../requests.md#r-158)).*
