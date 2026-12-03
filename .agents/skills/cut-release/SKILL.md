---
name: cut-release
description: 'Cut a Rotaris release from the terminal when the owner asks for one: set the version and the key-record row, land them on main, push the tag, approve the release environment with pnpm release:owner approve --wait, follow the run to its draft, and publish only on the owner''s word. Use when the owner says "release v0.2.0", "cut rc11", "ship the next rc", or asks to approve or publish a tag. Never start, approve or publish a release unasked.'
argument-hint: '<tag, for example v0.1.0rc11>'
---

# Cutting a release (R-142)

The owner's ask in this conversation, naming the tag or the next one, is what starts this. Each step below is the
owner's act taken on that ask (first-release-plan.md §6.1): no plan, schedule, hook or other agent starts a release,
approves one or publishes one. The tag grammar is REQ-STARTUP-027's: `v<major>.<minor>.<patch>`, optionally `a<N>`,
`b<N>` or `rc<N>`. "The next rc" is the highest tag's rc number plus one (`git tag --list 'v*' --sort=-v:refname`);
say which tag you took.

## 1. The version and the key-record row, on `main`

Skip this step when `main` already carries both (step 5 of §6.1).

1. `pnpm worktree:new release-<version>` (AGENTS.md, "Where the work happens").
2. Set `"version"` in `apps/desktop/package.json` to the tag without its `v` (`0.1.0rc11` for `v0.1.0rc11`).
3. Append the row `pnpm release:pipeline keys` prints to `releases` in `tools/release-pipeline/key-record.json`.
4. `pnpm release:guard <tag>` and `pnpm release:pipeline preflight <tag>`: both green, or stop and report — these are
   the workflow's first job, and a red here is a red there.
5. Commit (`release: <version>`), then `pnpm worktree:land`. A red gate stops the release with nothing pushed.

## 2. The tag

```
git fetch origin main
git tag <tag> origin/main
git push origin <tag>
```

The tag names `origin/main`'s head, which carries step 1. Never move or delete a pushed tag: a tag that went wrong is
reported to the owner.

## 3. The approval

Run **in the background** (the builds take an hour or more, longer than a foreground command may run):

```
pnpm release:owner approve <tag> --wait
```

It finds the tag's run, waits until both builds reach the `sign` job's gate, and approves the `release` environment as
the `gh` account it runs under. Exit 0: approved, and it prints the `gh run watch` line. Exit 1 names why:

- **a build failed** (`… is completed, not waiting`): `gh run view <id> --log-failed`, report the failing job and
  stop. No draft exists; a release where one platform fails is not drafted.
- **this account may not approve**: it is not the environment's required reviewer, or "Prevent self-review" bars the
  account that pushed the tag. Only the owner changes that (Settings → Environments → release). Stop and say so.

The builds' artifacts are kept seven days (`release.yml`, `retention-days: 7`): an approval later than that finds
nothing to sign.

## 4. The draft

`gh run watch <id> --exit-status`, in the background. Then read what was drafted:

```
gh release view <tag> --json tagName,name,isDraft,isPrerelease,assets
```

Report the assets (two Windows artifacts, the AppImage and the `.deb`, one SBOM per platform, `SHA256SUMS.txt` and
`SHA256SUMS.txt.sig`) and the prerelease flag. A red `sign` or `draft` job is reported with `--log-failed`; it is not
re-run without the owner's word.

## 5. Publication — on the owner's word alone

A draft is made public once §5's gate passes on the gate machine (O-6). Publish only when the owner says so in this
conversation, for this tag:

```
pnpm release:owner publish <tag>
```

It passes the channel's prerelease flag both ways and reads the release back. Its refusal is reported, never worked
around with `gh release edit`.

## Closing report

The handoff shape (`docs/clean-room/agent-workflow.md`): **Zustand** (the tag, the run, draft or published),
**Beweise** (the commands and what each printed), **Offen**, **Nächster Schritt** (usually: the gate on O-6's machine,
then "publish <tag>").
