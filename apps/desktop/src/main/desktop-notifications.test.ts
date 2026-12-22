import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { NoticeEntry, SessionRecord } from '@rotaris/contracts';
import { APP_USER_MODEL_ID, createDesktopNotifications, type DesktopNotificationTarget } from './desktop-notifications.js';
import type { RunEndingPublication } from './run-failure-notice.js';

/** PD-NOTIFY-004: what reaches the desktop, over a port that records it. */
function desk(over: { attended?: boolean; enabled?: boolean; name?: () => Promise<string | null> } = {}) {
  const shown: { title: string; body: string; press: () => void }[] = [];
  const opened: DesktopNotificationTarget[] = [];
  const logged: string[] = [];
  const state = { attended: over.attended ?? false, enabled: over.enabled ?? true, refuse: false };
  const tell = createDesktopNotifications({
    attended: () => state.attended,
    enabled: () => state.enabled,
    sessionName: over.name ?? (async () => 'Fix the parser'),
    show: ({ title, body }, press) => { shown.push({ title, body, press }); },
    open: async (target) => { if (state.refuse) throw new Error('gone'); opened.push(target); },
    log: (line) => { logged.push(line); },
  });
  return { tell, shown, opened, logged, state, texts: () => shown.map(({ title, body }) => `${title} | ${body}`) };
}
type Waiting = Pick<SessionRecord, 'id' | 'workspaceRoot' | 'pendingApprovals' | 'pendingQuestions' | 'planGate'>;
const session = (over: Partial<Record<keyof Waiting, unknown>> = {}): Waiting =>
  ({ id: 'S1', workspaceRoot: '/home/u/atlas', pendingApprovals: [], pendingQuestions: [], planGate: null, ...over }) as Waiting;
const entry = (over: Partial<NoticeEntry> = {}): NoticeEntry => ({
  id: 1, severity: 'error', title: 'The run failed', message: 'm', detail: 'at /home/u/atlas/secret.ts', persistent: true, sessionId: 'S1', project: '/home/u/atlas',
  rank: 1, at: '2026-12-22T12:00:00Z', count: 1, read: false, open: true, condition: false, resolvedAt: null, earlier: false, ...over,
});
const outcome = (severity: 'info' | 'error' = 'info'): RunEndingPublication => ({ kind: 'notice', notice: { severity, title: 'Done.' } });
const failure: RunEndingPublication = { kind: 'failure', failureClass: 'generic', failure: 'boom' };

describe('a run that waits (clause 1)', () => {
  it('tells an approval, a question and a plan decision, by project and session', async () => {
    const d = desk();
    await d.tell.session(session({ id: 'A', pendingApprovals: [{}] }));
    await d.tell.session(session({ id: 'B', pendingQuestions: [{}] }));
    await d.tell.session(session({ id: 'C', planGate: {} }));
    expect(d.texts()).toEqual([
      'A run needs your approval | atlas · Fix the parser', 'A run has a question for you | atlas · Fix the parser', 'A plan waits for your decision | atlas · Fix the parser',
    ]);
  });

  it('tells one wait once, and the next one again', async () => {
    const d = desk();
    await d.tell.session(session({ pendingApprovals: [{}] }));
    await d.tell.session(session({ pendingApprovals: [{}, {}] }));
    expect(d.shown).toHaveLength(1);
    await d.tell.session(session());
    await d.tell.session(session({ pendingQuestions: [{}] }));
    expect(d.shown).toHaveLength(2);
  });
});

describe('a run that ended (clause 1)', () => {
  it('tells its end in the status vocabulary, on screen or not', async () => {
    const d = desk();
    await d.tell.ended('S1', '/home/u/atlas', 'completed', outcome(), true);
    await d.tell.ended('S1', '/home/u/atlas', 'stopped', outcome(), false);
    expect(d.texts()).toEqual(['Run completed | atlas · Fix the parser', 'Run stopped | atlas · Fix the parser']);
  });

  it('says nothing of a run that parked: it waits, and has not ended', async () => {
    const d = desk();
    for (const status of ['awaiting_plan_decision', 'paused', 'paused_message_limit']) await d.tell.ended('S1', '/w', status, outcome(), true);
    expect(d.shown).toEqual([]);
  });

  it('tells a failure once: by its error where a window shows the session, by its end where none does', async () => {
    const onScreen = desk();
    await onScreen.tell.ended('S1', '/home/u/atlas', 'failed', failure, true);
    await onScreen.tell.notice(entry());
    expect(onScreen.texts()).toEqual(['The run failed | atlas · Fix the parser']);
    const background = desk();
    await background.tell.notice(entry({ severity: 'warning', title: 'Session S1 failed' }));
    await background.tell.ended('S1', '/home/u/atlas', 'failed', failure, false);
    expect(background.texts()).toEqual(['Run failed | atlas · Fix the parser']);
  });

  it('leaves an unconfirmed completion and an error outcome to the error each publishes', async () => {
    const d = desk();
    await d.tell.ended('S1', '/w', 'completed', { kind: 'reported' }, false);
    await d.tell.ended('S1', '/w', 'completed', outcome('error'), true);
    expect(d.shown).toEqual([]);
  });
});

