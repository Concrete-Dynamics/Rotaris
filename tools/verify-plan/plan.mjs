#!/usr/bin/env node
// @ts-check
// Local verification planner: given a diff, print the gate, the complete
// affected proof suites, and the architecture documents to consult. An unmapped
// path requires explicit review — it is never treated as "no proofs".
//
// Makes AGENTS.md's "run the whole suite a part touches" rule mechanical.
// Proofs measure the built app; live-run and slice-proof are never scheduled.
//
// It also names the requirements the diff's files cite (R-092, hardening H2): the
// identifiers the touched files cite now and did not at the merge-base, the ones
// they no longer cite, and with --drift those among everything they cite whose
// definition changed after their code — `pnpm req-coverage`'s `--since` and
// `--drift`, read by its own functions. A citation is a claim; the test or proof
// beside it is the evidence.
//
// Usage (`pnpm verify:plan [flags]`):
//   (none)              working tree + index + untracked against merge-base with main
//                       (origin/main if main is missing or behind it)
//   --base=<ref>        merge-base of HEAD and this ref (tries origin/<ref> if the ref is missing)
//   --files <path>…     classify these paths; do not read git. Flags after --files stay flags.
//   --json              the plan as JSON
//   --strict            exit 2 when review is required
//   --drift             also name the cited requirements that drifted (slower: it blames the specification)
//
// The root `package.json` and `pnpm-workspace.yaml` are read on both sides of the diff (`manifest-guard.mjs`): a change
// already reviewed in shape takes the tooling suite. Only an exact joint seam review can clear other changes to these
// manifests. A shared seam a recorded reviewed change touched is read by Git object identity on both sides
// (`seam-guard.mjs`): exactly that change takes the areas its review named, and anything else stays review; `--files`
// reads no side, so there they stay review.
//
// Reads git; writes nothing. The pure classifier is exported for the test beside this file.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AREAS, NEVER_AUTOMATIC, RULES } from './map.mjs';
import { GUARDED, reviewManifest } from './manifest-guard.mjs';
import { DELETED, SEAM_PATHS, parseTreeEntry, reviewSeam } from './seam-guard.mjs';
import { branchReport, buildReport, readDrift, readTree } from '../requirement-coverage/coverage.mjs';
export { AREAS, NEVER_AUTOMATIC, RULES };

const USAGE = `pnpm verify:plan [flags]
  (none)              working tree + index + untracked against merge-base with main
                      (origin/main if main is missing or behind it)
  --base=<ref>        merge-base of HEAD and this ref (tries origin/<ref> if the ref is missing)
  --files <path>…     classify these paths; do not read git. Flags after --files stay flags.
  --json              the plan as JSON
  --strict            exit 2 when review is required
  --drift             also name the cited requirements that drifted (slower: it blames the specification)
`;

const PROOF_FILE = /^apps\/desktop\/scripts\/([a-z0-9-]+)-proof(?:\.mjs|\/)/;
const GLOSSARY = /(?:^|\/)CONTEXT(?:-MAP)?\.md$/;

