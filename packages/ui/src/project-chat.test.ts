import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ProjectChatEntry, SessionListItemPayload } from '@rotaris/contracts';
import { PROJECT_CHAT_EMPTY, PROJECT_CHAT_READ_FAILED, ProjectChatCard, projectChatFlights, projectChatReportTone, type ProjectChatProps } from './ProjectChat.js';

/** PD-ORCH-024 clause 6: the card is a pure function of the ledger and the session list the Overview already holds. */
const entry = (over: Partial<ProjectChatEntry>): ProjectChatEntry => ({ seq: 1, at: 't', kind: 'ask', text: '', askSeq: null, sessionId: null, title: null, spawnState: null, status: null, stopReason: null, cost: null, ...over });
const row = (over: Partial<SessionListItemPayload>): SessionListItemPayload => ({ sessionId: 'A', label: 'l', status: 'running', branch: 'main', relativeTime: 'now', detail: '', awaitingInput: false, stale: false, tokens: 0, durationLabel: '', busy: true, requirementId: null, worktree: null, checkpointCount: 0, unreadable: null, name: null, title: null, pinned: false, archivedAt: null, unlandedFiles: null, ...over });
const ledger = [
  entry({ seq: 1, text: 'add export and dark mode' }), entry({ seq: 2, kind: 'reply', text: 'Two sessions.' }),
  entry({ seq: 3, kind: 'spawn', title: 'Add export', text: 'p', spawnState: 'started', sessionId: 'A' }), entry({ seq: 4, kind: 'spawn', title: 'Add dark mode', text: 'p', spawnState: 'started', sessionId: 'B' }),
  entry({ seq: 5, kind: 'spawn', title: 'Later', text: 'p', spawnState: 'queued' }), entry({ seq: 6, kind: 'spawn', title: 'Refused', text: 'p', spawnState: 'refused' }),
  entry({ seq: 7, kind: 'report', title: 'Add dark mode', sessionId: 'B', status: 'completed', stopReason: 'tasks_complete', text: 'Dark mode added.', cost: '$0.20' }),
];
const render = (over: Partial<ProjectChatProps> = {}) => renderToStaticMarkup(createElement(ProjectChatCard, { entries: ledger, state: 'idle', sessions: [row({ sessionId: 'A' })], focusedSessionId: 'A', onPost: async () => ({ ok: true as const }), onOpenSession: () => undefined, onRefresh: () => undefined, ...over }));

describe('PD-ORCH-024 clause 6: the project chat card', () => {
  it('the in-flight band holds the queued spawns and the started ones not yet reported, each in its live row\'s state', () => {
    expect(projectChatFlights(ledger, [row({ sessionId: 'A' })])).toEqual([{ seq: 3, title: 'Add export', sessionId: 'A', state: 'running' }, { seq: 5, title: 'Later', sessionId: null, state: 'queued' }]);
    expect(projectChatFlights(ledger, [row({ sessionId: 'A', status: 'waiting' })])[0]!.state).toBe('waiting');
    expect(projectChatFlights(ledger, [row({ sessionId: 'A', busy: false, status: 'paused' })])[0]!.state).toBe('idle');
    expect(projectChatFlights(ledger, [])[0]!.state).toBe('starting');
  });

  it('draws the counts, the flights, every entry by kind, and a session as a control that opens it', () => {
    const html = render();
    expect(html).toContain('data-testid="project-chat-counts"');
    expect(html).toMatch(/<span class="mono">1<\/span> of <span class="mono">3<\/span> running · <span class="mono">1<\/span> queued/);
    expect(html.match(/class="pchat__flight"/g)).toHaveLength(2);
    for (const kind of ['ask', 'reply', 'spawn', 'report']) expect(html).toContain(`data-kind="${kind}"`);
    expect(html).toContain('Dark mode added.');
    expect(html).toContain('$0.20');
    expect(html).toContain('focused');
    // A started spawn and a report open their session; a queued or refused spawn names none and is plain text.
    expect(html.match(/title="A"/g)).toHaveLength(2);
    expect(html).toMatch(/<span class="pchat__title">Refused<\/span>/);
  });

  it('says so when nothing was asked yet, and draws a failed read as its own cell with one control', () => {
    expect(render({ entries: [] })).toContain(PROJECT_CHAT_EMPTY);
    expect(render({ entries: [], state: 'loading' })).toContain('Reading the project chat');
    const failed = render({ entries: [], state: 'error', error: 'store busy' });
    expect(failed).toContain(PROJECT_CHAT_READ_FAILED);
    expect(failed).toContain('store busy');
    expect(failed).toContain('Read again');
  });

  it('a report\'s tone follows the run\'s status', () => {
    expect([projectChatReportTone('completed'), projectChatReportTone('failed'), projectChatReportTone('cancelled'), projectChatReportTone(null)]).toEqual(['done', 'fail', 'neutral', 'fail']);
  });

  it('the card\'s styles cite tokens alone', () => {
    const css = readFileSync(new URL('./shell.css', import.meta.url), 'utf8');
    const rules = css.split('\n').filter((l) => l.startsWith('.pchat'));
    expect(rules.length).toBeGreaterThan(10);
    for (const rule of rules) expect(rule, rule).not.toMatch(/\d+px|#[0-9a-f]{3,8}\b/i);
  });
});
