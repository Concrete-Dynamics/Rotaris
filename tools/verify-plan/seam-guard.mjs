// @ts-check
// The planner's guard over the shared seams a reviewed change touched. A shared seam — main's composition root, the run
// host's dispatch, the contracts, the build, the edge matrix — is review by default (`map.mjs`), because a change there
// can reach any suite. A change reviewed as a whole is recorded here as `manifest-guard.mjs` records its reviewed patch:
// its exact lines, in a patch under `reviewed-seams/` (git's zero-context diff of the seams it touched, `SEAM_DIFF_ARGS`),
// and, per seam, the areas its review named. A seam's diff whose removed and added lines are EXACTLY that change's for
// the path — nothing more, nothing less, no line of it altered — takes those areas, complete suites, in place of the
// review; anything else stays review, with the reason. Both sides are read through git's diff, never the path's name.
//
// A recorded change clears nothing once it is on main: no later diff of those seams can be exactly it. Its entry may then
// be removed; until then it is the record of what the review cleared. Pure over the texts it is given.
import { AREAS } from './map.mjs';

/** The diff a seam is read through, here and when a reviewed patch is written: zero context, git's own algorithm. */
export const SEAM_DIFF_ARGS = Object.freeze(['diff', '--no-color', '--no-ext-diff', '--diff-algorithm=myers', '--no-indent-heuristic', '-U0']);

/**
 * @typedef {{ readonly id: string, readonly patch: string, readonly note: string, readonly areas: Readonly<Record<string, readonly string[]>> }} ReviewedChange
 * @typedef {{ removed: string[], added: string[], created: boolean, deleted: boolean, binary: boolean }} SeamLines
 * @typedef {Readonly<Record<string, Readonly<Record<string, SeamLines>>>>} ReviewedLines  change id → path → its lines
 * @typedef {{ reviewed: true, areas: readonly string[], note: string } | { reviewed: false, reason: string }} SeamReading
 */

/** The changes a review cleared, each with the areas it named per seam. */
export const REVIEWED_CHANGES = /** @type {readonly ReviewedChange[]} */ (Object.freeze([
  {
    id: 'PD-MCP-006',
    patch: 'tools/verify-plan/reviewed-seams/pd-mcp-006.patch',
    note: 'the ACP surface\'s reviewed wiring (PD-MCP-006, ADR-0069; issue 193)',
    areas: Object.freeze({
      // The surface's wiring, its commands in the runCommand table, the start it hands the coordinator, the run host's
      // events it observes, the approvals it forwards, and the quit it joins.
      'apps/desktop/src/main/index.ts': ['acp', 'configStartup', 'driver', 'run', 'tools'],
      // The endpoint's own entry in the build of every process.
      'apps/desktop/electron.vite.config.ts': ['acp', 'configStartup'],
      // The ACP SDK as a development dependency: acp-proof and the bridge's tests import it, nothing packaged does.
      'apps/desktop/package.json': ['acp'],
      // One reasoned exemption: the bridge acp-proof spawns.
      'apps/desktop/scripts/lib/launch-sites.test.ts': ['acp'],
      // The Settings card beside the inbound surface's.
      'apps/desktop/src/renderer/main.tsx': ['acp', 'configStartup'],
      // A client's mode and model forwarded to the run a start or a follow-up launches (the composer's mode reset).
      'apps/desktop/src/run-host/dispatch.ts': ['acp', 'composer', 'run', 'tools'],
      // The run host's hop of those two fields, pinned beside dispatch.
      'apps/desktop/src/run-host/dispatch.test.ts': ['acp', 'composer', 'run', 'tools'],
      'packages/contracts/src/process-protocol.ts': ['acp', 'composer', 'run', 'tools'],
      // The new root's edges: kernel, contracts, platform.
      'eslint.config.js': ['acp'],
      // `acp.status` and `acp.setEnabled`, which Settings and the driver reach.
      'packages/contracts/src/commands.ts': ['acp', 'configStartup', 'driver'],
      // The ACP commands withheld from the inbound MCP surface (R-135).
      'packages/contracts/src/inbound-ledger.ts': ['acp', 'tools'],
      // The barrel's two new modules, and the platform type the bounded framer decodes with.
      'packages/contracts/src/index.ts': ['acp'],
      'packages/contracts/src/web-platform.d.ts': ['acp'],
    }),
  },
]));

