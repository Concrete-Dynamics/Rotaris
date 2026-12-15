# Agent workflow — branch, worktree, rebase, line endings, the handoff

How changes land on `main` in this repository. `AGENTS.md` states the rule in one
paragraph; this file holds the steps that are only needed while doing it.

## Work on a temporary branch in a temporary worktree

The primary checkout is not a place to write: another agent may be working in it,
`apps/desktop/out` is shared by every Electron proof, and a half-finished edit there is
indistinguishable from someone else's. Only trivially reversible, single-file
documentation edits may be made in place, and only when `git status` is clean.

```
pnpm worktree:new <topic>                     # fetch, worktree+branch from origin/main, install, preflight
```

`pnpm worktree:new` wraps the block that stood here: it re-reads `origin/main` with a fetch, adds the worktree
beside the checkout at `<checkout>-wt-<topic>`, runs `pnpm install --prefer-offline`, electron's `install.js`
(its `dist/` is NOT carried into a worktree) and `pnpm preflight`. It refuses `main`, a branch that exists, or a
taken directory. The by-hand form, when something needs it:

```
git log --oneline -1 main                     # the merge base, read before anything
git worktree add -b <topic> ../Rotaris-crw-wt-<short> main
cd ../Rotaris-crw-wt-<short>
pnpm install --prefer-offline
node node_modules/electron/install.js         # electron's dist/ is NOT installed into a worktree
```

Branch names say what the work is (`part-<letter>-<topic>`, `fix-<topic>`). The worktree
directory sits beside the checkout, never inside it.

**Never `git stash` while another worktree is live.** Every worktree of the repository
shares one stash (`refs/stash` sits in the common git directory), so a `pop` takes whatever
entry is on top, and that can be another agent's: on 2026-10-03 two builders in sibling
worktrees each received the other's uncommitted edits that way
([the note](../archive/defects/parallel-worktree-agents-swap-uncommitted-edits-through-the-shared-git-stash.md)).
To set a change aside, write it to a patch file outside the checkout and restore the files
(`git diff -- <files> > <patch>`, `git checkout -- <files>`, and `git apply <patch>` after),
or read the base in a throwaway detached worktree (`git worktree add --detach <path> main`,
removed after).

## Rebase onto main, and persevere

Protected `main` takes pull requests. Use rebase integration for linear history, never a merge commit or force push.
`pnpm worktree:land` prepares a **local** review candidate; it neither publishes nor integrates it.

1. Commit on the temporary branch after `pnpm check`. Run `pnpm worktree:overlaps` to inspect shared work.
2. From that tree run `pnpm worktree:land`. It fetches the current base, reports overlap, rebases and verifies
   a detached copy of that exact head. A conflict aborts the rebase and names the paths; resolve manually.
   Read the diff after even a clean rebase. Preserve the owner's changes.
3. The planner compares the clean branch against `origin/main` before creating a verification tree.
   For shared or unmapped paths, document the review and include extra suites on the command line,
   e.g. `pnpm worktree:land --reviewed git-proof`. These add to the plan; they cannot narrow it.
   The full gate, preflight and all affected suites must pass. A failure leaves the verification tree
   for diagnosis. A new invocation never reuses a tree from an earlier one.
4. The wrapper checks for changed inputs and fetches again. If main moved, it rebases and verifies again
   (at most three attempts; `--max-attempts=N`). It removes only the clean detached tree on success unless
   `--keep` is set. The working branch remains. `--worktree=<path>` selects it from another directory.
5. Review the diff locally. When authorized, publish the verified branch and open a PR. Check that the PR
   head matches the reported commit and the base is still current. If either changes, verify again before
   integration. Never overwrite a published branch after a rebase: publish a fresh branch if necessary.
   Only after confirming integration and preserving local work, remove the temporary trees and branch.

New requests have independent [records](../product/README.md). Preserve historical IDs. For numbered registers,
check the current base before integrating. If two entries claimed one number, keep the first and update
the later entry and its citations together.

- **Resolve every conflict by reading both sides**, in a merge of `main` into your branch and
  in each commit a rebase replays (stage the paths, `git rebase --continue`;
  `git rebase --skip` only a commit the resolution left empty). The five shapes seen here: disjoint
  blocks in one file (concatenate); a shared array or object literal both sides extended
  (merge the entries); a shared import line naming different symbols (the wider form wins,
  or a symbol binds twice); prose one side revised in place (splice the clause into the
  newer copy, or one side's content is silently dropped); a real implementation against the
  other branch's placeholder (the implementation wins, or the stub shadows it).
- **Never `git add -A` or `git commit -a` during a merge or a rebase, or in a shared
  checkout.** Stage the conflicted paths by name.
- **A conflict marker left behind fails the lint.** `tools/check-conflict-markers.mjs` reads
  every tracked text file, working copy and index, and fails `pnpm lint` on a line git writes
  as a marker: seven `<`, `|` or `>` at column 0 followed by a space or the line's end, and a
  line of exactly seven `=` between an opening and a closing marker (alone, that line is a
  Markdown heading underline and passes). It names the file and the line. Markdown and JSON
  read as text are where it matters: a marker there broke nothing else the gate runs
  ([the note](../archive/defects/the-gate-passes-a-committed-merge-conflict-marker.md)).
  Text means the content, not an attribute: `pnpm-lock.yaml` (`-diff` in `.gitattributes`)
  is read too, though until 2026-10-02's third correction it was not. `pnpm` itself
  rewrites a conflicted lockfile on disk when it runs (`pnpm lint` prints "Merge conflict
  detected in pnpm-lock.yaml and successfully merged"), so the block it leaves staged is
  caught on the index side: stage the resolved lockfile again before committing.
- **After a keep-both resolution, run the compiler, not a sweep you wrote.** Command ids,
  preference keys, barrel re-exports, zod literal kinds, `case` labels, script names and
  ignore entries all duplicate silently; `tsc` finds in seconds what a regex misses.
- **Verify the rebased head, never only the branch before it.** The rebased commit is the
  one that lands; a gate green before the rebase judged a different tree. Proofs that reach
  into per-workspace state have passed in the tree they were written in and failed in the
  primary checkout on a directory name alone, so run them on the rebased head in another
  tree: a detached worktree at that head (an orchestrated build's landing worktree is
  one).
- **Dependabot** follows the same protected-branch rules. Never merge an unverified update.

## Line endings are LF

`.gitattributes` sets `* text=auto eol=lf`; `tools/check-line-endings.mjs` fails
`pnpm lint` on a staged CRLF or mixed blob. Write LF and stop thinking about it.

A checkout made before that file landed still holds CRLF on disk until it merges this —
harmless while it lasts, because git normalises on the way in. It heals in two steps, in
this order: convert the files in place (`git checkout-index -f` does not rewrite existing
files), then `git add --renormalize .` to refresh the index's stat cache. If a diff ever
reports a whole file again, `git diff --ignore-cr-at-eol --numstat` separates the endings
from the content.

## The handoff — one shape for every closing report

Use a heading and four lines for every closing report, including a verified `pnpm worktree:land` run.

```
**Übergabe**
- Zustand: what is true now, including whether publication is pending
- Beweise: gate, proof results, timings and evidence location
- Offen: remaining work and blockers
- Nächster Schritt: one next action or nothing
```

Keep the labels in order; write their contents in the report's language. A failed verification gives the repair step instead.
