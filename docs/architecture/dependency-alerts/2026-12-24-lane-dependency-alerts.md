# Lane — open Dependabot alerts: hono, semver, minimatch and tar (2026-12-24)

A triage pass over the 27 open Dependabot alerts on `main`, with the patches this pass made. It follows the readings
in this folder ([README](README.md)): an alert is a lead, each is taken to the copy the lockfile resolves, its paths
and whether the shipped application carries it, and each disposition is **patched** or **residual**.

- **Read against:** `origin/main` at `da82bb15c`, branch `fix-dependency-alerts`, Linux x86_64, Node 26.12.1, pnpm
  11.9.0, 2026-12-24 about 03:30 to 04:10 UTC.
- **Alerts.** `gh api "repos/Concrete-Dynamics/Rotaris/dependabot/alerts?state=open&per_page=100"`: **27 open alerts** —
  126 (`hono`, low), 124 (`semver`, moderate), 105 and 96 (`minimatch`, moderate), and 23 on `tar` (22 high, 1
  medium). None was dismissed or closed by this pass.
- **Graph and audit.** `pnpm why -r <package>`, `pnpm --filter @rotaris/desktop list --prod --depth Infinity --json`,
  each dependent's `package.json` range, `npm view <package> time`, and `pnpm audit --json` before and after.

## 1. The alerts

| Package | Alerts | Advisory range | Resolved before | Resolved after | Ships | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| `hono` | 126 · GHSA-fchq-xxfc-3c5m, low | `<4.13.26` | 4.13.19 | 4.13.27 | **shipped** | patched |
| `semver` | 124 · GHSA-rfgr-cjwv-66j6, moderate | `>=7.0.0 <7.8.6` | 7.7.4 (5.7.3 and 6.3.2 already patched) | 7.8.6 | build | patched |
| `minimatch` | 96 · GHSA-g3hv-75wg-m249, moderate | `>=7.0.0 <11.0.1` | 9.0.9, 10.2.6 (3.1.5, 5.1.9 outside the range; 11.0.13 patched) | 11.0.13 | build | patched |
| `minimatch` | 105 · GHSA-c859-jr93-m5j4, moderate | `>=7.4.0 <=11.0.7` | 9.0.9, 10.2.6 | 11.0.13 | build | patched |
| `tar` | 109 · GHSA-ph3c-p786-j4rp, high | `>=7.0.0 <7.5.24` | 7.5.22 | 7.5.24 | build | patched |
| `tar` | 98–108, 110–118, 121–123 (22 advisories), 21 high and 1 medium | patched only at `8.0.0` (110 at `8.0.2`) | 7.5.22 and 7.5.24 | 7.5.24 | build | **residual** |

`plist` carries **no** open alert: its resolved copy is 3.1.0 and the advisories that name it affect `<3.0.5`
(GHSA-4cpg-3vgw-4877) and `>=5.0.0 <5.0.1` (GHSA-rwwr-mcmf-whxp), neither of which contains 3.1.0. Nothing was changed
for it.

## 2. Paths, reach and what ships

- **`hono` 4.13.19 — shipped.** `@rotaris/desktop` (dependency) → `@modelcontextprotocol/node@2.1.2` (`hono ^4.11.4`,
  `@hono/node-server ^1.19.9 || ^2.1.3`, resolved 2.1.9) → 4.13.19. The production closure
  (`pnpm --filter @rotaris/desktop list --prod --depth Infinity`) reaches `hono@4.13.27` after the change, so the
  installer carries it. GHSA-fchq-xxfc-3c5m describes the AWS Lambda and Lambda@Edge adapters building a request URL
  from an unchecked `Host` header; the product uses `@hono/node-server`, not either Lambda adapter, so no path to the
  described confusion was identified. It is patched anyway because a corrected release exists.
- **`semver` 7.7.4 — build.** `@rotaris/desktop` (devDependency) → `electron-builder@26.18.0` → `app-builder-lib@26.18.0`
  (`semver ~7.7.3`) → 7.7.4. Only compared version strings from the build's own configuration and Electron's version
  metadata; GHSA-rfgr-cjwv-66j6 is a ReDoS in range parsing of crafted range strings, none supplied to it. The two
  older copies, 5.7.3 (`tiny-async-pool`) and 6.3.2 (`@babel/core`, `@electron/get` 3), are outside its range.