/** @param {string} p */
export function normalizePath(p) {
  return p.replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * @param {string} path
 * @param {string} pattern
 */
export function pathMatches(path, pattern) {
  const p = normalizePath(path);
  const pat = normalizePath(pattern);
  if (pat.endsWith('/')) return p === pat.slice(0, -1) || p.startsWith(pat);
  // A trailing hyphen is a stem family (`session-` → session-writer.ts), not a file.
  if (pat.endsWith('-')) return p.startsWith(pat);
  return p === pat || p.startsWith(`${pat}/`) || p.startsWith(`${pat}.`);
}

/** @param {string} path */
export function skipped(path) {
  const p = normalizePath(path);
  return p.includes('/node_modules/') || p.startsWith('node_modules/')
    || p.startsWith('packages/kernel/src/generated/');
}

/**
 * Longest matching rule(s). Equal length is a union.
 * @param {string} path
 * @param {readonly import('./map.mjs').Rule[]} [rules]
 */
export function matchingRules(path, rules = RULES) {
  const p = normalizePath(path);
  let bestLen = -1;
  /** @type {import('./map.mjs').Rule[]} */
  const hits = [];
  for (const rule of rules) {
    let len = -1;
    for (const pat of rule.paths) {
      if (pathMatches(p, pat) && pat.length > len) len = pat.length;
    }
    if (len < 0) continue;
    if (len > bestLen) {
      bestLen = len;
      hits.length = 0;
      hits.push(rule);
    } else if (len === bestLen) {
      hits.push(rule);
    }
  }
  return hits;
}

/**
 * @param {string} path
 * @returns {string | null}
 */
export function proofScriptOf(path) {
  const m = PROOF_FILE.exec(normalizePath(path));
  return m ? `${m[1]}-proof` : null;
}

/**
 * Co-located tests an agent can run before the whole gate.
 * @param {string[]} paths
 * @param {(p: string) => boolean} [exists]
 */
export function narrowTests(paths, exists = () => false) {
  /** @type {Set<string>} */
  const tests = new Set();
  for (const raw of paths) {
    const p = normalizePath(raw);
    if (/\.test\.(?:ts|tsx|mjs|js)$/.test(p) || /\.spec\.(?:ts|tsx|mjs|js)$/.test(p)) {
      tests.add(p);
      continue;
    }
    const stem = p.replace(/\.(?:ts|tsx|mjs|js)$/, '');
    if (stem === p) continue;
    for (const cand of [`${stem}.test.ts`, `${stem}.test.tsx`, `${stem}.test.mjs`, `${stem}.test.js`]) {
      if (exists(cand)) tests.add(cand);
    }
  }
  return [...tests].sort();
}

/**
 * Every proof script the map names, including extras on rules.
 * @param {Readonly<Record<string, import('./map.mjs').Area>>} [areas]
 * @param {readonly import('./map.mjs').Rule[]} [rules]
 */
export function proofsInMap(areas = AREAS, rules = RULES) {
  /** @type {Set<string>} */
  const out = new Set();
  for (const area of Object.values(areas)) {
    for (const p of area.proofs) out.add(p);
  }
  for (const rule of rules) {
    for (const p of rule.proofs ?? []) out.add(p);
  }
  return out;
}

/**
 * @typedef {{
 *   path: string,
 *   areas: string[],
 *   proofs: string[],
 *   manual: string[],
 *   views: string[],
 *   review: string | null,
 *   notes: string[],
 *   unknown: boolean,
 * }} PathClass
 */

/**
 * @typedef {{ before: string | null, after: string | null }} ManifestSides
 * @typedef {import('./seam-guard.mjs').SeamSides} SeamSide
 */

/**
 * @param {string} path
 * @param {{ manifest?: ManifestSides, seam?: SeamSide, diff?: ReadonlyMap<string, SeamSide> }} [opts]
 *   Both sides of a guarded manifest, a single seam's identities or the whole diff's for a joint review.
 * @returns {PathClass}
 */
export function classifyPath(path, opts = {}) {
  const p = normalizePath(path);
  /** @type {Set<string>} */
  const areas = new Set();
  /** @type {Set<string>} */
  const proofs = new Set();
  /** @type {Set<string>} */
  const views = new Set();
  /** @type {Set<string>} */
  const notes = new Set();
  /** @type {Set<string>} */
  const manual = new Set();
  /** @type {string[]} */
  const reviews = [];
  let unknown = false;

  if (skipped(p)) {
    return { path: p, areas: [], proofs: [], manual: [], views: [], review: null, notes: ['skipped'], unknown: false };
  }

  if (GLOSSARY.test(p)) {
    return { path: p, areas: ['known'], proofs: [], manual: [], views: [], review: null, notes: [], unknown: false };
  }

  const script = proofScriptOf(p);
  if (script) {
    if (NEVER_AUTOMATIC.includes(script)) {
      manual.add(script);
      notes.add(`${script} is never automatic (AGENTS.md)`);
    } else proofs.add(script);
  }

  let rules = matchingRules(p);
  // A guarded manifest read on both sides: a reviewed shape takes the tooling suite, and any proof the guard names for
  // it, in place of the review; any other keeps the review, with the reason the guard refused it.
  if (opts.manifest !== undefined && GUARDED.includes(p)) {
    const reading = reviewManifest(p, opts.manifest.before, opts.manifest.after);
    rules = reading.reviewed
      ? [{ paths: [p], areas: ['tooling'], proofs: [...(reading.proofs ?? [])], notes: [reading.note] }]
      : rules.map((rule) => (rule.review ? { ...rule, review: `${rule.review} (${reading.reason})` } : rule));
  }
  // A shared seam read through its diff: exactly a recorded reviewed change takes the areas that review named, beside the
  // rules' own areas and views; any other change keeps the review, with the reason the guard refused it.
  const seam = opts.seam ?? opts.diff?.get(p);
  if (seam !== undefined && SEAM_PATHS.has(p)) {
    const reading = reviewSeam(p, seam, undefined, opts.diff);
    // An exact member of an incomplete group can owe extra suites even on a path with no review (the ACP SDK pin).
    if (!reading.reviewed) for (const id of reading.requiredAreas ?? []) areas.add(id);
    rules = reading.reviewed
      ? [...rules.map(({ review: _review, ...rule }) => rule), { paths: [p], areas: [...reading.areas], notes: [reading.note] }]
      : rules.map((rule) => (rule.review ? { ...rule, review: `${rule.review} (${reading.reason})` } : rule));
  }
  if (rules.length === 0 && !script) {
    unknown = true;
    reviews.push('unmapped path; do not skip proofs by omission — name the suite this file belongs to');
  }
  for (const rule of rules) {
    for (const id of rule.areas ?? []) areas.add(id);
    for (const proof of rule.proofs ?? []) proofs.add(proof);
    for (const view of rule.views ?? []) views.add(view);
    for (const note of rule.notes ?? []) notes.add(note);
    if (rule.review) reviews.push(rule.review);
  }

  for (const id of [...areas]) {
    const area = AREAS[id];
    if (!area) continue;
    for (const n of area.neighbors ?? []) areas.add(n);
  }
  for (const id of areas) {
    const area = AREAS[id];
    if (!area) continue;
    for (const proof of area.proofs) proofs.add(proof);
    for (const view of area.views) views.add(view);
  }

  for (const proof of [...proofs]) {
    if (NEVER_AUTOMATIC.includes(proof)) {
      proofs.delete(proof);
      manual.add(proof);
      notes.add(`${proof} is never automatic (AGENTS.md)`);
    }
  }

  return {
    path: p,
    areas: [...areas].sort(),
    proofs: [...proofs].sort(),
    manual: [...manual].sort(),
    views: [...views].sort(),
    review: reviews.length ? reviews.join('; ') : null,
    notes: [...notes],
    unknown,
  };
}

/**
 * @typedef {{
 *   paths: PathClass[],
 *   gate: string[],
 *   tests: string[],
 *   proofs: string[],
 *   manual: string[],
 *   views: string[],
 *   areas: string[],
 *   review: Array<{ path: string, reason: string }>,
 *   notes: string[],
 *   unknown: string[],
 * }} Plan
 */

/**
 * @param {string[]} files
 * @param {{ exists?: (p: string) => boolean, manifests?: (p: string) => ManifestSides | null, seams?: (p: string) => SeamSide | null, aliases?: Iterable<string> }} [opts]
 *   `manifests` answers both sides of a guarded manifest's diff (`manifestReader`), and `seams` a guarded seam's two
 *   identities (`seamReader`); each is asked for its own paths alone, and never for one of `aliases` (`collectGitPaths`'s
 *   `aliased`: a Git name folded onto it), which keeps its review
 * @returns {Plan}
 */
export function planFor(files, opts = {}) {
  const aliases = new Set(opts.aliases ?? []);
  // Read each identity once. A joint review needs every member in this diff, never a look at an unchanged file.
  /** @type {Map<string, SeamSide>} */
  const diff = new Map();
  if (opts.seams !== undefined) {
    for (const p of new Set(files.map(normalizePath))) {
      if (aliases.has(p) || !SEAM_PATHS.has(p)) continue;
      const seam = opts.seams(p);
      if (seam !== null) diff.set(p, seam);
    }
  }
  const paths = files.map((file) => {
    const p = normalizePath(file);
    const read = !aliases.has(p);
    const manifest = read && opts.manifests !== undefined && GUARDED.includes(p) ? opts.manifests(p) : null;
    return classifyPath(file, { diff, ...(manifest === null ? {} : { manifest }) });
  });
  /** @type {Set<string>} */
  const proofs = new Set();
  /** @type {Set<string>} */
  const manual = new Set();
  /** @type {Set<string>} */
  const views = new Set();
  /** @type {Set<string>} */
  const areas = new Set();
  /** @type {Set<string>} */
  const notes = new Set();
  /** @type {Array<{ path: string, reason: string }>} */
  const review = [];
  /** @type {string[]} */
  const unknown = [];

  for (const row of paths) {
    for (const p of row.proofs) proofs.add(p);
    for (const p of row.manual) manual.add(p);
    for (const v of row.views) views.add(v);
    for (const a of row.areas) if (a !== 'known') areas.add(a);
    for (const n of row.notes) notes.add(n);
    if (row.review) review.push({ path: row.path, reason: row.review });
    if (row.unknown) unknown.push(row.path);
  }

  const gate = files.length === 0 ? [] : ['pnpm check'];

  return {
    paths,
    gate,
    tests: narrowTests(files, opts.exists),
    proofs: [...proofs].sort(),
    manual: [...manual].sort(),
    views: [...views].sort(),
    areas: [...areas].sort(),
    review,
    notes: [...notes].sort(),
    unknown,
  };
}

/**
 * @typedef {{ id: string, files: string[] }} Cited
 * @typedef {{ id: string, files: string[], citedElsewhere: boolean }} Dropped
 * @typedef {{ id: string, spec: string, definition: { commit: string, date: string }, latest: { file: string, commit: string, date: string } }} Drifted
 * @typedef {{
 *   ref: string,
 *   base: string,
 *   files: number,
 *   cited: Cited[],
 *   dropped: Dropped[],
 *   drifted: Drifted[] | null,
 * }} DiffCitations
 * @typedef {DiffCitations | { unread: string }} CitationsSection
 */

/**
 * The requirements a diff cites, pure over `pnpm req-coverage`'s branch report (`branchReport`) and, when it was
 * read, its drift report (`readDrift`): newly cited, dropped, and the drifted among every identifier the touched
 * files cite now — a touched file citing a requirement whose text changed after its code is the place to check it.
 * @param {{ ref: string, base: string, files: string[], citing: string[], cites: Cited[], drops: Dropped[] }} branch
 * @param {{ drifted: Drifted[] } | null} [drift]
 * @returns {DiffCitations}
 */
export function diffCitations(branch, drift = null) {
  const citing = new Set(branch.citing);
  return {
    ref: branch.ref,
    base: branch.base,
    files: branch.files.length,
    cited: branch.cites,
    dropped: branch.drops,
    drifted: drift ? drift.drifted.filter((d) => citing.has(d.id)) : null,
  };
}

/**
 * The section "Requirements this diff cites".
 * @param {CitationsSection} c
 * @returns {string[]}
 */
export function formatCitations(c) {
  const lines = ['Requirements this diff cites'];
  if ('unread' in c) {
    lines.push(`  (not read: ${c.unread})`);
    return lines;
  }
  lines.push(`  ${c.files} touched file${c.files === 1 ? '' : 's'} read for citations (source under packages/, apps/, tools/) against ${c.ref} (merge-base ${c.base.slice(0, 10)})`);
  lines.push(c.cited.length === 0 ? '  newly cited: nothing' : '  newly cited');
  for (const x of c.cited) lines.push(`    ${x.id}  ${x.files.join(', ')}`);
  lines.push(c.dropped.length === 0 ? '  dropped: nothing' : '  dropped');
  for (const x of c.dropped) {
    lines.push(`    ${x.id}  ${x.files.join(', ')}  (${x.citedElsewhere ? 'still cited elsewhere' : 'now cited nowhere'})`);
  }
  if (c.drifted === null) {
    lines.push('  drifted: not read (--drift reads it)');
  } else {
    lines.push(c.drifted.length === 0 ? '  drifted: nothing' : '  drifted  (the definition changed after every implementation file citing it)');
    for (const x of c.drifted) {
      lines.push(`    ${x.id}  defined ${x.definition.date} ${x.spec}; latest citing ${x.latest.date} ${x.latest.file}`);
    }
  }
  lines.push('  a citation is a claim; the test or proof beside it is the evidence');
  return lines;
}

/**
 * Reads the section over the repository at `root` against `ref`; a failure is the section's, never the plan's.
 * @param {string} root
 * @param {string} ref
 * @param {{ drift?: boolean }} [opts]
 * @returns {Promise<CitationsSection>}
 */
export async function readCitations(root, ref, opts = {}) {
  try {
    const branch = branchReport(root, ref);
    const drift = opts.drift ? await readDrift(root, buildReport(await readTree(root))) : null;
    return diffCitations(branch, drift);
  } catch (err) {
    return { unread: String(/** @type {Error} */ (err).message).split('\n')[0] || 'unknown failure' };
  }
}

/**
 * @param {Plan} plan
 * @param {{ base?: string | undefined, count?: number, citations?: CitationsSection }} [meta]
 */
export function formatPlan(plan, meta = {}) {
  const lines = [];
  const needsReview = plan.review.length > 0 || plan.unknown.length > 0;
  const count = meta.count ?? plan.paths.length;
  const against = meta.base ? ` against ${meta.base}` : '';
  lines.push(`Verification plan${needsReview ? '  REVIEW REQUIRED' : ''}`);
  lines.push(`  ${count} path${count === 1 ? '' : 's'}${against}`);
  if (count === 0) {
    lines.push('');
    lines.push('nothing to verify');
    return lines.join('\n');
  }

  lines.push('');
  lines.push('Gate');
  for (const g of plan.gate) {
    lines.push(`  ${g}`);
    lines.push('    symbols, typecheck, lint, tests — green before each commit; the pull request\'s gate runs it again remotely');
  }

  if (plan.tests.length > 0) {
    lines.push('');
    lines.push('Narrow tests');
    for (const t of plan.tests) lines.push(`  pnpm vitest run ${t}`);
  }

  lines.push('');
  if (plan.proofs.length === 0) {
    lines.push('Proofs');
    lines.push('  (none — no affected proof suite)');
  } else {
    const titles = plan.areas.map((id) => AREAS[id]?.title ?? id);
    lines.push(titles.length > 0 ? `Proofs  (complete suites: ${titles.join(', ')})` : 'Proofs');
    lines.push('  the pull request\'s proofs job runs these complete suites on its Linux runner, on the test merge (ci.yml)');
    for (const p of plan.proofs) lines.push(`  pnpm ${p}`);
    if (plan.proofs.includes('linux-acceptance-proof')) {
      lines.push('    linux-acceptance-proof measures a package: a dispatch of CI on the branch runs it (package-linux) before the merge');
    }
    if (needsReview) lines.push('  the proofs job refuses while review is required: map the paths below, or name their suites');
    lines.push(`  locally only to diagnose: pnpm proofs:run --plan${needsReview ? ' --reviewed' : ''} (one preflight, one build, side by side)`);
  }

  if (plan.manual.length > 0) {
    lines.push('');
    lines.push('Manual (never automatic; pnpm proofs:run refuses them)');
    for (const p of plan.manual) lines.push(`  ${p}`);
  }

  lines.push('');
  lines.push('Architecture');
  if (plan.views.length === 0) {
    lines.push('  (none named for these paths)');
  } else {
    for (const v of plan.views) {
      lines.push(`  ${v}`);
      lines.push('    consult before modifying; maintain after in the same commit');
    }
  }

  if (meta.citations !== undefined) {
    lines.push('');
    lines.push(...formatCitations(meta.citations));
  }

  if (plan.review.length > 0) {
    lines.push('');
    lines.push('Review required');
    for (const r of plan.review) {
      lines.push(`  ${r.path}`);
      lines.push(`    ${r.reason}`);
    }
  }

  if (plan.notes.length > 0) {
    lines.push('');
    lines.push('Notes');
    for (const n of plan.notes) lines.push(`  ${n}`);
  }

  return lines.join('\n');
}

/**
 * @typedef {(args: string[]) => string} GitRun
 * @typedef {{
 *   help: boolean,
 *   json: boolean,
 *   strict: boolean,
 *   drift: boolean,
 *   base: string | undefined,
 *   files: string[] | null,
 *   unknown: string[],
 * }} ParsedArgs
 */

/**
 * Flags after `--files` stay flags. Paths that start with `--` are not files.
 * @param {string[]} args
 * @returns {ParsedArgs}
 */
export function parseArgs(args) {
  let help = false;
  let json = false;
  let strict = false;
  let drift = false;
  /** @type {string | undefined} */
  let base;
  /** @type {string[] | null} */
  let files = null;
  /** @type {string[]} */
  const unknown = [];

  for (let i = 0; i < args.length; i += 1) {
    const a = /** @type {string} */ (args[i]);
    if (a === '--help' || a === '-h') { help = true; continue; }
    if (a === '--json') { json = true; continue; }
    if (a === '--strict') { strict = true; continue; }
    if (a === '--drift') { drift = true; continue; }
    if (a.startsWith('--base=')) {
      base = a.slice('--base='.length);
      if (!base) unknown.push('--base (missing value)');
      continue;
    }
    if (a === '--base') {
      const next = args[i + 1];
      if (!next || next.startsWith('--')) {
        unknown.push('--base (missing value)');
        continue;
      }
      base = next;
      i += 1;
      continue;
    }
    if (a === '--files') {
      if (files === null) files = [];
      while (i + 1 < args.length && !(args[i + 1] ?? '').startsWith('--')) {
        i += 1;
        files.push(normalizePath(args[i] ?? ''));
      }
      continue;
    }
    unknown.push(a);
  }
  return { help, json, strict, drift, base, files, unknown };
}

/**
 * `main` on a clone that only has `origin/main` is the usual miss. A simple
 * name that is not a local ref tries `origin/<name>` next; anything else is
 * used as given. A local ref its `origin/` copy already contains is stale: a
 * host whose primary checkout is never written keeps an old `main`, and a plan
 * against it names everything that landed since. The newer copy is used.
 * @param {string} requested
 * @param {GitRun} git
 */
export function resolveCompareRef(requested, git) {
  const tried = [requested];
  if (/^[A-Za-z0-9._-]+$/.test(requested)) tried.push(`origin/${requested}`);
  /** @type {string[]} */
  const missing = [];
  for (const ref of tried) {
    try {
      git(['rev-parse', '--verify', ref]);
      return ref === requested && tried.length > 1 && behindOrigin(requested, git) ? `origin/${requested}` : ref;
    } catch {
      missing.push(ref);
    }
  }
  throw new Error(`verify-plan: no ref '${requested}' (tried ${missing.join(', ')})`);
}

/** Whether `origin/<name>` exists and holds every commit of the local `<name>`. @param {string} name @param {GitRun} git */
function behindOrigin(name, git) {
  try {
    git(['rev-parse', '--verify', '--quiet', `origin/${name}`]);
    git(['merge-base', '--is-ancestor', name, `origin/${name}`]);
    return true;
  } catch {
    return false;
  }
}

/** @param {string} root */
function defaultGit(root) {
  /** @param {string[]} args */
  return (args) => {
    try {
      const out = execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });
      // A NUL-separated list is read as given: trimming it would cut a name's own leading space.
      return args.includes('-z') ? out : out.trim();
    } catch (err) {
      const e = /** @type {Error & { stderr?: string }} */ (err);
      const detail = typeof e.stderr === 'string' && e.stderr.trim() ? e.stderr.trim() : e.message;
      throw new Error(`verify-plan: git ${args.join(' ')} failed: ${detail}`);
    }
  };
}

