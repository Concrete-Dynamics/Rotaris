## A user's ignore rules named by `GIT_CONFIG_GLOBAL` are dropped, so ignored files enter checkpoints

Measured on 2026-12-22 against `origin/main` at `0dd79d191`, while reviewing [`PD-GIT-007`](../product/directives/pd-git-007.md#pd-git-007); not repaired.

A user may point Git at their configuration with `GIT_CONFIG_GLOBAL` and name their own ignore file in it (`core.excludesFile`).
Every Git call of the application is made without that variable, by REQ-GIT-031's environment scrub, so Git falls back to
`~/.gitconfig` and `~/.config/git/ignore` and does not know those rules. On a throwaway repository whose only such rule was
`mine.secret`, `git status --porcelain` in the user's shell listed `b` alone, and a checkpoint captured by the application recorded
`b` and `mine.secret`.

A checkpoint is a commit no branch reaches, in the user's own repository, so nothing is published by it. Since PD-GIT-007 the same
file is also copied into every new session's worktree and is part of its start snapshot. Settings of the same file that change content, such as
`core.autocrlf` or a filter's command, are dropped in the same way; that was not measured. A user whose configuration is in Git's
usual places is not affected.

## Specs

- PD-GIT-007 clause 3: "ignored files excluded".
- REQ-GIT-031: the variables the scrub removes, `GIT_CONFIG_GLOBAL` among them. The scrub does what it says; what it costs a user who
  keeps their configuration there is stated nowhere.

## Relevant files

- `packages/workspace/src/git/invoke.ts` — `GIT_ENV_DENYLIST`, which names the variable.
- `packages/workspace/src/git/checkpoints.ts` — `stageWorkingTree`, which asks Git for the untracked files that are not ignored.
