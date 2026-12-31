// @ts-check
// The planner's guard over the shared seams a reviewed change touched. A shared seam — main's composition root, the run
// host's dispatch, the contracts, the build, the edge matrix — is review by default (`map.mjs`), because a change there
// can reach any suite. A change reviewed as a whole is recorded here as `manifest-guard.mjs` records its reviewed patch,
// and as exactly: by Git object IDENTITY, per seam, on both sides of the diff — the mode and the full blob id the base
// holds, and the mode and the full blob id of the file the plan covers. A seam whose two sides are exactly a recorded
// change's takes the areas its review named, complete suites, in place of the review. Anything else stays review, with
// the reason: another base (main moved the seam), another content (a line more, fewer, altered, moved, reordered, a
// newline at the end), another mode, a side missing or unreadable, an id abbreviated or of another form.
//
// A joint review (`together`) requires those identities for every member in the same diff. A match for one member
// alone still needs that member's suites, but never clears a review. Unrelated paths still take their own rules.
//
// A reviewed DELETION is recorded the way Git itself writes a deleted side (`git diff --raw`): mode 000000 and the null
// object id. It matches only a file that is absent — never one that is present with any content, and never one that could
// not be read (`seamReader` tells the two apart).
//
// What a recorded change cleared can be read again with `git diff <before> <after>` on its blob ids. It clears nothing
// once it is on main, and nothing after its seams move: a seam changed again is recorded again, and reviewed again.
// Pure over the identities it is given.
import { AREAS } from './map.mjs';

/**
 * A side of a seam: its mode and its full blob id, as `git ls-tree` gives the base and `git hash-object` the file.
 * @typedef {{ readonly mode: string, readonly blob: string }} BlobId
 * @typedef {{ readonly areas: readonly string[], readonly before: BlobId, readonly after: BlobId }} ReviewedSeam
 * @typedef {{ readonly id: string, readonly note: string, readonly together?: boolean, readonly seams: Readonly<Record<string, ReviewedSeam>> }} ReviewedChange
 * @typedef {{ before: BlobId | null, after: BlobId | null }} SeamSides  null where that side was unreadable or no regular
 *   file; an absent file is the deleted side (`DELETED`), not null
 * @typedef {{ reviewed: true, areas: readonly string[], note: string } | { reviewed: false, reason: string, requiredAreas?: readonly string[] }} SeamReading
 */

/** A regular file's modes: an executable bit may differ, and is a difference; a link or a submodule is never a seam. */
const MODES = new Set(['100644', '100755']);
/** A full object id in either of Git's formats (SHA-1, SHA-256); an abbreviation is not an identity. */
const FULL_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/** @param {string} mode @param {string} blob @returns {BlobId} */
const id = (mode, blob) => Object.freeze({ mode, blob });

/** The side a deletion leaves, as `git diff --raw` writes it: no mode and the null object id (SHA-1's length). */
export const DELETED = id('000000', '0'.repeat(40));
/** @param {BlobId | null} side */
const isDeleted = (side) => side !== null && side.mode === DELETED.mode && /^(?:0{40}|0{64})$/.test(side.blob);

/**
 * Every suite that drives a main window. Until 2026-12-16 a fresh profile's first main window opened the theme dialog over
 * the shell (`cbd3526d`), modal, taking the presses, keys and Enter those suites send; its removal changes what each of
 * them meets (pull request #208's run 49888303683 found 28 of them red behind it, `resilience-proof` among them).
 */
const MAIN_WINDOW_AREAS = Object.freeze(['composer', 'configStartup', 'driver', 'git', 'library', 'mission', 'notice', 'overview', 'palette', 'requirements', 'run', 'terminal', 'themeLayout', 'tools', 'transcript']);

// PD-CONFIG-021: the shared start also drives requirement-board and library improvement runs.
const PROFILE_AREAS = Object.freeze(['acp', 'composer', 'configStartup', 'run', 'tools', 'transcript', 'themeLayout', 'record', 'driver', 'requirements', 'library']);
/** Where a profile's values are drawn as well: the Overview's delegation cards and the persona window (Mission's suite). */
const PROFILE_SURFACE_AREAS = Object.freeze([...PROFILE_AREAS, 'overview', 'mission', 'git', 'notice', 'palette', 'terminal']);

// PD-SHELL-024: every surface's words move to the catalogue, so every suite that drives a window reads them; the ACP and record suites start the same main.
const WORDED_AREAS = Object.freeze([...MAIN_WINDOW_AREAS, 'acp', 'record']);

