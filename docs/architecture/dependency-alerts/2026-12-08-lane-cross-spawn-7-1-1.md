# Lane — `cross-spawn` 7.1.0 → 7.1.2, GHSA-w3gc-668g-rf8f, and the release-age exception removed (2026-12-08)

The gate's blocking audit, `pnpm audit --prod --audit-level=high`, went red on 2026-12-08 on pull request #161 for a
second advisory on `cross-spawn`, published after `main`'s last green run. The patched versions were published on
2026-11-28 and 2026-11-29, so both are past the seven-day release-age window and resolve without an exception. The
override moves to `^7.1.1`, and the exact-version exception the owner took on 2026-12-03
([`2026-12-03-lane-cross-spawn-release-age-exception.md`](2026-12-03-lane-cross-spawn-release-age-exception.md)), owed
removal since 2026-12-05, goes in the same change.

- **Read against:** `main` at `b5a0c2b`, branch `claude/project-thread-npbiru`, Linux x86_64, Node 24, pnpm 11.9.0,
  2026-12-08 about 21:00 UTC.
- **Source:** CI job `gate (pnpm check)` `147808373038` of run `48159637756`, step `pnpm deps:audit`;
  `npm view cross-spawn time`; `npm view cross-spawn@7.1.2 _npmUser dependencies scripts`; `pnpm install --lockfile-only`;
  `pnpm audit --prod --audit-level=high` after it.

## 1. The advisory

| | |
| --- | --- |
| Id | GHSA-w3gc-668g-rf8f |
| Package | `cross-spawn` |
| Severity | high |
| Summary | command injection on Windows when the command is not a plain program name or path |
| Vulnerable | `>=7.0.0 <7.1.1` |
| Patched | `>=7.1.1` |
| Paths | `apps/desktop` and `packages/mcp`, both through `@modelcontextprotocol/client` (`^7.0.5`) |

## 2. The change

- `pnpm-workspace.yaml`: `overrides.cross-spawn` `^7.1.0` → `^7.1.1`; `minimumReleaseAgeExclude` emptied.
- `pnpm-lock.yaml`: every `cross-spawn` resolves `7.1.2` (published 2026-11-29 03:57 UTC by the package's maintainer,
  `satazor`, the same publisher as 7.1.0; dependencies unchanged: `which`, `path-key`, `shebang-command`; no install script).
- `tools/dependency-policy.test.ts`: the release-age exception list is empty.
- After it: `pnpm audit --prod --audit-level=high` reports no known vulnerabilities.

## 3. What lifts the override

The override goes when `@modelcontextprotocol/client` itself requires a patched `cross-spawn`.
