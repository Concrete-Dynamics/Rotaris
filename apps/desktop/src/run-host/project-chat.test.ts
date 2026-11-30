import { describe, expect, it } from 'vitest';
import { PROJECT_CHAT_QUEUE_CAP, type ProjectChatEntry } from '@rotaris/contracts';
import { entriesOfRouting, entryOfRow, fallbackNotice, PROJECT_CHAT_QUEUE_FULL, PROJECT_CHAT_ROUTE_RECENT, routeInputOf, rowOfInput } from './project-chat.js';

const entry = (over: Partial<ProjectChatEntry>): ProjectChatEntry => ({ seq: 1, at: 't', kind: 'ask', text: '', askSeq: null, sessionId: null, title: null, spawnState: null, status: null, stopReason: null, cost: null, ...over });

describe('PD-ORCH-024: the run host\'s half of the project chat', () => {
  it('a row reads as an entry and back; a kind this build does not know reads as a notice', () => {
    const e = entry({ seq: 4, kind: 'spawn', text: 'p', askSeq: 3, title: 'T', spawnState: 'queued' });
    const { seq: _s, at: _a, ...input } = e;
    expect(entryOfRow({ seq: 4, at: 't', ...rowOfInput(input) })).toEqual(e);
    expect(entryOfRow({ seq: 1, at: 't', kind: 'future', text: 'x', ask_seq: null, session_id: null, title: null, spawn_state: 'odd', status: null, stop_reason: null, cost: null })).toMatchObject({ kind: 'notice', spawnState: null });
  });

  it('clause 2: the coordinator is told the earlier exchanges and each session by title and state, never a session the listing no longer holds', () => {
    const entries = [
      entry({ seq: 1, text: 'add export' }), entry({ seq: 2, kind: 'spawn', title: 'Add export', spawnState: 'started', sessionId: 'A' }),
      entry({ seq: 3, kind: 'spawn', title: 'Gone', spawnState: 'started', sessionId: 'Z' }), entry({ seq: 4, kind: 'spawn', title: 'Waiting', spawnState: 'queued' }),
      entry({ seq: 5, kind: 'report', title: 'Old', status: 'completed', text: 'Done.' }), entry({ seq: 6, kind: 'notice', text: 'n' }), entry({ seq: 7, text: 'how is it going?' }),
    ];
    const input = routeInputOf(entries, 7, 'how is it going?', [{ sessionId: 'A', status: 'running', awaitingInput: true }]);
    expect(input.sessions).toEqual([{ title: 'Add export', state: 'running', awaitingInput: true }, { title: 'Waiting', state: 'queued', awaitingInput: false }]);
    expect(input.recent).toEqual([{ who: 'person', text: 'add export' }, { who: 'report', text: 'Old ended completed: Done.' }]);
    const many = Array.from({ length: 30 }, (_, i) => entry({ seq: i + 1, text: `ask ${i + 1}` }));
    expect(routeInputOf(many, 31, 'x', []).recent).toHaveLength(PROJECT_CHAT_ROUTE_RECENT);
  });

  it('clauses 2 and 4: a routing is recorded as its notice, its reply, then one queued spawn per session', () => {
    const rows = entriesOfRouting(9, { actions: [{ action: 'reply', text: 'Two sessions.' }, { action: 'spawn', title: 'A', prompt: 'do a' }, { action: 'spawn', title: 'B', prompt: 'do b' }], model: null, fallback: 'the call failed' }, 0);
    expect(rows.map((r) => [r.kind, r.ask_seq, r.title, r.spawn_state])).toEqual([['notice', 9, null, null], ['reply', 9, null, null], ['spawn', 9, 'A', 'queued'], ['spawn', 9, 'B', 'queued']]);
    expect(rows[0]!.text).toBe(fallbackNotice('the call failed'));
    expect(rows[2]!.text).toBe('do a');
  });

  it('clause 4: an ask that would pass the queue cap queues none of its sessions and says so', () => {
    const routing = { actions: [{ action: 'spawn' as const, title: 'A', prompt: 'a' }, { action: 'spawn' as const, title: 'B', prompt: 'b' }], model: 'p/m', fallback: null };
    expect(entriesOfRouting(1, routing, PROJECT_CHAT_QUEUE_CAP - 2).filter((r) => r.kind === 'spawn')).toHaveLength(2);
    const full = entriesOfRouting(1, routing, PROJECT_CHAT_QUEUE_CAP - 1);
    expect(full.map((r) => [r.kind, r.text])).toEqual([['notice', PROJECT_CHAT_QUEUE_FULL]]);
  });
});