/** The seams a recorded change names: the only paths this guard reads. */
export const SEAM_PATHS = Object.freeze(new Set(REVIEWED_CHANGES.flatMap((change) => Object.keys(change.areas))));

/**
 * One path's lines out of a zero-context diff, as git writes it: what it removes and adds, and whether the file is created,
 * deleted or binary. A path the diff does not name answers null.
 * @param {string} diff @param {string} path @returns {SeamLines | null}
 */
export function linesOf(diff, path) {
  return parsePatch(diff)[path] ?? null;
}

/**
 * Every path's lines out of a zero-context diff.
 * @param {string} diff @returns {Record<string, SeamLines>}
 */
export function parsePatch(diff) {
  /** @type {Record<string, SeamLines>} */
  const out = {};
  /** @type {SeamLines | null} */
  let current = null;
  for (const raw of diff.split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const header = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
    if (header !== null) {
      current = { removed: [], added: [], created: false, deleted: false, binary: false };
      out[/** @type {string} */ (header[2])] = current;
      continue;
    }
    if (current === null) continue;
    if (line.startsWith('new file mode')) current.created = true;
    else if (line.startsWith('deleted file mode')) current.deleted = true;
    else if (line.startsWith('Binary files ') || line === 'GIT binary patch') current.binary = true;
    else if (line.startsWith('--- ') || line.startsWith('+++ ')) continue;
    else if (line.startsWith('-')) current.removed.push(line.slice(1));
    else if (line.startsWith('+')) current.added.push(line.slice(1));
  }
  return out;
}

/** The same lines, as many times each, in any order. @param {readonly string[]} a @param {readonly string[]} b */
function sameLines(a, b) {
  if (a.length !== b.length) return false;
  const x = [...a].sort();
  const y = [...b].sort();
  return x.every((line, i) => line === y[i]);
}

/**
 * Whether a seam's diff is exactly a reviewed change's for that path.
 * @param {string} path
 * @param {string | null} diff git's zero-context diff of this path against the base (`SEAM_DIFF_ARGS`); null when unread
 * @param {ReviewedLines} reviewed the recorded changes' lines (`readReviewedLines`)
 * @param {readonly ReviewedChange[]} [changes]
 * @returns {SeamReading}
 */
export function reviewSeam(path, diff, reviewed, changes = REVIEWED_CHANGES) {
  if (!SEAM_PATHS.has(path)) return { reviewed: false, reason: `${path} is not a seam any reviewed change names` };
  if (diff === null) return { reviewed: false, reason: `${path}'s diff could not be read` };
  const actual = linesOf(diff, path);
  if (actual === null) return { reviewed: false, reason: `${path}'s diff names no change of it` };
  if (actual.created || actual.deleted || actual.binary) return { reviewed: false, reason: `${path} is ${actual.binary ? 'binary' : actual.created ? 'created' : 'deleted'} by the diff` };
  /** @type {string[]} */
  const misses = [];
  for (const change of changes) {
    const areas = change.areas[path];
    const lines = reviewed[change.id]?.[path];
    if (areas === undefined) continue;
    if (lines === undefined) { misses.push(`${change.id}'s patch holds no change of ${path}`); continue; }
    if (sameLines(actual.removed, lines.removed) && sameLines(actual.added, lines.added)) {
      const unknown = areas.filter((id) => !(id in AREAS));
      if (unknown.length > 0) return { reviewed: false, reason: `${change.id} names areas the planner does not have: ${unknown.join(', ')}` };
      return { reviewed: true, areas, note: `${path}: exactly ${change.note}, cleared to its areas (${areas.join(', ')})` };
    }
    misses.push(`${path} differs from ${change.id}'s reviewed change (${actual.removed.length} removed and ${actual.added.length} added lines against ${lines.removed.length} and ${lines.added.length})`);
  }
  return { reviewed: false, reason: misses.join('; ') || `no reviewed change names ${path}` };
}

/**
 * The recorded changes' lines, read from their patches.
 * @param {(path: string) => string | null} read a repository file's text, null when it cannot be read
 * @param {readonly ReviewedChange[]} [changes]
 * @returns {ReviewedLines}
 */
export function readReviewedLines(read, changes = REVIEWED_CHANGES) {
  /** @type {Record<string, Record<string, SeamLines>>} */
  const out = {};
  for (const change of changes) {
    const text = read(change.patch);
    out[change.id] = text === null ? {} : parsePatch(text);
  }
  return out;
}
