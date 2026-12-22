import { describe, expect, it } from 'vitest';
import { CONTRACT_SCHEMA_VERSION, type NoticeEntry } from '@rotaris/contracts';
import { bellSummary, clearable, createNoticeStore } from './notice.js';

/**
 * PD-NOTIFY-002: a window's bell is main's list, brought by channel 4 and, for what was published before the window existed, by
 * main's one answer at boot (docs/archive/defects/a-main-window-added-after-a-notice-was-published-does-not-show-it.md).
 */
const entry = (id: number, over: Partial<NoticeEntry> = {}): NoticeEntry => ({
  id, severity: 'error', title: `n${id}`, message: '', detail: '', persistent: true, sessionId: '', project: null, rank: id,
  at: '2026-12-22T12:00:00.000Z', count: 1, read: false, open: false, condition: false, resolvedAt: null, earlier: false, ...over,
});
const list = (entries: NoticeEntry[], removed: number[] = [], withdraw: number[] = []) => ({ v: CONTRACT_SCHEMA_VERSION, entries, removed, withdraw });
const ids = (s: ReturnType<typeof createNoticeStore>) => s.getState().entries.map((e) => e.id);

describe('the window\'s copy of the bell\'s entries', () => {
  it('replaces a changed entry, drops a removed one, and orders by main\'s rank', () => {
    const store = createNoticeStore();
    store.getState().apply(list([entry(1), entry(2), entry(3)]));
    expect(ids(store)).toEqual([3, 2, 1]);
    expect(store.getState().apply(list([entry(1, { rank: 4, count: 2 })], [3], [3]))?.withdraw).toEqual([3]);
    expect(store.getState().entries.map((e) => [e.id, e.count])).toEqual([[1, 2], [2, 1]]);
  });

  it('takes from the boot answer only what the channel has not already brought or removed', () => {
    const store = createNoticeStore();
    store.getState().apply(list([entry(2, { rank: 5, title: 'newer' })], [3]));
    expect(store.getState().seed(list([entry(1), entry(2, { title: 'older' }), entry(3)]))).toBe(true);
    expect(store.getState().entries.map((e) => e.title)).toEqual(['newer', 'n1']);
  });

  it('ignores what does not parse', () => {
    const store = createNoticeStore();
    expect(store.getState().seed({ entries: 'nonsense' })).toBe(false);
    expect(store.getState().apply(null)).toBeNull();
    expect(ids(store)).toEqual([]);
  });

  it('counts the unread, marks an open error and no other open entry, and clears all but a condition still holding', () => {
    const holding = entry(1, { severity: 'warning', condition: true, open: true, read: true });
    expect(bellSummary([holding, entry(2)])).toEqual({ unread: 1, errorOpen: false });
    expect(bellSummary([entry(3, { open: true, read: true })])).toEqual({ unread: 0, errorOpen: true });
    expect(clearable([holding, entry(2), entry(4, { condition: true })])).toEqual([2, 4]);
  });
});