/** The changes a review cleared: per seam, the areas it named and the two sides it cleared. */
export const REVIEWED_CHANGES = /** @type {readonly ReviewedChange[]} */ (Object.freeze([
  {
    id: 'run-host-heap-watch',
    note: 'the forbidden list names the run host\'s heap watch, a diagnostic seam (2026-12-25)',
    seams: Object.freeze({
      // One name more on the list; its importers are the packaging step and the terminal proof's packaged launch.
      'apps/desktop/scripts/lib/seam-check.mjs': { areas: Object.freeze(['configStartup', 'terminal']),
        before: id('100644', '93ddf05b6fff34a54fac1fb52c529e076f765c14'), after: id('100644', '748451d4a7146a7292d17616f4c1433c81719626') },
    }),
  },
  {
    id: 'PD-MONITOR-014',
    note: 'the context size, set globally and per session (PD-MONITOR-014, PD-PROVIDER-006, RQ-20261224-2N77NV), cleared at base e1f04567b',
    seams: Object.freeze({
      // One field of `session.start` handed on.
      'apps/desktop/src/main/commands/session.ts': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', '950d69f9c4e4b09d1e7af110b70285828ac862d8'), after: id('100644', '7bfb6f6b9b50cd7d48c450ae40fe3c42a9ac1e49') },
      // The Claude Code tool is handed the windows already read, and reads none in a driven launch.
      'apps/desktop/src/main/index.ts': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', '59cf40e14c89705d70ccc12fa25fa4dbb876097b'), after: id('100644', '55529f831befdfa887a0740ae9e0d42de496767b') },
      // The chip's props.
      'apps/desktop/src/renderer/main.tsx': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', 'a0166b9b1404f25584ffd0610fc7fb9487d18939'), after: id('100644', 'fab7445aca8a641aec7443092e0ceddb4d6bb48a') },
      // One gesture more, `setContextSize`.
      'apps/desktop/src/renderer/shell.ts': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', '86c9d5e7ee64f7f14e80cefb17821ce65aed9b2a'), after: id('100644', 'dea1d6098eb32cd8f8a0d5a534bf463463d44857') },
      // The same field, handed to the engine's start.
      'apps/desktop/src/run-host/dispatch.ts': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', '0e6791760477b1be0457e61e7517dee39120e3b1'), after: id('100644', '9cd5d3ac00c335d8681a22c4b9168d649278f382') },
      // `SessionRecord.contextSize`.
      'packages/contracts/src/channels.ts': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', 'c844b3c3df964da09834e9e07472df8dac754d5b'), after: id('100644', '247bafff302c199cd5ad1b188db228e011a6f3c9') },
      'packages/contracts/src/commands.ts': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', 'd6f5d411345ca8471ae041887ade4c54dd7377ae'), after: id('100644', '4e5171135893627a2ade0d3ea6485e5649772f4b') },
      'packages/contracts/src/contracts.test.ts': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', '271679660daabc6560b957b22cc007738b854967'), after: id('100644', '42414fcba31406d0c8c08b93f716b38ecc7b6627') },
      // The field is withheld from an inbound start until the owner decides.
      'packages/contracts/src/inbound-ledger.ts': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', 'caf2220e5cdb41436569b09ba6f97b339e1cc3f7'), after: id('100644', 'f5e0ddeaf66067ca49682ae3db21fa0054e83c58') },
      'packages/contracts/src/index.ts': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', '634b6fc623c18e3d3b9aaf7ee9cb32d2d1ebb561'), after: id('100644', '74f89c611e25aad869f26f8b67f91b450d24ad8f') },
      'packages/contracts/src/process-protocol.ts': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', '892db70f2bd22e86e6d5757e8528c20b83edec8b'), after: id('100644', 'cae630d0a0c05f98b557dda5754f211642e5f60a') },
      // Migration 42: one nullable column on `sessions`.
      'packages/store/src/schema.ts': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', 'f1568f57c008a1982121136e52dac7d117af9120'), after: id('100644', '6bb01e209221d13fe15d4e7e9d84cace3d7a759e') },
      // The size held for a session not yet started.
      'packages/ui/src/shell-state.ts': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', 'd32b66f97381b5c9d0bea769693df28437a2678b'), after: id('100644', '1779ea2785f8b181dd38f443f11478b2b91f8943') },
    }),
  },
  {
    id: 'PD-SHELL-024',
    note: 'the interface\'s texts move into message catalogues, the English unchanged, and the language is chosen in Settings (RQ-20261224-8NEC37), cleared at base c9c5cc112',
    together: true,
    seams: Object.freeze({
      // Literals become catalogue reads. Beyond that: `language:changed` and its replica, the `interface/language` preference, the
      // catalogue in the build, and the edge matrix's row that lets the five drawing packages import `@rotaris/i18n`.
      'apps/desktop/electron.vite.config.ts': { areas: WORDED_AREAS,
        before: id('100644', '50acda285be328523a6a51cc57c98fbfdabd6f89'), after: id('100644', 'f7fc46c0e40c055233dce6d28f9c56d8e1955e7b') },
      'apps/desktop/src/main/commands/auth-recovery.ts': { areas: WORDED_AREAS,
        before: id('100644', 'c4fef03a00e15c18e7fecec86507a466d3a10bd7'), after: id('100644', 'bf214fa86bc10269bc57bb59caa368d71ef60547') },
      'apps/desktop/src/main/commands/checkpoints.ts': { areas: WORDED_AREAS,
        before: id('100644', '3fb19d8dcbe3bcc50b4d4afca1152ee1e927df9d'), after: id('100644', '0a2765282440a5834685576207c62554c8e518bf') },
      'apps/desktop/src/main/commands/config.ts': { areas: WORDED_AREAS,
        before: id('100644', '76c39fad53f4d53bf4202a12442f73c5565ddbbd'), after: id('100644', '15c2fde244f0c374fbcc6a6b288be6182dde321e') },
      'apps/desktop/src/main/commands/dialogs.ts': { areas: WORDED_AREAS,
        before: id('100644', 'b056f2240354e414a090e12851398de653b3a671'), after: id('100644', '36d2d66c1b94d96ce314b5423ffc74ffe691ddfe') },
      'apps/desktop/src/main/commands/dictation.ts': { areas: WORDED_AREAS,
        before: id('100644', '4ed1cca3ea62bf3e2cdd59ba30e289bd9ad0541c'), after: id('100644', 'ac3d20f15b773fdd26484ab7eb6267e408a7630a') },
      'apps/desktop/src/main/commands/git.ts': { areas: WORDED_AREAS,
        before: id('100644', '1b67807c654d46ad28b015373d097f4f7eb1acbe'), after: id('100644', '6c913e23b3b3f6c42ebcbc469a35df3eca6aae89') },
      'apps/desktop/src/main/commands/hooks.ts': { areas: WORDED_AREAS,
        before: id('100644', '98bf101b802bc889ac1c8bca65b1515c16f0f2bd'), after: id('100644', '4e29d6e416d5141c117d8528d19a962f8061f511') },
      'apps/desktop/src/main/commands/improvements.test.ts': { areas: WORDED_AREAS,
        before: id('100644', '7aa65af43711efc4ec2c148a42940ad19faec4a8'), after: id('100644', '089008c7ccb3e8863a92cf180ea494744a44bcd4') },
      'apps/desktop/src/main/commands/improvements.ts': { areas: WORDED_AREAS,
        before: id('100644', '4370478e09eb3a2900a308dbd4c4aac3db53f9d5'), after: id('100644', '54bf2882ab8d78fb64010c8ddec612512fa301d9') },
      'apps/desktop/src/main/commands/initialization.ts': { areas: WORDED_AREAS,
        before: id('100644', '96511dc35070330cb0bfc7db2dad0db053da0fe6'), after: id('100644', '01ee58795e75212bac409a8dd2b8a4b08259cb05') },
      'apps/desktop/src/main/commands/library.ts': { areas: WORDED_AREAS,
        before: id('100644', '376249bb3f2a208a6145c22b49673a883f075c47'), after: id('100644', '46aeb20aca8c4a9ec222b1307cea8e3ccf92fdc2') },
      'apps/desktop/src/main/commands/mcp.ts': { areas: WORDED_AREAS,
        before: id('100644', '535adf9ef365f9b8d5e2db3a5adb6e972332ceb0'), after: id('100644', 'a821ace362beb8edaf3765cdb07b927f2c42f13f') },
      'apps/desktop/src/main/commands/project-chat.ts': { areas: WORDED_AREAS,
        before: id('100644', '25e4e75a70f21937a1f96759581ebe6e65cb4864'), after: id('100644', 'c622b0363b3360623c48358e6014da6e5bf0c73f') },
      'apps/desktop/src/main/commands/providers.ts': { areas: WORDED_AREAS,
        before: id('100644', 'e089d7280f9634b505082d8131c14ef1d5c7d5f5'), after: id('100644', '1a35f3017fa85531701ff2c16d5ef3046c8caff5') },
      'apps/desktop/src/main/commands/reauth.ts': { areas: WORDED_AREAS,
        before: id('100644', 'f16e4bb78416bcf4496a6b59e159f1ddd7e9c50a'), after: id('100644', '2dc7a501c6072d391ac97e4264355e4e3c7d2826') },
      'apps/desktop/src/main/commands/session.ts': { areas: WORDED_AREAS,
        before: id('100644', '7bfb6f6b9b50cd7d48c450ae40fe3c42a9ac1e49'), after: id('100644', '7b8a791b64cab35739d7f977d581d6280fa6d704') },
      'apps/desktop/src/main/commands/shell.test.ts': { areas: WORDED_AREAS,
        before: id('100644', 'c0432a4a3459aacfd7af5c751ebbf79f66e7ab4c'), after: id('100644', '0bec5986f193862f2f6556c132a1b30f2eed8c2a') },
      'apps/desktop/src/main/commands/shell.ts': { areas: WORDED_AREAS,
        before: id('100644', '6d77ca0ea8f34f724fcb7526df00e9eac6f6bfa1'), after: id('100644', '8cf57baaaf5155c56b00ff2fd215164113859475') },
      'apps/desktop/src/main/commands/skills.test.ts': { areas: WORDED_AREAS,
        before: id('100644', 'c0eab23625e6951d2ee1642d8db4bc2140dc0bf6'), after: id('100644', '60b9f490192f395341b27e7f176e21d75b5e003c') },
      'apps/desktop/src/main/commands/skills.ts': { areas: WORDED_AREAS,
        before: id('100644', 'f8a19db869b99e0a1d07d11ca17bd638b93b578c'), after: id('100644', '7a586c8f7c97149165b47eb1adda1ad19b477c4a') },
      'apps/desktop/src/main/commands/windows.ts': { areas: WORDED_AREAS,
        before: id('100644', '52de570ecaf1c864264670fc3fbac54daa6e5025'), after: id('100644', '1b3b8392fff0744696f2e3ca7eae5444c6e785cd') },
      'apps/desktop/src/main/commands/workspace.ts': { areas: WORDED_AREAS,
        before: id('100644', '89194cd336f50525129a6f7029c70aa452bea81d'), after: id('100644', 'e8f946ad21a3786151ba6dcbdbf5c980ed4ee2e8') },
      'apps/desktop/src/main/index.ts': { areas: WORDED_AREAS,
        before: id('100644', '55529f831befdfa887a0740ae9e0d42de496767b'), after: id('100644', '208606d094fa0aa5a61cf3d5a2ae4d207919ea5b') },
      'apps/desktop/src/preload/index.ts': { areas: WORDED_AREAS,
        before: id('100644', 'e754cf0d13ff769cb702da282eac7fae94c35470'), after: id('100644', 'c60445ef7da5fdb35dcc3bec22dbd9f617dfd0ce') },
      'apps/desktop/src/renderer/initialization-raster-wiring.test.ts': { areas: WORDED_AREAS,
        before: id('100644', '358bb171664671d2b03812a1f5ed45140e974d76'), after: id('100644', 'ad8f2c2e6540768e9897595fcf2335c36a5fd319') },
      'apps/desktop/src/renderer/main.tsx': { areas: WORDED_AREAS,
        before: id('100644', 'fab7445aca8a641aec7443092e0ceddb4d6bb48a'), after: id('100644', '953a2409447f03c8327b83bd254ce2f233be2518') },
      'apps/desktop/src/renderer/mcp-toggle.ts': { areas: WORDED_AREAS,
        before: id('100644', '76f0fc21fea1ff082073559b6037cd26be56df9f'), after: id('100644', 'bc5a180b7c8a074e0cfb056be02896ec1a21b699') },
      'apps/desktop/src/renderer/recovery-wiring.test.ts': { areas: WORDED_AREAS,
        before: id('100644', 'f938f62f9c6725260cc04902e306387ab614f3df'), after: id('100644', '20376340ecdd90048fd8d46cd7f9ad09c1d9e000') },
      'apps/desktop/src/renderer/render-failure.tsx': { areas: WORDED_AREAS,
        before: id('100644', 'df57faba94936d2db735a39b5506a934395ebcb8'), after: id('100644', '9592dacf08c9800b2fc7e4d0a27c2628a004e8d4') },
      'apps/desktop/src/renderer/shell.ts': { areas: WORDED_AREAS,
        before: id('100644', 'dea1d6098eb32cd8f8a0d5a534bf463463d44857'), after: id('100644', '55b8e2455a88de4ce9720e134906386a1e97ecbb') },
      'apps/desktop/src/renderer/windows.tsx': { areas: WORDED_AREAS,
        before: id('100644', '27122089263dc6dcd64b48563b0fd41a8090be00'), after: id('100644', '350833d938fa3d635b39e243e859e70ba9bb86d7') },
      'apps/desktop/src/run-host/dispatch.test.ts': { areas: WORDED_AREAS,
        before: id('100644', '36c7a82ef370bed5c2c3a79f4bf8babdfaf2c774'), after: id('100644', 'a94ac5499361152a02b705bac081c8e1036bed72') },
      'apps/desktop/src/run-host/dispatch.ts': { areas: WORDED_AREAS,
        before: id('100644', '9cd5d3ac00c335d8681a22c4b9168d649278f382'), after: id('100644', 'c002df2fc958e87b9d9d552c306b437497e0461f') },
      'eslint.config.js': { areas: WORDED_AREAS,
        before: id('100644', '71693718a373ac6030e980336f1189bb91bb5d9c'), after: id('100644', 'bffe91dd6e62ff4406b2f69ae1f59d44e125809e') },
      'packages/contracts/package.json': { areas: WORDED_AREAS,
        before: id('100644', '19b252ddd4255649e00e8cceeb3d02058144cc30'), after: id('100644', '8f65db3915f947e85426d7c9a4170110f4377b12') },
      'packages/contracts/src/channels.ts': { areas: WORDED_AREAS,
        before: id('100644', '247bafff302c199cd5ad1b188db228e011a6f3c9'), after: id('100644', 'fe0d24916869bc509b0c1f0d53af269e712392b3') },
      'packages/contracts/src/commands.ts': { areas: WORDED_AREAS,
        before: id('100644', '4e5171135893627a2ade0d3ea6485e5649772f4b'), after: id('100644', '6aa2d1f97f3482a4fa68f75c2cfaaaa43e9dc7c9') },
      'packages/contracts/src/delegation.ts': { areas: WORDED_AREAS,
        before: id('100644', 'b5897df5912680c7abc3030f32f8dae2749a969a'), after: id('100644', 'cf0c78d16d3180cf2e82b15cf0995b9577be430a') },
      'packages/contracts/src/index.ts': { areas: WORDED_AREAS,
        before: id('100644', '74f89c611e25aad869f26f8b67f91b450d24ad8f'), after: id('100644', 'a26b9b87ccb8d28560d5f8d8af273b779a4d115a') },
      'packages/contracts/src/limits.ts': { areas: WORDED_AREAS,
        before: id('100644', 'e9617bf664e5932c1df471e9fa7a16175ed27c76'), after: id('100644', '9354a5936bf8d9fed020be25985157f9cee87c82') },
      'packages/contracts/src/project-chat.ts': { areas: WORDED_AREAS,
        before: id('100644', 'cc2f2e51835648f4c0c4d7a4d6d83ffc7e4e12fa'), after: id('100644', '9527412ba038fd10e3e98f3d130c79c328bc4f78') },
      'packages/contracts/src/views.ts': { areas: WORDED_AREAS,
        before: id('100644', '1e6c0961824a2ecec546006f91de33f42676bd29'), after: id('100644', '74081987262b2b233c02231596c211583b2e852c') },
      'packages/ui/package.json': { areas: WORDED_AREAS,
        before: id('100644', '06d2c65805a257e0584b6a3a241a1c888aea9aab'), after: id('100644', 'e2748530c402f73feb23b1bbbf144d4b14d49871') },
      'packages/ui/src/ConfirmDialog.tsx': { areas: WORDED_AREAS,
        before: id('100644', '5ba323d12aa67b6ffa47ab7eeb6947db5b6a92c9'), after: id('100644', '46df7c1cf8b7adeda734a3945e6325894d89ef57') },
      'packages/ui/src/ContextRing.tsx': { areas: WORDED_AREAS,
        before: id('100644', '2be6a5c3a2c4d67764c95fc4f442ecea26fccacb'), after: id('100644', 'b01e03ebe46e00e57f6ec43976916fb923698a30') },
      'packages/ui/src/DiffBlock.tsx': { areas: WORDED_AREAS,
        before: id('100644', '0646c1ac1f7b98d6812f6f6b5aee244361d1a1da'), after: id('100644', '561b3ae39f275c12c51b545aa7d741f7ac4e4763') },
      'packages/ui/src/ProjectChat.tsx': { areas: WORDED_AREAS,
        before: id('100644', '13731a94c3fd2a62aab151707b568b8f9fbf89cf'), after: id('100644', '169e44292927a4635b4a807b78f457233ab52695') },
      'packages/ui/src/WindowControls.tsx': { areas: WORDED_AREAS,
        before: id('100644', '7416357894e01ba84070ea03aafeadb5db406006'), after: id('100644', 'f863c2ac13b8079bb545c5a99e211ca7461e1fe8') },
      'packages/ui/src/WorkspaceChip.tsx': { areas: WORDED_AREAS,
        before: id('100644', 'cc4b06bf75d3c13d1816cb7d945beb5cec7bf320'), after: id('100644', 'd928fbdb6265c2be3942ed9bacdd1175d8a66147') },
      'packages/ui/src/configure-change.test.ts': { areas: WORDED_AREAS,
        before: id('100644', '50b22792dc75457d42ccdc2358c97be0187d8a51'), after: id('100644', '50d31c1e61c7559c648bcd3c91d2d28deaa66ed5') },
      'packages/ui/src/confirm-dialog.test.ts': { areas: WORDED_AREAS,
        before: id('100644', '9559024373c64ea6438616134aeb9eea91ed3dc4'), after: id('100644', '2558a75752ee5d13ba2b0539f6c4ca2d09184b31') },
      'packages/ui/src/design-system/data.tsx': { areas: WORDED_AREAS,
        before: id('100644', 'b8d874bba49cebf95db0e9ef8b64a272f1563745'), after: id('100644', '967a4448ab34c0833b55226dfdd57e13dd106f2d') },
      'packages/ui/src/design-system/feedback.tsx': { areas: WORDED_AREAS,
        before: id('100644', '9eef43b4ed3239f4fa8186a552314170808fe6a5'), after: id('100644', '698c8c882737b91be56e97aa60d40f4299980bfa') },
      'packages/ui/src/design-system/navigation.tsx': { areas: WORDED_AREAS,
        before: id('100644', '4c42ccfb7481dff3b6cf1645d2f621d84826b9ec'), after: id('100644', '449d2c45bd3e8edd902768226df0083b585af670') },
      'packages/ui/src/design-system/origin.tsx': { areas: WORDED_AREAS,
        before: id('100644', 'd2f8aff32a19ae1cca24dfe827d8f01b752f32e7'), after: id('100644', '0f03583405bbcfb2bf77ee615db350c6b4a95a7e') },
      'packages/ui/src/design-system/pane-divider.tsx': { areas: WORDED_AREAS,
        before: id('100644', 'ce66cb6a79869a0a96ccc38893173c5b4bbd19fe'), after: id('100644', '0d69049caa810ebde3ace0c45d2fbeb48736ed39') },
      'packages/ui/src/design-system/patterns.tsx': { areas: WORDED_AREAS,
        before: id('100644', 'de80b3fcf0f371b66b5a9fbfe09146084e9d761f'), after: id('100644', '719e3a05d313d08c6780dec37955ee9a64dc4acd') },
      'packages/ui/src/design-system/searchable-select.tsx': { areas: WORDED_AREAS,
        before: id('100644', '04838b945e5659aaba0269905e0c1279ef0d583f'), after: id('100644', '6e2772be34dd591735172eef035ecd8498216c4e') },
      'packages/ui/src/display-host.ts': { areas: WORDED_AREAS,
        before: id('100644', 'cedd1c8519f256d5df215cc6775b2110a93d1966'), after: id('100644', '7cd80374b76fccbde76c2e16d496e6d9d2085dd4') },
      'packages/ui/src/index.ts': { areas: WORDED_AREAS,
        before: id('100644', 'e31f426deebef09fc320226689c864914b9a9e40'), after: id('100644', '069132f50c2c57f764f17bccba0a27ccfd73e6da') },
      'packages/ui/src/inspector-changes.test.ts': { areas: WORDED_AREAS,
        before: id('100644', 'a39ab08662fef5750e439475f26dcd6d06fcc2c5'), after: id('100644', '96cde13fb2f4006f4733798ccafd1f1dee34aad1') },
      'packages/ui/src/inspector-links.test.ts': { areas: WORDED_AREAS,
        before: id('100644', '0cad610fa85bf5146079161f6b1c3ce652e94a63'), after: id('100644', 'a48d9199e514b16686b92f3f09a6632a6107d954') },
      'packages/ui/src/model-options.ts': { areas: WORDED_AREAS,
        before: id('100644', '5ea71c395b47878ba0af2cac95f17ec7c59eef5f'), after: id('100644', '83d9cf79f47cbd74f4cef6b7ea75c3f951d9e7ca') },
      'packages/ui/src/overview-view.test.ts': { areas: WORDED_AREAS,
        before: id('100644', '38597f54a45b4de5f030c54c4e8b6c8abf22a9ab'), after: id('100644', '221b42e82810a7752fbb9c12ffb97b7e31c9fcdc') },
      'packages/ui/src/panel-widths.test.ts': { areas: WORDED_AREAS,
        before: id('100644', 'f67e8326696b6751e671f1bab16aad2135f61b8d'), after: id('100644', '1e913afe2d373e50db5a4ff1e8255d34df16b201') },
      'packages/ui/src/panel-widths.ts': { areas: WORDED_AREAS,
        before: id('100644', '748e7bb6b199e0c3325a068c3a79f37b1086b290'), after: id('100644', 'f8e77433a7556e7f40b8c60e05d802ff440f34dd') },
      'packages/ui/src/project-chat.test.ts': { areas: WORDED_AREAS,
        before: id('100644', '371d25450e26e64fadd27ca18b3bd60ebbbb78b0'), after: id('100644', '0ec489b15d5ea34291812f237f2d24dfcd067a5f') },
      'packages/ui/src/provider-dialog.test.ts': { areas: WORDED_AREAS,
        before: id('100644', 'fefeb32b9ee44eea0c1433e67492b5079b03dc93'), after: id('100644', '90951613398c3fc3cc7fc9cdd7e90ce1b545f2cd') },
      'packages/ui/src/sign-in-prompt.tsx': { areas: WORDED_AREAS,
        before: id('100644', 'dfc2cd2239c55ed2c417370bed6a036d69e88883'), after: id('100644', 'b4bf0609f348eea4968d7b52df4a88a42134e935') },
      'packages/ui/src/strategy-labels.ts': { areas: WORDED_AREAS,
        before: id('100644', 'b3a63c5376f51c41e0412712c85adead66585385'), after: id('100644', 'bb90b1ab127929a815b5685b3b662a58eb338709') },
      'packages/ui/src/ui.test.ts': { areas: WORDED_AREAS,
        before: id('100644', '455ebf87d1cc580215402fe4c77050e47b60fd61'), after: id('100644', '5163c5cc73ec0fa3af09f1bdd582565d02e4bcfb') },
      'packages/ui/src/workspace-label.test.ts': { areas: WORDED_AREAS,
        before: id('100644', '021017765d52848e0cb46fd1b6a6000662e9bfab'), after: id('100644', '22fb91ea01888ac3f5009b0b5882dbc52ce157c7') },
      'packages/ui/src/workspace-label.ts': { areas: WORDED_AREAS,
        before: id('100644', 'aa03b4104a82bd12d7a9ec958240b7f2c1de0738'), after: id('100644', '33a3a17f2dd7075c7b5fb4eac3c6d3eacc361f44') },
    }),
  },
  {
    id: 'REQ-MCP-099-rest',
    note: 'the code-intelligence setup status belongs to the workspace that ran it (REQ-MCP-099), cleared at base da82bb15c',
    seams: Object.freeze({
      // The setup status and its cancel are asked for the workspace the window holds; another workspace reads its own idle status.
      'apps/desktop/src/run-host/dispatch.ts': { areas: PROFILE_AREAS,
        before: id('100644', 'e77987cf61dab1a9d686dfa8097e027ae9d1dfde'), after: id('100644', '0e6791760477b1be0457e61e7517dee39120e3b1') },
    }),
  },
  {
    id: 'PD-CONFIG-022-guard-test',
    note: 'the live-state facet test expects the strictest guard across the windows of one workspace (PD-CONFIG-022 clause 3), cleared at base da82bb15c',
    seams: Object.freeze({
      // The extra publication is the strictest guard of two holding windows; only the mock command facet's expectations moved.
      'apps/desktop/src/main/commands/config.test.ts': { areas: ['configStartup'],
        before: id('100644', 'dd019e57d493d6a6cb19c01d775ecc814f28e04e'), after: id('100644', '5c551ad85e2eb583c14480f76ee8d0378841afed') },
    }),
  },
  {
    id: 'PD-CONFIG-022',
    note: 'a Settings page\'s unsaved values, per workspace and never widening its permission mode (RQ-20261223-V4ZAX3), cleared at base 594c52493',
    seams: Object.freeze({
      // The handover names a workspace and is kept by it; an empty one is dropped. Read at every run start, the board's and an agent's included.
      'apps/desktop/src/run-host/dispatch.ts': { areas: PROFILE_AREAS,
        before: id('100644', 'd15ad9e0475cc8db8a9a7367c77a850e64c0518d'), after: id('100644', 'e77987cf61dab1a9d686dfa8097e027ae9d1dfde') },
      // The handover's two cases.
      'apps/desktop/src/run-host/dispatch.test.ts': { areas: ['run', 'tools', 'configStartup'],
        before: id('100644', 'afc771764b7d49eb4a15827cf67b86699bff62b1'), after: id('100644', '36c7a82ef370bed5c2c3a79f4bf8babdfaf2c774') },
      // One command's handler: the window's workspace goes with its page's values, and a window without one publishes nothing.
      'apps/desktop/src/main/commands/config.ts': { areas: ['composer', 'configStartup', 'run', 'acp'],
        before: id('100644', 'aeae2e331437c0c6587517d785ab506583c5c1bb'), after: id('100644', '76c39fad53f4d53bf4202a12442f73c5565ddbbd') },
      // That handler's cases.
      'apps/desktop/src/main/commands/config.test.ts': { areas: ['configStartup'],
        before: id('100644', '8d55e44a01b71686b4175fa7d5ce446198c9cbc7'), after: id('100644', 'dd019e57d493d6a6cb19c01d775ecc814f28e04e') },
      // The arbiter's send, and an ACP session's choices on Standard, read from the run host as under a profile. `runCommand`'s table is as it was.
      'apps/desktop/src/main/index.ts': { areas: ['acp', 'run', 'configStartup', 'driver'],
        before: id('100644', '869b34f04373e2d831af97828a183a4acfe2e8de'), after: id('100644', '59cf40e14c89705d70ccc12fa25fa4dbb876097b') },
      // The Settings hook's one publishing effect. Nothing any view draws moved.
      'apps/desktop/src/renderer/main.tsx': { areas: ['composer', 'configStartup', 'run', 'themeLayout'],
        before: id('100644', 'e6cba88b294a69c1c7952d14d44227fbef600d9d'), after: id('100644', 'a0166b9b1404f25584ffd0610fc7fb9487d18939') },
      // The pin on that effect's line.
      'apps/desktop/src/renderer/settings-form-wiring.test.ts': { areas: ['configStartup'],
        before: id('100644', 'c0c3314a7fd1c5456ad22e4710b7ebe5c14bb1f3'), after: id('100644', 'cba99da663a4dca801da4ae4845dbf63999a7bc7') },
      // One required field, the workspace root, on `config.liveState` from main to the run host.
      'packages/contracts/src/process-protocol.ts': { areas: ['composer', 'configStartup', 'run', 'acp', 'tools'],
        before: id('100644', '04ca28f957888ac0d8b1dfca8177d814322a68b5'), after: id('100644', '892db70f2bd22e86e6d5757e8528c20b83edec8b') },
    }),
  },
  {
    id: 'PD-CONFIG-021',
    note: 'named run profiles: choice, launch, resume, the settings editor and the protocols (RQ-20261222-QBHSC4), cleared at base 381d5a780',
    seams: Object.freeze({
      // `session.start` hands the profile and the choices over it to the launch every start shares, the board's and the
      // library's included. Two requests added, `config.preview` and `session.overrideNextRun`; the second refuses a session on
      // Standard, and another persona while an iteration is open.
      'apps/desktop/src/run-host/dispatch.ts': { areas: PROFILE_AREAS,
        before: id('100644', 'f9390b38a991fb30eda0a932aa319ecc6324291e'), after: id('100644', 'd15ad9e0475cc8db8a9a7367c77a850e64c0518d') },
      // Those requests' cases.
      'apps/desktop/src/run-host/dispatch.test.ts': { areas: ['run', 'tools', 'configStartup'],
        before: id('100644', '45d9c5deb3ac1ce36695218aad6a42647c35c6ca'), after: id('100644', 'afc771764b7d49eb4a15827cf67b86699bff62b1') },
      // One set naming the built-in coordinator, read by the engine's persona table and by a profile's relaxation check: the
      // root's grant (run, tools) and the roster Settings draws from it. No type or schema of the barrel moved.
      'packages/contracts/src/roles.ts': { areas: ['run', 'tools', 'configStartup'],
        before: id('100644', '954c2399e38bd1f5d2aae343dcd67b8c4e90be61'), after: id('100644', '5d21f6fbec6a122c392c06a0f5c6b2a82cb6772f') },
      // v41 adds a nullable column and a cascading table: written as a session is created (run, sessions-proof's cascade shape
      // among it), and climbed whenever a workspace opens, is restored or is moved (configStartup's workspace-proof).
      'packages/store/src/schema.ts': { areas: ['run', 'configStartup'],
        before: id('100644', 'effa2288c072e86dec1cd7ff16d6932317d79b0b'), after: id('100644', 'f1568f57c008a1982121136e52dac7d117af9120') },
      // One more origin glyph, drawn by the composer's money preview and by Settings; no shared control changed.
      'packages/ui/src/design-system/origin.tsx': { areas: ['composer', 'configStartup', 'themeLayout'],
        before: id('100644', '90e578c9f8d8e9f2b4a30927bb45562acc7e452b'), after: id('100644', 'd2f8aff32a19ae1cca24dfe827d8f01b752f32e7') },
      // One read added, `config.preview`, relayed to the run host, whose refusal is its reason alone; the reads and writes
      // beside it are as they were. Its readers are the composer, the Overview, the persona window and the status strip.
      'apps/desktop/src/main/commands/config.ts': { areas: ['composer', 'configStartup', 'overview', 'mission'],
        before: id('100644', 'c340672487b93c1a33716bfde582acbf407406eb'), after: id('100644', 'aeae2e331437c0c6587517d785ab506583c5c1bb') },
      // The relay's own cases.
      'apps/desktop/src/main/commands/config.test.ts': { areas: ['configStartup'],
        before: id('100644', 'd43946d71ccfb05911c56340ab425f4b4302323c'), after: id('100644', '8d55e44a01b71686b4175fa7d5ce446198c9cbc7') },
      // Two fields on every desktop start, and the choice a resting session's next run takes.
      'apps/desktop/src/main/commands/session.ts': { areas: PROFILE_AREAS,
        before: id('100644', 'b9187aa6bfcf6a2de66f171120adb7842d8f9004'), after: id('100644', '950d69f9c4e4b09d1e7af110b70285828ac862d8') },
      // The start's and the choice's hop through main.
      'apps/desktop/src/main/commands/session.test.ts': { areas: ['run', 'composer'],
        before: id('100644', '8c3cdbdb342efea3d12a705dbe10297791c79413'), after: id('100644', 'f7bd395136eea30a7c23153c68061d261c513bdd') },
      // The ACP coordinator's choices, read under the session's profile; the inbound coordinator's naming of one; and the two
      // starts an agent asks for, which state the asking session's profile. `runCommand`'s table is as it was.
      'apps/desktop/src/main/index.ts': { areas: ['acp', 'tools', 'run', 'driver', 'configStartup'],
        before: id('100644', '663829da43ddab023e714c3853df54c7064786ad'), after: id('100644', '869b34f04373e2d831af97828a183a4acfe2e8de') },
      // The Workspace, the Overview and the status strip draw the next run's configuration, and the composer sends the start its
      // chips were drawn from: on Standard the same snapshot object as before, so every surface of the main window is owed to
      // show that nothing moved there. Settings holds a profile's draft beside its own pending edits: its dirty flag, Save,
      // Discard and the close guard read both.
      'apps/desktop/src/renderer/main.tsx': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', 'e31bc57b962121a35578fe7e36bdd4da2df430cc'), after: id('100644', 'e6cba88b294a69c1c7952d14d44227fbef600d9d') },
      // One more session gesture exported; the replica, the stacks and the terminal registry are untouched.
      'apps/desktop/src/renderer/shell.ts': { areas: ['composer', 'run'],
        before: id('100644', 'dece3fa5a674d71101a9e3474209183227327ab4'), after: id('100644', '86c9d5e7ee64f7f14e80cefb17821ce65aed9b2a') },
      // The persona window alone changed: its entry role and declared tools. The other roles draw nothing from this.
      'apps/desktop/src/renderer/windows.tsx': { areas: ['transcript', 'mission', 'composer'],
        before: id('100644', '2200a20bb5dc548c2b8437d9503451b3fa42ee75'), after: id('100644', '27122089263dc6dcd64b48563b0fd41a8090be00') },
      // The pin on which configuration the entry role is drawn from, moved with the two roots above.
      'apps/desktop/src/renderer/agent-links-wiring.test.ts': { areas: ['transcript', 'mission', 'library'],
        before: id('100644', '839761322ca37c2c3da3618939f7d8d9c966c991'), after: id('100644', 'f98ee7c4eb08cc6d3ca70c729942396a1d32adf7') },
      // Two optional fields on the session record: the profile's name and its sources.
      'packages/contracts/src/channels.ts': { areas: PROFILE_AREAS,
        before: id('100644', '8036e011f9f4d461a81c22b112f21ae408a24b80'), after: id('100644', 'c844b3c3df964da09834e9e07472df8dac754d5b') },
      // Two optional fields on the start, and the two kinds above.
      'packages/contracts/src/commands.ts': { areas: PROFILE_AREAS,
        before: id('100644', '3c91cb9e50dbd3a5acf2c4e1c22a1b5cdee55c87'), after: id('100644', 'd6f5d411345ca8471ae041887ade4c54dd7377ae') },
      // The start fields' and the new kind's rows; `profileName` is served.
      'packages/contracts/src/inbound-ledger.ts': { areas: ['acp', 'tools', 'run'],
        before: id('100644', '097b6d62c1bd8607805b580c3d808d1d67097de0'), after: id('100644', 'caf2220e5cdb41436569b09ba6f97b339e1cc3f7') },
      // One optional field on the listener's start and one on its answer.
      'packages/contracts/src/inbound-protocol.ts': { areas: ['tools', 'run', 'driver'],
        before: id('100644', 'b198f35751a9fcea9e5185cbe646c3126eddf5d8'), after: id('100644', '3f36f83e0ff30834e8bfc3cf55d5da7574f4042b') },
      // One optional field on `rotaris_start_run`'s input and one on a run's status; `runOverrides` joins the fields it refuses.
      'packages/contracts/src/inbound.ts': { areas: ['acp', 'tools', 'run'],
        before: id('100644', 'd49d1ac8adca623097303468be246bee87bed548'), after: id('100644', '3484c07684cb1f294d292fbf64812699a23f7df3') },
      // One module exported, `run-overrides.ts`.
      'packages/contracts/src/index.ts': { areas: ['composer', 'run'],
        before: id('100644', '39170aba8c927a4aac6ad5b8bdce2ec774104c4c'), after: id('100644', '634b6fc623c18e3d3b9aaf7ee9cb32d2d1ebb561') },
      // The same fields and requests between main and the run host, and the profile on the two asks for another session.
      'packages/contracts/src/process-protocol.ts': { areas: PROFILE_AREAS,
        before: id('100644', '67b49e70215b1df84cb8e4076210ed6426e9bbac'), after: id('100644', '04ca28f957888ac0d8b1dfca8177d814322a68b5') },
      // The profile chosen for a session not yet started, and the choices held with the profile they were made under; none is
      // held at first.
      'packages/ui/src/shell-state.ts': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', '3bb3b3788053acced29b9853b3f96ed5180a2148'), after: id('100644', 'd32b66f97381b5c9d0bea769693df28437a2678b') },
      // One function exported, Settings' reading of a profile, for the test that holds it to the loader's.
      'packages/ui/src/index.ts': { areas: ['configStartup'],
        before: id('100644', 'd8accfe631083364481b53e117c34cf38e8d85aa'), after: id('100644', 'e31f426deebef09fc320226689c864914b9a9e40') },
      // One line above a page whose values the default run profile states; without one, the page is as it was.
      'packages/ui/src/SettingsView.tsx': { areas: ['configStartup', 'themeLayout'],
        before: id('100644', '55bb2500eaad0c2248d2e3a7d7468ddc6dc937ca'), after: id('100644', 'b74e84fe4cfb7311ad633865be823f6a7235cc14') },
    }),
  },
  {
    id: 'PD-NOTIFY-002',
    // The bell stands in every main window's title bar and a notice is a toast in every view, so each seam below reaches
    // every suite that drives a main window: the store and its projects in main, the list's channel and commands, the
    // renderer's root and shell state, and the command handlers that publish.
    note: 'the notification bell, its history and the desktop notifications in place of the notice banner (PD-NOTIFY-002, PD-NOTIFY-003, PD-NOTIFY-004)',
    seams: Object.freeze({
      'apps/desktop/src/main/commands/context.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '481c0d333819477875679d16ee19e397f7fb142c'), after: id('100644', '20359f62720e40eb762a04eb9fe604b899b4f18e') },
      'apps/desktop/src/main/commands/git.test.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '59a6f2e1ad3ccf5ee33af6906c50217f05f118c5'), after: id('100644', 'c7c37cc022413acb5b0005eb2294b2d01d826ee5') },
      'apps/desktop/src/main/commands/git.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '5c63b5dd527b7bd84b738d3bbbd470d785ff69c3'), after: id('100644', '1b67807c654d46ad28b015373d097f4f7eb1acbe') },
      'apps/desktop/src/main/commands/hooks.test.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '4d2de1c0a28ff797dbafac10ee2d8131a32db386'), after: id('100644', 'b95216fcbf3a6c951bc6d28b8fdf1a4988b137f9') },
      'apps/desktop/src/main/commands/hooks.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', 'ad46d20c9ec9df013dfec5915087f423114b89b2'), after: id('100644', '98bf101b802bc889ac1c8bca65b1515c16f0f2bd') },
      'apps/desktop/src/main/commands/improvements.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '2f0b9ea7059dbf4c61cf74684cda67483fbfd07c'), after: id('100644', '4370478e09eb3a2900a308dbd4c4aac3db53f9d5') },
      'apps/desktop/src/main/commands/library.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '8b66fe9ad3c10f464b181377c0f5a93bd61a6d5e'), after: id('100644', '376249bb3f2a208a6145c22b49673a883f075c47') },
      'apps/desktop/src/main/commands/session.test.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', 'e7b82af4cd7afdc50ac8d676e34068c4e1e261a3'), after: id('100644', '8c3cdbdb342efea3d12a705dbe10297791c79413') },
      'apps/desktop/src/main/commands/session.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '8d95be5a3a20f79d968122267489dc0b7634970f'), after: id('100644', 'b9187aa6bfcf6a2de66f171120adb7842d8f9004') },
      'apps/desktop/src/main/commands/shell.test.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '4cbc8c2a52b393ad32b3aa528562e65b7a787d89'), after: id('100644', 'c0432a4a3459aacfd7af5c751ebbf79f66e7ab4c') },
      'apps/desktop/src/main/commands/shell.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', 'a05ff980bcd7880567bb18068cc0cd5d2483b420'), after: id('100644', '6d77ca0ea8f34f724fcb7526df00e9eac6f6bfa1') },
      'apps/desktop/src/main/commands/window-controls.test.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', 'd5b0eeb89c89e0729adef207c15e510f77707ac2'), after: id('100644', '1f9514d1e1478b4a129a625c30e85629415d6953') },
      'apps/desktop/src/main/commands/windows.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '11adb376947fcfa038f9c652a46188ade51f2b8c'), after: id('100644', '52de570ecaf1c864264670fc3fbac54daa6e5025') },
      'apps/desktop/src/main/commands/workspace.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '884c2d0976b35e62121125417722180398ad2957'), after: id('100644', '89194cd336f50525129a6f7029c70aa452bea81d') },
      'apps/desktop/src/main/index.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '721adf102a0b4878bc92b7e763f9dbd0d645e662'), after: id('100644', '2df077d3e0d26e81585ceb6d226eb8724abe5f1f') },
      'apps/desktop/src/preload/index.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '130b34cb040a6317e12e167897d5ce9aa3ec51de'), after: id('100644', 'e754cf0d13ff769cb702da282eac7fae94c35470') },
      'apps/desktop/src/renderer/main.tsx': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '243406e700d7c87d086401336e2b4e918cea5bc4'), after: id('100644', 'd79dc079df7024cc26e808c8293e4580c82c56e6') },
      'apps/desktop/src/renderer/render-failure.tsx': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '09fe8be843428c027f2d5ceaef6cedf26064e3ff'), after: id('100644', 'df57faba94936d2db735a39b5506a934395ebcb8') },
      'apps/desktop/src/renderer/shell.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '5add9fa5e759658e520c0f3668bbf6bef8137d06'), after: id('100644', 'dece3fa5a674d71101a9e3474209183227327ab4') },
      'packages/contracts/src/channels.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', 'a52eb4e9aa5f1ce49b5f8a77110c356450a29c4a'), after: id('100644', '2f54d9f38fdf5a139ca0d61697dd0b46bb658994') },
      'packages/contracts/src/commands.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '340d675ec33f08ecb704b016f473cd1d4cd8bf2c'), after: id('100644', 'f205eb59cc503b4d4a3171d28b0af335422c4eec') },
      'packages/contracts/src/process-protocol.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '15b05e008b2101322163558c494c422127e14cbe'), after: id('100644', 'af214fbb9d026c8418464565e930023a89200eae') },
      'packages/ui/src/design-system/overlays.tsx': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '00cac68a1f48602fa9a145d9b062cfa4eca9db90'), after: id('100644', '9c9730f5874e272f4608a1fb8997f4d2c94eb9ff') },
      'packages/ui/src/index.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', 'fcbb2ad4bad1f995804a2eafe71debec4ecd56e7'), after: id('100644', 'd8accfe631083364481b53e117c34cf38e8d85aa') },
      'packages/ui/src/shell-state.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '7d551852094c777c7b4196a86cceacf8672c5d1b'), after: id('100644', '3bb3b3788053acced29b9853b3f96ed5180a2148') },
      'packages/ui/src/workspace-host.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '0b2ccd87fc79500b72e546a8d5994a3aa2b808ce'), after: id('100644', 'ec8cab8cd7fa08a9eebee512726e87fa7f1be0d1') },
    }),
  },
  {
    id: 'PD-SHELL-017-r3',
    note: 'one optional field on the session record, the live run\'s next-iteration model and reasoning (PD-SHELL-017 revision 3), and the searchable select measuring its own panel (PD-MONITOR-013)',
    seams: Object.freeze({
      'packages/contracts/src/channels.ts': { areas: ['composer', 'mission', 'run', 'driver'],
        before: id('100644', '2f54d9f38fdf5a139ca0d61697dd0b46bb658994'), after: id('100644', '8036e011f9f4d461a81c22b112f21ae408a24b80') },
      'packages/ui/src/design-system/searchable-select.tsx': { areas: ['composer', 'configStartup', 'mission', 'run', 'themeLayout'],
        before: id('100644', 'debffd2618fa6432a0f6433f7f2f92e0636cde46'), after: id('100644', '4bb6493ecbe85cac4f5b47e85f2d1d0e0b35ca1b') },
      'packages/ui/src/design-system/panel-placement.test.ts': { areas: ['themeLayout'],
        before: id('100644', '42be2f40e803db348f81dd0a831002e926af6487'), after: id('100644', 'db57b7882aaa6777cd5d699a2242bab7d01d8436') },
    }),
  },
  {
    id: 'PD-MCP-006-r2',
    note: 'the reviewed source-build ACP Node entry at 5437f9525, shared chunking and startup',
    seams: Object.freeze({
      'apps/desktop/electron.vite.config.ts': { areas: ['acp', 'configStartup'],
        before: id('100644', 'c18397f443480910910960c120c4d4e77e1632c7'), after: id('100644', '50acda285be328523a6a51cc57c98fbfdabd6f89') },
    }),
  },
  {
    // #216 (e54ccf853): a single resolution. No subset, extra manifest edit or different lockfile was reviewed.
    id: 'production-pins-216',
    note: 'the nine production-group pins and their lockfile (#216)',
    together: true,
    seams: Object.freeze({
      // devDependencies: globals ^17.14.0 → ^17.15.0 (lint).
      'package.json': { areas: ['tooling'],
        before: id('100644', '1c66909e8689416184f0a62c5863236c9d2579cb'), after: id('100644', '691fabe47c3517a4df9dfd705c3f93ead7567f94') },
      // catalog: MCP client + server 2.4.0 → 2.5.0, Vite ^8.4.1 → ^8.4.2 (including installed Linux acceptance).
      'pnpm-workspace.yaml': { areas: ['tooling', 'tools', 'configStartup'],
        before: id('100644', 'd33e54591e1c68e67416e92d5550cb0674ad0afe'), after: id('100644', 'd001195997cb2b60a9eba5820b5b9976561d415a') },
      // devDependencies: @agentclientprotocol/sdk 2.13.2 → 2.15.0 drives acp-proof.
      'apps/desktop/package.json': { areas: ['acp', 'configStartup'],
        before: id('100644', 'eede5e3b381b55a331fab59024ae05e0b78ed791'), after: id('100644', 'b52d44272964a489257ab215ff1671ed062cd17a') },
      // undici 7.30.2 → 7.30.5.
      'packages/agent-tools/package.json': { areas: ['tools'],
        before: id('100644', '65ba750940150e087dbc9943c7073d19fbc80c91'), after: id('100644', '12bd025c8458583e7858607bca89674796e82d53') },
      // @ai-sdk/openai 4.0.125 → 4.0.133, openai-compatible 3.0.96 → 3.0.104, ai 7.0.183 → 7.1.4.
      'packages/model/package.json': { areas: ['run'],
        before: id('100644', '31f11186bf37414933d0a651efb76d65a97eb5a2'), after: id('100644', '858cf09b64cd7281638e50c210b4c8cea03237c5') },
      'pnpm-lock.yaml': { areas: ['tooling'],
        before: id('100644', '844d3b555ffec98a4a276d412729d963bdaeadc7'), after: id('100644', '4de1a07727d2657b21ee105f58f331b7da31c7a3') },
    }),
  },
  {
    // The 2026-12-24 dependency alerts: exactly these override lines and their lockfile. No other override or a later
    // resolution is cleared, and nothing here loosens the manifest guard over `overrides`.
    id: 'dependency-overrides-1224',
    note: 'the hono, semver, minimatch and tar overrides and their lockfile (2026-12-24 dependency alerts)',
    together: true,
    seams: Object.freeze({
      // overrides: hono, semver, minimatch (app-builder-lib, @electron/universal) and tar 7.5.24.
      'pnpm-workspace.yaml': { areas: ['tooling', 'tools', 'configStartup'],
        before: id('100644', 'd001195997cb2b60a9eba5820b5b9976561d415a'), after: id('100644', 'c6579f0d13ea2bc3d9f382e6fa41c73bf501e4ea') },
      // The one resolution those overrides produce.
      'pnpm-lock.yaml': { areas: ['tooling'],
        before: id('100644', '4de1a07727d2657b21ee105f58f331b7da31c7a3'), after: id('100644', '769f59bef6256697f26a4dd7bf12c7c1907be2a3') },
    }),
  },
  {
    id: 'PD-CHAT-020',
    note: 'Workspace side chat, model request, child window and New session draft (PD-CHAT-020)',
    seams: Object.freeze({
      'apps/desktop/src/main/index.ts': { areas: ['composer', 'driver', 'run', 'tools'],
        before: id('100644', 'e5baa1a8c80be64ac8e818362e2030e7b1492209'), after: id('100644', 'b159747d037af80cba34ab16e4779a68987e77c6') },
      'apps/desktop/src/renderer/main.tsx': { areas: ['composer', 'themeLayout', 'driver', 'run', 'palette', 'transcript'],
        before: id('100644', '6953fcdc03ac09850ba5c6b0226bc0eac11fc104'), after: id('100644', '05753b8ecfacb5c829d45977da8d259b5c7c8d75') },
      'apps/desktop/src/run-host/dispatch.ts': { areas: ['composer', 'run', 'tools'],
        before: id('100644', '6b2eac35e774277c5c7c24b3b1ce74fc50ef2a72'), after: id('100644', '732296b29bba8f29781623b36e1d0eba73a5bdc5') },
      'packages/contracts/src/commands.ts': { areas: ['composer', 'driver', 'run'],
        before: id('100644', '14aa7849760bb01b1ecfb783c0d015ce88188e5f'), after: id('100644', '340d675ec33f08ecb704b016f473cd1d4cd8bf2c') },
      'packages/contracts/src/inbound-ledger.ts': { areas: ['composer', 'tools'],
        before: id('100644', '537fe8a99a6c1b594eea644a90694653330648ea'), after: id('100644', '81a6d3789804d0d233d7f3799a57b311131d0178') },
      'packages/contracts/src/index.ts': { areas: ['composer', 'driver', 'run'],
        before: id('100644', '45b73d2c13115efedf0bffece184031a10e622d9'), after: id('100644', '6cb252ba8189788c1d1c65d42607826b93482eea') },
      'packages/contracts/src/process-protocol.ts': { areas: ['composer', 'run', 'tools'],
        before: id('100644', '79a17602a6d28adbc80c0779d8fb4dd6ca09293e'), after: id('100644', '47174777967239185253f8de732ede6298fe0673') },
      'packages/ui/src/index.ts': { areas: ['composer', 'themeLayout', 'driver'],
        before: id('100644', 'e24bc4421693beebe666e6514339d4d480b79db7'), after: id('100644', 'fcbb2ad4bad1f995804a2eafe71debec4ecd56e7') },
      'packages/ui/src/shell-state.ts': { areas: ['composer', 'palette'],
        before: id('100644', '7471b769b699c60bbd9658bfcc2867699ca9261b'), after: id('100644', '7d551852094c777c7b4196a86cceacf8672c5d1b') },
    }),
  },
  {
    id: 'PD-MCP-006',
    note: 'the ACP surface\'s reviewed wiring (PD-MCP-006, ADR-0069; issue 193), cleared at base aae10ccc4',
    seams: Object.freeze({
      // The surface's wiring, its commands in the runCommand table, the start it hands the coordinator, the run host's
      // events it observes, the approvals it forwards, and the quit it joins.
      'apps/desktop/src/main/index.ts': { areas: ['acp', 'configStartup', 'driver', 'run', 'tools'],
        before: id('100644', 'e50183668e005891ce8f5495d69387ad2fcab7fe'), after: id('100644', 'e5baa1a8c80be64ac8e818362e2030e7b1492209') },
      // The endpoint's own entry in the build of every process.
      'apps/desktop/electron.vite.config.ts': { areas: ['acp', 'configStartup'],
        before: id('100644', '35dbdc5c975f428cc93ec252a2aca07d8f834045'), after: id('100644', 'c18397f443480910910960c120c4d4e77e1632c7') },
      // `apps/desktop/package.json` was recorded here until main mapped the desktop manifest itself (0c31e76cb, Configuration
      // and startup, no review): its identity left the record with that, at the merge of main.
      // One reasoned exemption: the bridge acp-proof spawns.
      'apps/desktop/scripts/lib/launch-sites.test.ts': { areas: ['acp'],
        before: id('100644', '792f01fd7bc48640d7bfbe68b541d8153be2b146'), after: id('100644', 'ee38287d2bdb86f3e3e57ca44f87c77f9657a568') },
      // The Settings card beside the inbound surface's.
      'apps/desktop/src/renderer/main.tsx': { areas: ['acp', 'configStartup'],
        before: id('100644', '106791763df612cd9f5358ba3c46478f2fa101b4'), after: id('100644', '5816c1a281b2b746e4f3017e839d75a8fa5a9a97') },
      // A client's mode and model forwarded to the run a start or a follow-up launches (the composer's mode reset), and
      // the run host's hop of them pinned beside dispatch.
      'apps/desktop/src/run-host/dispatch.ts': { areas: ['acp', 'composer', 'run', 'tools'],
        before: id('100644', '2128c7e32da85e506d051ec4630e6f8292ebf2f4'), after: id('100644', '6b2eac35e774277c5c7c24b3b1ce74fc50ef2a72') },
      'apps/desktop/src/run-host/dispatch.test.ts': { areas: ['acp', 'composer', 'run', 'tools'],
        before: id('100644', '00ca84c4c8ac35930823841470dfa5a00a01b5f7'), after: id('100644', '3bb47b476f0143e0a5019724412b11392e5d737e') },
      'packages/contracts/src/process-protocol.ts': { areas: ['acp', 'composer', 'run', 'tools'],
        before: id('100644', '013909b8c58071734831fbe0e61ad732f149eb3c'), after: id('100644', '79a17602a6d28adbc80c0779d8fb4dd6ca09293e') },
      // The new root's edges: kernel, contracts, platform.
      'eslint.config.js': { areas: ['acp'],
        before: id('100644', 'fc294fcee231e49b06fb87f3f7f145c64f009728'), after: id('100644', '2c379ff35747380105588c6189174278c9ccc127') },
      // `acp.status` and `acp.setEnabled`, which Settings and the driver reach.
      'packages/contracts/src/commands.ts': { areas: ['acp', 'configStartup', 'driver'],
        before: id('100644', '2d0dc9a84606e398ca593b141846192d2aa9e8c7'), after: id('100644', '14aa7849760bb01b1ecfb783c0d015ce88188e5f') },
      // The ACP commands withheld from the inbound MCP surface (R-135).
      'packages/contracts/src/inbound-ledger.ts': { areas: ['acp', 'tools'],
        before: id('100644', 'ad07f0e35267e710d20a2b7d771c34289d1cad84'), after: id('100644', '537fe8a99a6c1b594eea644a90694653330648ea') },
      // The barrel's two new modules, and the platform type the bounded framer decodes with.
      'packages/contracts/src/index.ts': { areas: ['acp'],
        before: id('100644', 'be72a35642e3e0ef8ba81272c5cf43bb1bb144be'), after: id('100644', '45b73d2c13115efedf0bffece184031a10e622d9') },
      'packages/contracts/src/web-platform.d.ts': { areas: ['acp'],
        before: id('100644', '9cfff68b46aa5d78028511b79a06f17f7f9f2d4e'), after: id('100644', 'a283e3d9d93098bff68c863726776a9690d9280f') },
    }),
  },
  {
    id: 'PD-WORKSPACE-010-r3',
    note: 'the first-launch theme moved into the setup and its dialog removed (PD-WORKSPACE-010 revision 3, RQ-20261216-82W3NY), cleared at base 747f0f824',
    seams: Object.freeze({
      // The root no longer mounts the theme dialog or reads `appearance/themeChosen` at boot, and hands the setup the
      // registry, the running theme and the Settings page's own setter. The mount it drops stood over every fresh main
      // window, so every suite that drives one; the setup itself is onboarding-proof's (Configuration and startup). Its
      // base is PD-MCP-006's reviewed root above (the ACP card on main), so the diff is the theme change alone.
      'apps/desktop/src/renderer/main.tsx': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '5816c1a281b2b746e4f3017e839d75a8fa5a9a97'), after: id('100644', '6953fcdc03ac09850ba5c6b0226bc0eac11fc104') },
      // The barrel's one removed line, the dialog's export; nothing else imported it but the root above.
      'packages/ui/src/index.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', 'fe046a3b92ed62160d696ee3289c24e4acd80e00'), after: id('100644', 'e24bc4421693beebe666e6514339d4d480b79db7') },
      // The dialog itself, deleted.
      'packages/ui/src/ThemeChoiceDialog.tsx': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '9660dee2b288c4cc39d00e4a7d77b90a49fba482'), after: DELETED },
    }),
  },
  {
    id: 'PD-MCP-007',
    note: 'inbound MCP run controls, status and pause dialog cleanup (PD-MCP-007)',
    seams: Object.freeze({
      'apps/desktop/src/main/index.ts': { areas: ['configStartup', 'composer', 'run', 'tools'],
        before: id('100644', 'b159747d037af80cba34ab16e4779a68987e77c6'), after: id('100644', '721adf102a0b4878bc92b7e763f9dbd0d645e662') },
      // A confirmed inbound resume also clears the session's notices.
      'apps/desktop/src/run-host/dispatch.ts': { areas: ['configStartup', 'composer', 'run', 'tools', 'notice'],
        before: id('100644', '732296b29bba8f29781623b36e1d0eba73a5bdc5'), after: id('100644', '3067bbe8182aca93aa6caf9fb0ab0d7e3d7b1c71') },
      'apps/desktop/src/run-host/dispatch.test.ts': { areas: ['configStartup', 'composer', 'run', 'tools', 'notice'],
        before: id('100644', '3bb47b476f0143e0a5019724412b11392e5d737e'), after: id('100644', '1325086346256d7a909641ae228788ce75ac8e57') },
      'packages/contracts/src/process-protocol.ts': { areas: ['configStartup', 'composer', 'run', 'tools', 'notice'],
        before: id('100644', '47174777967239185253f8de732ede6298fe0673'), after: id('100644', '15b05e008b2101322163558c494c422127e14cbe') },
      'packages/contracts/src/inbound.ts': { areas: ['configStartup', 'composer', 'run', 'tools'],
        before: id('100644', '4c1ec33a8208d2eb6992e2076ff953e6cc69f83b'), after: id('100644', 'd49d1ac8adca623097303468be246bee87bed548') },
      'packages/contracts/src/inbound.test.ts': { areas: ['configStartup', 'composer', 'run', 'tools'],
        before: id('100644', '192d79a0829c36a2094db5717119685f55e1131b'), after: id('100644', '0c77f53bd63fe92325f2a6141c8540ba1d37b3a1') },
      'packages/contracts/src/inbound-protocol.ts': { areas: ['configStartup', 'composer', 'run', 'tools'],
        before: id('100644', 'db4be99795a520655748a464457055e33d46ea43'), after: id('100644', 'b198f35751a9fcea9e5185cbe646c3126eddf5d8') },
      'packages/contracts/src/inbound-ledger.ts': { areas: ['configStartup', 'composer', 'run', 'tools'],
        before: id('100644', '81a6d3789804d0d233d7f3799a57b311131d0178'), after: id('100644', '4fecc77feee57f0d6add97d367546c0ee386f791') },
    }),
  },
  {
    id: 'PD-CONFIG-012-r3',
    note: 'the money chip\'s "Default" link opens Settings › Runs, where the slider moved (PD-CONFIG-012 revision 3, RQ-20261221-XRG8TY), cleared at base f21e31947',
    seams: Object.freeze({
      // One argument of one callback, and one page name in a comment. The link stands in the composer; the page it opens
      // is Settings' own.
      'apps/desktop/src/renderer/main.tsx': { areas: ['composer', 'configStartup', 'themeLayout'],
        before: id('100644', '05753b8ecfacb5c829d45977da8d259b5c7c8d75'), after: id('100644', '243406e700d7c87d086401336e2b4e918cea5bc4') },
    }),
  },
  {
    id: 'PD-CONFIG-020',
    // Every picker of the product gains groups, a check and an active-row sign, and every switch a visible off track; the rest
    // reaches the Settings pages, the gate they compare the modes with, and the inbound ledger that withholds that command.
    note: 'five Settings pages answer first (PD-CONFIG-020, PD-CONFIG-002, -011, -012, -015, -017 and PD-WORKSPACE-013, RQ-20261222-M3K8TW), cleared at base 2d9100cb5',
    seams: Object.freeze({
      'apps/desktop/src/main/commands/config.test.ts': { areas: ['configStartup'],
        before: id('100644', '005e2bedf0bd7006d8a166db0e820a4ee77f03d7'), after: id('100644', 'd43946d71ccfb05911c56340ab425f4b4302323c') },
      'apps/desktop/src/main/commands/config.ts': { areas: ['configStartup'],
        before: id('100644', '97fa2894f5734dddbda1b9f12b3db385f09ad20b'), after: id('100644', 'c340672487b93c1a33716bfde582acbf407406eb') },
      'apps/desktop/src/main/index.ts': { areas: ['configStartup', 'tools'],
        before: id('100644', '2df077d3e0d26e81585ceb6d226eb8724abe5f1f'), after: id('100644', '663829da43ddab023e714c3853df54c7064786ad') },
      'apps/desktop/src/renderer/initialization-raster-wiring.test.ts': { areas: ['configStartup', 'notice'],
        before: id('100644', '428a5005d006626874d03c8027645c4c91b23022'), after: id('100644', '358bb171664671d2b03812a1f5ed45140e974d76') },
      'apps/desktop/src/renderer/main.tsx': { areas: ['composer', 'configStartup', 'notice', 'themeLayout', 'tools'],
        before: id('100644', 'd79dc079df7024cc26e808c8293e4580c82c56e6'), after: id('100644', 'e31bc57b962121a35578fe7e36bdd4da2df430cc') },
      'apps/desktop/src/run-host/dispatch.test.ts': { areas: ['configStartup', 'run', 'tools'],
        before: id('100644', '1325086346256d7a909641ae228788ce75ac8e57'), after: id('100644', '45d9c5deb3ac1ce36695218aad6a42647c35c6ca') },
      'apps/desktop/src/run-host/dispatch.ts': { areas: ['configStartup', 'run', 'tools'],
        before: id('100644', '3067bbe8182aca93aa6caf9fb0ab0d7e3d7b1c71'), after: id('100644', 'f9390b38a991fb30eda0a932aa319ecc6324291e') },
      'packages/contracts/src/commands.ts': { areas: ['configStartup', 'tools'],
        before: id('100644', 'f205eb59cc503b4d4a3171d28b0af335422c4eec'), after: id('100644', '3c91cb9e50dbd3a5acf2c4e1c22a1b5cdee55c87') },
      'packages/contracts/src/process-protocol.ts': { areas: ['configStartup', 'tools'],
        before: id('100644', 'af214fbb9d026c8418464565e930023a89200eae'), after: id('100644', '67b49e70215b1df84cb8e4076210ed6426e9bbac') },
      'packages/contracts/src/index.ts': { areas: ['configStartup', 'tools'],
        before: id('100644', '6cb252ba8189788c1d1c65d42607826b93482eea'), after: id('100644', '39170aba8c927a4aac6ad5b8bdce2ec774104c4c') },
      'packages/contracts/src/limits.test.ts': { areas: ['configStartup', 'tools'],
        before: id('100644', '1d92fcdad15caa9d0e0ab5e85eaa3592fec7dc1d'), after: id('100644', 'ab45d8581e51c7bc6a6120c4c91c8d943b6c4c9e') },
      'packages/contracts/src/inbound-ledger.test.ts': { areas: ['acp', 'configStartup', 'run'],
        before: id('100644', '3a47626f178bd3f1ab86082f43b98f3c2ab1866d'), after: id('100644', '07c965a83873a18f828e850324bffab166a03126') },
      'packages/contracts/src/inbound-ledger.ts': { areas: ['acp', 'configStartup', 'run'],
        before: id('100644', '4fecc77feee57f0d6add97d367546c0ee386f791'), after: id('100644', '097b6d62c1bd8607805b580c3d808d1d67097de0') },
      'packages/ui/src/design-system/design-system.test.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '7b4ae2bbbe9591b9c68bf3b5919ee5c5457ebea0'), after: id('100644', '667abf536e3d124ddb57a949dd52e23f40b447a5') },
      'packages/ui/src/design-system/searchable-select.tsx': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '4bb6493ecbe85cac4f5b47e85f2d1d0e0b35ca1b'), after: id('100644', '04838b945e5659aaba0269905e0c1279ef0d583f') },
      'packages/ui/src/design-system/panel-placement.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', 'bfba29df719b754a5f0cfb0b7d77ccf9936b6ce2'), after: id('100644', '7dfcbadc02d33b7a0b104b7dfe3cdfbe5e792af0') },
      'packages/ui/src/design-system/panel-placement.test.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', 'db57b7882aaa6777cd5d699a2242bab7d01d8436'), after: id('100644', '9e22fbabaab62904298031eefa09a4082f734969') },
    }),
  },
]));

