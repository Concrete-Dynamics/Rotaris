// @ts-check
// The requirement-symbol artifact (ADR-0040 #4, ADR-0056): a TypeScript module
// generated from docs/spec so that a requirement identifier cited in code is a
// typed reference, and a withdrawn one warns at every reference (REQ-TRACE-181,
// at editor level through JSDoc @deprecated).
//
// It also generates the product-directive symbols from docs/product/directives.md, the register's index, and the
// one file per entry beside it in docs/product/directives/ (tools/record-parts.mjs).
// A directive governs over every requirement it names (docs/product/README.md), so
// the artifact carries the disposition both ways: PD.supersedes / narrows / extends
// list what each directive reaches, and SUPERSEDED_BY / NARROWED_BY / EXTENDED_BY
// answer the question a reader of code actually has — "is the requirement I am about
// to cite still the thing that governs?" A superseded requirement is marked
// @deprecated for the same reason a withdrawn one is: prose nobody parses is prose
// that drifts.
//
// OQ-237 (GV1, ruled under R-072): SUPERSEDED_BY holds one directive per requirement, because two
// replacements leave no governing text. NARROWED_BY and EXTENDED_BY hold a list each: two narrowings
// that state disjoint cases leave the requirement governing outside both, and two extensions displace
// nothing. This held one directive per verb until 2026-10-13, and the builds that met it wrote a
// narrowing under Extends, or left a requirement out, to get past it
// (docs/archive/defects/a-requirement-two-directives-narrow-can-name-only-one-so-the-second-is-recorded-under-another-verb.md).
//
// Shared by the build (ensure.mjs, when the artifact is absent) and by vitest's globalSetup, so the two cannot drift.

import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { partsOf } from '../record-parts.mjs';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
// The definition shapes and the files they are read from, shared with the archive's specification kind (R-092,
// tools/archive/spec.mjs), which leaves every definition where this generator finds it and so must not drift from it.
import { BULLET, HEADING, SECTION, WITHDRAWN, specFiles as specFilesOf } from './definitions.mjs';
// REQ-TRACE-061 / REQ-TRACE-502 (OQ-41): the artifact is replaced atomically, under the requirement's ladder.
import { replaceAtomically } from './replace.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const specDir = join(repo, 'docs', 'spec');
const directivesFile = join(repo, 'docs', 'product', 'directives.md');
const outDir = join(repo, 'packages', 'kernel', 'src', 'generated');
const outFile = join(outDir, 'requirements.ts');

/** @type {Map<string, {domain: string, file: string, line: number, withdrawn: boolean}>} */
const ids = new Map();
// A domain over the document budget is an index at `NN-<domain>.md` and its parts in `NN-<domain>/` (since 2026-10-26,
// tools/record-parts.mjs; a part over the budget is split the same way and read at that depth); each is read in order,
// and `file` names the one that defines the identifier. Nothing under
// docs/archive/ is read: the archive defines no identifier (definitions.mjs).
const specFiles = specFilesOf(specDir);
for (const file of specFiles) {
  // A checkout under core.autocrlf=true (a git worktree on Windows) carries CRLF; `.` never matches `\r`, so a
  // split on `\n` alone left every definition unmatched and wrote an EMPTY artifact without a word (Part N found it).
  const lines = readFileSync(join(specDir, file), 'utf8').split(/\r?\n/);
  lines.forEach((line, i) => {
    const m = BULLET.exec(line) ?? HEADING.exec(line) ?? SECTION.exec(line);
    if (!m?.[1]) return;
    const id = m[1];
    if (ids.has(id)) return; // first definition wins; duplicates are the registrar's problem
    const domain = id.split('-')[1] ?? '';
    ids.set(id, { domain, file, line: i + 1, withdrawn: WITHDRAWN.test(m[2] ?? '') });
  });
}

