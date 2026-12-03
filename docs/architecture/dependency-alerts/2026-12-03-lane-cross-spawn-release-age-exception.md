# Lane — `cross-spawn` 7.0.6 → 7.1.0 through a release-age exception, GHSA-ghv9-86vm-4v8m (2026-12-03)

The gate's blocking audit, `pnpm audit --prod --audit-level=high`, went red on 2026-12-02 on `main` and on every branch
for a critical advisory on `cross-spawn`. The only versions outside its range were published on 2026-11-28, inside the
seven-day release-age window. This file records the pull request that takes one of them, and the exception it needs.
**The exception was the owner's decision, made on 2026-12-03:** shown three ways to proceed (wait until the version is
seven days old; ignore the advisory until then; except the version from the window now), the owner chose the third.

- **Read against:** `main` at `028e0ed`, Linux x86_64, Node 24, pnpm 11.9.0, 2026-12-03 about 15:40 UTC.
- **Source:** `pnpm audit --prod --audit-level=high`; `pnpm why -r cross-spawn`; `npm view cross-spawn time dist-tags`;
  `npm view cross-spawn@<version> _npmUser maintainers dependencies scripts`; CI job `gate (pnpm check)` of runs
  `46968435116` and `46969402894`, step "Dependency audit (production, high and above)".

## 1. The advisory

| | |
| --- | --- |
| Id | GHSA-ghv9-86vm-4v8m |
| Package | `cross-spawn` |
| Severity | critical |
| What | command injection on Windows |
| Vulnerable | `>=7.0.0 <7.1.0` |
| Patched | `>=7.1.0` |

## 2. What the repository resolved, and how it is reached

`pnpm-lock.yaml` resolved one copy, `cross-spawn@7.0.6`. In the production tree it is reached on one path, twice:

```
@rotaris/desktop (dependencies) > @modelcontextprotocol/client@2.4.0 > cross-spawn@7.0.6
@rotaris/mcp     (dependencies) > @modelcontextprotocol/client@2.4.0 > cross-spawn@7.0.6
```

**The shipped application carries it.** `@modelcontextprotocol/client` is the product-as-client line, and its stdio
transport starts a configured MCP server's process through `cross-spawn`. Windows is a release platform. The development
tree reaches the same copy through `@malept/cross-spawn-promise` (`@electron/rebuild`, `app-builder-lib`), which `--prod`
does not read. The client declares `cross-spawn: ^7.0.5`, so a 7.1 version is inside its own range and no dependent's
range is broken.

## 3. Why the window refused the fix

`cross-spawn` had published nothing between 7.0.6 (2024-11-18) and 2026-11-28. Then, within eleven hours:

| Version | Published (UTC) |
| --- | --- |
| 7.1.0 | 2026-11-28 18:48 |
| 6.0.7 | 2026-11-28 18:50 |
| 6.0.8, 7.1.1 | 2026-11-28 23:09 |
| 7.1.2 | 2026-11-29 03:57 |
| 6.0.9, 6.0.10 | 2026-11-29 04:08, 04:15 |
| 8.0.0 | 2026-11-29 05:12 |

`minimumReleaseAge: 10080` holds each of them out until it is seven days old. An override to `^7.1.0` alone ended in
`ERR_PNPM_NO_MATURE_MATCHING_VERSION` on 2026-12-02 (cutoff 2026-11-25 21:45). 7.1.0 reaches seven days on
2026-12-05 at 18:48 UTC.

A long-quiet package that publishes a burst of versions beside an advisory urging an upgrade is the shape the window
exists for, so the version was read before it was proposed:

- 7.1.0 has the same publisher (`_npmUser`) and the same single maintainer as 7.0.6;
- its `dependencies` are those of 7.0.6 (`which ^2.0.1`, `path-key ^3.1.0`, `shebang-command ^2.0.0`), and its
  `scripts` hold no install-time script (`preinstall`, `install`, `postinstall`, `prepare` are all absent);
- the install passed `trustPolicy: no-downgrade` ("Lockfile passes supply-chain policies"), so its publishing evidence
  is no weaker than an earlier version's;
- on 2026-12-03 it was five days on the registry, still published and not deprecated.

That reading lowers the risk. A remainder stays: the two days the window still owed are days in which a bad release
could yet be reported. Taking the version early was the owner's to decide.

## 4. What the pull request changes

- `pnpm-workspace.yaml`: `overrides: cross-spawn: ^7.1.0`, and `minimumReleaseAgeExclude: [cross-spawn@7.1.0]`.
  The exception names **one exact version**: 7.1.1, 7.1.2 and anything later stay under the window, and the override's
  range admits them once they are seven days old.
- `pnpm-lock.yaml`: the one copy moves from 7.0.6 to 7.1.0; nothing else moves.
- `tools/dependency-policy.test.ts`: the release-age test held the exclusion list empty. It now holds the list equal
  to this one entry and holds every entry to an exact `name@version`, the rule the trust exclusions already follow. A
  further exception still fails until the test is edited.

**Why 7.1.0:** it is the oldest patched version, so the exception gives up the least of the window (two
days of seven). 7.1.1 and 7.1.2 arrive by themselves under the override's range.

## 5. Verification

- `pnpm install`: "Lockfile passes supply-chain policies (628 entries)".
- `pnpm deps:audit`: "No known vulnerabilities found" (red before the change).
- `pnpm why -r cross-spawn`: one version, 7.1.0.
- `tools/dependency-policy.test.ts`, `tools/workflows.test.ts`, `tools/dependabot.test.ts` and the tests of
  `packages/mcp` pass, and the gate's `pnpm check` passes on the branch.

Not verified here: the Windows behaviour the advisory describes, and a packaged Windows build. The cloud host is Linux.

## 6. What lifts the exception

On or after **2026-12-05 18:48 UTC** `cross-spawn@7.1.0` is seven days old and resolves without help. The change that
follows deletes the `minimumReleaseAgeExclude` entry and returns the test's expected list to empty, in one commit. The
`overrides` entry stays until `@modelcontextprotocol/client` resolves a patched `cross-spawn` by itself.

## 7. What this record does not do

It dismisses no alert on GitHub. The Dependabot alert for GHSA-ghv9-86vm-4v8m is expected to close when this pull
request reaches `main`, and is not counted closed before.
