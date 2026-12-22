import { afterAll, describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripVt } from './classify.js';
import { performance } from 'node:perf_hooks';
import { shell, PS, SH, root, ctx, manager, tool, diag, output, args, disposeTerminalFixture } from './terminal.test-support.js';

/**
 * Part 14 of 15 of the real-PTY cases of `terminal.test.ts`, which were one describe in that file. They are spread over
 * files so that the real-process project can run them side by side on a host with cores to spare (`vitest.config.ts`,
 * `REAL_PROCESS_WORKERS`); each file has a manager, a shell session and a scratch root of its own, from
 * `terminal.test-support.ts`. A new case goes into the part its neighbours are in, or into the shortest one.
 */
afterAll(disposeTerminalFixture);

describe.skipIf(!shell)('terminal — a real shell through a real PTY (ADR-0020, REQ-TOOLS-097..104, 179, 187)', () => {
  it('REQ-TOOLS-098: a call with no timeout that produces nothing for the no-output window returns −1 while the process keeps running; an empty command polls', async () => {
    const t = await tool();
    const r = await t.execute(args({ command: `${SH.sleep(3)}; ${SH.echo('done-later')}` }), ctx());
    expect(diag(r.text)).toMatchObject({ exit_code: -1, outcome_kind: 'soft_pause', outcome_severity: 'warning' });
    expect(diag(r.text)['failure_kind']).toBeUndefined();
    expect(r.text).toContain('No output for 1.5 seconds in the merged terminal stream; stdout and stderr are both captured.');
    expect(r.text).toContain('Poll by calling the tool again with an empty command');
    expect(r.text).not.toContain('re-run the command with 2>&1');
    await new Promise((res) => setTimeout(res, 3_500));
    const poll = await t.execute(args({ command: '' }), ctx());
    expect(output(poll.text)).toContain('done-later');
  }, 20_000);
  // Live-run L2: five polls in 21.6 s each said "No output for 30 seconds" after under a millisecond, and the model counted
  // thirty seconds a poll. A poll returns at once; what it states is what it measured.
  it('REQ-TOOLS-098 (live-run L2): an empty poll states the time it actually waited, not the no-output window it did not wait out', async () => {
    const t = await tool();
    const r = await t.execute(args({ command: `${SH.sleep(4)}; ${SH.echo('late')}` }), ctx());
    expect(diag(r.text)['outcome_kind']).toBe('soft_pause');
    const t0 = performance.now();
    const poll = await t.execute(args({ command: '' }), ctx());
    const took = performance.now() - t0;
    expect(diag(poll.text)).toMatchObject({ exit_code: -1, outcome_kind: 'soft_pause' });
    expect(output(poll.text)).toBe('(no output)');
    expect(poll.text).not.toContain('No output for 1.5 seconds');
    const since = /No new output in (under 0\.1|\d+\.\d) seconds since the previous observation, and none for (\d+\.\d) seconds in the merged terminal stream; stdout and stderr are both captured\./.exec(poll.text);
    expect(since, poll.text).not.toBeNull();
    // What it states it waited is no more than the call took (plus the stated precision), and the silence is at least the window.
    if (since![1] !== 'under 0.1') expect(Number(since![1]) * 1000).toBeLessThanOrEqual(took + 100);
    expect(Number(since![2])).toBeGreaterThanOrEqual(1.5);
    expect(poll.text).toContain('The process may still be running. Poll by calling the tool again with an empty command, or interrupt by sending C-c with is_input=true.');
    await new Promise((res) => setTimeout(res, 3_000));
    const done = await t.execute(args({ command: '' }), ctx());
    expect(output(done.text)).toContain('late');
    expect(diag(done.text)['exit_code']).toBe(0);
  }, 20_000);
  it('REQ-TOOLS-127 (live-run L9): the tap a live stream reads carries what the command wrote, and none of the wrapper, the markers or the snapshot', async () => {
    const t = await tool();
    const session = manager!.session('s1:orchestrator', root);
    let tapped = '';
    const untap = session.onOutput((chunk) => { tapped += chunk; });
    const r = await t.execute(args({ command: `${SH.echo('first-line')}; ${SH.echo('second-line')}`, timeout: 15 }), ctx());
    untap();
    expect(output(r.text)).toBe('first-line\nsecond-line');
    expect(stripVt(tapped).split('\n').map((l) => l.trim()).filter((l) => l !== '')).toEqual(['first-line', 'second-line']);
    expect(tapped).not.toContain('__rot_');
  }, 20_000);
  it('REQ-TOOLS-101/102: validation refusals and the reset confirmation', async () => {
    const t = await tool();
    expect(diag((await t.execute(args({ command: 'x', reset: true, is_input: true }), ctx())).text)).toMatchObject({ failure_kind: 'invalid_request', outcome_kind: 'invalid_request' });
    expect((await t.execute(args({ command: '', background: true }), ctx())).text).toContain('A command is required when background=True.');
    expect((await t.execute(args({ session_action: 'send_input', session_id: 'ts_00000000' }), ctx())).text).toContain('send_input requires input_data.');
    const reset = await t.execute(args({ command: '', reset: true }), ctx());
    expect(reset.text).toContain('The terminal session has been reset');
    expect(reset.label).toBe('$ [RESET]');
  }, 20_000);
  it.skipIf(PS)('REQ-TOOLS-097/187: a readonly pager survives the next wrapper and the command reaches its end marker', async () => {
    const t = await tool();
    const c = { ...ctx(), sessionId: 'readonly-pager' };
    const setup = await t.execute(args({ command: 'readonly PAGER=cat; unset GIT_PAGER', timeout: 10 }), c);
    expect(diag(setup.text)['exit_code']).toBe(0);
    const result = await t.execute(args({ command: 'echo "$PAGER:$GIT_PAGER"; (exit 7)', timeout: 10 }), c);
    expect(diag(result.text)['exit_code']).toBe(7);
    expect(output(result.text)).toBe('cat:cat');
  }, 25_000);

  it.skipIf(PS)('REQ-TOOLS-097/187: unset readonly pagers do not abort the next command or leak export errors', async () => {
    const t = await tool();
    const c = { ...ctx(), sessionId: 'readonly-unset-pagers' };
    const setup = await t.execute(args({ command: 'unset GIT_PAGER PAGER; readonly GIT_PAGER PAGER', timeout: 10 }), c);
    expect(diag(setup.text)['exit_code']).toBe(0);
    const result = await t.execute(args({ command: 'echo "ran:${GIT_PAGER+x}:${PAGER+x}"; (exit 7)', timeout: 10 }), c);
    expect(diag(result.text)['exit_code']).toBe(7);
    expect(output(result.text)).toBe('ran::');
  }, 25_000);

  it('REQ-TOOLS-097: a prior call clearing the pagers cannot wedge the next git diff', async () => {
    const t = await tool();
    const clear = PS ? '$env:GIT_PAGER = $null; $env:PAGER = $null' : 'unset GIT_PAGER PAGER';
    const cleared = await t.execute(args({ command: clear, timeout: 10 }), ctx());
    expect(diag(cleared.text)['exit_code']).toBe(0);
    writeFileSync(join(root, 'before'), 'old-line\n');
    writeFileSync(join(root, 'after'), 'new-line\n');
    // With no guard this pager consumes the diff instead of waiting for a real keystroke.
    const command = 'git -c core.pager="cat >/dev/null" diff --no-index -- before after';
    const result = await t.execute(args({ command, timeout: 10 }), ctx());
    expect(output(result.text)).toContain('+new-line');
    expect(diag(result.text)['exit_code']).toBe(1);
  }, 25_000);

  it.skipIf(PS)('REQ-TOOLS-097/187: explicitly empty pagers stay empty on the next command', async () => {
    const t = await tool();
    const c = { ...ctx(), sessionId: 'empty-pagers' };
    const setup = await t.execute(args({ command: 'export GIT_PAGER="" PAGER=""', timeout: 10 }), c);
    expect(diag(setup.text)['exit_code']).toBe(0);
    const result = await t.execute(args({ command: 'echo "${GIT_PAGER+set}:${GIT_PAGER}:${PAGER+set}:${PAGER}"', timeout: 10 }), c);
    expect(diag(result.text)['exit_code']).toBe(0);
    expect(output(result.text)).toBe('set::set:');
  }, 25_000);

  it('a real diff-with-differences reads success, not shell_failure, end to end', async () => {
    const t = await tool();
    // The two files are WRITTEN, and they differ. Without them git exits 1 saying `Could not access 'a'` —
    // an error that happens to share the status the carve-out is about, so the case would pass while proving
    // nothing about a diff. Their content differs on one line, so exit 1 carries a real hunk.
    mkdirSync(join(root, 'src'), { recursive: true });
    writeFileSync(join(root, 'a'), 'one\ntwo\nthree\n');
    writeFileSync(join(root, 'b'), 'one\nTWO\nthree\n');
    writeFileSync(join(root, 'src', 'a.ts'), 'export const a = 1;\n');
    // The run's shape: `git diff --no-index` with differences exits 1 carrying the payload.
    // Windows PowerShell 5.1 has no `||`, and a line it cannot parse is now its own exit-1 parse error
    // (docs/archive/defects/a-single-line-powershell-command-that-throws-loses-its-end-frame.md), so PowerShell's spelling
    // is the `;` both shells read; the second diff's status is the call's either way.
    const twice = PS ? 'git diff --no-index -- a b; git diff --no-index -- a b' : 'git diff --no-index -- a b || true; git diff --no-index -- a b';
    const r = await t.execute(args({ command: twice, timeout: 15 }), ctx());
    expect(diag(r.text)['exit_code']).toBe(1);
    expect(diag(r.text)).toMatchObject({ outcome_kind: 'success', outcome_severity: 'info' });
    expect(r.isError).toBe(false);
    // The payload, not just the status: a pager left to start would have eaten this and the status both.
    expect(output(r.text)).toContain('-two');
    expect(output(r.text)).toContain('+TWO');
    // And a no-match search answers rather than fails — `findstr` on Windows, `grep` on POSIX.
    const search = PS ? 'findstr /C:definitely-not-here-xyz src\\a.ts; echo "search said $LASTEXITCODE"' : 'grep definitely-not-here-xyz src/a.ts; echo "grep said $?"';
    const g = await t.execute(args({ command: search, timeout: 15 }), ctx());
    expect(output(g.text)).toContain('said 1');
  }, 30_000);
});
