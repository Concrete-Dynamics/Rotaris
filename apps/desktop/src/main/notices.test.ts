import { describe, expect, it, vi } from 'vitest';
import { CONTRACT_SCHEMA_VERSION, NOTICE_ENTRIES_PER_PROJECT, NoticeActionSchema, NoticeEntrySchema, type AcknowledgementPublish, type NoticeEntry } from '@rotaris/contracts';
import { expired, type AnnouncedIn, type NoticeRecord, type NoticeStoreDeps } from './notices.js';
import { newestOf, quietNoticeStore } from './notices.test-support.js';

/** PD-NOTIFY-002 and ADR-0049, tested where they are enforced: one ordered list, one serialised chain, record before show. */
function harness(overrides: Partial<NoticeStoreDeps> = {}) {
  const acknowledgements: AcknowledgementPublish[] = [];
  const recorded: NoticeRecord[] = [];
  const logged: string[] = [];
  const order: string[] = [];
  const announced: number[] = [];
  const withdrawn: number[] = [];
  let focused: string | null = null;
  let where: AnnouncedIn = 'own';
  const store = quietNoticeStore({
    publish: (c) => { order.push(...c.entries.map((e) => `publish:${e.id}`), ...c.removed.map((id) => `removed:${id}`)); withdrawn.push(...c.withdraw); },
    announce: (e) => { order.push(`announce:${e.id}`); announced.push(e.id); return where; },
    pushAcknowledgement: (a) => { acknowledgements.push(a); },
    record: async (entry) => { order.push(`record:${entry.noticeId}`); recorded.push(entry); return true; },
    log: (line) => { logged.push(line); },
    focusedSession: () => focused,
    projectOf: () => '/w/atlas',
    ...overrides,
  });
  const titles = () => store.entries().map((e) => e.title);
  return { store, titles, acknowledgements, recorded, logged, order, announced, withdrawn, focus: (id: string | null) => { focused = id; }, announceIn: (in_: AnnouncedIn) => { where = in_; } };
}

