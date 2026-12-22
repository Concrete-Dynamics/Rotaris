import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NOTICE_ENTRIES_PER_PROJECT, type NoticeAction, type NoticeEntry } from '@rotaris/contracts';
import { createNoticeHistory, fromEarlierStart } from './notice-history.js';
import { newestOf, quietNoticeStore } from './notices.test-support.js';

/** PD-NOTIFY-003: the bell's entries across restarts, over a real file; each `start` is one start of the application. */
let folder = '';
let file = '';
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'rotaris-notices-')); file = join(folder, 'data', 'notices.json'); });
afterEach(() => { rmSync(folder, { recursive: true, force: true }); });

function start(now = '2026-12-22T12:00:00Z') {
  const logged: string[] = [];
  const store = quietNoticeStore({ now: () => now, history: createNoticeHistory({ file, log: (line) => { logged.push(line); } }) });
  return { store, logged };
}
const action = (a: NoticeAction) => ({ label: 'Go', action: a });

describe('the notification history (PD-NOTIFY-003)', () => {
  it('lists an entry again after a restart, unread as it was, settled and marked as from an earlier start', async () => {
    const first = start();
    await first.store.report({ severity: 'error', title: 'The run failed', message: 'm', project: '/w/one', sessionId: 'S1' });
    await first.store.report({ severity: 'info', title: 'read one', project: '/w/one' });
    await first.store.read([2]);
    await first.store.kept();
    const second = start();
    await second.store.settled();
    expect(second.store.entries().map((e) => [e.title, e.read, e.open, e.earlier])).toEqual([['read one', true, false, true], ['The run failed', false, false, true]]);
    expect(second.logged).toEqual([]);
  });

  it('numbers and orders new entries after the kept ones', async () => {
    const first = start();
    await first.store.report({ severity: 'info', title: 'a', project: null });
    await first.store.report({ severity: 'info', title: 'b', project: null });
    await first.store.kept();
    const second = start();
    const { id } = await second.store.report({ severity: 'info', title: 'c', project: null });
    expect(id).toBe(3);
    expect(second.store.entries().map((e) => e.title)).toEqual(['c', 'b', 'a']);
  });

  it('offers an action after a restart only where it opens something (clause 2)', async () => {
    const base: NoticeEntry = {
      id: 1, severity: 'warning', title: 't', message: '', detail: '', persistent: true, sessionId: '', project: null,
      rank: 1, at: '2026-12-22T12:00:00Z', count: 1, read: false, open: true, condition: true, resolvedAt: null, earlier: false,
    };
    const kept = (a: NoticeAction) => fromEarlierStart({ ...base, progress: 40, action: action(a) });
    for (const a of [
      { kind: 'focus-session', sessionId: 'S1', workspace: '/w' }, { kind: 'open-view', view: 'workspace' }, { kind: 'open-settings', category: 'models' },
      { kind: 'open-library', tab: 'artifacts' }, { kind: 'open-hook-review', workspace: '/w' }, { kind: 'open-project-init', workspace: '/w' },
    ] satisfies NoticeAction[]) expect(kept(a).action?.action).toEqual(a);
    for (const a of [
      { kind: 'retry-run' }, { kind: 'restart' }, { kind: 'install-update' }, { kind: 'cancel-update' }, { kind: 'save-settings' },
      { kind: 'open-release-page' }, { kind: 'revert-proposal-review', id: 'x' },
    ] satisfies NoticeAction[]) expect(kept(a)).not.toHaveProperty('action');
    expect(kept({ kind: 'restart' })).not.toHaveProperty('progress');
    expect(kept({ kind: 'restart' })).toMatchObject({ open: false, earlier: true });
  });

  it('lets a finding this start makes again take the place of the earlier one, and keeps a session\'s own events (clause 3)', async () => {
    const first = start();
    await first.store.report({ severity: 'info', title: 'No model provider is authenticated yet', project: null, condition: true });
    await first.store.report({ severity: 'error', title: 'The run failed', project: '/w', sessionId: 'S1' });
    await first.store.kept();
    const second = start();
    await second.store.report({ severity: 'info', title: 'No model provider is authenticated yet', project: null, condition: true });
    await second.store.report({ severity: 'error', title: 'The run failed', project: '/w', sessionId: 'S1' });
    expect(second.store.entries().map((e) => [e.title, e.count, e.earlier])).toEqual([
      ['The run failed', 1, false], ['No model provider is authenticated yet', 1, false], ['The run failed', 1, true],
    ]);
  });

  it('keeps an earlier event beside a new one of its title, and lets the same unread words stand once (clause 3)', async () => {
    const stopped = (detail: string) => ({ severity: 'error', title: 'The run host stopped', project: null, detail }) as const;
    const first = start();
    await first.store.report(stopped('exit code 1'));
    await first.store.kept();
    const second = start();
    await second.store.report(stopped('exit code 9'));
    await second.store.kept();
    expect(second.store.entries().map((e) => e.detail)).toEqual(['exit code 9', 'exit code 1']);
    const third = start();
    await third.store.report(stopped('exit code 9'));
    expect(third.store.entries().map((e) => [e.detail, e.earlier])).toEqual([['exit code 9', false], ['exit code 1', true]]);
  });

  it('drops at the start what passed its 30 days, and holds 200 a project (clause 1)', async () => {
    const first = start('2026-11-01T12:00:00Z');
    await first.store.report({ severity: 'info', title: 'old', project: '/w' });
    await first.store.kept();
    const second = start('2026-12-22T12:00:00Z');
    await second.store.settled();
    expect(second.store.entries()).toEqual([]);
    for (let n = 0; n <= NOTICE_ENTRIES_PER_PROJECT; n += 1) void second.store.report({ severity: 'info', title: `n${n}`, project: '/w' });
    await second.store.kept();
    const third = start('2026-12-22T12:00:00Z');
    await third.store.settled();
    expect(third.store.entries()).toHaveLength(NOTICE_ENTRIES_PER_PROJECT);
    expect(newestOf(third.store)?.title).toBe(`n${NOTICE_ENTRIES_PER_PROJECT}`);
  });

  it('writes no secret, and a removed entry leaves the file (clause 4)', async () => {
    const secret = `sk-${'a1B2'.repeat(12)}`;
    const { store } = start();
    await store.report({ severity: 'error', title: 'A provider refused the key', detail: `Authorization: Bearer ${secret}`, project: null });
    await store.kept();
    expect(readFileSync(file, 'utf8')).toContain('A provider refused the key');
    expect(readFileSync(file, 'utf8')).not.toContain(secret);
    await store.remove([1]);
    await store.kept();
    expect(readFileSync(file, 'utf8')).not.toContain('A provider refused the key');
  });

  it('starts empty over a file it cannot read, says so once, and publishes as ever (clause 5)', async () => {
    const seed = start();
    await seed.store.report({ severity: 'info', title: 'x', project: null });
    await seed.store.kept();
    writeFileSync(file, '{ not json');
    const { store, logged } = start();
    await store.report({ severity: 'info', title: 'still here', project: null });
    expect(store.entries().map((e) => e.title)).toEqual(['still here']);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain('the history could not be read');
  });

  it('leaves out one entry it cannot read and keeps the rest', async () => {
    const first = start();
    await first.store.report({ severity: 'info', title: 'good', project: null });
    await first.store.kept();
    const document = JSON.parse(readFileSync(file, 'utf8')) as { entries: unknown[] };
    writeFileSync(file, JSON.stringify({ ...document, entries: [...document.entries, { id: 'nonsense' }] }));
    const { store, logged } = start();
    await store.settled();
    expect(store.entries().map((e) => e.title)).toEqual(['good']);
    expect(logged[0]).toContain('1 of 2');
  });

  it('keeps entries in memory when the file cannot be written, with one line for a run of failures (clause 5)', async () => {
    const logged: string[] = [];
    let refuse = true;
    const history = createNoticeHistory({ file, log: (l) => { logged.push(l); }, write: async () => (refuse ? { ok: false, reason: 'ENOSPC' } : { ok: true }) });
    const store = quietNoticeStore({ history });
    for (const title of ['a', 'b']) { await store.report({ severity: 'info', title, project: null }); await store.kept(); }
    expect(store.entries()).toHaveLength(2);
    expect(logged).toEqual(['notifications: the history could not be written (ENOSPC); entries stay in memory']);
    refuse = false;
    await store.report({ severity: 'info', title: 'c', project: null });
    await store.kept();
    expect(logged).toHaveLength(1);
  });

  it('writes a burst twice, not once an entry', async () => {
    const written: string[] = [];
    const history = createNoticeHistory({ file, log: () => undefined, write: async (_f, content) => { written.push(content); await new Promise((r) => { setImmediate(r); }); return { ok: true }; } });
    const store = quietNoticeStore({ history });
    for (let n = 0; n < 20; n += 1) void store.report({ severity: 'info', title: `n${n}`, project: null });
    await store.kept();
    expect(written.length).toBeLessThan(5);
    expect(written.at(-1)).toContain('"n19"');
  });
});