- **`minimatch` 10.2.6 and 9.0.9 — build.** `app-builder-lib@26.18.0` (`^10.2.5`) → 10.2.6, and
  `@electron/universal@2.0.3` (`^9.0.3`) → 9.0.9, both under `electron-builder` (devDependency). They expand file
  patterns from the repository's own electron-builder configuration, not user input. GHSA-g3hv-75wg-m249 is a
  pattern amplification in `firstPhasePreProcess`, GHSA-c859-jr93-m5j4 breaks `minimatch.escape()`'s contract. No 9.x
  or 10.x release is patched; 11.0.8/11.0.1 are the first fixed versions.
- **`tar` 7.5.22 and 7.5.24 — build.** `@electron/rebuild@4.2.1` → `node-gyp@12.4.0` (`^7.5.4`) → 7.5.22, and
  `app-builder-lib@26.18.0` (`^7.5.7`) → 7.5.24. Both run in packaging: `node-gyp` extracts the headers tarball while
  the native bindings are rebuilt; `app-builder-lib` packs archives and unpacks its downloaded toolchains. The
  advisories concern extraction of attacker-controlled archives; the archives are Electron's headers and
  electron-builder's own pinned toolchains. GHSA-ph3c-p786-j4rp is patched at 7.5.24; the other 22 are patched only at
  8.0.0 (GHSA-7c32-79xj-j3jp at 8.0.2).

## 3. The change

`pnpm-workspace.yaml` `overrides` gains four parent-scoped entries and one `tar` range; no supply-chain setting is
loosened, no exception is added, no manifest or lockfile entry outside these packages changes:

- `'@modelcontextprotocol/node>hono': ^4.13.26` → resolves `hono` 4.13.27 (4.13.28, published 2026-12-22, is younger
  than the seven-day window and is skipped).
- `'app-builder-lib>semver': 7.8.6`.
- `'app-builder-lib>minimatch': 11.0.13` and `'@electron/universal>minimatch': 11.0.13`.
- `tar: ^7.5.24` → both paths resolve 7.5.24, one copy.

**Why `tar` does not move to 8.0.2 (residual).** Tar 8 is a rewritten package; the usage was measured in a throwaway
directory: `create({ file, portable: true, cwd, prefix }, ['.'])` and `extract({ file, cwd, strip: 1, filter, onwarn })`
both work under 8.0.2. But `node-gyp` 12.4.0's download path (`lib/install.js`) streams with
`pipeline(res.body, tar.extract({ strip: 1, cwd, filter, onwarn }))`; tar 8.0.2's `extract()` requires `input` or `file`
and throws `TypeError: extract needs input or file` (it returns a Promise, not a writable stream), so a `tar: ^8.0.2`
override would break the native rebuild that downloads headers. `node-gyp` 12.4.0 is the newest 12.x;
`@electron/rebuild` 4.2.1 requires `^12.2.0`, and `electron-builder`/`app-builder-lib` are at their newest 26.18.0.
The 22 advisories therefore stay residual on 7.5.24. **What lifts them:** a `node-gyp`/`@electron/rebuild` pair that
uses tar 8's `input` option (or `app-builder-lib` alone moving to 8, once `node-gyp` has too); then `tar` moves to
`^8.0.2` and the override is deleted or retargeted.

## 4. Verification

- `pnpm install --frozen-lockfile` → up to date, no resolution step.
- `pnpm vitest run tools/dependency-policy.test.ts` → **8 passed** (8).
- `pnpm audit --json` before → **27** (22 high, 4 moderate, 1 low: `tar` 23, `minimatch` 2, `semver` 1, `hono` 1);
  after → **22**, all `tar` (21 high, 1 moderate). Closed: `hono`, `semver`, both `minimatch` advisories and
  GHSA-ph3c-p786-j4rp.
