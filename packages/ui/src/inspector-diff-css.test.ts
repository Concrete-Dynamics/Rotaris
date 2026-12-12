import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DiffBlock } from './DiffBlock.js';

/**
 * PD-MONITOR-011: the diff paints. The block's lines are the adopted sheet's, and the two inks behind them stood in the
 * design MATERIAL alone (docs/design/mockup/rotaris-ui-mockup.dc.html) — no sheet the renderer loads carried
 * `--rt-diff-*`, so a diff drawn in the product rendered colourless although every rule for it was in place. This holds
 * the pair together: the classes the component writes are the ones the adopted sheet defines, every `--rt-diff-*` those
 * rules read is declared in the shell, and each declaration is a token or a mix of one, never a literal colour (the
 * repo-wide rule tools/check-theme-colours.mjs enforces).
 */
const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const ADOPTED = read('../../../docs/design/system/components.css');
const SHELL = read('./shell.css');

/** The declarations a selector gets, in every rule that names it; the stylesheets are the record of what paints. */
const bodies = (css: string, selector: string): string =>
  css.split('\n' + selector + ' {').slice(1).map((part) => part.slice(0, part.indexOf('}'))).join('\n');

/** The double quote, as a value: an assertion has to read an attribute exactly as the markup writes it. */
const Q = '"';
const LITERAL = /oklch\(\s*[\d.]|#[0-9a-fA-F]{3,8}\b|rgba?\(\s*[\d.]/;

describe('PD-MONITOR-011: the diff block is drawn by the adopted language and painted by the shell', () => {
  it('every class the block writes is a rule the adopted sheet defines', () => {
    const html = renderToStaticMarkup(createElement(DiffBlock, {
      lines: [
        { kind: 'meta', ln: '', op: '@', text: '@@ a.txt +1 -1 @@' },
        { kind: 'del', ln: '3', op: '-', text: 'old' },
        { kind: 'add', ln: '3', op: '+', text: 'new' },
        { kind: 'context', ln: '', op: ' ', text: 'kept' },
      ],
      empty: 'none',
      label: 'x',
      testId: 'diff',
      preview: 99,
    }));
    for (const cls of ['diff-line', 'diff-ln', 'diff-op']) expect(ADOPTED, cls).toContain('.' + cls + '{');
    for (const cls of ['diff-line.is-add', 'diff-line.is-del', 'diff-line.is-meta']) expect(ADOPTED, cls).toContain('.' + cls + '{');
    expect(html).toContain(`class=${Q}diff${Q}`);
    expect(html).toContain(`class=${Q}diff-line${Q} data-kind=${Q}context${Q}`);
  });

  it('the inks and washes the adopted rules read are declared in the shell, and none is a literal colour', () => {
    const declared = [...SHELL.matchAll(/(--rt-diff-[a-z-]+)\s*:\s*([^;]+);/g)];
    expect(declared.map((m) => m[1])).toEqual(['--rt-diff-add', '--rt-diff-add-bg', '--rt-diff-del', '--rt-diff-del-bg', '--rt-diff-meta']);
    for (const [, token, value] of declared) {
      expect(value, token).toMatch(/^(var\(--rt-|color-mix\(in oklch, var\(--rt-)/);
      expect(value, token).not.toMatch(LITERAL);
    }
    // Every name the adopted sheet paints with is one of them: a diff cannot render colourless again.
    const adopted = new Set([...ADOPTED.matchAll(/var\((--rt-diff-[a-z-]+)\)/g)].map((m) => m[1]));
    for (const token of adopted) expect(declared.map((m) => m[1]), token).toContain(token);
  });

  it('the block keeps the design material box and scrolls inside the inspector column', () => {
    // The adopted sheet draws the LINES; the block around them is the design material's own (04-entwurf, `.diff`).
    expect(ADOPTED).not.toMatch(/\n\.diff\{/);
    const box = bodies(SHELL, '.diff');
    expect(box).toContain('border: var(--rt-hairline-width) solid var(--rt-border-panel)');
    expect(box).toContain('font-family: var(--rt-font-mono)');
    expect(box).not.toMatch(LITERAL);
    expect(bodies(SHELL, '.inspector__diff .diff').replace(/\s+/g, ' ').trim()).toBe('overflow-x: auto;');
    expect(bodies(SHELL, '.inspector__section')).toContain('border-top');
  });
});
