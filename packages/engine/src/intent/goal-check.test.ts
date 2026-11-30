import { describe, expect, it } from 'vitest';
import { FakeClock, millis } from '@rotaris/kernel';
import { modelError, type AgentBackend, type TurnInput, type TurnReport } from '@rotaris/model';
import { RungMemory, type ClassifierSlots } from './classifier.js';
import { checkGoal, GOAL_ANSWER_CAP, GOAL_CHECK_SYSTEM_PROMPT, GOAL_CHECK_TIMEOUT_MS, goalCheckUserText, readGoalVerdict } from './goal-check.js';

const M = (id: string) => ({ providerId: 'p', modelId: id, dialect: 'chat' as const });
const SLOTS: ClassifierSlots = { small: M('small'), fallback: M('fb'), summary: M('sum') };
const ok = (text: string): TurnReport => ({ status: 'succeeded', text, usage: { input: 1, output: 1 } });
const fail = (status: number, headline: string): TurnReport => ({ status: 'failed', text: '', usage: { input: 0, output: 0 }, error: modelError({ code: 'http', status, headline, transient: false }) });

function backend(script: (input: TurnInput, n: number) => TurnReport | 'hold') {
  const inputs: TurnInput[] = [];
  const b: AgentBackend = {
    ownsTheLoop: false,
    runTurn: async (input, _sink, signal) => {
      inputs.push(input);
      const r = script(input, inputs.length);
      if (r === 'hold') {
        await new Promise<void>((resolve) => { signal.addEventListener('abort', () => resolve(), { once: true }); });
        return { status: 'failed', text: '', usage: { input: 0, output: 0 }, error: modelError({ code: 'aborted', headline: 'aborted', transient: false }) };
      }
      return r;
    },
  };
  return { b, inputs };
}
const deps = (b: AgentBackend, clock = new FakeClock(), memory = new RungMemory()) => ({ backend: b, timers: clock.timers, credentialFor: () => async () => 'k', modelTimeoutMs: 30_000, memory, warn: () => undefined });
const never = () => new AbortController().signal;
const INPUT = { goal: 'Every importer test passes.', request: 'Fix the importer tests.', answer: 'Two of the three tests pass now.' };

