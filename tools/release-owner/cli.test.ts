import { describe, expect, it } from 'vitest';
import { POLL_INTERVAL_MS, runOwnerCommand, WAIT_LIMIT_MS, type Gh, type GhResult } from './cli.mjs';

/**
 * `pnpm release:owner` (R-138) — the owner's approval and publication, against a scripted `gh`: each case answers the
 * calls the command makes, in order, and records what it was asked (REQ-STARTUP-149's exit codes: 0, 1, 2).
 */

const ok = (body: unknown): GhResult => ({ status: 0, stdout: typeof body === 'string' ? body : JSON.stringify(body), stderr: '' });
const RUN_URL = 'https://github.com/Concrete-Dynamics/Rotaris/actions/runs/42';
const run = (status: string, tag = 'v0.2.0rc1') => ({ databaseId: 42, headBranch: tag, event: 'push', status, url: RUN_URL });
const pending = (canApprove: boolean, name = 'release') => [{ environment: { id: 7, name }, current_user_can_approve: canApprove }];

function scripted(answers: Array<(args: readonly string[]) => GhResult>) {
  const calls: string[][] = [];
  const gh: Gh = (args) => {
    calls.push([...args]);
    const next = answers.shift();
    if (!next) throw new Error(`unscripted gh call: ${args.join(' ')}`);
    return next(args);
  };
  return { gh, calls };
}

function exec(argv: string[], gh: Gh, extra: { sleep?: (ms: number) => void; now?: () => number } = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const code = runOwnerCommand(argv, { gh, out: (l) => out.push(l), err: (l) => err.push(l), sleep: () => {}, ...extra });
  return { code, out, err };
}

describe('release:owner approve', () => {
  it('approves the release environment of the tag run that waits on it', () => {
    const { gh, calls } = scripted([() => ok([run('completed', 'v0.1.0'), run('waiting')]), () => ok(pending(true)), () => ok('')]);
    const r = exec(['approve', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(0);
    expect(calls[1]).toEqual(['api', 'repos/{owner}/{repo}/actions/runs/42/pending_deployments']);
    expect(calls[2]).toEqual(expect.arrayContaining(['--method', 'POST', '-F', 'environment_ids[]=7', '-f', 'state=approved']));
    expect(r.out.join('\n')).toContain('gh run watch 42 --exit-status');
  });

  it('refuses when the tag has no run, naming the push that starts one', () => {
    const { gh } = scripted([() => ok([run('waiting', 'v0.1.0')])]);
    const r = exec(['approve', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(1);
    expect(r.err[0]).toBe('error: no Release run for v0.2.0rc1: push the tag first (git push origin v0.2.0rc1)');
  });

  it('refuses a run still building unless --wait is passed', () => {
    const { gh } = scripted([() => ok([run('in_progress')])]);
    const r = exec(['approve', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(1);
    expect(r.err[0]).toContain('is in_progress, not waiting');
    expect(r.err[0]).toContain('--wait');
  });

  it('with --wait, polls until the run reaches the gate, then approves', () => {
    const slept: number[] = [];
    const { gh, calls } = scripted([() => ok([run('in_progress')]), () => ok([run('in_progress')]), () => ok([run('waiting')]), () => ok(pending(true)), () => ok('')]);
    const r = exec(['approve', 'v0.2.0rc1', '--wait'], gh, { sleep: (ms) => slept.push(ms) });
    expect(r.code).toBe(0);
    expect(slept).toEqual([POLL_INTERVAL_MS, POLL_INTERVAL_MS]);
    expect(calls).toHaveLength(5);
    expect(r.out.filter((l) => l.includes('is in_progress'))).toHaveLength(1);
  });

  it('with --wait, gives up at the limit', () => {
    let t = 0;
    const answers = Array.from({ length: 1000 }, () => () => ok([run('in_progress')]));
    const { gh } = scripted(answers);
    const r = exec(['approve', 'v0.2.0rc1', '--wait'], gh, { now: () => t, sleep: (ms) => (t += ms) });
    expect(r.code).toBe(1);
    expect(r.err[0]).toContain(`within ${WAIT_LIMIT_MS / 60_000} minutes`);
  });

  it('refuses, and approves nothing, when GitHub says this account may not approve', () => {
    const { gh, calls } = scripted([() => ok([run('waiting')]), () => ok(pending(false))]);
    const r = exec(['approve', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(1);
    expect(r.err[0]).toContain('Prevent self-review');
    expect(calls).toHaveLength(2);
  });

  it('refuses a run that waits on another environment', () => {
    const { gh } = scripted([() => ok([run('waiting')]), () => ok(pending(true, 'staging'))]);
    const r = exec(['approve', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(1);
    expect(r.err[0]).toContain('(it waits on: staging)');
  });

  it('refuses a tag outside the release grammar before calling gh', () => {
    const { gh, calls } = scripted([]);
    expect(exec(['approve', 'v1.2'], gh).code).toBe(1);
    expect(calls).toHaveLength(0);
  });

  it('names gh when a call fails', () => {
    const { gh } = scripted([() => ({ status: 1, stdout: '', stderr: 'HTTP 401: Bad credentials' })]);
    const r = exec(['approve', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(1);
    expect(r.err[0]).toBe('error: gh run list failed: HTTP 401: Bad credentials');
  });
});

describe('release:owner publish', () => {
  const view = (isDraft: boolean, isPrerelease: boolean, tagName = 'v0.2.0rc1', name = 'Rotaris 0.2.0rc1') => ok({ tagName, name, isDraft, isPrerelease });

  it('publishes the draft with the channel\'s prerelease flag and reads it back', () => {
    const { gh, calls } = scripted([() => view(true, true), () => ok(''), () => view(false, true)]);
    const r = exec(['publish', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(0);
    expect(calls[1]).toEqual(['release', 'edit', 'v0.2.0rc1', '--draft=false', '--prerelease=true']);
    expect(r.out[0]).toBe('publish: "Rotaris 0.2.0rc1" is published, prerelease=true, as its channel says');
  });

  it('passes prerelease=false for a plain tag', () => {
    const { gh, calls } = scripted([() => view(true, false, 'v0.2.0', 'Rotaris 0.2.0'), () => ok(''), () => view(false, false, 'v0.2.0', 'Rotaris 0.2.0')]);
    expect(exec(['publish', 'v0.2.0'], gh).code).toBe(0);
    expect(calls[1]).toContain('--prerelease=false');
  });

  it('changes nothing for a release already published as its channel says', () => {
    const { gh, calls } = scripted([() => view(false, true)]);
    const r = exec(['publish', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(0);
    expect(calls).toHaveLength(1);
  });

  it('refuses a draft the pipeline did not make, and edits nothing', () => {
    const { gh, calls } = scripted([() => view(true, true, 'v0.2.0rc1', 'Something else')]);
    const r = exec(['publish', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(1);
    expect(calls).toHaveLength(1);
  });

  it('refuses when the host records something else after the edit', () => {
    const { gh } = scripted([() => view(true, true), () => ok(''), () => view(false, false)]);
    const r = exec(['publish', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(1);
    expect(r.err[0]).toContain('prerelease=false');
  });
});

describe('release:owner usage', () => {
  it.each([[[]], [['approve']], [['approve', 'v0.2.0', '--now']], [['publish', 'v0.2.0', '--wait']], [['tag', 'v0.2.0']]])('exits 2 on %j', (argv) => {
    const { gh, calls } = scripted([]);
    expect(exec(argv, gh).code).toBe(2);
    expect(calls).toHaveLength(0);
  });
});