/**
 * Working tree, index and untracked against the merge-base of HEAD and `base`.
 * A git failure throws — it is never treated as an empty plan.
 * @param {string} root
 * @param {string} [requested]
 * @param {{ git?: GitRun }} [opts]
 */
export function collectGitPaths(root, requested = 'main', opts = {}) {
  const git = opts.git ?? defaultGit(root);
  const compare = resolveCompareRef(requested, git);
  const mergeBase = git(['merge-base', 'HEAD', compare]);
  if (!mergeBase) {
    throw new Error(`verify-plan: git merge-base HEAD ${compare} produced no commit`);
  }
  /** @type {Set<string>} */
  const names = new Set();
  // A name git spelled another way than its normalized form (a literal backslash, a leading `./`, on a host where those
  // are part of a name) folds onto a path it is not: it is planned by that path's rules, and no reading of it clears it.
  /** @type {Set<string>} */
  const aliased = new Set();
  // Every change git reports, unfiltered: a type change (a file become a symlink, `T`) and an unmerged path (`U`) are
  // changes too, which a `--diff-filter` once left out. `--no-renames`: a rename is its deletion and its addition, so
  // the path it left is planned as well as the one it took. `-z`: names arrive whole and unquoted, a space, a line break
  // or a non-ASCII letter in one included.
  for (const args of [
    ['diff', '--name-only', '--no-renames', '-z', mergeBase],
    ['diff', '--name-only', '--no-renames', '-z'],
    ['diff', '--name-only', '--no-renames', '-z', '--cached'],
    ['ls-files', '--others', '--exclude-standard', '-z'],
  ]) {
    for (const name of git(args).split('\0')) {
      if (!name) continue;
      const p = normalizePath(name);
      names.add(p);
      if (p !== name) aliased.add(p);
    }
  }
  return { base: mergeBase, compare, files: [...names].sort(), aliased: [...aliased].sort() };
}

