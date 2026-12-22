import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WorktreeBinding } from '@rotaris/contracts';
import { asSessionId, err, FakeClock, mintMachineId, ok, type Result, type SessionId } from '@rotaris/kernel';
import { answer, DefaultAgentBackend, ScriptedModelClient } from '@rotaris/model';
import { forgetSpelling, migrateStore, openStore, StoreDal } from '@rotaris/store';
import { RUN_CONFIG_DEFAULTS, Sessions } from './index.js';
import { archiveDue, ARCHIVE_AFTER_MS, normaliseSessionName, sessionLabelOf, type ArchiveFacts } from './session-lists.js';

const HOST = mintMachineId('0000000000000000000000000000000d');
const WS = 'C:/ws';
const DAY = 24 * 60 * 60 * 1000;
const at = (ms: number) => new Date(ms).toISOString();
const binding = (over: Partial<WorktreeBinding> = {}): WorktreeBinding => ({ worktree_path: 'C:/ws/.rotaris/worktrees/a', branch: 'rotaris/a', base_branch: 'main', base_revision: 'b'.repeat(40), created_by_session: true, merge_status: 'ready', integration_session_id: null, ...over });
const todo = (text: string) => JSON.stringify({ schema_version: 1, phases: [{ id: 'p', name: 'main', tasks: [{ id: 't', text, state: 'complete', consecutiveRetries: 0 }] }] });

describe('PD-SESSION-007: the label of a listed session', () => {
  const row = { session_id: 'S-1', user_name: null, title: null, todo: null };
  it('is the user\u2019s name, else the title, else the task title, else the id, within 80 characters', () => {
    expect(sessionLabelOf(row)).toBe('S-1');
    expect(sessionLabelOf({ ...row, todo: todo('Fix the importer') })).toBe('Fix the importer');
    expect(sessionLabelOf({ ...row, todo: todo('Fix the importer'), title: 'Importer repair' })).toBe('Importer repair');
    expect(sessionLabelOf({ ...row, todo: todo('Fix the importer'), title: 'Importer repair', user_name: 'Mine' })).toBe('Mine');
    expect(sessionLabelOf({ ...row, todo: todo('x'.repeat(200)) }).length).toBeLessThanOrEqual(80);
  });
  it('clause 5: a name is one trimmed line, and an emptied one is no name', () => {
    expect(normaliseSessionName('  Importer \n repair\t')).toBe('Importer repair');
    expect(normaliseSessionName(' \n ')).toBeNull();
    expect(normaliseSessionName('')).toBeNull();
    expect(normaliseSessionName('a\u2028b\u0085c\u0007d')).toBe('a b c d');
  });
  it.each([['a zero-width space', '\u200b'], ['joiners alone', '\u200d \u200c'], ['a direction override', '\u202e'], ['a byte order mark', '\ufeff'], ['a Hangul filler', '\u3164'], ['an empty Braille cell', '\u2800'], ['a variation selector', '\ufe0f'], ['half a surrogate pair', '\ud83d']])('clause 5: a name of nothing but %s is no name', (_what, raw) => {
    expect(normaliseSessionName(raw)).toBeNull();
    expect(normaliseSessionName(` ${raw}${raw}\n`)).toBeNull();
  });
  it('clause 5: a name keeps no direction control and no invisible character, except a joiner between two visible ones', () => {
    expect(normaliseSessionName('invoice\u202Etxt.exe\u202c')).toBe('invoicetxt.exe');
    expect(normaliseSessionName('\u2067\u200bIm\u00adporter\u2069\u200d')).toBe('Importer');
    expect(normaliseSessionName('\u{1F469}\u200d\u{1F469}\u200d\u{1F467} trip')).toBe('\u{1F469}\u200d\u{1F469}\u200d\u{1F467} trip');
    expect(normaliseSessionName('\u2764\ufe0f\u200d\u{1F525}')).toBe('\u2764\ufe0f\u200d\u{1F525}');
    expect(normaliseSessionName('\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645')).toBe('\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645');
  });
});

