import { describe, expect, it } from 'vitest';
import {
  cutProblems,
  dispatchedRun,
  draftAssetProblems,
  FIND_LIMIT_MS,
  POLL_INTERVAL_MS,
  runOwnerCommand,
  WAIT_LIMIT_MS,
  type Gh,
  type GhResult,
} from './cli.mjs';

/**
 * `pnpm release:owner` (R-142, R-145, PD-STARTUP-015) — a release dispatched and followed through `gh api`, and the
 * publication the publish workflow runs, against a scripted `gh`: each case answers the calls the command makes, in
 * order, and records what it was asked (REQ-STARTUP-149's exit codes: 0, 1, 2).
 */

const ok = (body: unknown): GhResult => ({ status: 0, stdout: typeof body === 'string' ? body : JSON.stringify(body), stderr: '' });
const RUN_URL = 'https://github.com/Concrete-Dynamics/Rotaris/actions/runs/42';
const FP = `sha256:${'a'.repeat(64)}`;
const file = (value: unknown) => ok({ content: Buffer.from(JSON.stringify(value)).toString('base64'), encoding: 'base64' });
const pkg = (version = '0.2.0rc1') => file({ name: '@rotaris/desktop', version });
const record = (...versions: string[]) => file({ schemaVersion: 1, releases: versions.map((version) => ({ version, keys: [FP] })) });
const noRefs = () => ok([]);
const apiRun = (status: string, conclusion: string | null = null, title = 'Release v0.2.0rc1', created = '2026-12-09T15:00:00Z') => ({
  id: 42,
  status,
  conclusion,
  html_url: RUN_URL,
  display_title: title,
  created_at: created,
});
const T0 = Date.parse('2026-12-09T15:00:00Z');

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
  const code = runOwnerCommand(argv, { gh, out: (l) => out.push(l), err: (l) => err.push(l), sleep: () => {}, now: () => T0, ...extra });
  return { code, out, err };
}