/**
 * Both sides of a guarded manifest's diff: the text at `base` (null where the base holds no such file, or git cannot
 * show it) and the text in the working tree, which is what the plan covers (null where the change deletes it).
 * For ESLint use the full blob ids instead: require a plain modification between non-executable regular files.
 * An unstaged file has a null destination id in the raw diff, so hash the actual working file in either case.
 * @param {string} root
 * @param {string} base the merge-base the paths were collected against
 * @param {GitRun} [git]
 * @returns {(path: string) => ManifestSides | null}
 */
export function manifestReader(root, base, git = defaultGit(root)) {
  return (path) => {
    if (!GUARDED.includes(path)) return null;
    if (path === 'eslint.config.js') {
      const raw = git(['diff', '--raw', '--no-abbrev', '--no-renames', base, '--', path]);
      const match = /^:100644 100644 ([0-9a-f]{40}) [0-9a-f]{40} M\teslint\.config\.js$/.exec(raw);
      if (!match?.[1]) return null;
      return { before: match[1], after: git(['hash-object', '--', path]).trim() };
    }
    /** @type {string | null} */
    let before = null;
    try {
      before = git(['show', `${base}:${path}`]);
    } catch {
      before = null;
    }
    const file = join(root, path);
    return { before, after: existsSync(file) ? readFileSync(file, 'utf8') : null };
  };
}

