/**
 * PD-SHELL-024: the message catalogues and the code that reads them agree. `pnpm lint` fails on:
 *   - an id the English catalogue lacks, and a message no code reads;
 *   - a call whose id is not written out, which neither this gate nor a translator could follow;
 *   - a call whose parameters are not the placeholders of its message;
 *   - a message read at module scope, which would keep the language the process started in;
 *   - text written into a drawing file: JSX text, or the text of an attribute a person reads or hears;
 *   - a further language's message that English lacks, or whose placeholders differ from English's;
 *   - a parenthesised plural marker in a message (REQ-SHELL-044; `check-plural-markers.mjs` reads the source alone).
 * Only the UI layer is translated: logs, errors, what a model reads and the text other processes send stay English literals.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';

// The formatter the product uses, from the package that depends on it.
/** @type {typeof import('intl-messageformat')} */
const { IntlMessageFormat } = createRequire(join(import.meta.dirname, '../packages/i18n/package.json'))('intl-messageformat');

/** ICU's element types that name no value. */
const LITERAL = 0;
const POUND = 7;
const READERS = new Set(['t', 'message', 'rich']);
const DRAWN_ATTRIBUTES = new Set(['aria-label', 'aria-description', 'aria-valuetext', 'aria-roledescription', 'title', 'placeholder', 'alt', 'label', 'hint']);
const DRAWING = [/^packages\/ui\//, /^apps\/desktop\/src\/renderer\//];
/** Drawing files that no person using the product sees. */
const HARNESS = [/RowProof/, /proof-entry/, /\/fixtures\//];
/** Text that is the same in every language: names, keys, code and requirement ids. */
const NAMES = /^(?:Rotaris(?: ACP| Cloud)?|GitHub|Enter|Escape|Esc|Tab|Shift|Ctrl|Alt|[A-Z]{2,}(?:-[A-Z0-9]+)*|[a-z][\w-]*(?:[._/:][\w./:*-]*)+|https?:\/\/\S+|v|x|s|ms)$/;

/** @param {string} text the placeholders of an ICU message, in the plural and select options as well */
export function placeholders(text) {
  /** @type {Set<string>} */
  const names = new Set();
  const walk = (/** @type {readonly any[]} */ elements) => {
    for (const e of elements) {
      if (e.type !== LITERAL && e.type !== POUND) names.add(String(e.value));
      if (e.options) for (const o of Object.values(e.options)) walk(/** @type {any} */ (o).value);
    }
  };
  walk(new IntlMessageFormat(text, 'en', undefined, { ignoreTag: true }).getAst());
  return names;
}

/**
 * What one source file does with messages, and what is wrong with it by itself.
 * @param {string} text
 * @param {string} file repository-relative, with forward slashes
 * @param {Readonly<Record<string, string>>} catalogue
 */
export function readSource(text, file, catalogue) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  /** @type {string[]} */
  const faults = [];
  /** @type {Set<string>} */
  const used = new Set();
  const imported = new Set();
  for (const s of source.statements) {
    if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier) || s.moduleSpecifier.text !== '@rotaris/i18n') continue;
    const named = s.importClause?.namedBindings;
    if (named && ts.isNamedImports(named)) for (const e of named.elements) if (READERS.has((e.propertyName ?? e.name).text)) imported.add(e.name.text);
  }
  const fault = (/** @type {ts.Node} */ node, /** @type {string} */ what) => faults.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${what}`);
  const atModuleScope = (/** @type {ts.Node} */ node) => { for (let p = node.parent; p; p = p.parent) if (ts.isFunctionLike(p)) return false; return true; };
  const use = (/** @type {ts.Node} */ node, /** @type {string} */ id, /** @type {ts.Expression | undefined} */ values) => {
    used.add(id);
    const message = catalogue[id];
    if (message === undefined) { fault(node, `no message ${id}`); return; }
    const wants = placeholders(message);
    if (values !== undefined && !ts.isObjectLiteralExpression(values)) return;
    const given = new Set();
    for (const p of values?.properties ?? []) { if (ts.isSpreadAssignment(p)) return; given.add(p.name?.getText().replace(/^['"]|['"]$/g, '')); }
    for (const w of wants) if (!given.has(w)) fault(node, `${id} needs {${w}}`);
    for (const g of given) if (!wants.has(g)) fault(node, `${id} has no {${g}}`);
  };
  const drawing = file.endsWith('.tsx') && DRAWING.some((r) => r.test(file)) && !HARNESS.some((r) => r.test(file));
  const isText = (/** @type {string} */ s) => { const words = s.replace(/&\w+;/g, ' ').trim(); return /[A-Za-z]{2}/.test(words) && !NAMES.test(words); };
  const visit = (/** @type {ts.Node} */ node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && imported.has(node.expression.text)) {
      const id = node.arguments[0];
      if (id && ts.isStringLiteral(id)) use(node, id.text, node.arguments[1]);
      else if (file !== 'packages/ui/src/i18n.tsx') fault(node, 'a message id is written out where it is read');
      if (atModuleScope(node)) fault(node, 'a message read at module scope keeps the first language; read it in a function or a getter');
    }
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && node.tagName.getText() === 'Msg') {
      /** @type {Record<string, ts.JsxAttributeValue | undefined>} */
      const given = {};
      for (const a of node.attributes.properties) if (ts.isJsxAttribute(a)) given[a.name.getText()] = a.initializer;
      const { id, values } = given;
      if (id && ts.isStringLiteral(id)) use(node, id.text, values && ts.isJsxExpression(values) ? values.expression : undefined);
      else fault(node, 'a message id is written out where it is read');
    }
    if (drawing && ts.isJsxText(node) && isText(node.text)) fault(node, `text outside the catalogue: ${node.text.trim().slice(0, 60)}`);
    if (drawing && ts.isJsxAttribute(node) && DRAWN_ATTRIBUTES.has(node.name.getText()) && node.initializer) {
      const value = ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer;
      if (value && ts.isStringLiteralLike(value) && isText(value.text)) fault(node, `text outside the catalogue: ${value.text.slice(0, 60)}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { used, faults };
}

