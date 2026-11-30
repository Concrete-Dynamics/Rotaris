import { describe, expect, it } from 'vitest';
import {
  PROJECT_CHAT_ASK_MAX, PROJECT_CHAT_MAX_PARALLEL, PROJECT_CHAT_REPLY_MAX, PROJECT_CHAT_SPAWNS_PER_ASK, PROJECT_CHAT_SUMMARY_MAX, PROJECT_CHAT_TITLE_MAX,
  ProjectChatEntrySchema, projectChatFallbackRouting, projectChatLinkedSessions, projectChatStartable, projectChatSummaryOf, projectChatTitleOf, readProjectChatRouting, type ProjectChatEntry,
} from './project-chat.js';
import { CommandRequestSchema } from './commands.js';

/** PD-ORCH-024: the figures and the pure decisions the directive fixes, held where every owner reads them. */
const entry = (over: Partial<ProjectChatEntry>): ProjectChatEntry => ({ seq: 1, at: 't', kind: 'ask', text: '', askSeq: null, sessionId: null, title: null, spawnState: null, status: null, stopReason: null, cost: null, ...over });

describe('PD-ORCH-024 clause 2: the routing is model output, read by one reader', () => {
  it('keeps a spawn and a reply, replies first and joined into one', () => {
    const r = readProjectChatRouting({ actions: [{ action: 'spawn', title: ' Add  CSV export ', prompt: ' Add a CSV export. ' }, { action: 'reply', text: 'One session.' }, { action: 'reply', text: 'It reports here.' }] });
    expect(r).toEqual([{ action: 'reply', text: 'One session.\n\nIt reports here.' }, { action: 'spawn', title: 'Add CSV export', prompt: 'Add a CSV export.' }]);
  });
  it('drops an unknown action, a spawn with no prompt and every spawn past the bound; cuts a long title; titles a blank one from the prompt', () => {
    const spawns = Array.from({ length: PROJECT_CHAT_SPAWNS_PER_ASK + 2 }, (_, i) => ({ action: 'spawn', title: i === 0 ? 'x'.repeat(200) : '', prompt: `Piece ${i}\nmore` }));
    const r = readProjectChatRouting({ actions: [{ action: 'delete_everything' }, { action: 'spawn', title: 'no prompt', prompt: '  ' }, 7, ...spawns] })!;
    expect(r).toHaveLength(PROJECT_CHAT_SPAWNS_PER_ASK);
    expect(r[0]).toMatchObject({ action: 'spawn' });
    expect((r[0] as { title: string }).title).toHaveLength(PROJECT_CHAT_TITLE_MAX);
    expect((r[1] as { title: string }).title).toBe('Piece 1');
  });
  it('answers null for anything holding no usable action, which the caller answers with the fallback', () => {
    for (const v of [null, 'spawn', [], {}, { actions: 'x' }, { actions: [] }, { actions: [{ action: 'reply', text: ' ' }] }]) expect(readProjectChatRouting(v)).toBeNull();
  });
  it('cuts a reply and a spawn prompt to their bounds', () => {
    const r = readProjectChatRouting({ actions: [{ action: 'reply', text: 'r'.repeat(PROJECT_CHAT_REPLY_MAX + 50) }, { action: 'spawn', title: 't', prompt: 'p'.repeat(PROJECT_CHAT_ASK_MAX + 50) }] })!;
    expect((r[0] as { text: string }).text).toHaveLength(PROJECT_CHAT_REPLY_MAX);
    expect((r[1] as { prompt: string }).prompt).toHaveLength(PROJECT_CHAT_ASK_MAX);
  });
  it('the fallback is one session under the ask\'s own words, titled by its first line', () => {
    expect(projectChatFallbackRouting('\n  Fix the login redirect\nIt loops on Safari.  ')).toEqual([{ action: 'spawn', title: 'Fix the login redirect', prompt: 'Fix the login redirect\nIt loops on Safari.' }]);
    expect(projectChatTitleOf('   ')).toBe('Untitled session');
  });
});

describe('PD-ORCH-024 clause 4: what may start now', () => {
  const ledger = [entry({ seq: 1 }), entry({ seq: 2, kind: 'spawn', spawnState: 'started', sessionId: 'A' }), entry({ seq: 3, kind: 'spawn', spawnState: 'queued' }), entry({ seq: 4, kind: 'spawn', spawnState: 'refused' }), entry({ seq: 5, kind: 'spawn', spawnState: 'queued' }), entry({ seq: 6, kind: 'spawn', spawnState: 'queued' })];
  it('the queued spawns, oldest first, up to the room the busy sessions leave', () => {
    expect(projectChatStartable(ledger, 0).map((e) => e.seq)).toEqual([3, 5, 6]);
    expect(projectChatStartable(ledger, PROJECT_CHAT_MAX_PARALLEL - 1).map((e) => e.seq)).toEqual([3]);
    expect(projectChatStartable(ledger, PROJECT_CHAT_MAX_PARALLEL)).toEqual([]);
    expect(projectChatStartable(ledger, PROJECT_CHAT_MAX_PARALLEL + 4)).toEqual([]);
  });
  it('the sessions the chat is answerable for are its started spawns', () => {
    expect([...projectChatLinkedSessions(ledger).keys()]).toEqual(['A']);
  });
});

describe('PD-ORCH-024 clauses 1 and 5: the bounds an entry and a command are held to', () => {
  it('cuts a report\'s summary', () => {
    expect(projectChatSummaryOf(` ${'s'.repeat(PROJECT_CHAT_SUMMARY_MAX + 9)} `)).toHaveLength(PROJECT_CHAT_SUMMARY_MAX);
  });
  it('an entry parses, and one of an unknown kind does not', () => {
    expect(ProjectChatEntrySchema.safeParse(entry({ kind: 'report', status: 'completed' })).success).toBe(true);
    expect(ProjectChatEntrySchema.safeParse({ ...entry({}), kind: 'order' }).success).toBe(false);
  });
  it('the post command refuses blank text and text past the ask bound, and carries no workspace', () => {
    expect(CommandRequestSchema.safeParse({ kind: 'projectChat.post', text: 'add dark mode' }).success).toBe(true);
    expect(CommandRequestSchema.safeParse({ kind: 'projectChat.post', text: ' \n ' }).success).toBe(false);
    expect(CommandRequestSchema.safeParse({ kind: 'projectChat.post', text: 'x'.repeat(PROJECT_CHAT_ASK_MAX + 1) }).success).toBe(false);
    expect(CommandRequestSchema.parse({ kind: 'projectChat.read', workspaceId: 'w' })).toEqual({ kind: 'projectChat.read' });
  });
});