const sorted = [...ids.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
const withdrawn = sorted.filter(([, v]) => v.withdrawn).length;
// An empty artifact is never right: the corpus defines thousands of identifiers, and code cites them by name.
if (sorted.length === 0) throw new Error(`symbol artifact: no requirement identifier was found under ${specDir}; the artifact was not written`);

// --- product directives -------------------------------------------------------
// The same three definition shapes, one prefix along. Unlike the corpus, zero is a
// legitimate answer: the register starts empty and stays that way until the owner
// decides something.
const PD_BULLET = /^-\s+\*\*(PD-[A-Z]+-\d+)\*\*(.*)$/;
const PD_HEADING = /^\*\*(PD-[A-Z]+-\d+)\*\*\s*[—:](.*)$/;
const PD_SECTION = /^#{2,5}\s+(PD-[A-Z]+-\d+)(.*)$/;
const DISPOSITION = /^>?\s*\*\*(Supersedes|Narrows|Extends|New):\*\*\s*(.*)$/;
const RETIRED = /^PD-(TUI|CLI)-/; // domains 17 and 18 are closed here as they are in the corpus

/** @type {Map<string, {domain: string, file: string, line: number, withdrawn: boolean, stated: boolean, statedNew: boolean, supersedes: string[], narrows: string[], extends: string[], text: string[]}>} */
const directives = new Map();
const registerFiles = existsSync(directivesFile) ? [directivesFile, ...partsOf(directivesFile)] : [];
for (const registerFile of registerFiles) {
  // The file as the generated artifact names it, relative to docs/product: `directives.md` or `directives/pd-….md`.
  const file = relative(dirname(directivesFile), registerFile).split(sep).join('/');
  const lines = readFileSync(registerFile, 'utf8').split(/\r?\n/);
  // Each entry's file holds that entry alone: an entry's text ends with its file, and a disposition before any
  // directive in a file is one with no directive.
  /** @type {string | null} */
  let current = null;
  // The register carries its own entry template inside an HTML comment. Parsing it would
  // mint a directive nobody wrote, against identifiers chosen to read well in an example.
  let inComment = false;
  // The `New:` line being read, whose blockquote continuation lines belong to it: an identifier on any of them is
  // refused like one on the line itself.
  /** @type {number | null} */
  let newLine = null;
  // Whether the lines being read still belong to the current directive's entry text (OQ-237's pair rule reads it).
  let entryOpen = false;
  /**
   * @param {string} text
   * @param {number} at
   */
  const refuseNamedInNew = (text, at) => {
    const named = text.match(/REQ-[A-Z]+-\d+/g);
    if (named) {
      throw new Error(
        `symbol artifact: ${current}'s "New" disposition (docs/product/${file}:${at}) names ${named.join(', ')}; New is used alone and names no identifier — a requirement the directive reaches goes under Supersedes, Narrows or Extends (OQ-222)`,
      );
    }
  };
  lines.forEach((line, i) => {
    if (inComment) {
      if (line.includes('-->')) inComment = false;
      return;
    }
    if (line.includes('<!--') && !line.includes('-->')) {
      inComment = true;
      return;
    }
    if (newLine !== null) {
      if (/^>/.test(line) && !DISPOSITION.test(line)) {
        refuseNamedInNew(line, i + 1);
        return;
      }
      newLine = null;
    }
    const m = PD_BULLET.exec(line) ?? PD_HEADING.exec(line) ?? PD_SECTION.exec(line);
    if (m?.[1]) {
      const id = m[1];
      if (RETIRED.test(id)) {
        throw new Error(`symbol artifact: ${id} (docs/product/${file}:${i + 1}) is in a retired domain; PD-TUI and PD-CLI are closed`);
      }
      if (directives.has(id)) {
        throw new Error(`symbol artifact: ${id} is defined twice in docs/product/ (again at ${file}:${i + 1}); identifiers are never reused`);
      }
      current = id;
      entryOpen = true;
      directives.set(id, {
        domain: id.split('-')[1] ?? '',
        file,
        line: i + 1,
        withdrawn: WITHDRAWN.test(m[2] ?? ''),
        // Whether the directive stated a disposition at all, which "New" does while naming
        // nothing. Counting the identifiers alone would refuse every directive that displaces
        // nothing — the first execution of this generator did exactly that.
        stated: false,
        statedNew: false,
        supersedes: [],
        narrows: [],
        extends: [],
        // The entry's own text, from its heading to the next directive's: where a second narrowing of one
        // requirement is looked for the identifier of the first (OQ-237).
        text: [line],
      });
      return;
    }
    // An entry's text ends at any heading of level 1 to 3 that opens no directive: a section heading and the introduction
    // under it belong to no entry, so a mention there cannot satisfy the pair rule below (fin36; until then the last entry
    // before a section took the section's introduction,
    // docs/archive/defects/a-directives-entry-text-runs-past-a-section-heading-into-the-next-sections-introduction.md).
    if (/^#{1,3}\s/.test(line)) entryOpen = false;
    if (current && entryOpen) directives.get(current)?.text.push(line);
    const d = DISPOSITION.exec(line);
    if (!d) return;
    if (!current) {
      throw new Error(`symbol artifact: a "${d[1]}" disposition at docs/product/${file}:${i + 1} precedes any directive`);
    }
    const entry = directives.get(current);
    if (!entry) return;
    entry.stated = true;
    if (d[1] === 'New') {
      // Names no identifier, by definition (docs/product/README.md, "The shape of an entry"). This used to return
      // without looking, so PD-LIBRARY-002's `New:` line naming REQ-LIBRARY-017 reached no register while the note at
      // that requirement read "Extended by" (OQ-222; the-symbol-generator-drops-an-identifier-written-on-a-new-line).
      refuseNamedInNew(d[2] ?? '', i + 1);
      entry.statedNew = true;
      newLine = i + 1;
      return;
    }
    const named = (d[2] ?? '').match(/REQ-[A-Z]+-\d+/g) ?? [];
    if (named.length === 0) {
      throw new Error(`symbol artifact: ${current}'s "${d[1]}" disposition (docs/product/${file}:${i + 1}) names no requirement identifier`);
    }
    const key = d[1] === 'Supersedes' ? 'supersedes' : d[1] === 'Narrows' ? 'narrows' : 'extends';
    entry[key].push(...named);
  });
}

// Every disposition is checked against the corpus. A typo here would otherwise produce a
// directive that reaches nothing and a requirement that still silently governs — the exact
// failure the back-pointer discipline exists to prevent, and the one a reader cannot see.
/** @type {Map<string, string>} */
const supersededBy = new Map();
/** @type {Map<string, string[]>} */
const narrowedBy = new Map();
/** @type {Map<string, string[]>} */
const extendedBy = new Map();
for (const [id, v] of directives) {
  const where = `docs/product/${v.file}:${v.line}`;
  if (!v.stated && !v.withdrawn) {
    throw new Error(`symbol artifact: ${id} (${where}) states no disposition; every directive names what it supersedes, narrows or extends, or declares itself New`);
  }
  if (v.statedNew && v.supersedes.length + v.narrows.length + v.extends.length > 0) {
    throw new Error(`symbol artifact: ${id} (${where}) declares itself New beside another disposition; New means nothing is displaced and is used alone (OQ-222)`);
  }
  for (const [verb, list] of /** @type {const} */ ([
    ['supersedes', v.supersedes],
    ['narrows', v.narrows],
    ['extends', v.extends],
  ])) {
    for (const req of list) {
      const target = ids.get(req);
      if (!target) throw new Error(`symbol artifact: ${id} ${verb} ${req} (${where}), which docs/spec does not define`);
      if (target.withdrawn) throw new Error(`symbol artifact: ${id} ${verb} ${req} (${where}), which is withdrawn in place and carries no behaviour`);
      if (verb === 'supersedes') {
        // Two replacements of one requirement leave no text that governs: this refusal is the one the rule was for.
        const held = supersededBy.get(req);
        if (held && held !== id) throw new Error(`symbol artifact: ${req} is ${verb} by both ${held} and ${id} (${where}); precedence must be unambiguous`);
        supersededBy.set(req, id);
        continue;
      }
      const into = verb === 'narrows' ? narrowedBy : extendedBy;
      const held = into.get(req) ?? [];
      if (!held.includes(id)) into.set(req, [...held, id]);
    }
  }
}
for (const req of supersededBy.keys()) {
  // A requirement cannot both stop governing and keep governing in the narrowed case, nor stop governing and still
  // govern in full beside an extension (OQ-237).
  if (narrowedBy.has(req)) throw new Error(`symbol artifact: ${req} is both superseded by ${supersededBy.get(req)} and narrowed by ${narrowedBy.get(req)?.join(', ')}`);
  if (extendedBy.has(req)) throw new Error(`symbol artifact: ${req} is both superseded by ${supersededBy.get(req)} and extended by ${extendedBy.get(req)?.join(', ')}`);
}
// OQ-237: two directives narrowing one requirement state disjoint cases, and at least one of the pair names the other in
// its own entry, so a reader of either reaches both. Which one comes later cannot be read from the register's order, which
// follows the domain, so either direction answers. Extends carries no such rule: nothing is displaced.
/** @param {string} id */
const entryText = (id) => directives.get(id)?.text.join('\n') ?? '';
/** @param {string} text @param {string} id */
const names = (text, id) => new RegExp(`(^|[^A-Z0-9-])${id}(?![0-9])`).test(text);
for (const [req, list] of narrowedBy) {
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = /** @type {string} */ (list[i]);
      const b = /** @type {string} */ (list[j]);
      if (!names(entryText(a), b) && !names(entryText(b), a)) {
        throw new Error(
          `symbol artifact: ${req} is narrowed by both ${a} and ${b}, and neither entry names the other; two narrowings of one requirement must name each other and state disjoint cases, and an overlapping case is a revision of the earlier directive (OQ-237)`,
        );
      }
    }
  }
}
/** @param {string[]} list */
const sortedList = (list) => [...list].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

