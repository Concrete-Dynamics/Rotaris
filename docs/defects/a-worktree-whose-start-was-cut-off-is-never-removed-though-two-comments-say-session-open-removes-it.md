## A worktree whose start was cut off is never removed, though two comments say session open removes it

Read from the code on 2026-12-22 while building [`PD-GIT-007`](../product/directives/pd-git-007.md#pd-git-007); not repaired.

A start makes its worktree, its branch and its start snapshot before the session's record exists. Two ends leave them with no
session that names them: the application is killed between the two, or the run host does not answer the start within main's
bound, where main keeps the tree on purpose, since the run may still come to exist. `apps/desktop/src/main/session-start.ts`
and `apps/desktop/src/main/inbound-runs.ts` both say that "the worktree cleanup at session open" removes such a tree. No code
does: nothing in the workspace service, the run host or main compares `.rotaris/worktrees/` with the store's sessions.

What stays is a folder under `.rotaris/worktrees/<id>`, the branch `rotaris/session/<id>` and the ref
`refs/rotaris/checkpoints/<id>/start`. The user's files are not affected, and the Git view lists the worktree, where it can be
deleted by hand; the ref can not. Before PD-GIT-007 only an isolated start could leave one, and now every start of a Git project can.

A kill leaves files in the project folder too. Reading the user's changes uses a private Git index,
`.rotaris/checkpoints/index-<session>-…`, removed when the operation ends; a process killed inside it leaves the file. Ten starts
killed 60 to 300 ms after they began left seven files in one run and nine in another. They are Git-ignored where `.rotaris/` is, no
code reads or removes them, and one is about as large as the repository's own index. Any checkpoint can leave one the same
way, before PD-GIT-007 as after it.

## Specs

- PD-GIT-007 clause 5: a failed start removes the worktree and the branch it made. A killed process removes nothing, and no
  clause names a later sweep.
- REQ-GIT-023: a binding failure leaves no session behind, which holds.

## Relevant files

- `apps/desktop/src/main/session-start.ts` — the no-reply branch that keeps the tree, and the comment.
- `apps/desktop/src/main/inbound-runs.ts` — the same comment for the inbound surface.
- `packages/workspace/src/git/checkpoints.ts` — `GitSession`, which names and disposes of the private index.
- `packages/workspace/src/git/start.ts` — `prepareStart` and `discardStart`, the only code that makes and removes such a tree.
