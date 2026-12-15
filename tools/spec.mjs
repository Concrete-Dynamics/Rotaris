// @ts-check
// The current effective specification, looked up: `pnpm spec` (`node tools/spec.mjs`).
//
// Reading `docs/spec/` for one behaviour used to mean grepping four thousand identifiers, then grepping the
// directives for each, then grepping the code for who cites it. This answers the three questions an edit starts with,
// from the helpers that already hold the facts — the generated artifact (`pnpm symbols`: where each identifier is
// defined and which directive reaches it) and the coverage report's citation reader (`tools/requirement-coverage/`):
//
//   spec <REQ-X-NNN | PD-X-NNN>        what governs here: the definition, the status the register states, the directives
//                                      that supersede, narrow or extend it with the clauses that name it, and the files
//                                      that cite it, kept apart from the tests and proofs that are evidence
//   spec find <words…> [--domain=D]    the requirements and directives whose text holds every word, best match first
//   spec path <file-or-folder>         the identifiers the code at that path cites, with what governs each
//   spec request new|list|show …       owner requests since the log froze: `--title --class --disposition --request`
//                                      [`--date --notes`]; `list` [`--source=new|legacy|all --class --since`] [words];
//                                      `show <RQ-… | R-NNN>` (rules: `tools/request-records.mjs`)
//   spec next pd <DOMAIN> | oq         the next free identifier, read from the checkout, origin/main and the other
//                                      worktrees (`tools/next-identifier.mjs`; a report, not a reservation)
//
// With no subcommand an argument is read as an identifier, a path that exists, or else search words. This file is the
// one entry point; `request` and `next` need no generated artifact.
//
// What it states and what it does not. Every relation printed is one the register wrote: a `Supersedes`, `Narrows` or
// `Extends` line of a directive. **Nothing here ranks directives.** Where several reach one requirement they are
// listed in identifier order, and the register's own rule (`docs/product/README.md`, "The precedence rule") — a
// directive governs in the case it names — is the only precedence there is. A **citation** is a file that names the
// identifier; **evidence** is a test or a proof file that names it. Both are names found by reading, not run results,
// so neither says the behaviour holds. Only `packages/`, `apps/` and `tools/` source is scanned (the coverage
// report's set); a document that cites an identifier is not listed.
//
// Flags: `--json` the data instead of the text; `--limit=N` rows of a list (default 15; files are 8 a kind);
// `--all` every citing file. Queries refresh ignored symbols; only `request new` writes a source file.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { citationsIn, definitionSpan, kindOf, readTree, RETIRED_DOMAINS, sectionsOf } from './requirement-coverage/coverage.mjs';
import { nextReport, nextText } from './next-identifier.mjs';
import {
  CLASSES, createRecord, entryLine, fileNameOf, ID as REQUEST_ID, listing, readLegacyRows, readRecord, readRecords, RECORD_DIR,
} from './request-records.mjs';

/**
 * @typedef {import('./requirement-coverage/coverage.mjs').Requirement} Requirement
 * @typedef {Requirement & { supersedes: readonly string[], narrows: readonly string[], extends: readonly string[] }} Directive
 * @typedef {{ implementation: string[], test: string[], proof: string[] }} Cites
 * @typedef {'supersedes' | 'narrows' | 'extends'} Verb
 */

export const ID_FORM = /^(?:REQ|PD)-[A-Z]+-\d{3}$/;

/** The files shown per kind unless `--all`. */
export const FILES_SHOWN = 8;

/**
 * The lookup over a tree. `files` maps a repository-relative path to its text (the coverage report's set);
 * `specText` and `directiveText` read a spec file (relative to `docs/spec`) and a directive file (relative to
 * `docs/product`).
 * @param {{ requirements: Requirement[], directives: Directive[], files: Map<string, string>,
 *   specText: (file: string) => string, directiveText: (file: string) => string }} tree
 */
