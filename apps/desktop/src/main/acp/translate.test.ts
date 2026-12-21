import { describe, expect, it } from 'vitest';
import type { ApprovalPayload, QuestionPrompt, TranscriptRow } from '@rotaris/contracts';
import { answersFromElicitation, elicitationFor, optionFromPermissionResponse, permissionRequestFor, RowTracker, stopReasonFor, toolKindFor } from './translate.js';
import { acpEnumValues, acpSchemaProblems } from './acp-schema.test-support.js';

const at = '2026-12-16T10:00:00Z';
const row = (index: number, kind: string, body: string, extra: Partial<TranscriptRow> = {}): TranscriptRow => ({ index, kind, settled: false, body, at, ts: '10:00:00', ...extra });
const notification = (sessionId: string, update: unknown) => ({ sessionId, update });

/** PD-MCP-006 / ADR-0069 point 11: the run host's rows, as the ACP updates a client reads. */
describe('RowTracker', () => {
  it('turns an agent row that grows into deltas whose concatenation is the final body', () => {
    const t = new RowTracker({ maxTextChars: 1000 });
    const out = [
      ...t.apply(0, [row(0, 'agent', 'Hel')], false),
      ...t.apply(0, [row(0, 'agent', 'Hello, wor')], false),
      ...t.apply(0, [row(0, 'agent', 'Hello, world.', { settled: true })], false),
    ];
    expect(out.map((u) => (u as unknown as { content: { text: string } }).content.text).join('')).toBe('Hello, world.');
    expect(out.every((u) => u['sessionUpdate'] === 'agent_message_chunk')).toBe(true);
    for (const u of out) expect(acpSchemaProblems('SessionNotification', notification('s', u))).toEqual([]);
  });

  it('sends nothing for a row that did not grow', () => {
    const t = new RowTracker({ maxTextChars: 1000 });
    t.apply(0, [row(0, 'agent', 'abc')], false);
    expect(t.apply(0, [row(0, 'agent', 'abc')], false)).toEqual([]);
  });

  it('sends a settled body that rewrote the streamed text as a message of its own, once', () => {
    const t = new RowTracker({ maxTextChars: 1000 });
    t.apply(0, [row(0, 'agent', 'draft answer')], false);
    expect(t.apply(0, [row(0, 'agent', 'other words')], false)).toEqual([]);
    const settled = t.apply(0, [row(0, 'agent', 'Final answer', { settled: true })], false);
    expect(settled).toHaveLength(1);
    expect((settled[0] as unknown as { content: { text: string } }).content.text).toBe('Final answer');
    expect(t.apply(0, [row(0, 'agent', 'Final answer', { settled: true })], false)).toEqual([]);
  });

  it('turns thinking into thought chunks and leaves the prompt echo out of a live stream', () => {
    const t = new RowTracker({ maxTextChars: 1000 });
    const out = t.apply(0, [row(0, 'user', 'fix the test', { settled: true }), row(1, 'thinking', 'look at the failure')], false);
    expect(out).toHaveLength(1);
    expect(out[0]!['sessionUpdate']).toBe('agent_thought_chunk');
  });

  it('replays a user row as a user message chunk', () => {
    const t = new RowTracker({ maxTextChars: 1000 });
    const out = t.apply(0, [row(0, 'user', 'fix the test', { settled: true }), row(1, 'agent', 'done', { settled: true })], true);
    expect(out.map((u) => u['sessionUpdate'])).toEqual(['user_message_chunk', 'agent_message_chunk']);
    for (const u of out) expect(acpSchemaProblems('SessionNotification', notification('s', u))).toEqual([]);
  });

  it('turns a tool row into one tool_call and one update per status change, with its input and its output', () => {
    const t = new RowTracker({ maxTextChars: 1000 });
    const running = t.apply(0, [row(0, 'tool', 'read_file', { toolName: 'read_file', toolStatus: 'running', callKey: 'call-1', input: '{"path":"src/a.ts"}' })], false);
    expect(running).toEqual([{ sessionUpdate: 'tool_call', toolCallId: 'call-1', title: 'read_file src/a.ts', kind: 'read', status: 'in_progress', rawInput: { path: 'src/a.ts' } }]);
    expect(t.apply(0, [row(0, 'tool', 'read_file', { toolName: 'read_file', toolStatus: 'running', callKey: 'call-1', input: '{"path":"src/a.ts"}' })], false)).toEqual([]);
    const done = t.apply(0, [row(0, 'tool', 'Read 3 lines', { settled: true, toolName: 'read_file', toolStatus: 'ok', callKey: 'call-1', input: '{"path":"src/a.ts"}', output: 'line 1\nline 2\nline 3' })], false);
    expect(done).toEqual([{ sessionUpdate: 'tool_call_update', toolCallId: 'call-1', status: 'completed', rawOutput: { output: 'line 1\nline 2\nline 3' }, content: [{ type: 'content', content: { type: 'text', text: 'line 1\nline 2\nline 3' } }] }]);
    for (const u of [...running, ...done]) expect(acpSchemaProblems('SessionNotification', notification('s', u))).toEqual([]);
  });

  it('reports a blocked or failed call as failed, and a call first seen settled as one tool_call', () => {
    const t = new RowTracker({ maxTextChars: 1000 });
    const out = t.apply(0, [row(0, 'tool', 'Denied', { settled: true, toolName: 'terminal', toolStatus: 'blocked', callKey: 'c', input: '{"command":"rm -rf /"}', blockedReason: 'denied' })], false);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ sessionUpdate: 'tool_call', status: 'failed', kind: 'execute' });
  });

  it('keeps an unparsable input as a string and bounds a long output', () => {
    const t = new RowTracker({ maxTextChars: 10 });
    const out = t.apply(0, [row(0, 'tool', 'x', { settled: true, toolName: 'grep', toolStatus: 'ok', callKey: 'g', input: 'not json', output: 'a'.repeat(50) })], false);
    expect(out[0]).toMatchObject({ rawInput: 'not json', kind: 'search' });
    const text = (out[0] as unknown as { content: { content: { text: string } }[] }).content[0]!.content.text;
    expect(text.startsWith('aaaaaaaaaa')).toBe(true);
    expect(text).toContain('characters omitted');
  });

  it('attaches a diff row to its call', () => {
    const t = new RowTracker({ maxTextChars: 1000 });
    t.apply(0, [row(0, 'tool', 'write_file', { toolName: 'write_file', toolStatus: 'running', callKey: 'w', input: '{"path":"a"}' })], false);
    const out = t.apply(1, [row(1, 'diff', 'a', { settled: true, callKey: 'w', diff: '@@ -1 +1 @@\n-a\n+b' })], false);
    expect(out).toEqual([{ sessionUpdate: 'tool_call_update', toolCallId: 'w', content: [{ type: 'content', content: { type: 'text', text: '@@ -1 +1 @@\n-a\n+b' } }] }]);
  });

  it('finds the running call an approval is about, else none', () => {
    const t = new RowTracker({ maxTextChars: 1000 });
    t.apply(0, [row(0, 'tool', 'terminal', { toolName: 'terminal', toolStatus: 'running', callKey: 'call-9', input: '{"command":"npm test"}' })], false);
    expect(t.runningCallFor('terminal')).toBe('call-9');
    expect(t.runningCallFor('write_file')).toBeNull();
  });
});

