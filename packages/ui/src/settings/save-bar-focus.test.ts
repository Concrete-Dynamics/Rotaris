import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { SettingsView } from '../SettingsView.js';
import { focusCellControl, focusPageHeading } from './ConfigSettings.js';

/**
 * After a Save that succeeded, and after Discard, the save bar's buttons leave the page with the edits they acted on, and
 * the focus they held would fall to the document. It goes to the page's heading instead, which takes focus from a script
 * and is no tab stop. This repository has no DOM in vitest: the seam is proven with a stand-in, the wiring by its source.
 */
describe('the save bar hands focus to the page heading (PD-CONFIG-012)', () => {
  const page = () => {
    const heading = { focus: vi.fn() };
    const body = { querySelector: vi.fn((selector: string) => (selector === 'h1' ? heading : null)) };
    const bar = { closest: vi.fn((selector: string) => (selector === '.settings__body' ? body : null)) };
    return { heading, bar: bar as unknown as Element };
  };

  it('focuses the h1 of the page the bar stands on', () => {
    const { heading, bar } = page();
    focusPageHeading(bar);
    expect(heading.focus).toHaveBeenCalledOnce();
  });

  it('does nothing when the bar is not mounted or stands on no page', () => {
    expect(() => focusPageHeading(null)).not.toThrow();
    expect(() => focusPageHeading({ closest: () => null } as unknown as Element)).not.toThrow();
  });

  it('focus is on the h1 after Save and after Discard, and stays after a Save that failed', () => {
    const source = readFileSync(fileURLToPath(new URL('./ConfigSettings.tsx', import.meta.url)), 'utf8');
    const bar = source.slice(source.indexOf('export function SaveBar('), source.indexOf('\n}\n', source.indexOf('export function SaveBar(')));
    expect(bar).toMatch(/if \(r\.ok\) focusPageHeading\(self\.current\);/);
    expect(bar).toMatch(/onClick=\{\(\) => \{ onDiscard\(\); focusPageHeading\(self\.current\); \}\}/);
    expect(bar).toMatch(/<div ref=\{self\} className="save-bar"/);
  });

  it('the page heading takes focus from a script and is no tab stop', () => {
    const html = renderToStaticMarkup(createElement(SettingsView, { session: null, workspace: null, onBackup: async () => ({ ok: true as const }), onRestore: async () => ({ ok: true as const }) }));
    expect(html).toMatch(/<header class="settings__head"><h1 class="display" tabindex="-1">/);
  });
});

/** Remove override and Undo unmount themselves on Models as on Personas; the focus goes to the cell's control first. */
describe('Remove override and Undo hand focus to the control they changed (PD-CONFIG-020, PD-CONFIG-011)', () => {
  it('focuses the control of the cell the button stands in, and does nothing outside a cell', () => {
    const picker = { focus: vi.fn() };
    const cell = { querySelector: vi.fn((selector: string) => (selector === '.settings__assignment-picker' ? picker : null)) };
    const button = { closest: vi.fn((selector: string) => (selector === 'td' ? cell : null)) };
    focusCellControl(button as unknown as Element, '.settings__assignment-picker');
    expect(picker.focus).toHaveBeenCalledOnce();
    expect(() => focusCellControl({ closest: () => null } as unknown as Element, '.settings__assignment-picker')).not.toThrow();
  });

  it('Models moves the focus before either change takes the button away', () => {
    const source = readFileSync(fileURLToPath(new URL('./ConfigSettings.tsx', import.meta.url)), 'utf8');
    for (const removed of ['true', 'false']) {
      expect(source).toContain(`onClick={(e) => { focusCellControl(e.currentTarget, '.settings__assignment-picker'); onChange({ kind: 'slotRemoval', slot, removed: ${removed} }); }}`);
    }
  });
});