const directivesSorted = [...directives.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
const directivesWithdrawn = directivesSorted.filter(([, v]) => v.withdrawn).length;

/** @param {Map<string, string>} m */
const emitMap = (m) =>
  [...m.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([req, pd]) => `  '${req}': '${pd}',\n`)
    .join('');

/** @param {Map<string, string[]>} m */
const emitLists = (m) =>
  [...m.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([req, pds]) => `  '${req}': [${sortedList(pds).map((pd) => `'${pd}'`).join(', ')}],\n`)
    .join('');

let src = `// GENERATED by tools/symbol-artifact/generate.mjs from docs/spec and docs/product — do not edit.
// ${sorted.length} requirement identifiers, ${withdrawn} withdrawn in place.
// ${directivesSorted.length} product directives, ${directivesWithdrawn} withdrawn in place.

export type RequirementId = keyof typeof REQ;

export interface RequirementSymbol {
  readonly id: string;
  readonly domain: string;
  readonly file: string;
  readonly line: number;
  readonly withdrawn: boolean;
}

export const REQ = {
`;
for (const [id, v] of sorted) {
  const pd = supersededBy.get(id);
  if (v.withdrawn) src += `  /** @deprecated Withdrawn in place — REQ-TRACE-181. */\n`;
  else if (pd) src += `  /** @deprecated Superseded by ${pd} — docs/product/directives.md. Cite the directive, not this. */\n`;
  else {
    // Every directive under every verb (OQ-237): an else-if here once hid an extension behind a narrowing.
    const narrowing = sortedList(narrowedBy.get(id) ?? []);
    const extending = sortedList(extendedBy.get(id) ?? []);
    if (narrowing.length > 0 && extending.length > 0) {
      src += `  /** Narrowed by ${narrowing.join(', ')}; extended by ${extending.join(', ')} — docs/product/directives.md. It governs outside the cases the narrowing names. */\n`;
    } else if (narrowing.length > 0) {
      src += `  /** Narrowed by ${narrowing.join(', ')} — docs/product/directives.md. ${narrowing.length > 1 ? 'Each governs in the case it names.' : 'It governs in the case it names.'} */\n`;
    } else if (extending.length > 0) {
      src += `  /** Extended by ${extending.join(', ')} — docs/product/directives.md. This still governs in full. */\n`;
    }
  }
  src += `  '${id}': { id: '${id}', domain: '${v.domain}', file: '${v.file}', line: ${v.line}, withdrawn: ${v.withdrawn} },\n`;
}
src += `} as const satisfies Record<string, RequirementSymbol>;

export const REQUIREMENT_COUNT = ${sorted.length};
export const WITHDRAWN_COUNT = ${withdrawn};

/**
 * Product directives (docs/product/README.md). A directive governs over every requirement it
 * names, per identifier and never wholesale.
 */
export type DirectiveId = keyof typeof PD;

export interface DirectiveSymbol {
  readonly id: string;
  readonly domain: string;
  readonly file: string;
  readonly line: number;
  readonly withdrawn: boolean;
  /** Requirements this directive replaces. They no longer govern. */
  readonly supersedes: readonly string[];
  /** Requirements that still govern, except in the case this directive names. */
  readonly narrows: readonly string[];
  /** Requirements that still govern in full; this directive adds behaviour beside them. */
  readonly extends: readonly string[];
}

export const PD = {
`;
for (const [id, v] of directivesSorted) {
  if (v.withdrawn) src += `  /** @deprecated Withdrawn in place. */\n`;
  const lists = `supersedes: [${v.supersedes.map((r) => `'${r}'`).join(', ')}], narrows: [${v.narrows.map((r) => `'${r}'`).join(', ')}], extends: [${v.extends.map((r) => `'${r}'`).join(', ')}]`;
  src += `  '${id}': { id: '${id}', domain: '${v.domain}', file: '${v.file}', line: ${v.line}, withdrawn: ${v.withdrawn}, ${lists} },\n`;
}
src += `} as const satisfies Record<string, DirectiveSymbol>;

export const DIRECTIVE_COUNT = ${directivesSorted.length};

/** Requirement → the directive that replaced it. Citing the key in code is a defect. */
export const SUPERSEDED_BY = {
${emitMap(supersededBy)}} as const satisfies Partial<Record<RequirementId, DirectiveId>>;

/**
 * Requirement → the directives that carved a case out of it, sorted. All govern, each in the case it names, and the
 * requirement outside all of them; read the directives first (OQ-237: their cases are disjoint).
 */
export const NARROWED_BY = {
${emitLists(narrowedBy)}} as const satisfies Partial<Record<RequirementId, readonly DirectiveId[]>>;

/** Requirement → the directives that added behaviour beside it, sorted. The requirement is untouched. */
export const EXTENDED_BY = {
${emitLists(extendedBy)}} as const satisfies Partial<Record<RequirementId, readonly DirectiveId[]>>;
`;

mkdirSync(outDir, { recursive: true });
const unchanged = existsSync(outFile) && readFileSync(outFile, 'utf8') === src;
if (!unchanged) replaceAtomically(outFile, src);
if (!process.env.SYMBOLS_QUIET) {
  console.log(
    `symbol artifact: ${sorted.length} identifiers (${withdrawn} withdrawn), ${directivesSorted.length} directives (${supersededBy.size} superseded, ${narrowedBy.size} narrowed, ${extendedBy.size} extended) → ${outFile}${unchanged ? ' (unchanged)' : ''}`,
  );
}