describe('the mappings', () => {
  it('maps the product\'s tools to ACP kinds', () => {
    expect(['read_file', 'haet_read', 'git_read', 'write_file', 'haet_edit', 'grep', 'glob', 'terminal', 'fetch', 'todo', 'delegate'].map(toolKindFor))
      .toEqual(['read', 'read', 'read', 'edit', 'edit', 'search', 'search', 'execute', 'fetch', 'think', 'other']);
  });

  it('maps a turn\'s end to an ACP stop reason, and a failure to no stop reason', () => {
    expect(stopReasonFor('completed')).toBe('end_turn');
    expect(stopReasonFor('limit')).toBe('max_turn_requests');
    expect(stopReasonFor('cancelled')).toBe('cancelled');
    expect(stopReasonFor('failed')).toBeNull();
  });

  const approval: ApprovalPayload = { request_id: 'r1', session_id: 's', agent_id: 'run', persona: 'orchestrator', tool_name: 'terminal', command: 'npm test', argument_summary: 'npm test', rule_id: 'ask:terminal', reason: 'commands ask', sequence: 1 };

  it('offers exactly the desktop\'s three answers, and nothing that writes a rule', () => {
    const req = permissionRequestFor('s', approval, 'call-9');
    expect(req.options.map((o) => [o.optionId, o.kind])).toEqual([['once', 'allow_once'], ['session', 'allow_always'], ['deny', 'reject_once']]);
    expect(req.toolCall).toMatchObject({ toolCallId: 'call-9', status: 'pending', kind: 'execute' });
    expect(acpSchemaProblems('RequestPermissionRequest', req)).toEqual([]);
    expect(permissionRequestFor('s', approval, null).toolCall.toolCallId).toBe('approval-r1');
    expect(req._meta).toEqual({ rotaris: { approvalRequestId: 'r1' } });
  });

  it('reads the client\'s permission answer as one of the three, and a cancelled outcome as none', () => {
    expect(optionFromPermissionResponse({ outcome: { outcome: 'selected', optionId: 'session' } })).toBe('session');
    expect(optionFromPermissionResponse({ outcome: { outcome: 'selected', optionId: 'always' } })).toBeNull();
    expect(optionFromPermissionResponse({ outcome: { outcome: 'cancelled' } })).toBeNull();
  });

  const question: QuestionPrompt = { request_id: 'q1', session_id: 's', conversation_id: 'c', agent_id: 'run', persona: 'orchestrator', steps: [
    { id: 'lib', title: 'Which library?', description: 'Pick one', options: [{ label: 'zod', description: 'schemas' }, { label: 'yup', description: '' }], allow_freeform: true },
    { id: 'why', title: 'Why?', description: '', options: [], allow_freeform: true },
  ] };

  it('builds a flat form with one field per step and a free-text field where a choice allows one', () => {
    const e = elicitationFor('s', question);
    expect(e.mode).toBe('form');
    expect(Object.keys(e.requestedSchema.properties)).toEqual(['lib', 'lib__other', 'why']);
    expect(acpSchemaProblems('CreateElicitationRequest', e)).toEqual([]);
  });

  it('keeps auxiliary fields disjoint and ignores a free-text answer to a closed choice', () => {
    const second = { ...question.steps[1]!, id: 'lib__other' };
    const q = { ...question, steps: [question.steps[0]!, second] };
    expect(Object.keys(elicitationFor('s', q).requestedSchema.properties)).toEqual(['lib', 'lib__other_', 'lib__other']);
    expect(answersFromElicitation(q, { lib: 'zod', lib__other: 'why' })).toEqual({ selected: { lib: 'zod' }, freeform: { lib__other: 'why' } });
    const closed = { ...q, steps: [{ ...q.steps[0]!, allow_freeform: false }] };
    expect(answersFromElicitation(closed, { lib__other: 'other' })).toEqual({ selected: {}, freeform: {} });
  });

  it('reads an accepted form back as the desktop\'s answer', () => {
    expect(answersFromElicitation(question, { lib: 'zod', lib__other: '', why: 'smaller' })).toEqual({ selected: { lib: 'zod' }, freeform: { why: 'smaller' } });
    expect(answersFromElicitation(question, { lib: 'something else', lib__other: 'valibot', why: 'x' })).toEqual({ selected: {}, freeform: { lib: 'valibot', why: 'x' } });
  });

  it('is checked by a validator that refuses a malformed message, against the official enums', () => {
    expect(acpSchemaProblems('SessionNotification', notification('s', { sessionUpdate: 'agent_message_chunk' }))).not.toEqual([]);
    expect(acpSchemaProblems('SessionNotification', notification('s', { sessionUpdate: 'tool_call_update', toolCallId: 'x', status: 'done' }))).not.toEqual([]);
    expect(acpSchemaProblems('RequestPermissionRequest', { sessionId: 's', options: [] })).not.toEqual([]);
    for (const end of ['completed', 'limit', 'cancelled'] as const) expect(acpEnumValues('StopReason')).toContain(stopReasonFor(end));
    for (const t of ['read_file', 'write_file', 'grep', 'terminal', 'fetch', 'todo', 'delegate']) expect(acpEnumValues('ToolKind')).toContain(toolKindFor(t));
    expect(acpEnumValues('PermissionOptionKind')).toEqual(expect.arrayContaining(['allow_once', 'allow_always', 'reject_once']));
  });
});
