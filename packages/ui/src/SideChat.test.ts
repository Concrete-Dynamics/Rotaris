import { describe, expect, it } from 'vitest';
import { CommandRequestSchema, SIDE_CHAT_LIMIT, SideChatActionSchema } from '@rotaris/contracts';
import { forkPrompt } from './SideChat.js';

describe('PD-CHAT-020 side chat', () => {
  const turn = { role: 'user' as const, text: 'What is a worktree?' };
  it('carries the exchange in speaker order as an editable prompt', () => {
    expect(forkPrompt([turn, { role: 'assistant', text: 'Another checkout.' }, { ...turn, text: 'Show me.' }]))
      .toBe('Continue this side conversation.\n\nYou: What is a worktree?\n\nAssistant: Another checkout.\n\nYou: Show me.');
  });
  it('bounds the context and leaves workspace selection to main', () => {
    const ask = { kind: 'sideChat.ask', messages: [turn] };
    expect(CommandRequestSchema.parse({ ...ask, workspaceRoot: 'foreign', sessionId: 'other' })).toEqual(ask);
    for (const messages of [[], Array(14).fill(turn), [{ ...turn, text: 'x'.repeat(SIDE_CHAT_LIMIT + 1) }]]) {
      expect(CommandRequestSchema.safeParse({ ...ask, messages }).success).toBe(false);
    }
    expect(SideChatActionSchema.safeParse({ kind: 'session.start' }).success).toBe(false);
  });
});
