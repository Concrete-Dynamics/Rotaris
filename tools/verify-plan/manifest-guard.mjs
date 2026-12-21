// @ts-check
// The planner's guard over the two workspace manifests and the ESLint resolver. For #232 the only additional
// changes cleared are the five reviewed development pins together, alone, and the exact resolver change (Git blob pairs below).
// Neither clears any other field or an edit to the allowed-edge matrix.
// Root manifests are review by default (`map.mjs`: "workspace scripts or pins"), because either can change
// what every proof builds and runs. The other reviewed changes, also read from both sides of the diff:
//
//   package.json         only the development scripts change — `lint` and its `lint:<group>` parts, `check:fast` and
//                        `spec` — and each such script is `node` over a file under `tools/` or eslint, alone or in an
//                        `&&` chain, with plain arguments. The gate runs the lint groups itself; the others are read by
//                        a developer and by no build or proof. Besides them, a registered proof's own script may be
//                        added or set to exactly `node apps/desktop/scripts/<id>.mjs` (the registry's `scriptPath`):
//                        it starts that proof alone, which the plan then names. Every other field and every other
//                        script stays review, and so does removing a proof's script.
//   pnpm-workspace.yaml  only `allowBuilds` and `patchedDependencies` change, the first only to
//                        `REVIEWED_INSTALL_POLICY` — better-sqlite3's install script no longer runs; the Windows gate's
//                        tests load the module under Node, and git-proof under the built app and through its own store
//                        reader — and the second only to `REVIEWED_PATCHES` — app-builder-lib 26.18.0's generator writes
//                        the AppImage launcher that never disables Chromium's sandbox (RQ-20261215-F05A3Q), which
//                        linux-acceptance-proof measures. Any other key, pin, patch or policy (the trust settings among
//                        them) stays review, and so does removing a reviewed patch.
//
// A cleared change takes the tooling suite (the whole git-proof, `PLAN_GROUPS.tooling`), and a cleared patch
// linux-acceptance-proof beside it (`proofs`); a manifest added, deleted or unreadable on either side is never cleared.
// Pure over the two texts or Git blob ids.
import { parse } from 'yaml';
import { PROOFS, scriptPath } from '../proof-registry/registry.mjs';

/** The root's own files, never a package's. */
export const GUARDED = Object.freeze(['package.json', 'pnpm-workspace.yaml', 'eslint.config.js']);

// Only the resolver project and its explanation change, on the original PR base and on main with the ACP element.
// Both regular-file modes are checked by manifestReader. Compare the whole file, not just a matching line.
const RESOLVER_CHANGES = new Map([
  ['fc294fcee231e49b06fb87f3f7f145c64f009728', 'a316c8717cedb9f4f0f47af91041dbe4865e4943'],
  ['2c379ff35747380105588c6189174278c9ccc127', '71693718a373ac6030e980336f1189bb91bb5d9c'],
]);

/** @type {readonly [string, string, string][]} */
const REVIEWED_DEV_PINS = [
  ['@types/node', '^26.6.10', '^26.6.12'],
  ['eslint', '^10.15.0', '^10.17.0'],
  ['eslint-import-resolver-typescript', '^4.4.5', '^4.4.6'],
  ['eslint-plugin-import-x', '^4.18.1', '^4.20.1'],
  ['typescript-eslint', '^8.74.0', '^8.75.0'],
];

/** The install policy the owner's review cleared: better-sqlite3's install script does not run on install. */
export const REVIEWED_INSTALL_POLICY = Object.freeze({ 'better-sqlite3': false });

/** The dependency patches the owner's review cleared, each to its exact file (RQ-20261215-F05A3Q). */
export const REVIEWED_PATCHES = Object.freeze({ 'app-builder-lib@26.18.0': 'patches/app-builder-lib@26.18.0.patch' });

/** The registered proofs, whose own script a change may add or set to the proof's entry and nothing else. */
const PROOF_IDS = new Set(PROOFS.map((proof) => proof.id));

/** The development scripts a change may touch: the lint stage and its groups, the quick look, the spec reader. */
const DEV_SCRIPT = /^(?:lint(?::[a-z][a-z0-9-]*)?|check:fast|spec)$/;
/** One command of such a script: node (with its own `--flag=value` options) over a tools/ module or eslint, plain arguments. */
const DEV_COMMAND = /^node (?:--[a-z-]+=[\w.-]+ )*(?:tools\/[\w./-]+\.mjs|node_modules\/eslint\/bin\/eslint\.js)(?: [\w.:=/-]+)*$/;