describe('PD-SESSION-007 clause 7: what the product archives by itself', () => {
  const NOW = Date.UTC(2026, 11, 22);
  const facts = (over: Partial<ArchiveFacts> = {}): ArchiveFacts => ({ status: 'completed', awaitingInput: false, worktree: null, unlandedFiles: null, pinned: false, archivedAt: null, restoredAt: null, updatedAt: at(NOW - DAY), ...over });
  const landed = { worktree: binding({ merge_status: 'merged' }), unlandedFiles: 3 };

  it('a session of Done, fourteen days after its last update and not a moment before, followed or not', () => {
    const last = NOW - ARCHIVE_AFTER_MS;
    expect(archiveDue(facts({ updatedAt: at(last) }), NOW, false)).toBe(true);
    expect(archiveDue(facts({ updatedAt: at(last) }), NOW, true)).toBe(true);
    expect(archiveDue(facts({ updatedAt: at(last + 1) }), NOW, false)).toBe(false);
  });
  it('a landed session at once, unless a window follows it', () => {
    expect(archiveDue(facts(landed), NOW, false)).toBe(true);
    expect(archiveDue(facts(landed), NOW, true)).toBe(false);
    expect(archiveDue(facts({ ...landed, updatedAt: at(NOW - 15 * DAY) }), NOW, true)).toBe(true);
  });
  it('never a pinned one, one already archived, or one of another group', () => {
    const old = { updatedAt: at(NOW - 60 * DAY) };
    expect(archiveDue(facts({ ...old, pinned: true }), NOW, false)).toBe(false);
    expect(archiveDue(facts({ ...landed, pinned: true }), NOW, false)).toBe(false);
    expect(archiveDue(facts({ ...old, archivedAt: at(NOW) }), NOW, false)).toBe(false);
    expect(archiveDue(facts({ ...old, status: 'paused' }), NOW, false)).toBe(false);
    expect(archiveDue(facts({ ...old, status: 'running' }), NOW, false)).toBe(false);
    expect(archiveDue(facts({ ...old, worktree: binding(), unlandedFiles: 2 }), NOW, false)).toBe(false);
  });
  it('not one whose worktree nobody measured, and not one whose date cannot be read', () => {
    const old = { updatedAt: at(NOW - 60 * DAY), worktree: binding() };
    expect(archiveDue(facts({ ...old, unlandedFiles: null }), NOW, false)).toBe(false);
    expect(archiveDue(facts({ ...old, unlandedFiles: 0 }), NOW, false)).toBe(true);
    expect(archiveDue(facts({ updatedAt: 'not a date' }), NOW, false)).toBe(false);
  });
  it('leaves one the user brought back: landing waits for its next update, and the fourteen days count from the return', () => {
    expect(archiveDue(facts({ ...landed, restoredAt: at(NOW) }), NOW, false)).toBe(false);
    expect(archiveDue(facts({ ...landed, updatedAt: at(NOW + 1), restoredAt: at(NOW) }), NOW + 2, false)).toBe(true);
    const back = { updatedAt: at(NOW - 60 * DAY), restoredAt: at(NOW) };
    expect(archiveDue(facts(back), NOW + ARCHIVE_AFTER_MS - 1, false)).toBe(false);
    expect(archiveDue(facts(back), NOW + ARCHIVE_AFTER_MS, false)).toBe(true);
  });
});

