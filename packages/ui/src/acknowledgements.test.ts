import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createAcknowledgementStore } from '@rotaris/ui-core';
import { Acknowledgements } from './Acknowledgements.js';

/*
 * docs/archive/defects/an-acknowledgement-covers-the-artifact-inspectors-save-while-it-shows.md: the acknowledgement stack
 * (REQ-NOTIFY-012, then the window's bottom-right corner, drawn over everything) stands where the artifact inspector's footer
 * stands, and each acknowledgement took the pointer over its whole box, so a press meant for Save landed on its text.
 * REQ-NOTIFY-020: only the close control accepts interaction (and PD-WORKSPACE-001's one action, which extends
 * REQ-NOTIFY-013). The rest of an acknowledgement takes no pointer, so a press on its text reaches what it is drawn over;
 * it is still drawn over it, as REQ-NOTIFY-012 says.
 */
const css = readFileSync(new URL('./shell.css', import.meta.url), 'utf8');
const rulesOf = (selector: string): string => [...css.matchAll(new RegExp(`(?:^|\\n|\\})\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]+)\\}`, 'g'))].map((m) => m[1] ?? '').join(' ');
const pointer = (selector: string): string | null => /pointer-events\s*:\s*([a-z-]+)/.exec(rulesOf(selector))?.[1] ?? null;

describe('REQ-NOTIFY-020: an acknowledgement takes the pointer only at its close control and its action', () => {
  it('the stack and each acknowledgement\'s box let a press through to what they are drawn over', () => {
    expect(pointer('.ack-stack')).toBe('none');
    expect(pointer('.ack')).toBe('none');
  });

  it('the close control and the one action take the pointer', () => {
    expect(pointer('.ack__close')).toBe('auto');
    expect(pointer('.ack__action')).toBe('auto');
  });

  it('the stack is still drawn over the artifact inspector (REQ-NOTIFY-012)', () => {
    const z = (selector: string) => Number(/z-index\s*:\s*(\d+)/.exec(rulesOf(selector))?.[1] ?? NaN);
    expect(z('.ack-stack')).toBeGreaterThan(z('.artifact-inspector'));
  });
});

describe('an acknowledgement that announces a notice (PD-NOTIFY-002 clauses 5, 6, 10 and 12)', () => {
  const drawn = (publish: (store: ReturnType<typeof createAcknowledgementStore>) => void, beside = false): string => {
    const store = createAcknowledgementStore();
    publish(store);
    // The static renderer reads a store's initial state, so the published one is handed over as that.
    const at = store.getState();
    return renderToStaticMarkup(createElement(Acknowledgements, { store: { ...store, getInitialState: () => at }, beside }));
  };
  const announcement = (id: number, over: object = {}) => ({ id, count: 1, stays: true, elsewhere: false, ...over });

  it('stands at the top right under the title bar, the newest on top, and beside the open panel', () => {
    expect(rulesOf('.ack-stack')).toMatch(/top:\s*calc\(var\(--rt-title-bar-height\)/);
    expect(rulesOf('.ack-stack')).not.toMatch(/bottom:/);
    const html = drawn((s) => { s.getState().publish({ kind: 'info', title: 'older' }); s.getState().publish({ kind: 'info', title: 'newer' }); }, true);
    expect(html.indexOf('newer')).toBeLessThan(html.indexOf('older'));
    expect(html).toContain('data-beside="1"');
    expect(rulesOf(".ack-stack[data-beside='1']")).toContain('--rt-notification-panel-width');
  });

  it('draws the notice\'s action and its count; an error is an alert', () => {
    const html = drawn((s) => s.getState().publish({ kind: 'fail', title: 'refused', notice: announcement(1, { count: 4, action: { label: 'Open Models settings', action: { kind: 'open-settings', category: 'models' } } }) }));
    expect(html).toContain('role="alert"');
    expect(html).toContain('×4');
    expect(html).toContain('data-action="open-settings"');
  });

  it('offers only "Open project" for a notice of a project no window holds', () => {
    const html = drawn((s) => s.getState().publish({ kind: 'fail', title: 'webshop: failed', notice: announcement(1, { elsewhere: true }) }));
    expect(html).toContain('data-action="open-project"');
    expect(html).toContain('>Open project</button>');
  });
});
