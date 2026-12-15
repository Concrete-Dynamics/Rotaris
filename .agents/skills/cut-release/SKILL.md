---
name: cut-release
description: 'Cut a Rotaris release end to end when the owner asks for one: land the version and the key-record row on main by a pull request, dispatch the release workflow with pnpm release:owner cut <tag> --publish, follow the run through build, signing, tag, draft and publication, and report the published release. Use when the owner says "make a new release", "release v0.2.0", "cut rc13", "ship the next rc", or asks to publish a draft. Never start or publish a release unasked.'
argument-hint: '<tag, for example v0.1.0rc13; empty for the next rc>'
---

# Cutting a release (R-142, R-145, PD-STARTUP-015)

The owner's ask in this conversation is what starts this, and it covers every step below through publication
(PD-STARTUP-015: the ask is the publication act). Only "draft only", "don't publish" or the like stops at the draft. No
plan, schedule, hook or other agent starts a release or publishes one (first-release-plan §6.1).

Every act after step 1 runs on GitHub's runners: the release workflow is **dispatched on `main`**, and it guards, builds
both platforms, signs, creates the tag at the commit it built, drafts and publishes. A pushed tag starts nothing. That
is why the whole release works from a cloud container that may neither push a tag nor edit a release: it needs only to
push a branch, open a pull request (squash-merged by the owner, or on the owner's word for it), and call
`gh api …/dispatches`.

The tag grammar is REQ-STARTUP-027's: `v<major>.<minor>.<patch>`, optionally `a<N>`, `b<N>` or `rc<N>`. "A new
release" or "the next rc" is the highest tag's rc number plus one (`git fetch --tags origin`, then
`git tag --list 'v*' --sort=-v:refname`); say which tag you took. A plain (stable) tag only when the owner names one.

## 1. The version and the key-record row, on `main`

Skip this step when `main` already declares the version and carries its row.

1. A worktree from `origin/main` (`pnpm worktree:new release-<version>`, or `git worktree add` on a cloud host).
2. Set `"version"` in `apps/desktop/package.json` to the tag without its `v` (`0.1.0rc13` for `v0.1.0rc13`).
3. Append the row `pnpm release:pipeline keys` prints to `releases` in `tools/release-pipeline/key-record.json`.
4. Update the README's "Status" section to name the release and what it carries (the merged PRs since the last tag).
5. `pnpm release:guard <tag>` and `pnpm release:pipeline preflight <tag>`: both green, or stop and report — the
   workflow's guard runs the same two.
6. `pnpm notices` (needs `node node_modules/electron/install.js` and `pnpm code-intel:bundle --target=linux-x64`):
   green, or stop and report. The builds run it on both platforms and fail on it; v0.1.0rc11 built nothing because a
   dependency bump had moved six packages past `tools/notices/reviewed-exceptions.json`.
7. Commit `release: <version>`, push the branch and open a pull request; the owner squash-merges it once its checks
   are green, or tells you to for that pull request (`docs/development/workflow.md`). `main` must declare the version
   before step 2.

## 2. The dispatch

```
pnpm release:owner cut <tag> --publish
```

It reads `main` first and refuses, dispatching nothing, when `main` declares another version, lacks the key-record row,
or the tag already exists. Then it dispatches `release.yml` on `main` and prints the run's URL. Without `--publish` the
run ends at the draft.

## 3. Following the run

Run **in the background** (the builds take an hour or more):

```
pnpm release:owner watch <tag>
```

Exit 0: every stage passed, publication included. Exit 1 names the jobs that did not pass. If the command is stopped
before the run ends (a harness's limit on background commands), run it again: it finds the same run.

- **The run waits on an approval at `sign`**: the `release` environment still has a required reviewer, so the
  owner's one-time setup (below) is not done. Stop and say so; nothing an agent does approves it.
- **`guard` failed**: read its log (`gh api repos/{owner}/{repo}/actions/runs/<id>/jobs`, then
  `…/actions/jobs/<job id>/logs`) and report. Nothing was built, and no tag exists.
- **A build, `sign` or `verify` failed**: report the failing job and its log lines. **No tag was created**, so the
  same tag is dispatched again once `main` carries the fix — a fix that is a code or record change goes through a pull
  request and the owner's word. A runner or network flake is re-run once with
  `gh api -X POST repos/{owner}/{repo}/actions/runs/<id>/rerun-failed-jobs`; a second failure is reported.
- **`draft` or `publish` failed**: the tag may exist now. Re-run the failed jobs once (the draft job accepts the tag
  when it names the built commit); a tag naming another commit is never moved or deleted, it is reported.

The builds' artifacts are kept seven days (`retention-days: 7`): a re-run later than that finds nothing to sign.

## 4. The published release

```
gh api repos/{owner}/{repo}/releases/tags/<tag> --jq '{tag_name, name, draft, prerelease, html_url, assets: [.assets[].name]}'
```

Report the assets (two Windows artifacts, the AppImage and the `.deb`, one SBOM per platform, `SHA256SUMS.txt` and
`SHA256SUMS.txt.sig`), the prerelease flag and the page. Until a stable release exists a candidate is published
unflagged and marked latest, so `releases/latest`, which the updater and the download link read, answers it
(PD-STARTUP-015, R-103's practice). The gate machine's launch check (O-6) was not performed unless the owner ran it:
say so.

**A draft left behind** (the owner asked for a draft only) is published on the owner's later word with
`pnpm release:owner publish <tag> --wait`, which dispatches `release-publish.yml`.

## The owner's one-time setup

Done once in the repository's settings; the cloud container cannot read or change any of it:

- *Settings → Environments → `release` → Deployment protection rules*: **no required reviewer** ("Prevent self-review"
  then has nothing to bar).
- *Same page → Deployment branches and tags*: **Selected branches and tags**, with the one rule **branch `main`**; the
  former tag rule `v*` removed. The secret `ROTARIS_RELEASE_SIGNING_KEY` stays as it is.
- *Settings → Actions → General → Workflow permissions*: a job may be granted `contents: write` (the `draft` and
  `publish` jobs ask for it), as the drafts since rc1 already needed.

## Closing report

The handoff shape (`docs/development/workflow.md`): **Zustand** (the tag, the run, published or draft),
**Beweise** (the commands and what each printed, the release's assets), **Offen** (the gate machine's check, anything
reported), **Nächster Schritt**.