/** @param {string} root */
export function check(root) {
  const directory = join(root, 'packages/i18n/src/catalogues');
  const read = (/** @type {string} */ name) => /** @type {Record<string, string>} */ (JSON.parse(readFileSync(join(directory, name), 'utf8')));
  const english = read('en.json');
  /** @type {string[]} */
  const faults = [];
  /** @type {Set<string>} */
  const used = new Set();
  const walk = (/** @type {string} */ dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(path); continue; }
      if (!/\.tsx?$/.test(e.name) || /\.test(-support)?\.tsx?$|\.d\.ts$/.test(e.name)) continue;
      const found = readSource(readFileSync(path, 'utf8'), relative(root, path).split(sep).join('/'), english);
      for (const id of found.used) used.add(id);
      faults.push(...found.faults);
    }
  };
  for (const name of readdirSync(join(root, 'packages'))) { try { walk(join(root, 'packages', name, 'src')); } catch (cause) { if (/** @type {{ code?: string }} */ (cause).code !== 'ENOENT') throw cause; } }
  walk(join(root, 'apps/desktop/src'));
  for (const [id, text] of Object.entries(english)) {
    if (!used.has(id)) faults.push(`en.json: no code reads ${id}`);
    if (/[A-Za-z]\((?:s|es|ies)\)/.test(text)) faults.push(`en.json: ${id} carries a parenthesised plural marker (REQ-SHELL-044)`);
  }
  for (const name of readdirSync(directory)) {
    if (name === 'en.json') continue;
    for (const [id, text] of Object.entries(read(name))) {
      if (english[id] === undefined) { faults.push(`${name}: English has no ${id}`); continue; }
      if ([...placeholders(text)].sort().join() !== [...placeholders(english[id])].sort().join()) faults.push(`${name}: ${id} has other placeholders than English`);
    }
  }
  return { faults, messages: Object.keys(english).length };
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const { faults, messages } = check(join(import.meta.dirname, '..'));
  if (faults.length > 0) { console.error(faults.join('\n')); console.error(`check-catalogue: ${faults.length} faults`); process.exit(1); }
  console.log(`check-catalogue: ${messages} messages, every one read and every reader matched`);
}
