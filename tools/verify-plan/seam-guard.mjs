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
// A reviewed DELETION is recorded the way Git itself writes a deleted side (`git diff --raw`): mode 000000 and the null
// object id. It matches only a file that is absent — never one that is present with any content, and never one that could
// not be read (`seamReader` tells the two apart).
//
// What a recorded change cleared can be read again with `git diff <before> <after>` on its blob ids. It clears nothing
// once it is on main, and nothing after its seams move: a seam changed again is recorded again, and reviewed again.
// Pure over the identities it is given. The mechanism is pull request #208's (`seam-guard.mjs` on its branch), taken
// word for word so the two meet as one file; this copy adds the reviewed deletion and records only its own change.
import { AREAS } from './map.mjs';

/**
 * A side of a seam: its mode and its full blob id, as `git ls-tree` gives the base and `git hash-object` the file.
 * @typedef {{ readonly mode: string, readonly blob: string }} BlobId
 * @typedef {{ readonly areas: readonly string[], readonly before: BlobId, readonly after: BlobId }} ReviewedSeam
 * @typedef {{ readonly id: string, readonly note: string, readonly seams: Readonly<Record<string, ReviewedSeam>> }} ReviewedChange
 * @typedef {{ before: BlobId | null, after: BlobId | null }} SeamSides  null where that side was unreadable or no regular
 *   file; an absent file is the deleted side (`DELETED`), not null
 * @typedef {{ reviewed: true, areas: readonly string[], note: string } | { reviewed: false, reason: string }} SeamReading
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

/** The changes a review cleared: per seam, the areas it named and the two sides it cleared. */
export const REVIEWED_CHANGES = /** @type {readonly ReviewedChange[]} */ (Object.freeze([
  {
    id: 'PD-WORKSPACE-010-r3',
    note: 'the first-launch theme moved into the setup and its dialog removed (PD-WORKSPACE-010 revision 3, RQ-20261216-82W3NY), cleared at base aae10ccc4',
    seams: Object.freeze({
      // The root no longer mounts the theme dialog or reads `appearance/themeChosen` at boot, and hands the setup the
      // registry, the running theme and the Settings page's own setter. The mount it drops stood over every fresh main
      // window, so every suite that drives one; the setup itself is onboarding-proof's (Configuration and startup).
      'apps/desktop/src/renderer/main.tsx': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '106791763df612cd9f5358ba3c46478f2fa101b4'), after: id('100644', '198f7dec0cbaff9f678f1c423ea1ea2e316bbef2') },
      // The barrel's one removed line, the dialog's export; nothing else imported it but the root above.
      'packages/ui/src/index.ts': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', 'fe046a3b92ed62160d696ee3289c24e4acd80e00'), after: id('100644', 'e24bc4421693beebe666e6514339d4d480b79db7') },
      // The dialog itself, deleted.
      'packages/ui/src/ThemeChoiceDialog.tsx': { areas: MAIN_WINDOW_AREAS,
        before: id('100644', '9660dee2b288c4cc39d00e4a7d77b90a49fba482'), after: DELETED },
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
 * @returns {SeamReading}
 */
export function reviewSeam(path, sides, changes = REVIEWED_CHANGES) {
  const recorded = changes.flatMap((change) => (change.seams[path] === undefined ? [] : [{ change, seam: /** @type {ReviewedSeam} */ (change.seams[path]) }]));
  if (recorded.length === 0) return { reviewed: false, reason: `${path} is not a seam any reviewed change names` };
  if (sides === null) return { reviewed: false, reason: `${path} could not be read on either side` };
  if (sides.before === null) return { reviewed: false, reason: `the base holds no ${path}, or it could not be read` };
  if (sides.after === null) return { reviewed: false, reason: `${path} could not be read, or is no regular file` };
  if (!wellFormed(sides.before)) return { reviewed: false, reason: `${path} reads as ${shown(sides.before)} at the base: not a regular file named by a full id` };
  if (!isDeleted(sides.after) && !wellFormed(sides.after)) return { reviewed: false, reason: `${path} reads as ${shown(sides.after)}: not a regular file named by a full id` };
  /** @type {string[]} */
  const misses = [];
  for (const { change, seam } of recorded) {
    if (!wellFormed(seam.before) || (!isDeleted(seam.after) && !wellFormed(seam.after))) {
      misses.push(`${change.id} records ${path} by no full id of a regular file`);
      continue;
    }
    const before = seam.before.mode === sides.before.mode && seam.before.blob === sides.before.blob;
    const after = isDeleted(seam.after) ? isDeleted(sides.after) : seam.after.mode === sides.after.mode && seam.after.blob === sides.after.blob;
    if (before && after) {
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
  return { reviewed: false, reason: misses.join('; ') };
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