describe('release:owner cut', () => {
  const checks = [() => pkg(), () => record('0.1.0', '0.2.0rc1'), noRefs];

  it('checks main, then dispatches release.yml on main with the tag and the publish choice', () => {
    const { gh, calls } = scripted([...checks, () => ok({ workflow_run_id: 42 }), () => ok(apiRun('queued'))]);
    const r = exec(['cut', 'v0.2.0rc1', '--publish'], gh);
    expect(r.code).toBe(0);
    expect(calls[0]).toEqual(['api', 'repos/{owner}/{repo}/contents/apps/desktop/package.json?ref=main']);
    expect(calls[1]).toEqual(['api', 'repos/{owner}/{repo}/contents/tools/release-pipeline/key-record.json?ref=main']);
    expect(calls[2]).toEqual(['api', 'repos/{owner}/{repo}/git/matching-refs/tags/v0.2.0rc1']);
    expect(calls[3]).toEqual([
      'api', '--method', 'POST', 'repos/{owner}/{repo}/actions/workflows/release.yml/dispatches',
      '-f', 'ref=main', '-f', 'inputs[tag]=v0.2.0rc1', '-f', 'inputs[publish]=true', '-F', 'return_run_details=true',
    ]);
    expect(calls[4]).toEqual(['api', 'repos/{owner}/{repo}/actions/runs/42']);
    expect(r.out[0]).toBe(`cut: dispatched ${RUN_URL} for v0.2.0rc1 on main, publishing at the end`);
    expect(r.out[1]).toBe('cut: follow it with: pnpm release:owner watch v0.2.0rc1');
  });

  it('passes publish=false without --publish, and finds the run by its name where GitHub answers 204', () => {
    const { gh, calls } = scripted([...checks, () => ok(''), () => ok({ workflow_runs: [] }), () => ok({ workflow_runs: [apiRun('queued')] })]);
    const r = exec(['cut', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(0);
    expect(calls[3]).toContain('inputs[publish]=false');
    expect(calls[4]?.[1]).toBe('repos/{owner}/{repo}/actions/workflows/release.yml/runs?event=workflow_dispatch&branch=main&per_page=30');
    expect(r.out[0]).toContain('ending at the draft');
  });

  it('gives up looking for the dispatched run at its limit', () => {
    let t = T0;
    const answers = [...checks, () => ok(''), ...Array.from({ length: 100 }, () => () => ok({ workflow_runs: [] }))];
    const { gh } = scripted(answers);
    const r = exec(['cut', 'v0.2.0rc1'], gh, { now: () => t, sleep: (ms) => (t += ms) });
    expect(r.code).toBe(1);
    expect(r.err[0]).toContain(`within ${FIND_LIMIT_MS / 1000} s`);
  });

  it('with --wait, follows the run to its success', () => {
    const slept: number[] = [];
    const { gh } = scripted([...checks, () => ok({ workflow_run_id: 42 }), () => ok(apiRun('queued')), () => ok(apiRun('in_progress')), () => ok(apiRun('completed', 'success'))]);
    const r = exec(['cut', 'v0.2.0rc1', '--wait', '--publish'], gh, { sleep: (ms) => slept.push(ms) });
    expect(r.code).toBe(0);
    expect(slept).toEqual([POLL_INTERVAL_MS, POLL_INTERVAL_MS]);
    expect(r.out.at(-1)).toBe(`cut: ${RUN_URL} succeeded`);
  });

  it('with --wait, refuses a failed run, naming the jobs that did not pass', () => {
    const jobs = { jobs: [{ name: 'guard', conclusion: 'success' }, { name: 'build (windows-x64)', conclusion: 'failure' }, { name: 'publish', conclusion: 'skipped' }] };
    const { gh } = scripted([...checks, () => ok({ workflow_run_id: 42 }), () => ok(apiRun('completed', 'failure')), () => ok(jobs)]);
    const r = exec(['cut', 'v0.2.0rc1', '--wait'], gh);
    expect(r.code).toBe(1);
    expect(r.err[0]).toBe(`error: ${RUN_URL} ended failure; failed: build (windows-x64) (failure)`);
  });

  it('refuses, and dispatches nothing, when main is not ready for the tag', () => {
    const { gh, calls } = scripted([() => pkg('0.1.0'), () => record('0.1.0'), () => ok([{ ref: 'refs/tags/v0.2.0rc1' }])]);
    const r = exec(['cut', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(1);
    expect(calls).toHaveLength(3);
    expect(r.err[0]).toContain('declares version 0.1.0');
    expect(r.err[0]).toContain('has no row for 0.2.0rc1');
    expect(r.err[0]).toContain('already exists');
  });

  it('refuses a tag outside the release grammar before calling gh', () => {
    const { gh, calls } = scripted([]);
    expect(exec(['cut', 'v1.2'], gh).code).toBe(1);
    expect(calls).toHaveLength(0);
  });

  it('names gh when a call fails', () => {
    const { gh } = scripted([() => ({ status: 1, stdout: '', stderr: 'HTTP 401: Bad credentials' })]);
    const r = exec(['cut', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(1);
    expect(r.err[0]).toBe('error: gh api repos/{owner}/{repo}/contents/apps/desktop/package.json?ref=main failed: HTTP 401: Bad credentials');
  });
});

describe('cutProblems', () => {
  const meta = { tag: 'v0.2.0rc1', version: '0.2.0rc1' };
  it('is empty when main declares the version, carries its row, and the tag is new', () => {
    const keyRecord = { schemaVersion: 1, releases: [{ version: '0.2.0rc1', keys: [FP] }] };
    expect(cutProblems(meta, { declared: '0.2.0rc1', keyRecord, refs: [{ ref: 'refs/tags/v0.2.0rc10' }] })).toEqual([]);
  });
  it('reports a key record of the wrong shape', () => {
    expect(cutProblems(meta, { declared: '0.2.0rc1', keyRecord: { releases: 1 }, refs: [] }).join(' ')).toContain('schemaVersion');
  });
});

describe('dispatchedRun', () => {
  it('takes the newest run of that name created since the dispatch, allowing a minute of skew', () => {
    const body = { workflow_runs: [apiRun('queued', null, 'Release v0.2.0rc1', '2026-12-09T14:59:30Z'), apiRun('completed', 'failure', 'Release v0.2.0rc1', '2026-12-09T10:00:00Z')] };
    expect(dispatchedRun(body, 'Release v0.2.0rc1', T0)?.status).toBe('queued');
    expect(dispatchedRun(body, 'Release v0.2.0rc1', T0 + 10 * 60_000)).toBeNull();
    expect(dispatchedRun(body, 'Release v0.2.0rc2', T0)).toBeNull();
  });
});

describe('release:owner watch', () => {
  it('follows the newest Release run of the tag', () => {
    const { gh } = scripted([() => ok({ workflow_runs: [apiRun('in_progress')] }), () => ok(apiRun('completed', 'success'))]);
    const r = exec(['watch', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(0);
    expect(r.out.at(-1)).toBe(`watch: ${RUN_URL} succeeded`);
  });

  it('refuses when the tag has no run', () => {
    const { gh } = scripted([() => ok({ workflow_runs: [apiRun('completed', 'success', 'Release v0.1.0')] })]);
    const r = exec(['watch', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(1);
    expect(r.err[0]).toBe('error: no Release run for v0.2.0rc1 on main: start one with pnpm release:owner cut v0.2.0rc1');
  });

  it('gives up at the limit', () => {
    let t = T0;
    const answers = [() => ok({ workflow_runs: [apiRun('in_progress')] }), ...Array.from({ length: 1000 }, () => () => ok(apiRun('in_progress')))];
    const { gh } = scripted(answers);
    const r = exec(['watch', 'v0.2.0rc1'], gh, { now: () => t, sleep: (ms) => (t += ms) });
    expect(r.code).toBe(1);
    expect(r.err[0]).toContain(`within ${WAIT_LIMIT_MS / 60_000} minutes`);
  });
});

describe('release:owner publish', () => {
  it('dispatches release-publish.yml on main with the tag', () => {
    const { gh, calls } = scripted([() => ok({ workflow_run_id: 42 }), () => ok(apiRun('queued', null, 'Publish v0.2.0rc1'))]);
    const r = exec(['publish', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(0);
    expect(calls[0]).toEqual([
      'api', '--method', 'POST', 'repos/{owner}/{repo}/actions/workflows/release-publish.yml/dispatches',
      '-f', 'ref=main', '-f', 'inputs[tag]=v0.2.0rc1', '-F', 'return_run_details=true',
    ]);
    expect(r.out[0]).toBe(`publish: dispatched ${RUN_URL}`);
  });
});

describe('release:owner publish-draft', () => {
  /** What the pipeline's draft of `version` carries since PD-STARTUP-013 revision 2: no AppImage. */
  const published = (version: string) => [
    `Rotaris-${version}-windows-x64-setup.exe`, `Rotaris-${version}-windows-x64-portable.exe`, `Rotaris-${version}-windows-x64-sbom.cdx.json`,
    `Rotaris-${version}-linux-x86_64.deb`, `Rotaris-${version}-linux-x86_64-sbom.cdx.json`, 'SHA256SUMS.txt', 'SHA256SUMS.txt.sig',
  ].map((name) => ({ name }));
  const view = (isDraft: boolean, isPrerelease: boolean, tagName = 'v0.2.0rc1', name = 'Rotaris 0.2.0rc1', assets: unknown = published(tagName.slice(1))) =>
    ok({ tagName, name, isDraft, isPrerelease, assets });
  const candidatesOnly = () => ok([{ tag_name: 'v0.1.0rc12', draft: false }, { tag_name: 'v0.2.0', draft: true }]);
  const stableOut = () => ok([{ tag_name: 'v0.1.0rc12', draft: false }, { tag_name: 'v0.1.0', draft: false }]);

  it('with no stable release published, publishes a candidate unflagged and marked latest, and reads it back', () => {
    const { gh, calls } = scripted([() => view(true, true), candidatesOnly, () => ok(''), () => view(false, false)]);
    const r = exec(['publish-draft', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(0);
    expect(calls[0]).toEqual(['release', 'view', 'v0.2.0rc1', '--json', 'tagName,name,isDraft,isPrerelease,assets']);
    expect(calls[1]).toEqual(['api', 'repos/{owner}/{repo}/releases?per_page=100']);
    expect(calls[2]).toEqual(['release', 'edit', 'v0.2.0rc1', '--draft=false', '--prerelease=false', '--latest']);
    expect(r.out[0]).toBe('publish: "Rotaris 0.2.0rc1" is published, prerelease=false, marked latest');
  });

  it('once a stable release is published, flags a candidate as its channel says', () => {
    const { gh, calls } = scripted([() => view(true, true), stableOut, () => ok(''), () => view(false, true)]);
    expect(exec(['publish-draft', 'v0.2.0rc1'], gh).code).toBe(0);
    expect(calls[2]).toEqual(['release', 'edit', 'v0.2.0rc1', '--draft=false', '--prerelease=true']);
  });

  it('passes prerelease=false for a plain tag', () => {
    const { gh, calls } = scripted([() => view(true, false, 'v0.2.0', 'Rotaris 0.2.0'), stableOut, () => ok(''), () => view(false, false, 'v0.2.0', 'Rotaris 0.2.0')]);
    expect(exec(['publish-draft', 'v0.2.0'], gh).code).toBe(0);
    expect(calls[2]).toContain('--prerelease=false');
  });

  it('changes nothing for a release already published as it should be', () => {
    const { gh, calls } = scripted([() => view(false, false), candidatesOnly]);
    const r = exec(['publish-draft', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(0);
    expect(calls).toHaveLength(2);
  });

  it('refuses a draft the pipeline did not make, and edits nothing', () => {
    const { gh, calls } = scripted([() => view(true, true, 'v0.2.0rc1', 'Something else'), candidatesOnly]);
    const r = exec(['publish-draft', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(1);
    expect(calls).toHaveLength(2);
  });

  it('PD-STARTUP-013 revision 2: refuses, editing nothing, a draft that carries an AppImage or whose assets cannot be read', () => {
    const appImage = { name: 'Rotaris-0.2.0rc1-linux-x86_64.AppImage' };
    const old = scripted([() => view(true, true, 'v0.2.0rc1', 'Rotaris 0.2.0rc1', [...published('0.2.0rc1'), appImage]), candidatesOnly]);
    const r = exec(['publish-draft', 'v0.2.0rc1'], old.gh);
    expect(r.code).toBe(1);
    expect(old.calls).toHaveLength(2);
    expect(r.err[0]).toMatch(/the draft carries "Rotaris-0\.2\.0rc1-linux-x86_64\.AppImage", which this release does not publish \(PD-STARTUP-013 revision 2/);
    const unread = scripted([() => view(true, true, 'v0.2.0rc1', 'Rotaris 0.2.0rc1', null), candidatesOnly]);
    expect(exec(['publish-draft', 'v0.2.0rc1'], unread.gh)).toMatchObject({ code: 1, err: [expect.stringMatching(/assets cannot be read/)] });
    expect(unread.calls).toHaveLength(2);
  });

  it('draftAssetProblems: the published set passes; an AppImage, another version\'s file or a stray name is named; no list is refused', () => {
    expect(draftAssetProblems('0.2.0rc1', published('0.2.0rc1'))).toEqual([]);
    expect(draftAssetProblems('0.2.0rc1', [])).toEqual([]);
    expect(draftAssetProblems('0.2.0rc1', [...published('0.2.0rc1'), { name: 'Rotaris-0.2.0rc1-linux-x86_64.AppImage' }, { name: 'Rotaris-0.1.0-linux-x86_64.deb' }, { name: 'notes.txt' }]).map((p) => p.match(/"([^"]+)"/)?.[1]))
      .toEqual(['Rotaris-0.2.0rc1-linux-x86_64.AppImage', 'Rotaris-0.1.0-linux-x86_64.deb', 'notes.txt']);
    expect(draftAssetProblems('0.2.0rc1', null)).toEqual(['the draft\'s assets cannot be read, so it is not published']);
  });

  it('refuses when the host records something else after the edit', () => {
    const { gh } = scripted([() => view(true, true), candidatesOnly, () => ok(''), () => view(false, true)]);
    const r = exec(['publish-draft', 'v0.2.0rc1'], gh);
    expect(r.code).toBe(1);
    expect(r.err[0]).toContain('prerelease=true');
  });
});

describe('release:owner usage', () => {
  it.each([
    [[]],
    [['cut']],
    [['cut', 'v0.2.0', '--now']],
    [['cut', 'v0.2.0', '--wait', '--wait']],
    [['watch', 'v0.2.0', '--wait']],
    [['publish-draft', 'v0.2.0', '--wait']],
    [['approve', 'v0.2.0']],
  ])('exits 2 on %j', (argv) => {
    const { gh, calls } = scripted([]);
    expect(exec(argv, gh).code).toBe(2);
    expect(calls).toHaveLength(0);
  });
});
