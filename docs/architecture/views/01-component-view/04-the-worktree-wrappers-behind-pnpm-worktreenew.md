# Component view — packages and the edges between them — The worktree wrappers behind `pnpm worktree:new` / `pnpm worktree:land` (2026-10-19)

Part 4 of 4 of [the component view](../01-component-view.md), which indexes every part.

### The worktree wrappers behind `pnpm worktree:new` / `pnpm worktree:land` (2026-10-19)

`tools/worktree/` is a **process tool** with no `package.json`. `new.mjs` and `land.mjs` wrap the two halves of
`docs/clean-room/agent-workflow.md`: a branch in a fresh worktree beside the primary checkout, cut from
`origin/main` (fetch, `git worktree add -b`, `pnpm install --prefer-offline`, electron's `install.js` and
`pnpm preflight`), and the local verification before a pull request — fetch, `git rebase origin/main` (a conflict
aborts the rebase and hands back; the tool never resolves one), a fresh **verification worktree** at the rebased head
and `pnpm check` on that exact head. Since 2026-12-15 it runs no proof suite: the suites `tools/verify-plan` names are
the pull request's remote check, CI's `proofs (affected suites, linux-x86_64)` on the test merge beside
`gate (pnpm check)`. A published owned topic branch is rebased locally when its remote tip is already in local HEAD;
one that is ahead, diverged or not held in the clone stops before the rebase, and a second fetch plus remote-head read
detect a moving base or unseen remote commits; a changed branch or dirty tree blocks the handoff. The verified
pre-rebase remote head and verified local head are kept in the worktree's git directory so a retry after a failed
gate or a manually resolved conflict stays safe; arbitrary divergence, a changed or unseen remote head, or another
branch, worktree or origin is refused. The handoff for a published branch recommends updating the same branch and
pull request only when authorized: a normal push for a fast-forward, and for a verified rewrite an explicit lease
pinned to both verified heads — never a replacement branch or pull request and never a blind force. An
`orchestrated-build` bundle is excluded from that update, inside and outside the workflow: it keeps its verified head
and a changed head takes a fresh plan. A branch name does not tell the tool which a topic is, so it states the
exception beside that advice (`BUNDLE_EXCEPTION` in `pr.mjs`). Only the clean
verification tree is removed on success unless `--keep` is set. The working branch stays local for review and
publication through a PR. No push or merge occurs in this command.
With `--pr <n>`, `pr.mjs` reads the published pull request through `gh api --method GET` alone: its head, base and
test merge (parents B and the head, tree T), and that merge's CI run with both jobs once and green, plus a manual
dispatch's `package (linux-x86_64, development)` when the plan names `linux-acceptance-proof`. A stale or conflicting
PR is answered with a pointer to local verification or to waiting for a fresh test merge — never a push or a
replacement branch or pull request.
The owner or an agent may
merge by rebase once all required checks and reviews pass ([the workflow](../../../clean-room/agent-workflow.md#rebase-onto-main-and-persevere)).
`orchestrated-build` applies the same boundary per bundle. The reviewer journals the verified SHA.
On resume the renderer checks the merged PR's head and target, linear integration on fetched main and
tree equality. A local handoff alone does not unlock dependent bundles or acceptance.
`overlaps.mjs` (`pnpm worktree:overlaps`) is the report beside them: every registered worktree's branch read
against its fork from `origin/main` — the files it touches (committed, staged, unstaged and untracked), the
files `origin/main` moved since the fork, and the files two or more branches both touch — and `land` prints
the branch's own overlap with `origin/main` before the rebase. A verified run closes with the handoff of
`docs/clean-room/agent-workflow.md`; a failure names the repair instead. `exec.mjs` runs a command with its output inherited or captured and builds pnpm's own command line
(`dev-time.mjs`'s `npm_execpath` pattern); `git.mjs` holds the git reads, with the git-hook variables cleared so a
read cannot land in another repository; `steps.mjs` gathers the heavy steps as seams, which is how the tests run
the wrappers end to end against a scratch repository with git real. **Edges unchanged**: `tools/**` is outside
the boundary rule, nothing here imports the product, and no product code imports it.

### The setup manifest and its schema (2026-09-28; `first-release-plan.md` §4.1, ADR-0054)

`apps/desktop/resources/setup-manifest.json` is REQ-STARTUP-058's manifest: committed, not generated, and carried by
`electron-builder.yml`'s `extraResources` to the root of the artifact's resources beside the two About files. Its shape
lives in **`config`** — `setup-manifest.ts`, `SetupManifestSchema` (zod, strict, so a key it does not name refuses the
file) — because both of its readers may import `config` and nothing lower could hold what it is cross-checked against:
`SHIPPED_MCP_SERVERS` and `CODE_INTELLIGENCE_LANGUAGE_SERVERS` are `config`'s. The pre-build guard
(`tools/release-guard`, outside the matrix) already read the defaults there and now takes the schema version and the
complete-version pattern from the same module; the product's reader, the machine-setup flow, would be main's
(REQ-STARTUP-089), and main imports `config`. **That flow is not built.** `setup-manifest.test.ts` validates the shipped
file, refuses each malformed shape and holds its `languageServers` equal to `pins.json` and to
`CODE_INTELLIGENCE_LANGUAGE_SERVERS`, so the two files cannot drift; `about-assets.test.ts` copies the file through
electron-builder's own `copyFiles`. The schema's `PLATFORM_KEYS` (REQ-STARTUP-060) is a second literal of
`tools/release-naming`'s, the naming authority — `config` has no edge to it — and `tools/release-guard`'s `pins.test.ts`,
which imports both, holds the two lists equal and every shipped archive under one of them; the raw `<os>-<machine>`
fallback key is refused as an archive key. The notices generator reads it as its manifest since 2026-09-28, by a copy of the field names rather than an import. **Edges
unchanged**: `config` gains the `zod` dependency `contracts` already carries; no package edge moves.

### The release pipeline's stages after the build (2026-10-22; R-080, `first-release-plan.md` §4.2, §4.7, §4.8)

`tools/release-pipeline/` is the build-id writer's kind of tool: plain JavaScript with no `package.json`, typed for its
tests by `.d.mts` files, run as `pnpm release:pipeline <command>` (`cli.mjs`) by `.github/workflows/release.yml`.
`assets.mjs` holds the published set (`PUBLISHED_PLATFORMS`, `windows-x64` alone under `PD-STARTUP-001`) and writes and
verifies `SHA256SUMS.txt` through the naming authority's `formatChecksumManifest`, over the artifacts and, since 2026-11-04
(`PD-STARTUP-012`), each published platform key's SBOM, named by the authority's `sbomName` and never an artifact kind: a
directory lacking it is refused, every other file the authority does not name still is, and `tools/sbom/` (`pnpm sbom:write`)
takes its filename from the same function; `signing.mjs` signs it and keeps the
key record (`key-record.json`); `body.mjs` writes the release body and name. It reaches exactly two TypeScript files,
both of erasable syntax and loaded by Node's type stripping: `tools/release-naming/src/index.ts`, as the packaging
scripts do, and **`apps/desktop/src/main/updater/keys.ts`** — the updater's key set and verifier — so the pipeline's
"the signature verifies against a key the build carries" is the updater's own answer. That second import is the one
reach from `tools/` into an application root's source; it reads a leaf module that imports only `node:crypto`, and
nothing in `apps/` or `packages/` imports the tool. **Edges unchanged**: `tools/**` is outside the boundary rule.

### The portable's launcher stub and its assembly (2026-10-23; ADR-0054 P4, `first-release-plan.md` §4.5)

**`apps/desktop/launcher/`** is the product's second build technology: a Rust crate with **no dependency**
(`Cargo.toml`, `Cargo.lock`), built by `cargo build --release --locked` on the host that packages. It is not a package
of the workspace and no TypeScript imports it; it shares nothing with the application but two spellings it must agree
with — the per-user data directory of `packages/platform/src/dirs.ts` (`%LOCALAPPDATA%\rotaris\data`, `$XDG_DATA_HOME/rotaris`)
and `PORTABLE_ARTIFACT_VARIABLE` (`ROTARIS_PORTABLE_ARTIFACT`), both written in `src/main.rs` as literals with the source
named. `src/inflate.rs` is raw deflate written from RFC 1951; `src/payload.rs` reads the appended payload; `src/icon_res.rs`
and `build.rs` link the owner's icon as a `.res` on the MSVC target. **`apps/desktop/scripts/lib/portable.mjs`** is the
assembler — the payload layout, the identity token written into the stub's slot, `readPortable` for the checks — loaded by
`scripts/package.mjs`, `scripts/portable-proof.mjs` and **`tools/release-pipeline/cli.mjs`** (its `portable` stage reads the
artifact back before copying it into the release directory), which is the pipeline's one import from `apps/desktop/scripts/`;
it imports only Node's own modules, so the stage still runs bare. **`scripts/lib/pe-icons.mjs`** reads an icon back out of a
PE file's resources for `pnpm package`. **Edges unchanged**: `apps/desktop/launcher/**`, `apps/desktop/scripts/**` and
`tools/**` are outside the boundary rule.

### `agent-tools`' JSON Schema validator (2026-10-06; fin18, live-run finding G3)

`agent-tools/advertised-schema.ts` checks an MCP call against the input schema its server advertised (REQ-TOOLS-032), and
validates with **`ajv` 8.20.0**, pinned exactly and declared by `agent-tools`, which imports it, and by `apps/desktop` beside
the app's other node-side runtime dependencies (`zod`, the MCP client); the build bundles it into `out/main/run-host.js`,
as it does those. It is the engine `@modelcontextprotocol/client` (2.3.0 since R-081)
bundles and validates with (ADR-0033 leaves schema validation to the SDK), declared directly because the SDK's validator
returns one flattened error string and does not export its 2020-12 engine, and the gate needs each violation's location.
The lockfile already carried 8.20.0 (beneath electron-builder). **Edges unchanged**: a third-party dependency; no package
edge moves. Its manifest now declares everything its source imports (2026-10-06, fin21): `zod ^4.5.4` (the catalog's `^4.6.6` since 2026-11-01, past GHSA-mrhx-c7xc-m3w5, with `undici` 7.30.1: [the audit reading](../../dependency-alerts/2026-11-01-audit-gate.md)), which the gate and every tool's
argument schema import, and `@rotaris/config`, which `tools/search.ts` imports for the gitignore grammar along the
`agent-tools → config` edge the table above already allows; both had resolved only through the flat `node_modules`, and
`agent-tools/src/manifest.test.ts` now fails an undeclared import.

### `ui/design-system` (2026-09-12)

The adopted design language's **one** implementation, and the only place in `ui` where a design-equivalent control
is written: `core.tsx` (`Button`, `StatusDot`, `Tag`, `ToggleSwitch`, `SegmentedControl`, `Kbd`), `forms.tsx`
(`Input`, `TextArea`, `Select`, `Checkbox`), `surfaces.tsx` (`Card`, `KpiCard`, `SectionLabel`), `data.tsx` (`Sparkline`,
`MeterBar`, `ContextRing`, `Table`), `feedback.tsx` (`Dialog`, `Tooltip`, `Spinner`, and the `Acknowledgement` /
`AcknowledgementStack` adapter that keeps REQ-SHELL-115's vocabulary over the visual the design material calls a
toast), `navigation.tsx` (`Tabs`, `NavRail`, `CommandPalette`), `patterns.tsx` (`TableCard`, `PageHeader`,
`EmptyState`, `LogPanel`, `ConfirmDialog`), `overlays.tsx` (`PopoverMenu` — PD-CHAT-001's press-revealed value
chip: the trigger button carries the current value with `aria-haspopup`/`aria-expanded`, and the alternatives open
in an anchored `role="menu"` panel of `menuitemradio` rows, Escape closing back to the trigger) — twenty-nine
briefs, thirty-one exports — plus `shared.ts` (the two class helpers) and `layout-contract.ts`. **Edges unchanged**
— `ui → kernel, contracts, ui-core`; the layer imports nothing but `react`, which is what lets
`tools/check-ui-language.mjs` forbid a raw `button`, `input`, `textarea`, `select` or `table` everywhere *else*
under `packages/ui/src` and `apps/desktop/src/renderer` without an exception list. Each component forwards native
attributes and its ref, so a caller's `data-testid`, `aria-*` and handler survive the substitution; a specialised
class already carrying a requirement's visual contract is passed through rather than overwritten
(`componentClass`). **`Tag` and `StatusDot` are the exceptions** (acceptance A40, 2026-10-01): `Tag` joins a caller's
class to the `tag tag-<kind>` it draws, its kinds the design Tag's seven tones (`TAG_KINDS`), and
`tools/check-ui-language.mjs` refuses a Tag whose class spells `tag` or a `tag-` tone; `StatusDot` writes the design
StatusDot's state (`STATUS_DOT_STATES`) to `data-state`, which `shell.css` paints from its token at the specificity of
`.status-dot` alone.

`layout-contract.ts` is **verification-only data, not behaviour**: a `UiLayoutContract` on a component root is
serialised into `data-ui` / `data-ui-contract` — by `layoutContractAttributes` alone, which `tools/check-ui-language.mjs` enforces — and evaluated by `ui-audit` against live geometry after layout and
animation settle (nine relations — `align-x`, `align-y`, `equal-width`, `equal-height`, `spacing-token`,
`containment`, `text-fit`, `hit-test`, `viewport-scroll`). Nothing in the product reads it, so a contract can
neither move a pixel nor hide a defect; it can only be wrong in public.

The nine relations are **opt-in**, and one question is asked of every marked box whether or not it published
anything: `shrunkBoxes` reports a box standing smaller than the content inside it on an axis whose `overflow` is
`visible` — the case where nothing is clipped, because the box does not scroll, and the remainder simply pays out
past the edge under whatever paints next. It exists because `text-fit` says the same thing on request and no
header had ever been asked (UIR-014). The verdict is pure and lives beside the relations in
`apps/desktop/scripts/lib/layout-relations.mjs`; the probe measures, `ui-audit` reports it as `SHRUNK`.

### Transcript rendering note

The Workspace transcript keeps ADR-0045's fixed recycled slot pool and positions each bound slot with its measured `translateY` offset. Browser-selected text layers preserve native glyph rasterization during steady-state reading; `rows-proof` verifies the default layer hint and live coordinate transform.