export function openSpec({ requirements, directives, files, specText, directiveText }) {
  /** @type {Map<string, Requirement | Directive>} */
  const byId = new Map();
  for (const r of requirements) byId.set(r.id, r);
  for (const d of directives) byId.set(d.id, d);

  /** @type {Map<string, string[]>} */
  const linesOfFile = new Map();
  /** @param {string} kind @param {string} file */
  const linesOf = (kind, file) => {
    const key = `${kind}:${file}`;
    let lines = linesOfFile.get(key);
    if (lines === undefined) {
      lines = (kind === 'spec' ? specText(file) : directiveText(file)).split(/\r?\n/);
      linesOfFile.set(key, lines);
    }
    return lines;
  };

  /** @type {Map<string, Cites> | undefined} */
  let cited;
  /** The citing files per identifier, once, over every file. */
  const citedMap = () => {
    if (cited === undefined) {
      cited = new Map();
      for (const [path, text] of files) {
        const kind = kindOf(path);
        for (const id of citationsIn(text)) {
          const entry = cited.get(id) ?? { implementation: [], test: [], proof: [] };
          entry[kind].push(path);
          cited.set(id, entry);
        }
      }
      for (const entry of cited.values()) for (const k of /** @type {const} */ (['implementation', 'test', 'proof'])) entry[k].sort();
    }
    return cited;
  };

  /** @param {Requirement | Directive} item */
  const isDirective = (item) => item.id.startsWith('PD-');

  /** @param {string} id the requirement */
  const relationsOf = (id) => {
    /** @type {Record<Verb, string[]>} */
    const out = { supersedes: [], narrows: [], extends: [] };
    for (const d of directives) {
      if (d.withdrawn) continue;
      for (const verb of /** @type {const} */ (['supersedes', 'narrows', 'extends'])) if (d[verb].includes(id)) out[verb].push(d.id);
    }
    return { supersededBy: out.supersedes.sort(), narrowedBy: out.narrows.sort(), extendedBy: out.extends.sort() };
  };

  /** The heading text of a directive, or the first line of a requirement's definition. @param {Requirement | Directive} item */
  const headlineOf = (item) => {
    const lines = linesOf(isDirective(item) ? 'directive' : 'spec', item.file);
    const line = lines[item.line - 1] ?? '';
    if (isDirective(item)) return line.replace(/^#+\s*PD-[A-Z]+-\d{3}\s*[—-]\s*/, '').trim();
    return line.replace(/^(?:-\s+)?\*\*REQ-[A-Z]+-\d{3}\*\*\s*[—:-]?\s*/, '').replace(/^#+\s*REQ-[A-Z]+-\d{3}\s*/, '').trim();
  };

  /** @param {Requirement} req */
  const definitionOf = (req) => {
    const lines = linesOf('spec', req.file);
    const [from, to] = definitionSpan(lines, req.line);
    return lines.slice(from - 1, to).join('\n').trim();
  };

  /** @type {Map<string, (line: number) => string>} */
  const sectionFns = new Map();
  /** @param {Requirement} req */
  const sectionOf = (req) => {
    let fn = sectionFns.get(req.file);
    if (fn === undefined) {
      fn = sectionsOf(specText(req.file));
      sectionFns.set(req.file, fn);
    }
    return fn(req.line);
  };

  /**
   * Where a directive's text names a requirement: the numbered clause it falls in, or its disposition line.
   * @param {Directive} pd @param {string} reqId
   */
  const clausesOf = (pd, reqId) => {
    const lines = linesOf('directive', pd.file);
    /** @type {Array<{ line: number, label: string, text: string }>} */
    const found = [];
    const seen = new Set();
    lines.forEach((text, i) => {
      if (i + 1 <= pd.line || !citationsIn(text).has(reqId)) return;
      let label = 'text';
      if (/^>?\s*\*\*(?:Supersedes|Narrows|Extends|New):\*\*/.test(text)) label = 'disposition';
      else {
        for (let j = i; j > pd.line - 1; j -= 1) {
          const clause = /^(\d+)\.\s+\*\*(.+?)\*\*/.exec(lines[j] ?? '');
          if (clause !== null) { label = `clause ${clause[1]} — ${clause[2]}`; break; }
        }
      }
      if (seen.has(label)) return;
      seen.add(label);
      found.push({ line: i + 1, label, text: text.trim().slice(0, 200) });
    });
    return found.slice(0, 6);
  };

  /** What the register states about a requirement's standing, in words, with no ranking. @param {Requirement} req */
  const standingOf = (req) => {
    const rel = relationsOf(req.id);
    if (req.withdrawn) return { state: 'withdrawn', text: 'withdrawn in place — it no longer governs (its original text is under docs/archive/spec/)' };
    if (RETIRED_DOMAINS.includes(req.domain)) return { state: 'retired', text: 'retired domain — not a shipping requirement' };
    if (rel.supersededBy.length > 0) return { state: 'superseded', text: `superseded by ${rel.supersededBy.join(', ')} — the requirement no longer governs; the directive does` };
    const parts = [];
    if (rel.narrowedBy.length > 0) parts.push(`narrowed by ${rel.narrowedBy.join(', ')} (each governs in the case it names)`);
    if (rel.extendedBy.length > 0) parts.push(`extended by ${rel.extendedBy.join(', ')}`);
    if (parts.length === 0) return { state: 'live', text: 'live — no directive reaches it' };
    return { state: rel.narrowedBy.length > 0 ? 'narrowed' : 'extended', text: `live, ${parts.join('; ')}` };
  };

  /** @param {string} id */
  function show(id) {
    const item = byId.get(id);
    if (item === undefined) return undefined;
    const cites = citedMap().get(id) ?? { implementation: [], test: [], proof: [] };
    const base = {
      id,
      kind: isDirective(item) ? 'directive' : 'requirement',
      file: `${isDirective(item) ? 'docs/product' : 'docs/spec'}/${item.file}`,
      line: item.line,
      headline: headlineOf(item),
      citations: { implementation: cites.implementation },
      evidence: { test: cites.test, proof: cites.proof },
    };
    if (isDirective(item)) {
      const pd = /** @type {Directive} */ (item);
      const entry = linesOf('directive', pd.file).join('\n');
      return {
        ...base,
        standing: { state: pd.withdrawn ? 'withdrawn' : 'live', text: pd.withdrawn ? 'withdrawn in place' : 'live' },
        reaches: { supersedes: [...pd.supersedes], narrows: [...pd.narrows], extends: [...pd.extends] },
        raisedBy: /\*Raised by[^\n]*\*/.exec(entry)?.[0] ?? '',
      };
    }
    const req = /** @type {Requirement} */ (item);
    const rel = relationsOf(id);
    const governing = [
      ...rel.supersededBy.map((d) => /** @type {const} */ (['supersedes', d])),
      ...rel.narrowedBy.map((d) => /** @type {const} */ (['narrows', d])),
      ...rel.extendedBy.map((d) => /** @type {const} */ (['extends', d])),
    ].map(([verb, d]) => {
      const pd = /** @type {Directive} */ (byId.get(d));
      return { verb, id: d, file: `docs/product/${pd.file}`, line: pd.line, headline: headlineOf(pd), clauses: clausesOf(pd, id) };
    });
    return { ...base, section: sectionOf(req), definition: definitionOf(req), standing: standingOf(req), governing };
  }

  /**
   * Requirements and directives whose text holds every word, best match first.
   * @param {string[]} words @param {{ domain?: string | undefined, limit?: number | undefined }} [options]
   */
  function find(words, { domain, limit = 15 } = {}) {
    const wanted = words.map((w) => w.toLowerCase()).filter(Boolean);
    /** @type {Array<{ id: string, score: number, standing: string, headline: string, where: string }>} */
    const hits = [];
    for (const item of byId.values()) {
      if (domain !== undefined && item.domain !== domain.toUpperCase()) continue;
      const directive = isDirective(item);
      const text = directive ? linesOf('directive', item.file).slice(item.line - 1).join('\n') : definitionOf(item);
      const section = directive ? '' : sectionOf(/** @type {Requirement} */ (item));
      const hay = `${item.id} ${section} ${text}`.toLowerCase();
      if (!wanted.every((w) => hay.includes(w))) continue;
      let score = 0;
      for (const w of wanted) {
        score += hay.split(w).length - 1;
        if (section.toLowerCase().includes(w) || item.id.toLowerCase().includes(w)) score += 2;
      }
      if (item.withdrawn) score -= 1000;
      hits.push({
        id: item.id,
        score,
        standing: directive ? (item.withdrawn ? 'withdrawn' : 'directive') : standingOf(/** @type {Requirement} */ (item)).state,
        headline: headlineOf(item).slice(0, 140),
        where: `${directive ? 'docs/product' : 'docs/spec'}/${item.file}:${item.line}`,
      });
    }
    hits.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
    return { words: wanted, total: hits.length, hits: hits.slice(0, limit) };
  }

  /**
   * The identifiers the files at a path cite, and what governs each.
   * @param {string} path repository-relative; a file or a folder
   * @param {{ limit?: number | undefined }} [options]
   */
  function forPath(path, { limit = 40 } = {}) {
    const clean = path.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
    const prefix = `${clean}/`;
    const scanned = [...files.keys()].filter((p) => p === clean || p.startsWith(prefix)).sort();
    /** @type {Map<string, Cites>} */
    const ids = new Map();
    for (const p of scanned) {
      const kind = kindOf(p);
      for (const id of citationsIn(files.get(p) ?? '')) {
        const entry = ids.get(id) ?? { implementation: [], test: [], proof: [] };
        entry[kind].push(p);
        ids.set(id, entry);
      }
    }
    const rows = [...ids.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, c]) => {
      const item = byId.get(id);
      const directive = item !== undefined && isDirective(item);
      return {
        id,
        known: item !== undefined,
        standing: item === undefined ? 'not in the specification' : directive ? (item.withdrawn ? 'withdrawn' : 'directive') : standingOf(/** @type {Requirement} */ (item)).text,
        headline: item === undefined ? '' : headlineOf(item).slice(0, 110),
        citedBy: c.implementation.length,
        evidencedBy: c.test.length + c.proof.length,
      };
    });
    return { path: clean, filesScanned: scanned.length, total: rows.length, rows: rows.slice(0, limit) };
  }

  return { show, find, forPath, has: (/** @type {string} */ id) => byId.has(id), scanned: (/** @type {string} */ p) => files.has(p) };
}

