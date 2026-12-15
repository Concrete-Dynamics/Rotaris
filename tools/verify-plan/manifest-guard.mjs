// @ts-check
// The planner's guard over the two workspace manifests. A change to the root `package.json` or to
// `pnpm-workspace.yaml` is review by default (`map.mjs`: "workspace scripts or pins"), because either can change
// what every proof builds and runs. Two shapes of change have been reviewed once and are cleared here, read from both
// sides of the diff and never from the path's name alone:
//
//   package.json         only the development scripts change — `lint` and its `lint:<group>` parts, `check:fast` and
//                        `spec` — and each such script is `node` over a file under `tools/` or eslint, alone or in an
//                        `&&` chain, with plain arguments. The gate runs the lint groups itself; the others are read by
//                        a developer and by no build or proof. Every other field and every other script stays review.
//   pnpm-workspace.yaml  only `allowBuilds` changes, and only to `REVIEWED_INSTALL_POLICY`: better-sqlite3's install
//                        script no longer runs. The Windows gate's tests load the module under Node, and git-proof
//                        under the built app and through its own store reader. Any other key, pin or policy stays review.
//
// A cleared change takes the tooling suite (the whole git-proof, `PLAN_GROUPS.tooling`); a manifest added, deleted or
// unreadable on either side is never cleared. Pure over the two texts.
import { parse } from 'yaml';

/** The manifests this guard reads: the root's own, never a package's. */
export const GUARDED = Object.freeze(['package.json', 'pnpm-workspace.yaml']);

/** The install policy the owner's review cleared: better-sqlite3's install script does not run on install. */
export const REVIEWED_INSTALL_POLICY = Object.freeze({ 'better-sqlite3': false });

/** The development scripts a change may touch: the lint stage and its groups, the quick look, the spec reader. */
const DEV_SCRIPT = /^(?:lint(?::[a-z][a-z0-9-]*)?|check:fast|spec)$/;
/** One command of such a script: node (with its own `--flag=value` options) over a tools/ module or eslint, plain arguments. */
const DEV_COMMAND = /^node (?:--[a-z-]+=[\w.-]+ )*(?:tools\/[\w./-]+\.mjs|node_modules\/eslint\/bin\/eslint\.js)(?: [\w.:=/-]+)*$/;

/**
 * @typedef {{ reviewed: true, note: string } | { reviewed: false, reason: string }} ManifestReading
 */

/** A value with its object keys sorted, so a reordering alone is no change. @param {unknown} value @returns {string} */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(/** @type {Record<string, unknown>} */ (value)[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isMap = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The top-level fields that differ, `except` the one the guard reads itself. @param {Record<string, unknown>} a @param {Record<string, unknown>} b @param {string} except */
function otherChanges(a, b, except) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => k !== except && canonical(a[k]) !== canonical(b[k])).sort();
}

/** The keys of a map whose values differ between two sides. @param {Record<string, unknown>} a @param {Record<string, unknown>} b */
const changedKeys = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => canonical(a[k]) !== canonical(b[k])).sort();

/** Whether a script's text is development tooling alone. @param {unknown} text */
function devCommand(text) {
  if (typeof text !== 'string' || text.includes('..')) return false;
  const parts = text.split(' && ');
  return parts.length > 0 && parts.every((part) => DEV_COMMAND.test(part));
}

/** @param {string | null} before @param {string | null} after @returns {ManifestReading} */
function packageJson(before, after) {
  /** @type {unknown[]} */
  const sides = [];
  for (const text of [before, after]) {
    try {
      sides.push(JSON.parse(/** @type {string} */ (text)));
    } catch {
      return { reviewed: false, reason: 'package.json is unreadable on one side of the diff' };
    }
  }
  const [a, b] = sides;
  if (!isMap(a) || !isMap(b)) return { reviewed: false, reason: 'package.json holds no object on one side of the diff' };
  const others = otherChanges(a, b, 'scripts');
  if (others.length > 0) return { reviewed: false, reason: `package.json changes beyond its development scripts: ${others.join(', ')}` };
  const sa = a['scripts'] ?? {};
  const sb = b['scripts'] ?? {};
  if (!isMap(sa) || !isMap(sb)) return { reviewed: false, reason: 'package.json\'s scripts are not a map on one side of the diff' };
  const changed = changedKeys(sa, sb);
  const foreign = changed.filter((name) => !DEV_SCRIPT.test(name));
  if (foreign.length > 0) return { reviewed: false, reason: `package.json changes scripts that are not development tooling: ${foreign.join(', ')}` };
  const unplain = changed.filter((name) => name in sb && !devCommand(sb[name]));
  if (unplain.length > 0) return { reviewed: false, reason: `package.json's development scripts run more than node over tools/ or eslint: ${unplain.join(', ')}` };
  return {
    reviewed: true,
    note: changed.length === 0
      ? 'package.json: no declared field changed'
      : `package.json: development scripts alone (${changed.join(', ')}) — the gate runs the lint groups, and the whole git-proof is the tooling smoke`,
  };
}

/** @param {string | null} before @param {string | null} after @returns {ManifestReading} */
function workspaceYaml(before, after) {
  /** @type {unknown[]} */
  const sides = [];
  for (const text of [before, after]) {
    try {
      sides.push(parse(/** @type {string} */ (text)));
    } catch {
      return { reviewed: false, reason: 'pnpm-workspace.yaml is unreadable on one side of the diff' };
    }
  }
  const [a, b] = sides;
  if (!isMap(a) || !isMap(b)) return { reviewed: false, reason: 'pnpm-workspace.yaml holds no map on one side of the diff' };
  const others = otherChanges(a, b, 'allowBuilds');
  if (others.length > 0) return { reviewed: false, reason: `pnpm-workspace.yaml changes beyond the reviewed install policy: ${others.join(', ')}` };
  const ba = a['allowBuilds'] ?? {};
  const bb = b['allowBuilds'] ?? {};
  if (!isMap(ba) || !isMap(bb)) return { reviewed: false, reason: 'pnpm-workspace.yaml\'s allowBuilds is not a map on one side of the diff' };
  const policy = /** @type {Record<string, unknown>} */ (REVIEWED_INSTALL_POLICY);
  const unreviewed = changedKeys(ba, bb).filter((name) => !(name in policy) || canonical(bb[name]) !== canonical(policy[name]));
  if (unreviewed.length > 0) return { reviewed: false, reason: `pnpm-workspace.yaml changes an install policy nobody reviewed: ${unreviewed.join(', ')}` };
  return {
    reviewed: true,
    note: 'pnpm-workspace.yaml: the reviewed install policy alone (better-sqlite3\'s install script does not run) — the Windows gate\'s tests load it under Node, the whole git-proof under the built app',
  };
}

/**
 * Whether a guarded manifest's change is one already reviewed: both sides read, nothing beyond the reviewed shape.
 * @param {string} path the repository path, as the planner normalised it
 * @param {string | null} before the text at the base, or null where the base has no such file
 * @param {string | null} after the text planned, or null where the change deletes it
 * @returns {ManifestReading}
 */
export function reviewManifest(path, before, after) {
  if (!GUARDED.includes(path)) return { reviewed: false, reason: `${path} is no manifest this guard reads` };
  if (before === null || after === null) return { reviewed: false, reason: `${path} is ${before === null ? 'added' : 'deleted'} by the diff` };
  return path === 'package.json' ? packageJson(before, after) : workspaceYaml(before, after);
}