/**
 * When Git does not trust the filesystem's executable bit (notably on Windows), it keeps the index mode. Require
 * exactly one regular stage-zero entry for this path; a missing entry, conflict, symlink or gitlink cannot clear.
 * @param {(args: string[]) => string} run
 * @param {string} path
 * @param {number} mode
 */
function seamMode(run, path, mode) {
  const fileMode = run(['config', '--type=bool', '--default=true', '--get', 'core.filemode']).trim();
  if (fileMode === 'true') return (mode & 0o111) === 0 ? '100644' : '100755';
  if (fileMode !== 'false') return null;
  const entry = run(['ls-files', '--stage', '-z', '--', path]);
  const match = /^(100644|100755) (?:[0-9a-f]{40}|[0-9a-f]{64}) 0\t([^\0]*)\0$/.exec(entry);
  return match !== null && match[2] === path ? match[1] : null;
}

/**
 * A guarded seam's two identities: the mode and full blob id `base` holds (`git ls-tree`), and the mode and full blob id
 * of the file in the working tree, which is what the plan covers (`lstat` or the index for the mode; `git hash-object` for
 * the content, applying the same filters a commit would). A file `lstat` finds absent is the deleted side (`DELETED`, as
 * `git diff --raw` writes it); a side git cannot give, or that is no regular file, is null.
 * @param {string} root
 * @param {string} base the merge-base the paths were collected against
 * @param {{ run?: (args: string[]) => string, paths?: ReadonlySet<string> }} [opts] git, its output untrimmed; the seams
 * @returns {(path: string) => SeamSide | null}
 */