/**
 * @param {string[]} list @param {boolean} all
 * @returns {string[]}
 */
function fileLines(list, all) {
  const shown = all ? list : list.slice(0, FILES_SHOWN);
  const more = list.length - shown.length;
  return [...shown.map((f) => `      ${f}`), ...(more > 0 ? [`      … ${more} more (--all)`] : [])];
}

/**
 * @param {NonNullable<ReturnType<ReturnType<typeof openSpec>['show']>>} d
 * @param {{ all?: boolean }} [options]
 */
export function showText(d, { all = false } = {}) {
  const out = [`${d.id} — ${d.standing.text}`, `  defined at ${d.file}:${d.line}${'section' in d && d.section ? `  § ${d.section}` : ''}`];
  if ('definition' in d) out.push('', ...d.definition.split('\n').map((l) => `  | ${l.length > 400 ? `${l.slice(0, 399)}…` : l}`));
  else out.push(`  ${d.headline}`);
  if ('reaches' in d) {
    out.push('', 'Reaches (as the directive states it)');
    for (const verb of /** @type {const} */ (['supersedes', 'narrows', 'extends'])) {
      if (d.reaches[verb].length > 0) out.push(`  ${verb}: ${d.reaches[verb].join(', ')}`);
    }
    if (d.raisedBy) out.push(`  ${d.raisedBy}`);
  } else if (d.governing.length > 0) {
    out.push('', 'Governing directives — as the register states them; this lookup ranks none');
    for (const g of d.governing) {
      out.push(`  ${g.verb.padEnd(10)} ${g.id}  ${g.file}:${g.line}`, `      ${g.headline.slice(0, 150)}`);
      for (const c of g.clauses) out.push(`      L${c.line} ${c.label}: ${c.text.slice(0, 120)}`);
    }
  }
  out.push('', `Citations — implementation files that name it, not proof it holds (${d.citations.implementation.length})`, ...fileLines(d.citations.implementation, all));
  out.push(`Evidence — tests and proofs that name it, not a run result (${d.evidence.test.length} test, ${d.evidence.proof.length} proof)`);
  if (d.evidence.test.length > 0) out.push('    tests:', ...fileLines(d.evidence.test, all));
  if (d.evidence.proof.length > 0) out.push('    proofs:', ...fileLines(d.evidence.proof, all));
  if (d.citations.implementation.length + d.evidence.test.length + d.evidence.proof.length === 0) out.push('  (nothing under packages/, apps/ or tools/ names it)');
  return out.join('\n');
}