describe('PD-ORCH-023 clause 5: the goal check', () => {
  it('is one request to the small model, carrying the goal, the request and the answer as quotations, and no tool', async () => {
    const { b, inputs } = backend(() => ok('{"met":false,"reason":"one test still fails"}'));
    expect(await checkGoal(INPUT, SLOTS, deps(b), never())).toEqual({ kind: 'unmet', reason: 'one test still fails' });
    expect(inputs).toHaveLength(1);
    expect(inputs[0]!.model.modelId).toBe('small');
    expect(inputs[0]!.tools).toEqual([]);
    expect(inputs[0]!.systemPrompt).toBe(GOAL_CHECK_SYSTEM_PROMPT);
    const sent = JSON.stringify(inputs[0]!.messages);
    for (const text of [INPUT.goal, INPUT.request, INPUT.answer]) expect(sent).toContain(text);
    expect(goalCheckUserText(INPUT)).toContain(`<goal>\n${INPUT.goal}\n</goal>`);
  });

  it('reads a verdict on a structured rung and on the text rung, and takes nothing else as one', () => {
    expect(readGoalVerdict('{"met":true,"reason":"all pass"}', 'json_schema')).toEqual({ kind: 'judged', met: true, reason: 'all pass' });
    expect(readGoalVerdict('```json\n{"met":false,"reason":"r"}\n```', 'json_object')).toEqual({ kind: 'judged', met: false, reason: 'r' });
    expect(readGoalVerdict('MET\nevery test passes', 'text')).toEqual({ kind: 'judged', met: true, reason: 'every test passes' });
    expect(readGoalVerdict('Unmet.\nthe build fails', 'text')).toEqual({ kind: 'judged', met: false, reason: 'the build fails' });
    expect(readGoalVerdict('{"met":"yes"}', 'json_schema')).toEqual({ kind: 'unmapped' });
    expect(readGoalVerdict('probably', 'text')).toEqual({ kind: 'unmapped' });
    expect(readGoalVerdict('no json here', 'json_object')).toEqual({ kind: 'no-json' });
    expect(readGoalVerdict('  ', 'json_schema')).toEqual({ kind: 'empty' });
  });

  it('a met verdict is met, with its reason cut to one line', async () => {
    const { b } = backend(() => ok('{"met":true,"reason":"the answer reports\\n all three tests passing"}'));
    expect(await checkGoal(INPUT, SLOTS, deps(b), never())).toEqual({ kind: 'met', reason: 'the answer reports all three tests passing' });
  });

  it('a long answer is read from its end, where a report concludes', () => {
    const text = goalCheckUserText({ ...INPUT, answer: `${'a'.repeat(GOAL_ANSWER_CAP)}THE END` });
    expect(text).toContain('THE END');
    expect(text.length).toBeLessThan(GOAL_ANSWER_CAP + 1_000);
  });

  it('clause 7: no goal, no answer, no small model, a failed call, an empty or unusable answer and the bound are all undecided, with the reason', async () => {
    const none = backend(() => ok('{"met":true}'));
    expect(await checkGoal({ ...INPUT, goal: '  ' }, SLOTS, deps(none.b), never())).toMatchObject({ kind: 'undecided' });
    expect(await checkGoal({ ...INPUT, answer: '' }, SLOTS, deps(none.b), never())).toMatchObject({ kind: 'undecided' });
    expect(await checkGoal(INPUT, { small: null, fallback: null, summary: null }, deps(none.b), never())).toMatchObject({ kind: 'undecided', reason: expect.stringContaining('no small model is configured') });
    expect(none.inputs).toEqual([]);
    expect(await checkGoal(INPUT, SLOTS, deps(backend(() => fail(500, 'server error')).b), never())).toMatchObject({ kind: 'undecided', reason: expect.stringContaining('the call failed') });
    expect(await checkGoal(INPUT, SLOTS, deps(backend(() => ok('')).b), never())).toMatchObject({ kind: 'undecided', reason: expect.stringContaining('empty response') });
    expect(await checkGoal(INPUT, SLOTS, deps(backend(() => ok('{"met":"maybe"}')).b), never())).toMatchObject({ kind: 'undecided', reason: expect.stringContaining('gave no verdict') });
    const clock = new FakeClock();
    const held = backend(() => 'hold');
    const pending = checkGoal(INPUT, SLOTS, deps(held.b, clock), never());
    await Promise.resolve();
    clock.advance(millis(GOAL_CHECK_TIMEOUT_MS));
    expect(await pending).toMatchObject({ kind: 'undecided', reason: expect.stringContaining('timed out after 20 s') });
  });

  it('a stop cancels the check, which is then undecided', async () => {
    const held = backend(() => 'hold');
    const stop = new AbortController();
    const pending = checkGoal(INPUT, SLOTS, deps(held.b), stop.signal);
    await Promise.resolve();
    stop.abort();
    expect(await pending).toMatchObject({ kind: 'undecided', reason: 'the check was cancelled' });
  });

  it('REQ-ORCH-010: a rejected structured rung is remembered and the next rung asked', async () => {
    const memory = new RungMemory();
    const { b, inputs } = backend((input) => (input.output?.kind === 'json_schema' ? fail(400, 'response_format json_schema is not supported') : ok('{"met":true,"reason":"done"}')));
    expect(await checkGoal(INPUT, SLOTS, deps(b, new FakeClock(), memory), never())).toEqual({ kind: 'met', reason: 'done' });
    expect(inputs.map((i) => i.output?.kind)).toEqual(['json_schema', 'json_object']);
    expect(memory.ladder('small')).toEqual(['json_object', 'text']);
  });
});
