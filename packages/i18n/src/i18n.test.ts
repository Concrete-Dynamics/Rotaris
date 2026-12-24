import { afterAll, afterEach, describe, expect, it } from 'vitest';
import en from './catalogues/en.json' with { type: 'json' };
import type { currentLanguage, MessageId} from './index.js';
import { formatDate, formatNumber, languagesOffered, onLanguageChange, onMissingMessage, registerCatalogue, resolveLanguage, rich, setLanguage, setTimeZone, t } from './index.js';

const [english, pseudo] = languagesOffered(true) as [ReturnType<typeof currentLanguage>, ReturnType<typeof currentLanguage>];
const french = { tag: 'fr', label: 'Français', numbers: 'fr-FR', dates: 'fr-FR', direction: 'ltr' } as const;
/** A message of this test's own, laid over the default catalogue so that no product message is this file's to keep. */
const messages = en as unknown as Record<string, string>;
const PLAIN = 'test.plain' as MessageId;
const FILES = 'test.files' as MessageId;
messages[PLAIN] = "This agent's window";
messages[FILES] = 'In {place}: {n} {n, plural, one {file} other {files}} <kept>';

afterEach(() => { setLanguage(english); registerCatalogue('fr', null); onMissingMessage(() => {}); setTimeZone(undefined); });
afterAll(() => { delete messages[PLAIN]; delete messages[FILES]; });

describe('the catalogues (PD-SHELL-024)', () => {
  it('formats plurals, keeps apostrophes and tags as text, and groups no digit the message did not ask for', () => {
    expect(t(PLAIN)).toBe("This agent's window");
    expect(t(FILES, { place: 'src', n: 1 })).toBe('In src: 1 file <kept>');
    expect(t(FILES, { place: 'src', n: 1200 })).toBe('In src: 1200 files <kept>');
  });
  it('gives the pieces back in order where a value is an element', () => {
    const element = { tag: 'code' };
    expect(rich(FILES, { place: element, n: 2 })).toEqual(['In ', element, ': 2 files <kept>']);
  });
  it('changes language while running, tells its readers, and formats numbers and dates by it', () => {
    let told = 0;
    const end = onLanguageChange(() => { told += 1; });
    const at = new Date('2026-12-24T23:30:00Z');
    setTimeZone('UTC');
    expect([formatNumber(12480), formatDate(at, { day: 'numeric', month: 'long' })]).toEqual(['12,480', '24 December']);
    registerCatalogue('fr', { [PLAIN]: 'La fenêtre' });
    setLanguage(french);
    expect([t(PLAIN), told, formatDate(at, { day: 'numeric', month: 'long' })]).toEqual(['La fenêtre', 1, '24 décembre']);
    setTimeZone('Asia/Tokyo');
    expect(formatDate(at, { day: 'numeric' })).toBe('25');
    end();
  });
  it('draws a missing message in English and reports it once, never as its id', () => {
    const reports: string[] = [];
    onMissingMessage((id, language) => reports.push(`${language} ${id}`));
    registerCatalogue('fr', {});
    setLanguage(french);
    expect([t(PLAIN), t(PLAIN)]).toEqual(["This agent's window", "This agent's window"]);
    expect(reports).toEqual([`fr ${PLAIN}`]);
  });
  it('makes the pseudo-language from English: longer, bracketed, values and plurals intact', () => {
    setLanguage(pseudo);
    expect(t(FILES, { place: 'src', n: 1 })).toMatch(/^\[Îñ src: 1 ƒîļé <ķéþţ>·+\]$/);
    expect(formatNumber(12480)).toBe('12.480');
  });
  it('resolves a stored choice, then the operating system, then English', () => {
    const offered = [english, pseudo, french];
    expect(resolveLanguage('fr', ['en-US'], offered).tag).toBe('fr');
    expect(resolveLanguage('system', ['de-DE', 'fr-CA'], offered).tag).toBe('fr');
    expect(resolveLanguage('gone', ['de-DE'], offered).tag).toBe('en');
    expect(resolveLanguage(undefined, ['en-XA'], offered).tag).toBe('en');
    expect(languagesOffered(false).map((l) => l.tag)).toEqual(['en']);
  });
});