/** @param {ReturnType<ReturnType<typeof openSpec>['find']>} r */
export function findText(r) {
  const out = r.hits.map((h) => `${h.id.padEnd(16)} ${h.standing.padEnd(10)} ${h.headline}\n${' '.repeat(28)}${h.where}`);
  out.push(`${r.hits.length} of ${r.total} match${r.total === 1 ? '' : 'es'} for "${r.words.join(' ')}"${r.total > r.hits.length ? ' (--limit=N for more)' : ''}`);
  return out.join('\n');
}

/** @param {ReturnType<ReturnType<typeof openSpec>['forPath']>} r */
export function pathText(r) {
  if (r.filesScanned === 0) return `${r.path}: no file under packages/, apps/ or tools/ is tracked there; only those are read for citations.`;
  const out = r.rows.map((x) => `${x.id.padEnd(16)} ${x.citedBy}c ${x.evidencedBy}e  ${x.standing}${x.headline ? `\n${' '.repeat(28)}${x.headline}` : ''}`);
  out.push(`${r.path}: ${r.filesScanned} file(s) scanned, ${r.total} identifier(s) cited; c = implementation files, e = test and proof files at that path`);
  if (r.total > r.rows.length) out.push('(--limit=N for more)');
  return out.join('\n');
}

// ── command line ────────────────────────────────────────────────────────────────────────────────────────────────────

