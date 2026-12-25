import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { check, placeholders, readSource } from './check-catalogue.mjs';

const catalogue = { 'a.files': '{n} {n, plural, one {file} other {{n} files in {place}}}', 'a.plain': "It's done" };
const faults = (body: string, file = 'packages/ui/src/View.tsx') => readSource(`import { t } from '@rotaris/i18n';\n${body}`, file, catalogue).faults.map((f) => f.replace(/^[^ ]+ /, ''));

describe('check-catalogue (PD-SHELL-024)', () => {
  it('passes over the repository', () => { expect(check(join(import.meta.dirname, '..')).faults).toEqual([]); }, 60_000);
  it('finds the placeholders inside plural options', () => { expect([...placeholders(catalogue['a.files'])]).toEqual(['n', 'place']); });
  it('names an unknown id, a parameter too few, one too many and an id that is not written out', () => {
    expect(faults("const f = () => t('a.gone');")).toEqual(['no message a.gone']);
    expect(faults("const f = () => t('a.files', { n: 1, where: 2 });")).toEqual(['a.files needs {place}', 'a.files has no {where}']);
    expect(faults('const f = (id) => t(id);')).toEqual(['a message id is written out where it is read']);
  });
  it('refuses a message read at module scope, and allows a getter there', () => {
    expect(faults("const LABEL = t('a.plain');")).toHaveLength(1);
    expect(faults("const X = { get label() { return t('a.plain'); } };")).toEqual([]);
  });
  it('refuses text drawn outside the catalogue in a drawing file alone, and lets names pass', () => {
    const body = 'const V = () => <p title="Close it">Hello there <b>Rotaris</b><code>runtime.permission_mode</code></p>;';
    expect(faults(body)).toEqual(['text outside the catalogue: Close it', 'text outside the catalogue: Hello there']);
    expect(faults("log('Hello there');", 'apps/desktop/src/main/x.ts')).toEqual([]);
  });
});