export function seamReader(root, base, opts = {}) {
  const run = opts.run ?? ((args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }));
  const paths = opts.paths ?? SEAM_PATHS;
  return (path) => {
    if (!paths.has(path)) return null;
    /** @type {import('./seam-guard.mjs').BlobId | null} */
    let before = null;
    try {
      before = parseTreeEntry(run(['ls-tree', '-z', '--full-tree', base, '--', path]), path);
    } catch {
      before = null;
    }
    /** @type {import('./seam-guard.mjs').BlobId | null} */
    let after = null;
    /** @type {import('node:fs').Stats | null} */
    let stat = null;
    try {
      stat = lstatSync(join(root, path));
    } catch (e) {
      // Absent is a reading (the deleted side); anything else — a permission — is no reading at all.
      after = e instanceof Error && 'code' in e && e.code === 'ENOENT' ? DELETED : null;
    }
    // Only `lstat` may say the file is gone: once it is there, any failure — git's own ENOENT included — reads nothing.
    if (stat !== null && stat.isFile()) {
      try {
        const mode = seamMode(run, path, stat.mode);
        if (mode) after = { mode, blob: run(['hash-object', '--', path]).trim() };
      } catch {
        after = null;
      }
    }
    return { before, after };
  };
}

/**
 * True when this module is the process entry. `resolve` so a relative
 * `process.argv[1]` matches `import.meta.url` on Windows.
 * @param {string | undefined} argv1
 * @param {string} [metaUrl]
 */
