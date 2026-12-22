import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeClock, mintMachineId, type SessionId } from '@rotaris/kernel';
import { NEW_WORKTREE_NOTE, newWorktreeNote, WorktreeBindingSchema, type WorktreeBinding } from '@rotaris/contracts';
import { migrateStore, openStore, StoreDal, forgetSpelling } from '@rotaris/store';
import { answer, DefaultAgentBackend, modelError, ScriptedModelClient, type ModelRequest, type ScriptedCall } from '@rotaris/model';
import { RUN_CONFIG_DEFAULTS, Sessions } from './index.js';

/** PD-GIT-007 clause 6: the entry agent of a run in a new worktree is told what the tree lacks — that run's, and no later one's. */
describe('PD-GIT-007 clause 6: the entry agent of a run in a new worktree is told', () => {
  let dir: string;
  let dal: StoreDal;
  let clock: FakeClock;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'rotaris-new-tree-'));
    mkdirSync(join(dir, 'tree'));
    const db = openStore(join(dir, 'workspace.db'));
    migrateStore(db);
    dal = new StoreDal(db);
    clock = new FakeClock();
  });
  afterEach(() => { dal.db.close(); forgetSpelling(dir); rmSync(dir, { recursive: true, force: true }); });

  const bound = (over: Partial<WorktreeBinding> = {}): WorktreeBinding => WorktreeBindingSchema.parse({ worktree_path: join(dir, 'tree'), branch: 'rotaris/session/S', base_branch: 'main', base_revision: 'abc', start_snapshot: 'def', ...over });
  const texts = (r: ModelRequest) => r.messages.filter((m) => m.role === 'user').flatMap((m) => m.content.flatMap((p) => (p.kind === 'text' ? [p.text] : [])));
  function sessionsWith(calls: ScriptedCall[], plan = false) {
    const client = new ScriptedModelClient(calls);
    const warned: string[] = [];
    let n = 0;
    const sessions = new Sessions({
      clocks: clock, publisher: { increment: () => undefined, snapshot: () => undefined }, pid: 1, host: mintMachineId('0000000000000000000000000000000e'), retentionCap: 20_000, warn: (m) => { warned.push(m); },
      mintSessionId: () => `S-${++n}`, model: null,
      configure: () => ({ ok: true, value: {
        model: { backend: new DefaultAgentBackend(client), config: { ...RUN_CONFIG_DEFAULTS, model: { providerId: 'p', modelId: 'm', dialect: 'chat' }, credentialFor: () => async () => 'k' } },
        runtime: { permissionMode: 'ask', allowUnsandboxedAutonomous: false, sandbox: { requested: false, available: false, backend: '' }, sessionLogLevel: 'WARNING', runStartMode: plan ? 'plan' : 'auto' },
        resilience: { catalogue: [], fallbackModel: { model: { providerId: 'q', modelId: 'n', dialect: 'chat' }, thinking: 'unset' }, fallbackKey: 'q/n' },
      } }),
      sessionFilesDir: (_d, sid) => join(dir, 'sessions', sid),
    });
    return { client, warned, sessions, start: async (worktree?: WorktreeBinding) => {
      const r = sessions.start(dal, dir, 'the task', worktree === undefined ? {} : { worktree });
      if (!r.ok) throw new Error(JSON.stringify(r.error));
      await sessions.running(r.value)!;
      return r.value;
    }, followUp: async (sid: SessionId) => { expect(sessions.prompt(sid, 'and now this')).toMatchObject({ ok: true }); await sessions.running(sid)!; } };
  }

  it('beside its prompt, not in the transcript, and not again on a follow-up', async () => {
    const h = sessionsWith([answer('done'), answer('done too')]);
    const sid = await h.start(bound());
    expect(texts(h.client.requests[0]!)).toEqual(['the task', NEW_WORKTREE_NOTE]);
    expect(dal.residentRows(sid).some((r) => JSON.stringify(r).includes(NEW_WORKTREE_NOTE))).toBe(false);
    await h.followUp(sid);
    // The follow-up's root carries the first one's conversation (PD-ORCH-022), so the note is there once and is not said again.
    expect(texts(h.client.requests[1]!).filter((t) => t.includes(NEW_WORKTREE_NOTE))).toHaveLength(1);
    expect(texts(h.client.requests[1]!).at(-1)).not.toContain(NEW_WORKTREE_NOTE);
  });

  const refused = (): ScriptedCall => ({ parts: [{ error: modelError({ code: 'http', status: 401, headline: 'Unauthorized', transient: false }) }] });
  /** How often each request held the note, in order. */
  const told = (client: ScriptedModelClient) => client.requests.map((r) => texts(r).filter((t) => t.includes(NEW_WORKTREE_NOTE)).length);

  it('a first call that failed told nobody: the next run says it, and the one after an answer does not', async () => {
    const h = sessionsWith([refused(), refused(), answer('done'), answer('done too')]);
    const sid = await h.start(bound());
    expect(dal.getSession(sid)?.execution_status).toBe('failed');
    await h.followUp(sid);
    await h.followUp(sid);
    expect(told(h.client)).toEqual([1, 1, 1]);
    expect(texts(h.client.requests[2]!).at(-1)).toBe(NEW_WORKTREE_NOTE);
    await h.followUp(sid);
    // Carried with the conversation, and not said again.
    expect(told(h.client).at(-1)).toBe(1);
    expect(texts(h.client.requests[3]!).at(-1)).not.toContain(NEW_WORKTREE_NOTE);
  });

  it('so does the restart on the fallback model after an authentication failure', async () => {
    const h = sessionsWith([refused(), answer('done')]);
    const sid = await h.start(bound());
    const restarted = h.sessions.restartOnFallback(sid);
    expect(restarted.ok, JSON.stringify(restarted)).toBe(true);
    await h.sessions.running(sid)!;
    expect(h.client.requests.map((r) => r.model.modelId)).toEqual(['m', 'n']);
    expect(told(h.client)).toEqual([1, 1]);
  });

  it('an answer whose record was cleared with the transcript still counts as told', async () => {
    const h = sessionsWith([answer('done'), answer('done too')]);
    const sid = await h.start(bound());
    dal.clearClosedAgentMessages(sid);
    await h.followUp(sid);
    expect(told(h.client)).toEqual([1, 0]);
  });

  it('is told which repositories inside the folder kept their work, and the session\'s log says so', async () => {
    const h = sessionsWith([answer('done')]);
    await h.start(bound({ start_not_copied: ['nested/', 'sub'] }));
    const [, note] = texts(h.client.requests[0]!);
    expect(note).toBe(`${NEW_WORKTREE_NOTE} The user's project folder also holds repositories of its own, and work that is not committed in them was not copied: \`nested/\`, \`sub\`.`);
    expect(h.warned.filter((m) => m.includes('nested/') && m.includes('sub'))).toHaveLength(1);
    expect(newWorktreeNote(Array.from({ length: 12 }, (_, i) => `r${String(i)}`))).toMatch(/`r9` and 2 more\.$/);
  });

  it('a plan cycle in a new worktree is told too', async () => {
    const h = sessionsWith([answer('the plan')], true);
    await h.start(bound());
    expect(texts(h.client.requests[0]!)).toContain(NEW_WORKTREE_NOTE);
  });

  it('a run in the project folder, an attached worktree or a requirement unit\'s tree is not', async () => {
    for (const tree of [undefined, bound({ created_by_session: false }), bound({ start_snapshot: undefined })]) {
      const h = sessionsWith([answer('done')]);
      const client = h.client;
      dal.db.exec('DELETE FROM sessions');
      await h.start(tree);
      expect(texts(client.requests[0]!)).toEqual(['the task']);
    }
  });
});