- `pnpm deps:audit` (`pnpm audit --prod --audit-level=high`) → `No known vulnerabilities found`.
- `pnpm deps:audit:runtime` → `shipped runtime (electron): no advisory at high or above`.
- `pnpm notices` → fails on pre-existing, base-level items and names none of the four changed packages: the
  code-intelligence runtime is absent (not built: `pnpm code-intel:bundle`) and six `@ai-sdk` packages have reviewed
  exceptions for older versions than the lock resolves (`@ai-sdk/gateway` 4.0.166, `@ai-sdk/openai` 4.0.133,
  `@ai-sdk/openai-compatible` 3.0.104, `@ai-sdk/provider` 4.0.40, `@ai-sdk/provider-utils` 5.0.91, `ai` 7.1.4).
- Functional checks on the resolved packages: the calls `app-builder-lib` (`FileMatcher` patterns and filter) and
  `@electron/universal` (`minimatch(path, pattern, { matchBase: true })`) make were run against 11.0.13;
  `semver`'s `valid`, `clean`, `satisfies`, `coerce`, `lt`, `validRange`, `gte` were run on 7.8.6;
  `require('@modelcontextprotocol/node')` loads against `hono` 4.13.27; `tar` 7.5.24 is the 7.x patch line.
- `pnpm verify:plan --strict --base=origin/main` → exit 2, **REVIEW REQUIRED**: `pnpm-workspace.yaml` changes beyond
  the reviewed install policy and patches (`overrides`), the same manifest guard that leaves Dependabot pull requests
  275 and 276 red on `plan proofs`. A reviewer has to clear that path; `pnpm-lock.yaml` and `docs/` map to `known`.
- `git diff --check` → clean.

## 5. The Dependabot pull requests 275 and 276 (read only, untouched)

- **275**, `dev-tooling`: `eslint-plugin-import-x` 4.20.1 → 4.20.3, `typescript-eslint` 8.75.0 → 8.76.0, `@types/react`
  19.3.3 → 19.3.4. It touches none of the packages above. Red at `gate (pnpm check)` because Windows lint reports 10
  `@typescript-eslint/no-unnecessary-type-assertion` errors in existing code after 8.76.0, and its `deps:audit` step
  reports the same 27 open vulnerabilities; `plan proofs` refuses `package.json` and `pnpm-workspace.yaml` as not
  `production-pins-216`'s reviewed blobs, and the dependent `proofs` job fails after that refusal.
- **276**, `production`: `@ai-sdk/openai` 4.0.133 → 4.0.137, `@ai-sdk/openai-compatible` 3.0.104 → 3.0.107,
  `ai` 7.1.4 → 7.1.8, `vite` 8.4.3 → 8.4.4. It touches none of the alerted packages either. `gate (pnpm check)` is
  green; `plan proofs` refuses `pnpm-workspace.yaml`'s catalog change (outside the reviewed shape), and `proofs`
  fails because the plan refused.
- Nothing here duplicates work already solved cleanly in either pull request, and neither was edited or closed.

## 6. Residuals

| Package | Resolution | Reach | What lifts it |
| --- | --- | --- | --- |
| `tar` | 7.5.24; 22 advisories (GHSA-25mm-r35j-6hgm, GHSA-98v3-7xjr-fg83, GHSA-6wwr-g865-f46r, GHSA-72fp-85cc-g945, GHSA-4pf9-5fpx-xmr6, GHSA-3wwj-8j6r-q339, GHSA-jmj2-9c5q-vw73, GHSA-gvrf-jx37-rjv5, GHSA-hqgx-p3r3-2cfg, GHSA-mhqm-9wj8-w7r4, GHSA-7c32-79xj-j3jp, GHSA-ffhw-4r4q-5cwv, GHSA-mpg7-vg3p-wc3m, GHSA-p96f-8xj2-g85p, GHSA-qv2w-fc3h-pm27, GHSA-rgjp-p5j7-w36x, GHSA-wpwg-r92p-fjjh, GHSA-9hmx-4f52-v64x, GHSA-xm6h-2993-3ch9, GHSA-9239-v992-p74f, GHSA-343g-5v7x-x325, GHSA-5qxq-cgm8-6j7r) | build-only (`node-gyp`, `app-builder-lib`); not in the installer | a `node-gyp` that accepts tar 8 (its streaming extract switched to the `input` option), or a newer `@electron/rebuild` admitting it; then `tar: ^8.0.2` |

Every other alert in this pass is expected to close on `main` once the branch lands; no alert was dismissed.