describe('PD-SESSION-007: the lists over the store', () => {
  let dir: string;
  let dal: StoreDal;
  let clocks: FakeClock;
  let measured: SessionId[];
  let told: number;
  let warnings: string[];
  let count: () => Promise<Result<number, string>>;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'rotaris-lists-'));
    const db = openStore(join(dir, 'workspace.db'));
    migrateStore(db);
    dal = new StoreDal(db);
    clocks = new FakeClock();
    measured = []; told = 0; warnings = [];
    count = async () => ok(4);
  });
  afterEach(() => { dal.db.close(); forgetSpelling(dir); rmSync(dir, { recursive: true, force: true }); });

  const now = () => Number(clocks.wall.instant());
  const sessions = (over: Partial<ConstructorParameters<typeof Sessions>[0]> = {}) => new Sessions({
    clocks, publisher: { increment: () => undefined, snapshot: () => undefined }, listsChanged: () => { told++; }, pid: 77, host: HOST, retentionCap: 20_000,
    warn: (m) => { warnings.push(m); }, mintSessionId: () => 'S-new', model: null, sessionFilesDir: (_s, sid) => join(dir, 'sessions', sid), isProcessAlive: () => false,
    measureUnlanded: async ({ sessionId }) => { measured.push(sessionId); return count(); }, ...over,
  });
  const plant = (raw: string, over: { status?: string; updated?: string; worktree?: WorktreeBinding | null } = {}): SessionId => {
    const updated = over.updated ?? at(now());
    dal.upsertSession({ session_id: raw, execution_status: over.status ?? 'completed', workspace_root: WS, created_at: updated, updated_at: updated, worktree: over.worktree ? JSON.stringify(over.worktree) : null });
    return asSessionId(raw);
  };
  const listed = (s: Sessions, id: string) => s.list(dal, WS).find((r) => r.sessionId === id)!;

  it('clauses 5 and 6: a rename and a pin reach the listing without moving its order; an emptied name returns what stood before', () => {
    const s = sessions();
    plant('S-old', { updated: at(now() - DAY) });
    const id = plant('S-new');
    expect(s.organise(dal, WS, asSessionId('S-old'), { act: 'rename', name: ' My importer ' }).ok).toBe(true);
    expect(s.organise(dal, WS, asSessionId('S-old'), { act: 'pin', pinned: true }).ok).toBe(true);
    expect(s.list(dal, WS).map((r) => [r.sessionId, r.label, r.name, r.title, r.pinned])).toEqual([['S-new', 'S-new', null, null, false], ['S-old', 'My importer', 'My importer', null, true]]);
    s.organise(dal, WS, asSessionId('S-old'), { act: 'rename', name: '' });
    s.organise(dal, WS, asSessionId('S-old'), { act: 'pin', pinned: false });
    expect(listed(s, 'S-old')).toMatchObject({ label: 'S-old', name: null, pinned: false });
    expect(told).toBe(4);
    expect(s.organise(dal, 'C:/other', id, { act: 'pin', pinned: true })).toMatchObject({ ok: false, error: { code: 'no-session' } });
    expect(s.organise(dal, WS, asSessionId('S-gone'), { act: 'pin', pinned: true })).toMatchObject({ ok: false, error: { code: 'no-session' } });
    expect(told).toBe(4);
  });

  it('clause 7: any session that is not running can be archived and brought back; a running one is refused and one whose process died is not', () => {
    const alive = sessions({ isProcessAlive: () => true });
    const s = sessions();
    const paused = plant('S-paused', { status: 'paused' });
    const running = plant('S-run', { status: 'running' });
    dal.db.prepare('INSERT INTO session_locks(session_id, pid, host, acquired_at) VALUES (?, ?, ?, ?)').run(running, 4242, HOST, 't');
    expect(alive.organise(dal, WS, running, { act: 'archive', archived: true })).toMatchObject({ ok: false, error: { code: 'run-active' } });
    expect(listed(alive, 'S-run').archivedAt).toBeNull();
    expect(s.organise(dal, WS, running, { act: 'archive', archived: true }).ok).toBe(true);
    expect(s.organise(dal, WS, paused, { act: 'archive', archived: true }).ok).toBe(true);
    expect(listed(s, 'S-paused').archivedAt).toBe(at(now()));
    expect(s.organise(dal, WS, paused, { act: 'archive', archived: false }).ok).toBe(true);
    expect(listed(s, 'S-paused').archivedAt).toBeNull();
  });

  it('clause 7: tidying archives what is due and nothing else, and listing alone writes nothing', () => {
    const s = sessions();
    plant('S-old', { updated: at(now() - 20 * DAY) });
    plant('S-new');
    plant('S-landed', { worktree: binding({ merge_status: 'merged' }) });
    plant('S-followed', { worktree: binding({ merge_status: 'merged' }) });
    s.list(dal, WS);
    expect(s.list(dal, WS).every((r) => r.archivedAt === null)).toBe(true);
    expect(told).toBe(0);
    s.tidyLists(dal, WS, new Set(['S-followed']));
    expect(told).toBe(1);
    s.tidyLists(dal, WS, new Set(['S-followed']));
    expect(told).toBe(1);
    expect(s.list(dal, WS).filter((r) => r.archivedAt !== null).map((r) => r.sessionId).sort()).toEqual(['S-landed', 'S-old']);
    s.organise(dal, WS, asSessionId('S-old'), { act: 'archive', archived: false });
    s.tidyLists(dal, WS, new Set());
    expect(listed(s, 'S-old').archivedAt).toBeNull();
    expect(listed(s, 'S-followed').archivedAt).not.toBeNull();
  });

  it('clause 1: a session at rest that nobody measured is measured, and the windows are told, though no run of it is live here', async () => {
    const s = sessions();
    const id = plant('S-1', { worktree: binding() });
    plant('S-plain');
    s.tidyLists(dal, WS, new Set());
    s.tidyLists(dal, WS, new Set());
    await s.unlandedSettled();
    expect(measured).toEqual([id]);
    expect(listed(s, 'S-1').unlandedFiles).toBe(4);
    expect(told).toBe(1);
  });

  it('clause 1: a failed count is warned of, leaves the record unmeasured and is tried again, three times in a row at most', async () => {
    const s = sessions();
    const id = plant('S-1', { worktree: binding() });
    const read = async (recount = false) => { s.tidyLists(dal, WS, new Set(), recount); await s.unlandedSettled(); };
    count = async () => err('Git did not answer');
    await read();
    expect(listed(s, 'S-1').unlandedFiles).toBeNull();
    expect(warnings.join('\n')).toContain('Git did not answer');
    for (let i = 0; i < 5; i++) await read();
    expect(measured).toEqual([id, id, id]);
    expect(told).toBe(0);
    count = async () => ok(4);
    await read(true);
    expect(listed(s, 'S-1').unlandedFiles).toBe(4);
  });

  it('clause 1: what is ready for review is counted again once per process, and again as the user opens the browser', async () => {
    const s = sessions();
    const id = plant('S-1', { worktree: binding() });
    dal.setUnlandedFiles(id, dal.getSession(id)!.worktree, 4);
    const read = async (recount = false) => { s.tidyLists(dal, WS, new Set(), recount); await s.unlandedSettled(); };
    await read();
    await read();
    expect(measured).toEqual([id]);
    // The same count moves nothing, so nobody reads again.
    expect(told).toBe(0);
    count = async () => ok(0);
    await read(true);
    expect(listed(s, 'S-1').unlandedFiles).toBe(0);
    expect(told).toBe(1);
    // At 0 it is done, and no longer counted.
    await read(true);
    expect(measured).toEqual([id, id]);
  });

  it('clause 1: a removed tree leaves its sessions, and theirs alone, nothing to review', () => {
    const s = sessions();
    const id = plant('S-1', { worktree: binding() });
    const other = plant('S-2', { worktree: binding({ worktree_path: 'C:/ws/.rotaris/worktrees/b' }) });
    plant('S-plain');
    for (const one of [id, other]) dal.setUnlandedFiles(one, dal.getSession(one)!.worktree, 3);
    const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
    expect(s.treeHolders(dal, WS, 'c:/ws/.ROTARIS/worktrees/a', same)).toEqual([id]);
    expect(s.treeHolders(dal, 'C:/other', 'C:/ws/.rotaris/worktrees/a', same)).toEqual([]);
    s.treeRemoved(dal, [id]);
    expect([listed(s, 'S-1').unlandedFiles, listed(s, 'S-2').unlandedFiles]).toEqual([0, 3]);
    expect(told).toBe(1);
  });

  it('clause 1: once the application closes no count is started, and one under way writes nothing', async () => {
    const s = sessions();
    const [first] = [plant('S-1', { worktree: binding(), updated: at(now() + 1) }), plant('S-2', { worktree: binding() })];
    let arrive: (r: Result<number, string>) => void = () => undefined;
    count = () => new Promise((resolve) => { arrive = resolve; });
    s.tidyLists(dal, WS, new Set());
    while (measured.length === 0) await Promise.resolve();
    await s.closeAll();
    arrive(ok(4));
    await s.unlandedSettled();
    s.tidyLists(dal, WS, new Set());
    await s.unlandedSettled();
    expect(measured).toEqual([first]);
    expect(dal.getSession(first)!.unlanded_files).toBeNull();
    expect(warnings).toEqual([]);
  });

  it('clauses 1 and 7: a run at rest in its own worktree is measured and the windows are told, and a new prompt brings an archived session back', async () => {
    const client = new ScriptedModelClient([answer('One.'), answer('Two.')]);
    const s = sessions({ model: { backend: new DefaultAgentBackend(client), config: { ...RUN_CONFIG_DEFAULTS, model: { providerId: 'p', modelId: 'm', dialect: 'chat' }, credentialFor: () => async () => 'k' } } });
    const started = s.start(dal, WS, 'Write the importer.', { worktree: binding({ worktree_path: dir }) });
    if (!started.ok) throw new Error('refused');
    const id = started.value;
    expect(listed(s, id).unlandedFiles).toBeNull();
    await s.running(id);
    const before = told;
    await s.unlandedSettled();
    expect(measured).toEqual([id]);
    expect(listed(s, id).unlandedFiles).toBe(4);
    expect(told).toBe(before + 1);

    s.organise(dal, WS, id, { act: 'archive', archived: true });
    expect(listed(s, id).archivedAt).not.toBeNull();
    const again = s.prompt(id, 'And its tests.');
    expect(again.ok).toBe(true);
    expect(listed(s, id)).toMatchObject({ archivedAt: null, unlandedFiles: null });
    await s.running(id);
    await s.unlandedSettled();
    expect(listed(s, id).unlandedFiles).toBe(4);
    await s.closeAll();
  });
});