/** The seams the recorded changes name: the only paths this guard reads. */
export const SEAM_PATHS = Object.freeze(new Set(REVIEWED_CHANGES.flatMap((change) => Object.keys(change.seams))));

/** A side's words for a reason. @param {BlobId | null} side */
const shown = (side) => (side === null ? 'no file' : isDeleted(side) ? 'deleted' : `${side.mode} ${side.blob}`);

/** Whether a side is a regular file named by a full id. @param {BlobId | null} side @returns {side is BlobId} */
const wellFormed = (side) => side !== null && MODES.has(side.mode) && FULL_ID.test(side.blob);

/**
 * Whether a seam's two sides are exactly a recorded reviewed change's.
 * @param {string} path
 * @param {SeamSides | null} sides the base's and the file's identity (`seamReader`); null when neither could be read
 * @param {readonly ReviewedChange[]} [changes]
 * @param {ReadonlyMap<string, SeamSides>} [diff] non-aliased seams actually present in this diff, for joint reviews
 * @returns {SeamReading}
 */
export function reviewSeam(path, sides, changes = REVIEWED_CHANGES, diff = new Map()) {
  const recorded = changes.flatMap((change) => (change.seams[path] === undefined ? [] : [{ change, seam: /** @type {ReviewedSeam} */ (change.seams[path]) }]));
  if (recorded.length === 0) return { reviewed: false, reason: `${path} is not a seam any reviewed change names` };
  if (sides === null) return { reviewed: false, reason: `${path} could not be read on either side` };
  if (sides.before === null) return { reviewed: false, reason: `the base holds no ${path}, or it could not be read` };
  if (sides.after === null) return { reviewed: false, reason: `${path} could not be read, or is no regular file` };
  if (!wellFormed(sides.before)) return { reviewed: false, reason: `${path} reads as ${shown(sides.before)} at the base: not a regular file named by a full id` };
  if (!isDeleted(sides.after) && !wellFormed(sides.after)) return { reviewed: false, reason: `${path} reads as ${shown(sides.after)}: not a regular file named by a full id` };
  /** @type {string[]} */
  const misses = [];
  /** @type {string[]} */
  const requiredAreas = [];
  candidate: for (const { change, seam } of recorded) {
    if (!wellFormed(seam.before) || (!isDeleted(seam.after) && !wellFormed(seam.after))) {
      misses.push(`${change.id} records ${path} by no full id of a regular file`);
      continue;
    }
    const before = seam.before.mode === sides.before.mode && seam.before.blob === sides.before.blob;
    const after = isDeleted(seam.after) ? isDeleted(sides.after) : seam.after.mode === sides.after.mode && seam.after.blob === sides.after.blob;
    if (before && after) {
      if (change.together) {
        for (const [other, expected] of Object.entries(change.seams)) {
          if (other === path) continue;
          const actual = diff.get(other);
          if (actual?.before?.mode !== expected.before.mode || actual.before.blob !== expected.before.blob
            || actual.after?.mode !== expected.after.mode || actual.after.blob !== expected.after.blob) {
            misses.push(`${change.id} requires the entire reviewed change; ${other} differs or is missing`);
            requiredAreas.push(...seam.areas);
            continue candidate;
          }
        }
      }
      const unknown = seam.areas.filter((area) => !(area in AREAS));
      if (unknown.length > 0) return { reviewed: false, reason: `${change.id} names areas the planner does not have: ${unknown.join(', ')}` };
      return { reviewed: true, areas: seam.areas, note: `${path}: exactly ${change.note}; its areas (${seam.areas.join(', ')})` };
    }
    const parts = [
      ...(before ? [] : [`the base holds ${shown(sides.before)}, not ${shown(seam.before)}`]),
      ...(after ? [] : [`the file is ${shown(sides.after)}, not ${shown(seam.after)}`]),
    ];
    misses.push(`${path} is not ${change.id}'s reviewed change: ${parts.join('; ')}`);
  }
  return { reviewed: false, reason: misses.join('; '), requiredAreas };
}

/**
 * A `git ls-tree -z` entry's mode and full id, when it names a blob at `path`; null otherwise.
 * @param {string} entry @param {string} path @returns {BlobId | null}
 */
export function parseTreeEntry(entry, path) {
  const match = /^(\d{6}) (\w+) ([0-9a-f]+)\t([^\0]*)\0?$/.exec(entry);
  if (match === null || match[2] !== 'blob' || match[4] !== path) return null;
  return id(/** @type {string} */ (match[1]), /** @type {string} */ (match[3]));
}