/**
 * @typedef {{ reviewed: true, note: string, proofs?: readonly string[] } | { reviewed: false, reason: string }} ManifestReading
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

/** The top-level fields that differ, `except` those the guard reads itself. @param {Record<string, unknown>} a @param {Record<string, unknown>} b @param {readonly string[]} except */
function otherChanges(a, b, except) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !except.includes(k) && canonical(a[k]) !== canonical(b[k])).sort();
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
  const from = a['devDependencies'];
  const to = b['devDependencies'];
  if (isMap(from) && isMap(to) && changedKeys(from, to).length === REVIEWED_DEV_PINS.length
    && REVIEWED_DEV_PINS.every(([name, oldPin, newPin]) => from[name] === oldPin && to[name] === newPin)
    && otherChanges(a, b, ['devDependencies']).length === 0) {
    return { reviewed: true, note: 'package.json: only the five reviewed development pins (#232) — the gate runs lint and the whole git-proof is the tooling smoke' };
  }
  const others = otherChanges(a, b, ['scripts']);
  if (others.length > 0) return { reviewed: false, reason: `package.json changes beyond its development scripts: ${others.join(', ')}` };
  const sa = a['scripts'] ?? {};
  const sb = b['scripts'] ?? {};
  if (!isMap(sa) || !isMap(sb)) return { reviewed: false, reason: 'package.json\'s scripts are not a map on one side of the diff' };
  const changed = changedKeys(sa, sb);
  // A registered proof's own entry, present after the change and exactly `node <its script>`: it starts that proof alone.
  const proofScripts = changed.filter((name) => PROOF_IDS.has(name) && name in sb && sb[name] === `node ${scriptPath(name)}`);
  const dev = changed.filter((name) => !proofScripts.includes(name));
  const foreign = dev.filter((name) => !DEV_SCRIPT.test(name));
  if (foreign.length > 0) return { reviewed: false, reason: `package.json changes scripts that are not development tooling: ${foreign.join(', ')}` };
  const unplain = dev.filter((name) => name in sb && !devCommand(sb[name]));
  if (unplain.length > 0) return { reviewed: false, reason: `package.json's development scripts run more than node over tools/ or eslint: ${unplain.join(', ')}` };
  const devNote = `development scripts alone (${dev.join(', ')}) — the gate runs the lint groups, and the whole git-proof is the tooling smoke`;
  const proofNote = `a proof's own script (${proofScripts.join(', ')}), which the plan names`;
  return {
    reviewed: true,
    note: changed.length === 0 ? 'package.json: no declared field changed'
      : proofScripts.length === 0 ? `package.json: ${devNote}`
        : `package.json: ${dev.length === 0 ? `${proofNote}, alone` : `${devNote}; ${proofNote}`}`,
    ...(proofScripts.length > 0 ? { proofs: Object.freeze(proofScripts) } : {}),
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
  const others = otherChanges(a, b, ['allowBuilds', 'patchedDependencies']);
  if (others.length > 0) return { reviewed: false, reason: `pnpm-workspace.yaml changes beyond the reviewed install policy and patches: ${others.join(', ')}` };
  const ba = a['allowBuilds'] ?? {};
  const bb = b['allowBuilds'] ?? {};
  if (!isMap(ba) || !isMap(bb)) return { reviewed: false, reason: 'pnpm-workspace.yaml\'s allowBuilds is not a map on one side of the diff' };
  const policy = /** @type {Record<string, unknown>} */ (REVIEWED_INSTALL_POLICY);
  const unreviewed = changedKeys(ba, bb).filter((name) => !(name in policy) || canonical(bb[name]) !== canonical(policy[name]));
  if (unreviewed.length > 0) return { reviewed: false, reason: `pnpm-workspace.yaml changes an install policy nobody reviewed: ${unreviewed.join(', ')}` };
  const pa = a['patchedDependencies'] ?? {};
  const pb = b['patchedDependencies'] ?? {};
  if (!isMap(pa) || !isMap(pb)) return { reviewed: false, reason: 'pnpm-workspace.yaml\'s patchedDependencies is not a map on one side of the diff' };
  const reviewedPatches = /** @type {Record<string, unknown>} */ (REVIEWED_PATCHES);
  const patched = changedKeys(pa, pb);
  const unreviewedPatches = patched.filter((name) => !(name in reviewedPatches) || canonical(pb[name]) !== canonical(reviewedPatches[name]));
  if (unreviewedPatches.length > 0) return { reviewed: false, reason: `pnpm-workspace.yaml changes a dependency patch nobody reviewed: ${unreviewedPatches.join(', ')}` };
  /** @type {string[]} */
  const notes = [];
  if (changedKeys(ba, bb).length > 0) notes.push('the reviewed install policy (better-sqlite3\'s install script does not run) — the Windows gate\'s tests load it under Node, the whole git-proof under the built app');
  if (patched.length > 0) notes.push(`the reviewed generator patch (${patched.join(', ')}: the AppImage launcher that never disables Chromium's sandbox) — linux-acceptance-proof measures the package a dispatch of CI builds`);
  return {
    reviewed: true,
    note: `pnpm-workspace.yaml: ${notes.length === 0 ? 'no declared field changed' : `${notes.join('; ')}, alone`}`,
    ...(patched.length > 0 ? { proofs: Object.freeze(['linux-acceptance-proof']) } : {}),
  };
}

/**
 * Whether a guarded manifest's change is one already reviewed: both sides read, nothing beyond the reviewed shape.
 * @param {string} path the repository path, as the planner normalised it
 * @param {string | null} before the base text (ESLint: Git blob id), or null where the base has no such file
 * @param {string | null} after the planned text (ESLint: Git blob id), or null where the change deletes it
 * @returns {ManifestReading}
 */
export function reviewManifest(path, before, after) {
  if (!GUARDED.includes(path)) return { reviewed: false, reason: `${path} is no manifest this guard reads` };
  if (before === null || after === null) return { reviewed: false, reason: `${path} is ${before === null ? 'added' : 'deleted'} by the diff` };
  if (path === 'eslint.config.js') {
    return RESOLVER_CHANGES.get(before) === after
      ? { reviewed: true, note: 'eslint.config.js: resolve through tsconfig.base.json alone (#206); the allowed-edge matrix is unchanged' }
      : { reviewed: false, reason: 'not the exact reviewed ESLint resolver change' };
  }
  return path === 'package.json' ? packageJson(before, after) : workspaceYaml(before, after);
}
