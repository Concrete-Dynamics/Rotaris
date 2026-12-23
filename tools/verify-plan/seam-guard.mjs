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

// PD-CONFIG-020: the shared start also drives requirement-board and library improvement runs.
const PROFILE_AREAS = Object.freeze(['acp', 'composer', 'configStartup', 'run', 'tools', 'transcript', 'themeLayout', 'record', 'driver', 'requirements', 'library']);
/** Where a profile's values are drawn as well: the Overview's delegation cards and the persona window (Mission's suite). */
const PROFILE_SURFACE_AREAS = Object.freeze([...PROFILE_AREAS, 'overview', 'mission']);

/** The changes a review cleared: per seam, the areas it named and the two sides it cleared. */
export const REVIEWED_CHANGES = /** @type {readonly ReviewedChange[]} */ (Object.freeze([
  {
    id: 'PD-CONFIG-020-A',
    note: 'named profiles: launch, context and resume including board and improvement starts',
    seams: Object.freeze({
      'apps/desktop/src/run-host/dispatch.ts': { areas: PROFILE_AREAS,
        before: id('100644', '3067bbe8182aca93aa6caf9fb0ab0d7e3d7b1c71'), after: id('100644', '468631b51038a63aabcd7057a4d42a557e2d82b8') },
      // One set naming the built-in coordinator, read by the engine's persona table and by a profile's relaxation check:
      // the root's grant (run, tools) and the roster Settings draws from it. No type or schema of the barrel moved.
      'packages/contracts/src/roles.ts': { areas: ['run', 'tools', 'configStartup'],
        before: id('100644', '954c2399e38bd1f5d2aae343dcd67b8c4e90be61'), after: id('100644', '5d21f6fbec6a122c392c06a0f5c6b2a82cb6772f') },
      // v41 adds a nullable column and a cascading table: written as a session is created (run, sessions-proof's cascade
      // shape among it), and climbed whenever a workspace opens, is restored or is moved (configStartup's workspace-proof).
      'packages/store/src/schema.ts': { areas: ['run', 'configStartup'],
        before: id('100644', 'effa2288c072e86dec1cd7ff16d6932317d79b0b'), after: id('100644', '2d5f8dbd81d58cd5f375e4fe0d58012fca38ccd7') },
      // One more origin glyph, drawn by the composer's money preview and by Settings; no shared control changed.
      'packages/ui/src/design-system/origin.tsx': { areas: ['composer', 'configStartup', 'themeLayout'],
        before: id('100644', '90e578c9f8d8e9f2b4a30927bb45562acc7e452b'), after: id('100644', 'f1074dcd82797b0c97b7a060e23aaffab31f9bbc') },
    }),
  },
  {
    id: 'PD-CONFIG-020-B',
    note: 'named profiles: the composer, what the next run starts with, and the session record',
    seams: Object.freeze({
      // One read added, `config.preview`, relayed to the run host; the reads and writes beside it are as they were. Its readers are
      // the composer, the Overview, the persona window and the status strip.
      'apps/desktop/src/main/commands/config.ts': { areas: ['composer', 'configStartup', 'overview', 'mission'],
        before: id('100644', '97fa2894f5734dddbda1b9f12b3db385f09ad20b'), after: id('100644', '7cb0e2ca2fdf5ce52787d5f086e00dbcf7ef7828') },
      // The relay's own case.
      'apps/desktop/src/main/commands/config.test.ts': { areas: ['configStartup'],
        before: id('100644', '005e2bedf0bd7006d8a166db0e820a4ee77f03d7'), after: id('100644', 'b5ff6216ea475f3527ac79bd320dee0145a4c53d') },
      // Two fields on every desktop start, and the choice a resting session's next run takes.
      'apps/desktop/src/main/commands/session.ts': { areas: PROFILE_AREAS,
        before: id('100644', 'b9187aa6bfcf6a2de66f171120adb7842d8f9004'), after: id('100644', '950d69f9c4e4b09d1e7af110b70285828ac862d8') },
      // The start's and the choice's hop through main.
      'apps/desktop/src/main/commands/session.test.ts': { areas: ['run', 'composer'],
        before: id('100644', '8c3cdbdb342efea3d12a705dbe10297791c79413'), after: id('100644', '147c26ae500957399d332035313d5156d74f1129') },
      // The Workspace, the Overview and the status strip draw the next run's configuration: on Standard the same snapshot object as
      // before, so every surface of the main window is owed to show that nothing moved there.
      'apps/desktop/src/renderer/main.tsx': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', 'd79dc079df7024cc26e808c8293e4580c82c56e6'), after: id('100644', '1b3116b613da7a6f8d931138b74acb1396080d77') },
      // One more session gesture exported; the replica, the stacks and the terminal registry are untouched.
      'apps/desktop/src/renderer/shell.ts': { areas: ['composer', 'run'],
        before: id('100644', 'dece3fa5a674d71101a9e3474209183227327ab4'), after: id('100644', '86c9d5e7ee64f7f14e80cefb17821ce65aed9b2a') },
      // The persona window alone changed: its entry role and declared tools. The other roles draw nothing from this.
      'apps/desktop/src/renderer/windows.tsx': { areas: ['transcript', 'mission', 'composer'],
        before: id('100644', '2200a20bb5dc548c2b8437d9503451b3fa42ee75'), after: id('100644', '2e61f19dac46f81c4ad6bc3a7967da760097db1d') },
      // The pin on which configuration the entry role is drawn from, moved with the two roots above.
      'apps/desktop/src/renderer/agent-links-wiring.test.ts': { areas: ['transcript', 'mission', 'library'],
        before: id('100644', '839761322ca37c2c3da3618939f7d8d9c966c991'), after: id('100644', '9eae766028653e821095f67f65c4756ddf028d52') },
      // Two requests added. `session.start` hands the choices to the launch every start shares, the board's and the library's included.
      'apps/desktop/src/run-host/dispatch.ts': { areas: PROFILE_AREAS,
        before: id('100644', '468631b51038a63aabcd7057a4d42a557e2d82b8'), after: id('100644', 'ed104907bc7808ca9cc4ec5a42506c77d8e9da9c') },
      // The two requests' cases.
      'apps/desktop/src/run-host/dispatch.test.ts': { areas: ['run', 'tools'],
        before: id('100644', '1325086346256d7a909641ae228788ce75ac8e57'), after: id('100644', 'aab90dbd7b4a15c4ffd0afd78d6ad3821b9f9ab3') },
      // Two optional fields on the session record: the profile's name and its sources.
      'packages/contracts/src/channels.ts': { areas: PROFILE_AREAS,
        before: id('100644', '8036e011f9f4d461a81c22b112f21ae408a24b80'), after: id('100644', '0096bfdcc3285bb012a1f919b95fc0132c47dc60') },
      // Two optional fields on the start, and the two kinds above.
      'packages/contracts/src/commands.ts': { areas: PROFILE_AREAS,
        before: id('100644', 'f205eb59cc503b4d4a3171d28b0af335422c4eec'), after: id('100644', '637a2f811c61ba28937e78b7dd12d866f7fe75bd') },
      // The start fields' and the new kind's rows; what the inbound surface serves is unchanged.
      'packages/contracts/src/inbound-ledger.ts': { areas: ['acp', 'tools', 'run'],
        before: id('100644', '4fecc77feee57f0d6add97d367546c0ee386f791'), after: id('100644', '9327363ed574a39b79ddd08f2daf5d99ad1d4a4b') },
      // One name more on the list of fields `rotaris_start_run` refuses, as its strict schema already did.
      'packages/contracts/src/inbound.ts': { areas: ['tools', 'run'],
        before: id('100644', 'd49d1ac8adca623097303468be246bee87bed548'), after: id('100644', '552cff29e60bafd27006a4c7885a861eb628908d') },
      // One module exported, `run-overrides.ts`.
      'packages/contracts/src/index.ts': { areas: ['composer', 'run'],
        before: id('100644', '6cb252ba8189788c1d1c65d42607826b93482eea'), after: id('100644', '1fec057ef018d7132ec03499cf273668279aa06c') },
      // The same fields and requests between main and the run host.
      'packages/contracts/src/process-protocol.ts': { areas: PROFILE_AREAS,
        before: id('100644', 'af214fbb9d026c8418464565e930023a89200eae'), after: id('100644', '61b2cea472274c6c60f2597b9662a558d94caea7') },
      // The profile and the choices held for a session not yet started; both start undefined and empty.
      'packages/ui/src/shell-state.ts': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', '3bb3b3788053acced29b9853b3f96ed5180a2148'), after: id('100644', '908c8d35c5188f3d8c02303d7350d293773bc648') },
    }),
  },
  {
    id: 'PD-CONFIG-020-C',
    note: 'named profiles: the settings editor and its catalog writes',
    seams: Object.freeze({
      // Settings holds a profile's draft beside its own pending edits: its dirty flag, Save, Discard and the close guard read both.
      // The composer's profile chip hides again while the catalog is empty.
      'apps/desktop/src/renderer/main.tsx': { areas: ['configStartup', 'composer', 'driver'],
        before: id('100644', '1b3116b613da7a6f8d931138b74acb1396080d77'), after: id('100644', '4ccfdbfb428da91a95344402ed474e347d984210') },
    }),
  },
  {
    id: 'PD-CONFIG-020-D',
    note: 'named profiles: ACP and inbound MCP selection, names and status',
    seams: Object.freeze({
      // Two dependencies handed in: the ACP coordinator's choices, now read under the session's profile, and the inbound
      // coordinator's naming of one. `runCommand`'s table and every desktop start are as they were.
      'apps/desktop/src/main/index.ts': { areas: ['acp', 'tools', 'run', 'driver'],
        before: id('100644', '2df077d3e0d26e81585ceb6d226eb8724abe5f1f'), after: id('100644', '322596900df7fed4ccf409eaf0188072c7afae7e') },
      // `profileName` moves from open to served.
      'packages/contracts/src/inbound-ledger.ts': { areas: ['acp', 'tools', 'run'],
        before: id('100644', '9327363ed574a39b79ddd08f2daf5d99ad1d4a4b'), after: id('100644', '7cef981ba9c6234d6aebdcccd837f56d096d243b') },
      // One optional field on the listener's start and one on its answer.
      'packages/contracts/src/inbound-protocol.ts': { areas: ['tools', 'run', 'driver'],
        before: id('100644', 'b198f35751a9fcea9e5185cbe646c3126eddf5d8'), after: id('100644', '73f704697510d15b56c2d4b6d003a40709dc01c1') },
      // One optional field on `rotaris_start_run`'s input and one on a run's status.
      'packages/contracts/src/inbound.ts': { areas: ['tools', 'run'],
        before: id('100644', '552cff29e60bafd27006a4c7885a861eb628908d'), after: id('100644', '3484c07684cb1f294d292fbf64812699a23f7df3') },
    }),
  },
  {
    id: 'PD-CONFIG-020-integrated',
    note: 'named profiles: the seams more than one slice changed, read across the whole stack',
    seams: Object.freeze({
      // B and E.
      'apps/desktop/src/main/commands/config.ts': { areas: ['composer', 'configStartup', 'overview', 'mission'],
        before: id('100644', '97fa2894f5734dddbda1b9f12b3db385f09ad20b'), after: id('100644', 'd6141127dc13b1727311806e71421545ac5a5a16') },
      // B and E.
      'apps/desktop/src/main/commands/config.test.ts': { areas: ['configStartup'],
        before: id('100644', '005e2bedf0bd7006d8a166db0e820a4ee77f03d7'), after: id('100644', '17e78267f3a267a4cb7ac4e39f1e317aa0d48c70') },
      // D and E.
      'apps/desktop/src/main/index.ts': { areas: ['acp', 'tools', 'run', 'driver', 'configStartup'],
        before: id('100644', '2df077d3e0d26e81585ceb6d226eb8724abe5f1f'), after: id('100644', '9cb69ac45e5159f2e897d696728e323ffa645ec9') },
      // A, B and E.
      'apps/desktop/src/run-host/dispatch.ts': { areas: PROFILE_AREAS,
        before: id('100644', '3067bbe8182aca93aa6caf9fb0ab0d7e3d7b1c71'), after: id('100644', 'ec6dfeb38b62420dd811e5a92e131aed00034aca') },
      // B and E.
      'apps/desktop/src/run-host/dispatch.test.ts': { areas: ['run', 'tools'],
        before: id('100644', '1325086346256d7a909641ae228788ce75ac8e57'), after: id('100644', 'cf871e08fd5b5800380ecb6199d0ac3845a6576d') },
      // B, C and E.
      'apps/desktop/src/renderer/main.tsx': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', 'd79dc079df7024cc26e808c8293e4580c82c56e6'), after: id('100644', 'b0134feeb33e1262d4bdfe41c1724f555a854143') },
      // B and D.
      'packages/contracts/src/inbound-ledger.ts': { areas: ['acp', 'tools', 'run'],
        before: id('100644', '4fecc77feee57f0d6add97d367546c0ee386f791'), after: id('100644', '7cef981ba9c6234d6aebdcccd837f56d096d243b') },
      // B and D.
      'packages/contracts/src/inbound.ts': { areas: ['acp', 'tools', 'run'],
        before: id('100644', 'd49d1ac8adca623097303468be246bee87bed548'), after: id('100644', '3484c07684cb1f294d292fbf64812699a23f7df3') },
      // B and E.
      'packages/contracts/src/process-protocol.ts': { areas: PROFILE_AREAS,
        before: id('100644', 'af214fbb9d026c8418464565e930023a89200eae'), after: id('100644', 'e822cf524774de10e4ad2dfcdda1260b21f6dfb3') },
      // B and E.
      'packages/ui/src/shell-state.ts': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', '3bb3b3788053acced29b9853b3f96ed5180a2148'), after: id('100644', '47bf7bdb3f620070635f8e417f8aedbda073af8f') },
    }),
  },
  {
    id: 'PD-CONFIG-020-E',
    note: 'named profiles: one resolution for what is shown and started, and the profile an agent hands on',
    seams: Object.freeze({
      // The two starts an agent asks for state the asking session's profile; `runCommand`'s table is as it was.
      'apps/desktop/src/main/index.ts': { areas: ['run', 'tools', 'configStartup'],
        before: id('100644', '322596900df7fed4ccf409eaf0188072c7afae7e'), after: id('100644', '9cb69ac45e5159f2e897d696728e323ffa645ec9') },
      // The composer sends the start its chips were drawn from, and drops choices whose profile is no longer next. The Overview and the
      // status strip read the same hook. Where the profile cannot be used, the composer and the strip are handed the reason.
      'apps/desktop/src/renderer/main.tsx': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', '4ccfdbfb428da91a95344402ed474e347d984210'), after: id('100644', 'b0134feeb33e1262d4bdfe41c1724f555a854143') },
      // A refused `config.preview` answers with the run host's reason alone, without a sentence of its own ahead of it.
      'apps/desktop/src/main/commands/config.ts': { areas: ['composer', 'configStartup', 'overview', 'mission'],
        before: id('100644', '7cb0e2ca2fdf5ce52787d5f086e00dbcf7ef7828'), after: id('100644', 'd6141127dc13b1727311806e71421545ac5a5a16') },
      // That answer's case.
      'apps/desktop/src/main/commands/config.test.ts': { areas: ['configStartup'],
        before: id('100644', 'b5ff6216ea475f3527ac79bd320dee0145a4c53d'), after: id('100644', '17e78267f3a267a4cb7ac4e39f1e317aa0d48c70') },
      // `session.overrideNextRun` refuses a session on Standard, and another persona while an iteration is open; nothing else moved.
      'apps/desktop/src/run-host/dispatch.ts': { areas: PROFILE_AREAS,
        before: id('100644', 'ed104907bc7808ca9cc4ec5a42506c77d8e9da9c'), after: id('100644', 'ec6dfeb38b62420dd811e5a92e131aed00034aca') },
      // That refusal's case.
      'apps/desktop/src/run-host/dispatch.test.ts': { areas: ['run', 'tools'],
        before: id('100644', 'aab90dbd7b4a15c4ffd0afd78d6ad3821b9f9ab3'), after: id('100644', 'cf871e08fd5b5800380ecb6199d0ac3845a6576d') },
      // One field on each of the two asks for another session; every other shape is as it was.
      'packages/contracts/src/process-protocol.ts': { areas: PROFILE_AREAS,
        before: id('100644', '61b2cea472274c6c60f2597b9662a558d94caea7'), after: id('100644', 'e822cf524774de10e4ad2dfcdda1260b21f6dfb3') },
      // The choices held for a session not yet started carry the profile they were made under; none held is null.
      'packages/ui/src/shell-state.ts': { areas: PROFILE_SURFACE_AREAS,
        before: id('100644', '908c8d35c5188f3d8c02303d7350d293773bc648'), after: id('100644', '47bf7bdb3f620070635f8e417f8aedbda073af8f') },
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
