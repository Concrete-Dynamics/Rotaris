/**
 * The first-launch theme question answered in a scratch profile's preference store (`theme-answered.mjs`). The pull
 * request's Linux proof job (2026-12-16) found six proofs red behind the unanswered dialog; what each reads is the
 * product's own store, so the answer is read back here through `PreferenceStore`, as the launch reads it.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PreferenceStore } from '@rotaris/platform';
import { answerThemeQuestion, THEME_CHOSEN } from './theme-answered.mjs';

const scratch: string[] = [];
const profile = () => { const dir = mkdtempSync(join(tmpdir(), 'theme-answered-')); scratch.push(dir); return dir; };
afterEach(() => { for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe('answerThemeQuestion — the first-launch theme question answered before a proof launch', () => {
  it('a store that does not exist yet is made, and the product reads the question as answered', () => {
    const preferences = join(profile(), 'preferences');
    expect(new PreferenceStore(preferences).read(THEME_CHOSEN)).toBe(false);
    const file = answerThemeQuestion(preferences);
    expect(file).toBe(join(preferences, 'preferences.json'));
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ [THEME_CHOSEN]: true });
    expect(new PreferenceStore(preferences).read(THEME_CHOSEN)).toBe(true);
  });

  it('keeps what a scenario stored there, and stores nothing else', () => {
    const preferences = join(profile(), 'preferences');
    mkdirSync(preferences, { recursive: true });
    writeFileSync(join(preferences, 'preferences.json'), `${JSON.stringify({ 'workspace/lastOpened': '/scratch/a', [THEME_CHOSEN]: false }, null, 2)}\n`);
    answerThemeQuestion(preferences);
    expect(JSON.parse(readFileSync(join(preferences, 'preferences.json'), 'utf8'))).toEqual({ 'workspace/lastOpened': '/scratch/a', [THEME_CHOSEN]: true });
    const store = new PreferenceStore(preferences);
    expect(store.read('workspace/lastOpened')).toBe('/scratch/a');
    expect(store.read(THEME_CHOSEN)).toBe(true);
  });

  it.each([true, 'true'])('leaves an answered store (%j) byte for byte as it is', (answer) => {
    const preferences = join(profile(), 'preferences');
    mkdirSync(preferences, { recursive: true });
    const file = join(preferences, 'preferences.json');
    // The product's own serialisation, as a launch that wrote a preference leaves it.
    const written = `{\n  "${THEME_CHOSEN}": ${JSON.stringify(answer)},\n  "display/showReasoning": true\n}\n`;
    writeFileSync(file, written);
    const past = new Date('2026-01-01T00:00:00Z');
    utimesSync(file, past, past);
    answerThemeQuestion(preferences);
    expect(readFileSync(file, 'utf8')).toBe(written);
    expect(statSync(file).mtimeMs).toBe(past.getTime());
  });

  it.skipIf(process.platform === 'win32')('accepts a read-only store when the question is already answered', () => {
    const preferences = profile();
    const file = join(preferences, 'preferences.json');
    writeFileSync(file, JSON.stringify({ [THEME_CHOSEN]: true }), { mode: 0o400 });
    expect(answerThemeQuestion(preferences)).toBe(file);
  });

  it.skipIf(process.platform === 'win32')('does not create a missing store through a dangling link', () => {
    const preferences = profile();
    const target = join(preferences, 'absent.json');
    symlinkSync(target, join(preferences, 'preferences.json'));
    expect(() => answerThemeQuestion(preferences)).toThrow();
    expect(existsSync(target)).toBe(false);
  });

  it('refuses a store it cannot read, rather than replacing it with the answer alone', () => {
    const preferences = join(profile(), 'preferences');
    mkdirSync(preferences, { recursive: true });
    writeFileSync(join(preferences, 'preferences.json'), '{ not json');
    expect(() => answerThemeQuestion(preferences)).toThrow(SyntaxError);
    expect(readFileSync(join(preferences, 'preferences.json'), 'utf8')).toBe('{ not json');
  });
});