const VALUED = new Set(['limit', 'domain', 'title', 'class', 'disposition', 'request', 'date', 'notes', 'source', 'since', 'ref']);
const USAGE = 'usage: spec <REQ-X-NNN | PD-X-NNN> | find <words…> [--domain=D] | path <file-or-folder> | request new|list|show … | next pd <DOMAIN>|oq   [--json] [--limit=N] [--all]';

/**
 * Words and flags; a valued flag takes `--k=v` or `--k v`, any other flag is a switch.
 * @param {string[]} args
 */
export function parseArgs(args) {
  /** @type {string[]} */
  const words = [];
  /** @type {Map<string, string>} */
  const flags = new Map();
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i] ?? '';
    if (!a.startsWith('--')) { words.push(a); continue; }
    const [k = '', ...v] = a.slice(2).split('=');
    if (v.length === 0 && VALUED.has(k) && args[i + 1] !== undefined) { flags.set(k, args[i + 1] ?? ''); i += 1; } else flags.set(k, v.join('=') || 'true');
  }
  return { words, flags };
}

/** @param {string} message @returns {never} */
function die(message) {
  console.error(`spec: ${message}`);
  process.exit(1);
}

/** `spec request …` and `spec next …`: no generated artifact is read. */
function runRegisters(/** @type {string} */ root, /** @type {string} */ command, /** @type {string[]} */ words, /** @type {Map<string, string>} */ flags) {
  const json = (/** @type {unknown} */ data) => console.log(JSON.stringify(data, null, 2));
  const limit = Number(flags.get('limit') ?? 25);
  if (command === 'next') {
    const kind = words[0];
    if (kind !== 'pd' && kind !== 'oq') die('next takes `pd <DOMAIN>` or `oq`');
    if (kind === 'pd' && !/^[A-Za-z]+$/.test(words[1] ?? '')) die('next pd takes a domain, e.g. `next pd ORCH`');
    const report = nextReport(root, { kind, domain: words[1], ref: flags.get('ref'), worktrees: !flags.has('no-worktrees') });
    console.log(flags.has('json') ? JSON.stringify(report, null, 2) : nextText(report));
    return;
  }
  const [verb, ...rest] = words;
  if (verb === 'new') {
    const need = (/** @type {string} */ name, /** @type {string} */ hint) => {
      const value = flags.get(name);
      if (value === undefined) die(`request new needs --${name}: ${hint}`);
      return value;
    };
    const classification = need('class', CLASSES.join(', '));
    const created = createRecord(root, {
      title: need('title', 'what was asked, in a line'),
      classification,
      disposition: need('disposition', 'where it landed: PD, REQ ids, OQ, ESC, or why declined or deferred'),
      request: need('request', "the owner's words"),
      date: flags.get('date'),
      notes: flags.get('notes'),
    });
    console.log(`${created.id}\n${created.path}`);
  } else if (verb === 'list') {
    const source = flags.get('source') ?? 'all';
    if (source !== 'new' && source !== 'legacy' && source !== 'all') die('--source is new, legacy or all');
    const result = listing({ records: readRecords(root), legacy: readLegacyRows(root), source, classification: flags.get('class'), since: flags.get('since'), words: rest, limit });
    if (flags.has('json')) json(result);
    else {
      for (const e of result.entries) console.log(entryLine(e));
      console.log(`${result.entries.length} of ${result.total} shown${result.total > result.entries.length ? ' (--limit=N for more)' : ''}`);
    }
  } else if (verb === 'show') {
    if (rest[0] === undefined) die('request show needs an identifier');
    const want = rest[0].toUpperCase();
    if (REQUEST_ID.test(want)) {
      if (!existsSync(join(root, RECORD_DIR, fileNameOf(want)))) die(`${want} has no record in ${RECORD_DIR}/`);
      process.stdout.write(readRecord(root, fileNameOf(want)));
    } else {
      const row = readLegacyRows(root).find((r) => r.number === Number(/^(?:R-)?(\d{1,3})$/.exec(want)?.[1]));
      if (row === undefined) die(`${want} is neither an RQ- identifier nor a row of the frozen log (R-001 to R-160)`);
      console.log(`${row.id}  ${row.date}  ${row.classification}\n\n${row.request}\n\nDisposition: ${row.disposition}\n\n(docs/product/requests.md#r-${String(row.number).padStart(3, '0')}, frozen)`);
    }
  } else die('request takes new, list or show');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const { words, flags } = parseArgs(process.argv.slice(2));
  if (words[0] === 'affected') words[0] = 'path';
  if (words[0] === 'search') words[0] = 'find';
  const command = ['show', 'find', 'path', 'request', 'next'].includes(words[0] ?? '') ? words.shift() : undefined;
  if (words.length === 0) die(USAGE);
  if (command === 'request' || command === 'next') {
    runRegisters(root, command, words, flags);
  } else {
    const limit = flags.has('limit') ? Number(flags.get('limit')) : undefined;
    if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) die('--limit takes a positive integer');
    /** @type {Awaited<ReturnType<typeof readTree>>} */
    let tree;
    try {
      // A stale line number or missing directive changes the meaning of a lookup.
      execFileSync(process.execPath, [join(root, 'tools', 'symbol-artifact', 'generate.mjs')], {
        cwd: root, env: { ...process.env, SYMBOLS_QUIET: '1' }, stdio: ['ignore', 'ignore', 'inherit'],
      });
      tree = await readTree(root);
    } catch (error) {
      die(error instanceof Error ? error.message : String(error));
    }
    const spec = openSpec({
      requirements: tree.requirements,
      directives: tree.directives,
      files: tree.files,
      specText: (file) => readFileSync(join(root, 'docs', 'spec', file), 'utf8'),
      directiveText: (file) => readFileSync(join(root, 'docs', 'product', file), 'utf8'),
    });
    const first = words[0] ?? '';
    const mode = command ?? (ID_FORM.test(first.toUpperCase()) ? 'show' : /[\\/]/.test(first) || spec.scanned(first.replace(/\\/g, '/')) ? 'path' : 'find');
    const print = (/** @type {unknown} */ data, /** @type {string} */ text) => console.log(flags.has('json') ? JSON.stringify(data, null, 2) : text);
    if (mode === 'show') {
      const data = spec.show(first.toUpperCase());
      if (data === undefined) die(`${first.toUpperCase()} is not defined. \`spec find <words>\` searches the text.`);
      print(data, showText(data, { all: flags.has('all') }));
    } else if (mode === 'path') {
      const data = spec.forPath(first, { limit });
      print(data, pathText(data));
    } else {
      const data = spec.find(words, { domain: flags.get('domain'), limit });
      print(data, findText(data));
    }
  }
}