describe('the list — PD-NOTIFY-002 clause 2, REQ-NOTIFY-025/033/268, ADR-0049 decisions 1–3', () => {
  it('keeps every publication, newest first, under increasing identifiers', async () => {
    const h = harness();
    const a = await h.store.report({ severity: 'info', title: 'first' });
    const b = await h.store.report({ severity: 'info', title: 'second' });
    expect([a.id, b.id]).toEqual([1, 2]);
    expect(h.titles()).toEqual(['second', 'first']);
    expect(h.announced).toEqual([1, 2]);
    for (const e of h.store.entries()) expect(NoticeEntrySchema.safeParse(e).success).toBe(true);
  });

  it('applies a burst published in one turn in acceptance order', async () => {
    const h = harness();
    const ids = await Promise.all([
      h.store.report({ severity: 'warning', title: 'one', sessionId: 's1' }),
      h.store.report({ severity: 'info', title: 'two' }),
      h.store.report({ severity: 'error', title: 'three', sessionId: 's1' }),
    ]);
    expect(ids.map((r) => r.id)).toEqual([1, 2, 3]);
    expect(h.titles()).toEqual(['three', 'two', 'one']);
  });

  it('RECORDS a warning or an error before it shows it, and records neither info nor success (REQ-NOTIFY-268)', async () => {
    const h = harness();
    await h.store.report({ severity: 'warning', title: 'hooks need attention', detail: 'why', sessionId: 's1' });
    await h.store.report({ severity: 'info', title: 'all is well', sessionId: 's1' });
    await h.store.report({ severity: 'success', title: 'backed up', sessionId: 's1' });
    await h.store.report({ severity: 'error', title: 'it failed', message: 'body', detail: 'trace', sessionId: 's1' });
    expect(h.recorded.map((e) => e.title)).toEqual(['hooks need attention', 'it failed']);
    expect(h.recorded[1]).toMatchObject({ severity: 'error', message: 'body', detail: 'trace', sessionId: 's1' });
    expect(h.order).toEqual(['record:1', 'publish:1', 'announce:1', 'publish:2', 'announce:2', 'publish:3', 'announce:3', 'record:4', 'publish:4', 'announce:4']);
  });

  it('takes the focused run for an unscoped notice, and falls back to the diagnostics where no session applies', async () => {
    const h = harness();
    h.focus('focused-session');
    await h.store.report({ severity: 'error', title: 'scoped by focus' });
    expect(h.recorded[0]).toMatchObject({ sessionId: 'focused-session' });
    h.focus(null);
    await h.store.report({ severity: 'error', title: 'nothing to scope to' });
    expect(h.recorded).toHaveLength(1);
    expect(h.logged.some((l) => l.includes('diagnostics') && l.includes('nothing to scope to') && l.includes('no session applies'))).toBe(true);
  });

  it('falls back to the diagnostics where the timeline refuses the entry, and still shows the notice', async () => {
    const h = harness({ record: async () => false });
    await h.store.report({ severity: 'error', title: 'refused entry', sessionId: 's9' });
    expect(h.logged.some((l) => l.includes('diagnostics') && l.includes('refused entry') && l.includes('the timeline refused'))).toBe(true);
    expect(h.titles()).toEqual(['refused entry']);
  });

  it('takes the project it is given, null included, and asks for it at the publication where none is given (clause 4)', async () => {
    let front = '/w/atlas';
    const h = harness({ projectOf: () => front });
    const pending = h.store.report({ severity: 'info', title: 'in front' });
    front = '/w/other';
    await pending;
    await h.store.report({ severity: 'info', title: 'the application\'s', project: null });
    await h.store.report({ severity: 'info', title: 'named', project: '/w/named' });
    expect(h.store.entries().map((e) => e.project)).toEqual(['/w/named', null, '/w/atlas']);
  });

  it('has no timer anywhere: time alone removes nothing', async () => {
    vi.useFakeTimers();
    try {
      const h = harness();
      await h.store.report({ severity: 'warning', title: 'stays', sessionId: 's1' });
      await vi.advanceTimersByTimeAsync(120_000);
      expect(h.titles()).toEqual(['stays']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('open, settled, read and removed — PD-NOTIFY-002 clauses 7 to 9 and 11', () => {
  it('an error is open until its acknowledgement is closed; any other notice never is', async () => {
    const h = harness();
    const error = await h.store.report({ severity: 'error', title: 'it failed' });
    const info = await h.store.report({ severity: 'info', title: 'by the way' });
    expect([h.store.entry(error.id)?.open, h.store.entry(info.id)?.open]).toEqual([true, false]);
    await h.store.close(error.id);
    expect(h.store.entry(error.id)).toMatchObject({ open: false, read: true, resolvedAt: null });
    expect(h.withdrawn).toEqual([error.id]);
  });

  it('a condition is settled by `resolve` alone: it reads as resolved, is read, has no action, and its acknowledgement goes', async () => {
    const h = harness();
    const { id } = await h.store.report({ severity: 'error', title: 'no configuration', condition: true, sessionId: 's1', action: { label: 'Open', action: { kind: 'open-settings', category: 'models' } } });
    await h.store.close(id);
    await h.store.clearForRunStart('s1');
    expect(h.store.entry(id)).toMatchObject({ open: true, read: true });
    await h.store.resolve(id);
    expect(h.store.entry(id)).toMatchObject({ open: false, read: true });
    expect(h.store.entry(id)?.resolvedAt).not.toBeNull();
    expect(h.store.entry(id)?.action).toBeUndefined();
    expect(h.withdrawn.at(-1)).toBe(id);
    const at = h.store.entry(id)?.resolvedAt;
    await h.store.resolve(id);
    expect(h.store.entry(id)?.resolvedAt).toBe(at);
  });

  it('reading leaves an error open, and removing one that is gone changes nothing', async () => {
    const h = harness();
    const { id } = await h.store.report({ severity: 'error', title: 'it failed' });
    await h.store.read([id, 404]);
    expect(h.store.entry(id)).toMatchObject({ read: true, open: true });
    const before = h.order.length;
    await h.store.read([id]);
    expect(h.order).toHaveLength(before);
    await h.store.remove([id, 404]);
    expect(h.titles()).toEqual([]);
    expect(h.order.at(-1)).toBe(`removed:${id}`);
    expect(h.withdrawn).toEqual([id]);
  });

  it('a starting run reads and withdraws its session\'s notices and its project\'s unscoped ones, and spares every other (REQ-NOTIFY-029)', async () => {
    const h = harness({ projectOf: () => '/w/atlas' });
    const own = await h.store.report({ severity: 'error', title: 'own', sessionId: 's1' });
    const unscoped = await h.store.report({ severity: 'info', title: 'unscoped' });
    const another = await h.store.report({ severity: 'warning', title: 'about s2', sessionId: 's2' });
    const elsewhere = await h.store.report({ severity: 'error', title: 'another project', project: '/w/other' });
    await h.store.clearForRunStart('s1');
    expect(h.store.entries().filter((e) => !e.read).map((e) => e.id)).toEqual([elsewhere.id, another.id]);
    expect(h.store.entry(own.id)).toMatchObject({ open: false });
    expect([...h.withdrawn].sort()).toEqual([own.id, unscoped.id]);
    expect(h.titles()).toHaveLength(4);
  });
});

describe('repeats — PD-NOTIFY-002 clause 10', () => {
  it('raises the count of an unsettled entry, moves it to the top, makes it unread and announces it again', async () => {
    const h = harness();
    const first = await h.store.report({ severity: 'error', title: 'refused', message: 'key A' });
    await h.store.report({ severity: 'info', title: 'between' });
    await h.store.read([first.id]);
    const again = await h.store.report({ severity: 'error', title: 'refused', message: 'key B' });
    expect(again).toEqual({ id: first.id, shown: true });
    expect(newestOf(h.store)).toMatchObject({ id: first.id, count: 2, read: false, message: 'key B' });
    expect(h.titles()).toEqual(['refused', 'between']);
    expect(h.announced).toEqual([1, 2, 1]);
  });

  it('adds a new entry once the earlier one is settled: an error closed, any other read', async () => {
    const h = harness();
    const error = await h.store.report({ severity: 'error', title: 'refused' });
    await h.store.close(error.id);
    const info = await h.store.report({ severity: 'info', title: 'done' });
    await h.store.read([info.id]);
    expect((await h.store.report({ severity: 'error', title: 'refused' })).id).not.toBe(error.id);
    expect((await h.store.report({ severity: 'info', title: 'done' })).id).not.toBe(info.id);
    expect(h.store.entries().map((e) => e.count)).toEqual([1, 1, 1, 1]);
  });

  it('tells severity, title, project and session apart', async () => {
    const h = harness();
    const base = { severity: 'error', title: 'refused', project: '/w/a', sessionId: 's1' } as const;
    for (const over of [{}, { severity: 'warning' as const }, { title: 'other' }, { project: null }, { sessionId: 's2' }]) await h.store.report({ ...base, ...over });
    expect(h.store.entries()).toHaveLength(5);
  });
});

describe('where a notice is announced — PD-NOTIFY-002 clause 5', () => {
  it('announces nothing for a change the bell alone shows', async () => {
    const h = harness();
    await h.store.report({ severity: 'info', title: 'quiet', announce: false });
    expect(h.announced).toEqual([]);
    expect(h.titles()).toEqual(['quiet']);
  });

  it('announces once a window stands what no window could, in the order published', async () => {
    const h = harness();
    h.announceIn('nowhere');
    await h.store.report({ severity: 'error', title: 'at launch' });
    await h.store.report({ severity: 'info', title: 'then' });
    h.announced.length = 0;
    h.announceIn('own');
    await h.store.windowReady(() => true);
    await h.store.windowReady(() => true);
    expect(h.announced).toEqual([1, 2]);
  });

  it('closed in another project\'s window the entry stays unread, and it is withdrawn there once a window holds its project', async () => {
    const h = harness();
    h.announceIn('elsewhere');
    const closed = await h.store.report({ severity: 'error', title: 'closed there', project: '/w/away' });
    const standing = await h.store.report({ severity: 'error', title: 'standing there', project: '/w/away' });
    await h.store.close(closed.id);
    expect(h.store.entry(closed.id)).toMatchObject({ read: false, open: false });
    h.withdrawn.length = 0;
    await h.store.windowReady((project) => project === '/w/other');
    expect(h.withdrawn).toEqual([]);
    await h.store.windowReady((project) => project === '/w/away');
    expect(h.withdrawn).toEqual([standing.id]);
    expect(h.store.entry(standing.id)).toMatchObject({ read: false, open: true });
  });
});

describe('the bounds — PD-NOTIFY-003 clause 1', () => {
  const entry = (id: number, over: Partial<NoticeEntry> = {}): NoticeEntry => ({
    id, severity: 'info', title: `n${id}`, message: '', detail: '', persistent: true, sessionId: '', project: '/w/atlas', rank: id,
    at: '2026-12-22T12:00:00.000Z', count: 1, read: false, open: false, condition: false, resolvedAt: null, earlier: false, ...over,
  });
  const now = '2026-12-22T12:00:00.000Z';

  it('drops what is older than 30 days, but no condition still holding', () => {
    const old = '2026-11-21T12:00:00.000Z';
    expect(expired([entry(1, { at: old }), entry(2, { at: old, condition: true, open: true }), entry(3)], now)).toEqual([1]);
  });

  it('drops past 200 in one project the read ones first, then the oldest, and counts each project alone', () => {
    const full = Array.from({ length: NOTICE_ENTRIES_PER_PROJECT }, (_, i) => entry(i + 1));
    expect(expired([...full, entry(900, { project: null })], now)).toEqual([]);
    const over = [...full, entry(201), entry(202)].map((e) => (e.id === 150 ? { ...e, read: true } : e));
    expect(expired(over, now)).toEqual([150, 1]);
  });
});

describe('the two entry points — REQ-NOTIFY-003, ADR-0049 decision 5', () => {
  it('publishes a key once per application session and lets the rest through', async () => {
    const h = harness();
    const a = await h.store.report({ severity: 'warning', title: 'unreviewed hooks', key: 'hooks:w1', sessionId: 's1' });
    const b = await h.store.report({ severity: 'warning', title: 'unreviewed hooks', key: 'hooks:w1', sessionId: 's1' });
    const c = await h.store.report({ severity: 'warning', title: 'unreviewed hooks', key: 'hooks:w2', sessionId: 's1' });
    expect([a.shown, b.shown, c.shown]).toEqual([true, false, true]);
    expect(h.recorded).toHaveLength(2);
  });

  it('`acknowledge` raises a transient, adds no entry and records nothing', () => {
    const h = harness();
    h.store.acknowledge('ok', 'Worktree deleted.');
    expect(h.acknowledgements).toEqual([{ v: CONTRACT_SCHEMA_VERSION, kind: 'ok', title: 'Worktree deleted.' }]);
    expect([h.titles(), h.recorded]).toEqual([[], []]);
  });
});

describe('the action vocabulary — REQ-NOTIFY-044, REQ-SHELL-115', () => {
  it('accepts each member with its parameter and refuses a member outside the union', () => {
    for (const action of [
      { kind: 'focus-session', sessionId: 's1', workspace: 'C:/w' }, { kind: 'open-view', view: 'git' }, { kind: 'open-settings', category: 'models' },
      { kind: 'open-library', tab: 'artifacts' }, { kind: 'install-update' }, { kind: 'restart' }, { kind: 'retry-run' },
      { kind: 'save-settings' }, { kind: 'open-cloud-account' }, { kind: 'open-project-init', workspace: 'C:/w' },
      { kind: 'revert-proposal-review', id: 'p1' }, { kind: 'open-hook-review', workspace: 'C:/w' },
      { kind: 'open-provider-sign-in' }, { kind: 'open-provider-sign-in', provider: 'openrouter' },
    ]) expect(NoticeActionSchema.safeParse(action).success, JSON.stringify(action)).toBe(true);

    // A view outside REQ-SHELL-023, a library tab outside the two REQ-SHELL-115 names, an unknown member, a missing identity.
    expect(NoticeActionSchema.safeParse({ kind: 'open-view', view: 'terminal' }).success).toBe(false);
    expect(NoticeActionSchema.safeParse({ kind: 'open-library', tab: 'prompts' }).success).toBe(false);
    expect(NoticeActionSchema.safeParse({ kind: 'delete-everything' }).success).toBe(false);
    // Stage C — PD-WORKSPACE-001 gave the TRANSIENT surface one action and left this union alone, because
    // REQ-SHELL-115 fixes what a banner action may do as a closed list of thirteen which does not include
    // starting a session. This assertion is what keeps that list closed: the transient's action is a type of
    // its own (`AcknowledgementActionSchema`), and a later part reaching for the easy widening fails here.
    expect(NoticeActionSchema.safeParse({ kind: 'start-session' }).success).toBe(false);
    expect(NoticeActionSchema.safeParse({ kind: 'focus-session' }).success).toBe(false);
    // PD-SHELL-001 revision 3 (OQ-292): the session's workspace is required beside it, so the press can reach where it lives.
    expect(NoticeActionSchema.safeParse({ kind: 'focus-session', sessionId: 's1' }).success).toBe(false);
    expect(NoticeActionSchema.safeParse({ kind: 'focus-session', sessionId: 's1', workspace: '' }).success).toBe(false);
    // ESC-34: both members added on 2026-09-06 carry their object — the review always, the setup where one is named.
    expect(NoticeActionSchema.safeParse({ kind: 'open-hook-review' }).success).toBe(false);
    expect(NoticeActionSchema.safeParse({ kind: 'open-hook-review', workspace: '' }).success).toBe(false);
    expect(NoticeActionSchema.safeParse({ kind: 'open-provider-sign-in', provider: '' }).success).toBe(false);
  });

  // PD-WORKSPACE-005 revision 2 (OQ-262): a project-setup notice carries `open-project-init` naming its folder, through the
  // store to the entry its bell lists, under the label the ruling gives it.
  it('carries a project-setup notice\'s open-project-init action, naming its folder, through to the entry', async () => {
    const h = harness();
    const action = { label: 'Try again', action: { kind: 'open-project-init' as const, workspace: '/w/atlas-billing' } };
    await h.store.report({ severity: 'error', title: 'Project setup did not finish: atlas-billing', message: 'Rotaris could not finish setting this workspace up for code search.', action });
    expect(newestOf(h.store)?.action).toEqual(action);
    expect(NoticeEntrySchema.safeParse(newestOf(h.store)).success).toBe(true);
  });

  it('carries the one action through to the entry', async () => {
    const h = harness();
    await h.store.report({ severity: 'error', title: 'no model', action: { label: 'Open Models settings', action: { kind: 'open-settings', category: 'models' } } });
    expect(newestOf(h.store)?.action).toEqual({ label: 'Open Models settings', action: { kind: 'open-settings', category: 'models' } });
  });
});

describe('a notice updated in place — REQ-SHELL-118, REQ-STARTUP-118, REQ-NOTIFY-268, PD-SHELL-005 revision 4', () => {
  const offer = { severity: 'info', title: 'Rotaris 0.2.0 is available', message: 'Faster startup', action: { label: 'Update now', action: { kind: 'install-update' } } } as const;

  it('keeps the identity, the place and the read state, changes only the fields patched, and announces nothing', async () => {
    const h = harness();
    const { id } = await h.store.report(offer);
    await h.store.report({ severity: 'info', title: 'later' });
    await h.store.read([id]);
    expect(await h.store.update(id, { message: '41% — verifying', progress: 41, action: { ...offer.action, disabled: 'The download is in progress.' } })).toBe(true);
    expect(h.store.entry(id)).toMatchObject({ id, title: offer.title, message: '41% — verifying', progress: 41, read: true, count: 1, action: { disabled: 'The download is in progress.' } });
    expect(h.titles()).toEqual(['later', offer.title]);
    expect(h.announced).toEqual([1, 2]);
    expect(h.withdrawn).toEqual([]);
  });

  it('announced, it is unread, on top and shown again', async () => {
    const h = harness();
    const { id } = await h.store.report(offer);
    await h.store.report({ severity: 'info', title: 'later' });
    await h.store.read([id]);
    await h.store.update(id, { severity: 'error', title: 'Update not installed' }, true);
    expect(newestOf(h.store)).toMatchObject({ id, read: false, open: true });
    expect(h.announced).toEqual([1, 2, 1]);
  });

  it('renamed without a new announcement, it withdraws the acknowledgement that states the old one', async () => {
    const h = harness();
    const { id } = await h.store.report(offer);
    await h.store.update(id, { title: 'Downloading Rotaris 0.2.0' });
    expect(h.withdrawn).toEqual([id]);
  });

  it('`action: null` and `progress: null` remove them; absent keeps them', async () => {
    const h = harness();
    const { id } = await h.store.report({ ...offer, progress: 5 });
    await h.store.update(id, { message: 'kept' });
    expect(h.store.entry(id)).toMatchObject({ action: offer.action, progress: 5 });
    await h.store.update(id, { action: null, progress: null });
    const left = h.store.entry(id) ?? {};
    expect(['action' in left, 'progress' in left]).toEqual([false, false]);
  });

  it('answers false and shows nothing once the entry was removed', async () => {
    const h = harness();
    const { id } = await h.store.report(offer);
    await h.store.remove([id]);
    const before = h.order.length;
    expect(await h.store.update(id, { message: 'progress' }, true)).toBe(false);
    expect(h.order).toHaveLength(before);
  });

  it('records a patch that turns the notice into a warning or an error before showing it, and not a later change of its message', async () => {
    const h = harness();
    h.focus('s1');
    const { id } = await h.store.report(offer);
    expect(h.recorded).toEqual([]);
    await h.store.update(id, { severity: 'error', title: 'Update not installed', message: 'Rotaris is unchanged.', detail: 'the sentence' });
    expect(h.recorded).toEqual([{ noticeId: id, severity: 'error', title: 'Update not installed', message: 'Rotaris is unchanged.', detail: 'the sentence', sessionId: 's1' }]);
    expect(h.order.slice(-2)).toEqual([`record:${id}`, `publish:${id}`]);
    await h.store.update(id, { message: 'Rotaris is unchanged. Try again.' });
    expect(h.recorded).toHaveLength(1);
  });

  it('is applied on the same serialised chain as a publication, in acceptance order', async () => {
    const h = harness();
    const { id } = await h.store.report(offer);
    await Promise.all([h.store.update(id, { message: 'progress' }), h.store.report({ severity: 'info', title: 'next' })]);
    expect(h.order.filter((o) => o.startsWith('publish'))).toEqual(['publish:1', 'publish:1', 'publish:2']);
  });
});