describe('an error and an update (clause 1)', () => {
  it('tells an error by its title alone and nothing below it (clause 2)', async () => {
    const d = desk();
    await d.tell.notice(entry({ severity: 'info', rank: 1 }));
    await d.tell.notice(entry({ rank: 2 }));
    await d.tell.notice(entry({ rank: 3, title: 'Settings could not be read', project: null, sessionId: '' }));
    expect(d.texts()).toEqual(['The run failed | atlas · Fix the parser', 'Settings could not be read | ']);
  });

  it('tells no path, no secret and no second line that a title carries (clause 2)', async () => {
    const d = desk();
    const title = async (text: string, rank: number) => { await d.tell.notice(entry({ rank, title: text, sessionId: '' })); return d.shown.at(-1)?.title; };
    expect(await title('The workspace service for /home/u/atlas stopped', 1)).toBe('The workspace service for atlas stopped');
    for (const [i, text] of ['No access to /home/u/other files/x', 'No access to C:\\Users\\u\\x', 'No access to “~/notes/x”'].entries()) expect(await title(text, 2 + i)).toBe('Something failed in Rotaris');
    expect(await title('The /compress command failed\nat line 3', 5)).toBe('The /compress command failed');
    expect(await title('Refused: sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789', 6)).not.toContain('abcdefghijklmnop');
  });

  it('tells an error once when a window announces it again later, and again when it repeats', async () => {
    const d = desk();
    await d.tell.notice(entry({ rank: 4 }));
    await d.tell.notice(entry({ rank: 4 }));
    expect(d.shown).toHaveLength(1);
    await d.tell.notice(entry({ rank: 5, count: 2 }));
    expect(d.shown).toHaveLength(2);
  });

  it('tells a ready update once per version, and no download', async () => {
    const d = desk();
    await d.tell.update({ phase: 'downloading', version: '1.4.0', measured: '10%' });
    await d.tell.update({ phase: 'ready', version: '1.4.0', inPlace: true });
    await d.tell.update({ phase: 'ready', version: '1.4.0', inPlace: true });
    expect(d.texts()).toEqual(['Rotaris 1.4.0 is ready | ']);
  });
});

describe('when nothing is told, and what a press does', () => {
  it('sends none while a window has focus, nor with the switch off (clauses 1 and 4)', async () => {
    for (const d of [desk({ attended: true }), desk({ enabled: false })]) {
      await d.tell.session(session({ pendingApprovals: [{}] }));
      await d.tell.ended('S1', '/w', 'completed', outcome(), true);
      await d.tell.notice(entry());
      await d.tell.update({ phase: 'ready', version: '1.4.0' });
      expect(d.shown).toEqual([]);
    }
  });

  it('opens the session in its project (clause 3), and a press that cannot costs one log line', async () => {
    const d = desk();
    await d.tell.session(session({ pendingApprovals: [{}] }));
    d.shown[0]!.press();
    expect(d.opened).toEqual([{ project: '/home/u/atlas', sessionId: 'S1' }]);
    d.state.refuse = true;
    d.shown[0]!.press();
    await new Promise((r) => { setImmediate(r); });
    expect(d.logged).toHaveLength(1);
  });

  it('names the project alone where the session\'s name cannot be read', async () => {
    const d = desk({ name: async () => { throw new Error('the run host is gone'); } });
    await d.tell.ended('S1', '/home/u/atlas', 'completed', outcome(), true);
    expect(d.texts()).toEqual(['Run completed | atlas']);
  });

  it('carries the identity the installer writes into the Start Menu shortcut', () => {
    const packaging = readFileSync(fileURLToPath(new URL('../../electron-builder.yml', import.meta.url)), 'utf8');
    expect(/^appId: (.+)$/mu.exec(packaging)?.[1]).toBe(APP_USER_MODEL_ID);
  });
});
