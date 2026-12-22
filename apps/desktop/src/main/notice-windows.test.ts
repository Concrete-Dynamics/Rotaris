import { describe, expect, it } from 'vitest';
import { CHANNEL, AcknowledgementPublishSchema, NoticeListSchema, type AcknowledgementPublish, type NoticeList } from '@rotaris/contracts';
import { createNoticeWindows } from './notice-windows.js';
import { newestOf, quietNoticeStore } from './notices.test-support.js';

/** PD-NOTIFY-002 clauses 4 to 6: which window lists an entry, and which one announces it. The first window is the last active. */
function harness(projects: readonly (string | null)[]) {
  const lists: { wcId: number; list: NoticeList }[] = [];
  const acks: { wcId: number; ack: AcknowledgementPublish }[] = [];
  const windows = projects.map((project, i) => ({
    wcId: i + 1, project,
    send: (channel: string, payload: unknown) => {
      if (channel === CHANNEL.noticeList) lists.push({ wcId: i + 1, list: NoticeListSchema.parse(payload) });
      if (channel === CHANNEL.acknowledgementPublish) acks.push({ wcId: i + 1, ack: AcknowledgementPublishSchema.parse(payload) });
    },
  }));
  const seam = createNoticeWindows({ windows: () => windows, samePath: (a, b) => a.toLowerCase() === b.toLowerCase() });
  const store = quietNoticeStore({ publish: (c) => { seam.publish(c); }, announce: (e) => seam.announce(e) });
  const ready = async (wcId: number) => { const opened = seam.open(wcId, store.entries()); if (opened !== null) await store.windowReady(opened.holds); return opened; };
  return { seam, store, lists, acks, windows, ready };
}

describe('which window lists and announces a notice (PD-NOTIFY-002 clauses 4 to 6)', () => {
  it('lists a project\'s entry in its own window alone, and the application\'s in every one', async () => {
    const h = harness(['/w/Atlas', '/w/other', null]);
    await h.store.report({ severity: 'info', title: 'atlas', project: '/w/atlas' });
    await h.store.report({ severity: 'info', title: 'app', project: null });
    expect(h.lists.map((l) => [l.wcId, l.list.entries.map((e) => e.title)])).toEqual([[1, ['atlas']], [1, ['app']], [2, ['app']], [3, ['app']]]);
  });

  it('announces in the project\'s window, the application\'s in the last active one, and an error to stay', async () => {
    const h = harness(['/w/other', '/w/atlas']);
    await h.ready(1); await h.ready(2);
    await h.store.report({ severity: 'error', title: 'failed', message: 'why', project: '/w/atlas', action: { label: 'Go', action: { kind: 'open-view', view: 'git' } } });
    await h.store.report({ severity: 'success', title: 'ready', project: null });
    expect(h.acks).toEqual([
      { wcId: 2, ack: expect.objectContaining({ kind: 'fail', title: 'failed', body: 'why', timeoutMs: 0, notice: { id: 1, count: 1, stays: true, elsewhere: false, action: { label: 'Go', action: { kind: 'open-view', view: 'git' } } } }) },
      { wcId: 1, ack: expect.objectContaining({ kind: 'ok', title: 'ready', notice: { id: 2, count: 1, stays: false, elsewhere: false } }) },
    ]);
    expect(h.acks[1]?.ack.timeoutMs).toBeUndefined();
  });

  it('names the project in the last active window where none holds it, without the notice\'s own action, and withdraws it once one does', async () => {
    const h = harness(['/w/other', '/w/closed']);
    const closed = h.windows.pop()!;
    await h.ready(1);
    await h.store.report({ severity: 'error', title: 'failed', project: '/w/closed', action: { label: 'Go', action: { kind: 'open-view', view: 'git' } } });
    expect(h.acks).toEqual([{ wcId: 1, ack: expect.objectContaining({ title: 'closed: failed', notice: { id: 1, count: 1, stays: true, elsewhere: true } }) }]);
    expect(h.lists).toEqual([]);
    h.windows.push(closed);
    const opened = await h.ready(2);
    expect(opened?.list.entries.map((e) => [e.title, e.read])).toEqual([['failed', false]]);
    expect(h.lists.map((l) => [l.wcId, l.list.withdraw])).toEqual([[1, [1]], [2, [1]]]);
    expect(newestOf(h.store)).toMatchObject({ open: true, read: false });
  });

  it('announces in no window until its page listens, and again none once the page is gone', async () => {
    const h = harness(['/w/atlas']);
    await h.store.report({ severity: 'error', title: 'at launch', project: '/w/atlas' });
    expect(h.acks).toEqual([]);
    await h.ready(1);
    expect(h.acks.map((a) => a.ack.title)).toEqual(['at launch']);
    h.seam.deaf(1);
    await h.store.report({ severity: 'error', title: 'the page stopped', project: '/w/atlas' });
    expect(h.acks).toHaveLength(1);
    await h.ready(1);
    expect(h.acks.map((a) => a.ack.title)).toEqual(['at launch', 'the page stopped']);
    expect(h.seam.open(404, [])).toBeNull();
  });
});
