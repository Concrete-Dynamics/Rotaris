import { describe, expect, it } from 'vitest';
import { ENTRIES, noticeTitled, pressSteps, probedEntries, READ_NOTICES, type ListedNotice } from './notice-list.mjs';

const entry = (over: Partial<ListedNotice>): ListedNotice => ({
  id: 1, severity: 'error', session: '', open: true, resolved: false, isNew: true, title: 'The run failed', count: 1, label: null, message: null, detail: null,
  meta: null, action: null, actionKind: null, removable: true, ...over,
});

describe('reading the notification bell in a proof (PD-NOTIFY-002)', () => {
  it('finds the newest entry of a title that still stands, by text or by pattern', () => {
    const list = [entry({ id: 5, resolved: true }), entry({ id: 4 }), entry({ id: 3 }), entry({ id: 2, title: 'Session a completed' })];
    expect(noticeTitled(list, 'The run failed')).toMatchObject({ id: 4 });
    expect(noticeTitled(list, /^Session \S+ completed$/)).toMatchObject({ id: 2 });
    expect(noticeTitled(list, 'The run')).toBeNull();
    expect(noticeTitled(undefined, 'The run failed')).toBeNull();
  });

  it('keeps the reading on one line and free of the capture grammar, which splits steps at `;;` and `>>`', () => {
    expect(READ_NOTICES).not.toMatch(/\n|;;|>>/);
    expect(() => new Function(`return ${READ_NOTICES}`)).not.toThrow();
  });

  it('presses an entry by its label, the bell first', () => {
    const [bell, action] = pressSteps('Retry', 7000).split(';;');
    expect(bell).toBe('[data-testid="notification-bell"][aria-expanded="false"]@7000');
    expect(action).toBe(`${ENTRIES} [data-testid="notice-action"]>>Retry@7500`);
  });

  it('reads the last probe of the list from a log', () => {
    const line = (text: string) => `[main] info capture: probe ${ENTRIES} → ${JSON.stringify([{ text }])}`;
    expect(probedEntries([line('first'), line('last'), 'exit'].join('\n'))).toEqual([{ text: 'last' }]);
    expect(probedEntries('nothing')).toEqual([]);
  });
});