export function isMainModule(argv1, metaUrl = import.meta.url) {
  return argv1 !== undefined && metaUrl === pathToFileURL(resolve(argv1)).href;
}

if (isMainModule(process.argv[1])) {
  const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
  try {
    const parsed = parseArgs(process.argv.slice(2));
    if (parsed.help) {
      process.stdout.write(USAGE);
      process.exit(0);
    }
    if (parsed.unknown.length > 0) {
      process.stderr.write(`verify-plan: unknown argument ${parsed.unknown.join(' ')} (known: --base --files --json --strict --drift)\n`);
      process.exit(2);
    }
    /** @type {string[]} */
    let files;
    /** @type {string | undefined} */
    let against;
    /** @type {CitationsSection} */
    let citations;
    /** @type {((p: string) => ManifestSides | null) | undefined} */
    let manifests;
    /** @type {((p: string) => SeamSide | null) | undefined} */
    let seams;
    /** @type {string[]} */
    let aliases = [];
    if (parsed.files !== null) {
      files = parsed.files;
      against = undefined;
      citations = { unread: '--files names no merge-base to measure the citations against' };
    } else {
      const collected = collectGitPaths(root, parsed.base ?? 'main');
      files = collected.files;
      against = collected.base;
      aliases = collected.aliased;
      manifests = manifestReader(root, collected.base);
      seams = seamReader(root, collected.base);
      citations = await readCitations(root, collected.compare, { drift: parsed.drift });
    }
    const plan = planFor(files, { exists: (p) => existsSync(join(root, p)), aliases, ...(manifests === undefined ? {} : { manifests }), ...(seams === undefined ? {} : { seams }) });
    if (parsed.json) {
      process.stdout.write(`${JSON.stringify({ base: against, ...plan, citations }, null, 2)}\n`);
    } else {
      process.stdout.write(`${formatPlan(plan, { base: against, count: files.length, citations })}\n`);
    }
    if (parsed.strict && (plan.review.length > 0 || plan.unknown.length > 0)) process.exit(2);
  } catch (err) {
    const e = /** @type {Error} */ (err);
    process.stderr.write(`${e.message}\n`);
    process.exit(2);
  }
}
