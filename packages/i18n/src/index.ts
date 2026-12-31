import { IntlMessageFormat } from 'intl-messageformat';
import en from './catalogues/en.json' with { type: 'json' };
import { DEFAULT_LANGUAGE, PSEUDO_LANGUAGE, languagesOffered, type Language } from './languages.js';
import { pseudoText, pseudoWrap } from './pseudo.js';

export * from './languages.js';

/**
 * PD-SHELL-024 — the one way text reaches a screen. `t` looks a message up by its stable id in the running language's
 * catalogue and formats it by ICU MessageFormat's rules; `rich` does the same where a value is an element rather than
 * text. English is the default catalogue: a message another language lacks is drawn in English and reported once
 * through `onMissingMessage`, never drawn as its id.
 *
 * Text is resolved WHEN IT IS READ, so nothing at module scope may hold a result: a constant would keep the language
 * the process started in. `tools/check-catalogue.mjs` fails `pnpm lint` on one, on an id the catalogue lacks, on a
 * message no code reads and on a call whose parameters are not the message's.
 *
 * What stays English, as a literal: log lines, what a model reads, and the replies of the MCP and ACP surfaces, whose
 * readers are programs.
 */
export type MessageId = keyof typeof en;
export type MessageValue = string | number | boolean | Date | null | undefined;
type Catalogue = Readonly<Record<string, string>>;

const catalogues = new Map<string, Catalogue>([[DEFAULT_LANGUAGE, en]]);
const DEFAULT: Language = languagesOffered(false)[0]!;
let running: Language = DEFAULT;
let zone: string | undefined;
let missing: (id: string, language: string) => void = () => {};
const reported = new Set<string>();
const formatters = new Map<string, IntlMessageFormat | string>();
const readers = new Set<() => void>();

export const currentLanguage = (): Language => running;
/** Told after every change; the returned function ends it. The shape `useSyncExternalStore` wants. */
export const onLanguageChange = (reader: () => void): (() => void) => {
  readers.add(reader);
  return () => { readers.delete(reader); };
};
export const onMissingMessage = (report: (id: string, language: string) => void): void => { missing = report; };

export function setLanguage(next: Language): void {
  if (next.tag === running.tag) return;
  running = next;
  formatters.clear();
  for (const reader of readers) reader();
}

/** A further language's messages, or a test's: `null` takes them away. */
export function registerCatalogue(tag: string, messages: Catalogue | null): void {
  if (messages === null) catalogues.delete(tag);
  else catalogues.set(tag, messages);
  formatters.clear();
  reported.clear();
}

type Element = ReturnType<IntlMessageFormat['getAst']>[number];
/** ICU's literal node type; the parser's own enum is not re-exported by `intl-messageformat`. */
const LITERAL = 0;
const pseudoElements = (elements: readonly Element[]): Element[] => elements.map((e) => {
  if (Number(e.type) === LITERAL && 'value' in e) return { ...e, value: pseudoText(String(e.value)) };
  if (!('options' in e)) return e;
  return { ...e, options: Object.fromEntries(Object.entries(e.options).map(([k, o]) => [k, { ...o, value: pseudoElements(o.value) }])) };
});

/** A message without a placeholder is its text; the rest are parsed once per language. */
function formatterOf(id: MessageId): IntlMessageFormat | string {
  const held = formatters.get(id);
  if (held !== undefined) return held;
  let message = catalogues.get(running.tag)?.[id];
  let locale = running.numbers;
  if (message === undefined) {
    if (running.tag !== PSEUDO_LANGUAGE && !reported.has(id)) { reported.add(id); missing(id, running.tag); }
    message = en[id];
    if (running.tag !== PSEUDO_LANGUAGE) locale = DEFAULT.numbers;
  }
  let made: IntlMessageFormat | string;
  if (running.tag === PSEUDO_LANGUAGE) {
    const [open, close] = pseudoWrap(message.length);
    // English's plural rules with the pseudo-language's words.
    const parsed = new IntlMessageFormat(message, DEFAULT.numbers, undefined, { ignoreTag: true }).getAst();
    const literal = (value: string): Element => ({ type: LITERAL, value });
    made = new IntlMessageFormat([literal(open), ...pseudoElements(parsed), literal(close)], DEFAULT.numbers);
  } else {
    made = /[{']/.test(message) ? new IntlMessageFormat(message, locale, undefined, { ignoreTag: true }) : message;
  }
  formatters.set(id, made);
  return made;
}

/** The message `id` in the running language. */
export function t(id: MessageId, values?: Readonly<Record<string, MessageValue>>): string {
  const formatter = formatterOf(id);
  return typeof formatter === 'string' ? formatter : String(formatter.format(values));
}

/** The same where a value may be an element: the message's pieces in the language's own order. */
export function rich<T>(id: MessageId, values: Readonly<Record<string, MessageValue | T>>): readonly (string | T)[] {
  const formatter = formatterOf(id);
  if (typeof formatter === 'string') return [formatter];
  const made = formatter.format<T>(values);
  return Array.isArray(made) ? made : [made];
}

/** The time zone dates are written in: named by the host once, never `Intl`'s silent default at each call. */
export const setTimeZone = (name: string | undefined): void => { zone = name; };
export const timeZone = (): string => zone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone;

export const formatNumber = (n: number, options?: Intl.NumberFormatOptions): string => new Intl.NumberFormat(running.numbers, options).format(n);
export const formatDate = (at: Date | number, options: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat(running.dates, { timeZone: timeZone(), ...options }).format(at);
