// (Run as `pnpm spec next …`; `tools/spec.mjs` is the one entry point.)
// The next free `PD-<DOMAIN>-<NNN>` or `OQ-<N>`, read from everywhere this machine can see — not only from the tree
// the author is standing in.
//
//   spec next pd <DOMAIN>     e.g. `pd ORCH`
//   spec next oq
//   flags: --ref=<ref> (default origin/main; `--ref=none` skips it), --no-worktrees, --json
//
// Why. A directive's number is contiguous within its domain and an open question's number is global, both enforced by
// gates (`tools/check-directive-register.mjs`, the open-question parts) that only see the checkout they run in. Two
// worktrees that each read their own `main` pick the same number; the gates then fail the second landing, late. This
// reads the same facts the author would have to guess: the checkout, `origin/main` (a ref, no checkout needed), and
// every other worktree of the repository, uncommitted work included. It prints the number that is free in all of them
// and who already holds higher ones.
//
// What it is not. It is a report, not a lock: it reserves nothing, so two authors asking in the same minute get the
// same answer, and it cannot see a branch that is on another machine or was never checked out here. It does not change
// the format of an identifier — the typed `PD-X-NNN` and `OQ-N` forms, their contiguity and their anchors are as before;
// the landing's rebase and `pnpm lint` stay the backstop. And a number taken ahead of one still in flight leaves a gap
// until that one lands, which the directive register's contiguity gate reports; the output names the in-flight holder
// so the authors can settle the order.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readRecordWithArchive } from './record-parts.mjs';

const PD_FILE = /^pd-([a-z]+)-(\d{3})\.md$/;
const OQ_ANCHOR = /<a id="oq-(\d+)">/g;
const OQ_DOCUMENTS = ['docs/architecture', 'docs/archive/architecture'];

/**
 * Directive numbers of one domain, from file names.
 * @param {string[]} names base names or paths of files in `docs/product/directives/`
 * @param {string} domain
 * @returns {number[]}
 */
export function directiveNumbers(names, domain) {
  const wanted = domain.toLowerCase();
  /** @type {number[]} */
  const out = [];
  for (const name of names) {
    const m = PD_FILE.exec(name.split('/').pop() ?? '');
    if (m !== null && m[1] === wanted) out.push(Number(m[2]));
  }
  return out;
}

/**
 * Open-question numbers, from the anchors that define them.
 * @param {string} text
 * @returns {number[]}
 */
export function questionNumbers(text) {
  return [...text.matchAll(OQ_ANCHOR)].map((m) => Number(m[1]));
}

/**
 * @typedef {{ label: string, numbers: number[] }} Source
 * @param {{ kind: 'pd' | 'oq', domain?: string | undefined, sources: Source[], baseline?: string | undefined }} input
 *   `baseline` names the source whose highest number is the one that lands contiguously (`main`'s)
 */
export function nextIdentifier({ kind, domain, sources, baseline }) {
  const highestOf = (/** @type {number[]} */ numbers) => numbers.reduce((a, b) => Math.max(a, b), 0);
  const perSource = sources.map((s) => ({ label: s.label, highest: highestOf(s.numbers) }));
  const overall = highestOf(sources.flatMap((s) => s.numbers));
  const base = perSource.find((s) => s.label === baseline)?.highest ?? 0;
  const format = (/** @type {number} */ n) => (kind === 'pd' ? `PD-${(domain ?? '').toUpperCase()}-${String(n).padStart(3, '0')}` : `OQ-${n}`);
  return {
    next: format(overall + 1),
    contiguousWithBaseline: baseline === undefined ? undefined : format(base + 1),
    inFlight: perSource.filter((s) => s.label !== baseline && s.highest > base).map((s) => ({ ...s, highestId: format(s.highest) })),
    newDomain: kind === 'pd' && overall === 0,
    perSource: perSource.map((s) => ({ ...s, highestId: s.highest > 0 ? format(s.highest) : '(none)' })),
  };
}

/** @param {string} root @param {string[]} args */
const git = (root, args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });

/**
 * The numbers one checkout holds.
 * @param {string} root @param {'pd' | 'oq'} kind @param {string} [domain]
 */
export function numbersInTree(root, kind, domain = '') {
  if (kind === 'pd') {
    const dir = join(root, 'docs', 'product', 'directives');
    return existsSync(dir) ? directiveNumbers(readdirSync(dir), domain) : [];
  }
  const index = join(root, 'docs', 'architecture', 'open-questions.md');
  return existsSync(index) ? questionNumbers(readRecordWithArchive(index)) : [];
}

/**
 * The numbers a ref holds, read without checking it out.
 * @param {string} root @param {string} ref @param {'pd' | 'oq'} kind @param {string} [domain]
 */
export function numbersInRef(root, ref, kind, domain = '') {
  if (kind === 'pd') return directiveNumbers(git(root, ['ls-tree', '-r', '--name-only', ref, 'docs/product/directives/']).split('\n'), domain);
  return questionNumbers(git(root, ['grep', '-h', '-o', '-E', '<a id="oq-[0-9]+">', ref, '--', ...OQ_DOCUMENTS]));
}

/** @param {string} root @returns {string[]} */
export function worktreesOf(root) {
  return git(root, ['worktree', 'list', '--porcelain']).split('\n').filter((l) => l.startsWith('worktree ')).map((l) => l.slice('worktree '.length).trim());
}

/**
 * The answer for a checkout: its own tree, the ref, and the other worktrees, read and combined.
 * @param {string} root
 * @param {{ kind: 'pd' | 'oq', domain?: string | undefined, ref?: string | undefined, worktrees?: boolean }} options
 */
export function nextReport(root, { kind, domain, ref = 'origin/main', worktrees = true }) {
  /** @type {Source[]} */
  const sources = [{ label: 'this checkout', numbers: numbersInTree(root, kind, domain) }];
  /** @type {string[]} */
  const notes = [];
  /** @type {string | undefined} */
  let baseline;
  if (ref !== 'none') {
    try {
      sources.push({ label: ref, numbers: numbersInRef(root, ref, kind, domain) });
      baseline = ref;
    } catch {
      notes.push(`${ref} is not readable here (no fetch yet?): the answer does not cover it.`);
    }
  }
  if (worktrees) {
    try {
      for (const path of worktreesOf(root)) {
        if (resolve(path).toLowerCase() === resolve(root).toLowerCase()) continue;
        sources.push({ label: `worktree ${path}`, numbers: numbersInTree(path, kind, domain) });
      }
    } catch {
      notes.push('the worktree list is not readable: other worktrees are not covered.');
    }
  }
  return { ...nextIdentifier({ kind, domain, sources, baseline }), baseline, notes };
}

/** @param {ReturnType<typeof nextReport>} r */
export function nextText(r) {
  const out = [`next free: ${r.next}${r.newDomain ? '  (no directive of this domain exists anywhere seen: a new domain)' : ''}`];
  if (r.contiguousWithBaseline !== undefined && r.contiguousWithBaseline !== r.next) {
    out.push(`${r.baseline} alone would give ${r.contiguousWithBaseline}; it is taken ahead of the work below, and the register's contiguity gate reports the gap until that lands:`);
  }
  for (const s of r.inFlight) out.push(`  in flight: ${s.highestId}  ${s.label}`);
  for (const n of r.notes) out.push(`note: ${n}`);
  out.push("A report, not a reservation: it sees this machine's checkouts and the ref, nothing else.");
  return out.join('\n');
}
