/**
 * The GitHub workflows' hardening and the security checks they carry (R-091; `docs/architecture/hardening.md` §3.5
 * row 10, bundle G2). Every file in `.github/workflows/` is parsed as YAML and held to the rules its header states:
 * - every action pinned by a full 40-hex commit SHA (`tools/dependabot.test.ts` also holds the version comment beside it);
 * - no `pull_request_target`, no persisted checkout credentials;
 * - a read-only token, with the writes named here and nowhere else: `security-events: write` on CodeQL's one job,
 *   `contents: write` on the release workflow's `draft` and `publish` jobs and on release-publish.yml's one job; neither
 *   release workflow grants anything at the top, and the one secret reaches release.yml's `sign` job alone;
 * - the release is dispatched on `main`, never started by a pushed tag; its tag is made after signing, and its inputs
 *   reach scripts through the environment alone (PD-STARTUP-015);
 * - `ci.yml`'s gate audits the production tree, blocking, before its stages, and excepts nothing on its command line;
 * - `ci.yml` runs on pull requests, on pushes to `main` and by hand, and on no other branch push (a branch with a pull
 *   request would otherwise run twice); it runs the gate's four stages — symbols, then typecheck and lint side by side,
 *   then the tests — with the tests measured for coverage in that one run, so Vitest runs once, and neither `pnpm check`
 *   nor a plain `pnpm test` runs a second time;
 * - `ci.yml`'s gate runs `pnpm test:coverage` after the static checks, failing below the floor, its summary on the run page and
 *   `coverage/` uploaded;
 * - `codeql.yml` analyses `javascript-typescript` with `security-and-quality`, on push to main, pull requests and a
 *   schedule, a superseded run cancelled;
 * - an audit exception in `pnpm-workspace.yaml` names an advisory a reading in `docs/architecture/dependency-alerts/`
 *   holds;
 * - `release.yml`'s build job writes the CycloneDX SBOM after `pnpm package` into the release directory, for its matrix's
 *   platform key, so the `sign` job's manifest lists it, the signature covers it and the draft attaches it
 *   (PD-STARTUP-012, ruled on OQ-487); no workflow artifact of its own is kept beside it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const root = join(import.meta.dirname, '..');
const workflowsDir = join(root, '.github', 'workflows');

type Permissions = Record<string, string> | 'read-all' | 'write-all' | undefined;
type Step = { name?: string; uses?: string; run?: string; with?: Record<string, unknown>; env?: Record<string, unknown>; 'continue-on-error'?: boolean; if?: string };
type Job = { permissions?: Permissions; steps?: Step[]; environment?: unknown };
type Workflow = {
  on: Record<string, unknown>;
  permissions?: Permissions;
  concurrency?: { group: string; 'cancel-in-progress': boolean };
  jobs: Record<string, Job>;
};

const text = (file: string): string => readFileSync(join(workflowsDir, file), 'utf8');
const workflow = (file: string): Workflow => parse(text(file)) as Workflow;
const files = readdirSync(workflowsDir).filter((f) => /\.ya?ml$/.test(f)).sort();
const stepsOf = (wf: Workflow): Array<{ job: string; step: Step }> =>
  Object.entries(wf.jobs).flatMap(([job, j]) => (j.steps ?? []).map((step) => ({ job, step })));

/** The writes a workflow's job may hold, by `<file>:<job>`; every other grant is `read` or `none`. */
const ALLOWED_WRITES: Record<string, Record<string, string>> = {
  'codeql.yml:analyze': { 'security-events': 'write' },
  'release.yml:draft': { contents: 'write' },
  'release.yml:publish': { contents: 'write' },
  'release-publish.yml:publish': { contents: 'write' },
};
/** The workflows whose every job's grant this test reads. */
const GRANTING = ['ci.yml', 'codeql.yml', 'release.yml', 'release-publish.yml'];

describe('.github/workflows', () => {
  it('holds the workflows this test knows', () => {
    expect(files).toEqual(expect.arrayContaining(['ci.yml', 'codeql.yml', 'release.yml', 'release-publish.yml']));
  });

  it.each(files)('%s pins every action by a full commit SHA', (file) => {
    const loose = stepsOf(workflow(file))
      .map(({ job, step }) => ({ job, uses: step.uses }))
      .filter((s): s is { job: string; uses: string } => typeof s.uses === 'string' && !s.uses.startsWith('./'))
      .filter((s) => !/^[\w.-]+\/[\w.-]+(?:\/[\w./-]+)?@[0-9a-f]{40}$/.test(s.uses))
      .map((s) => `${s.job}: ${s.uses}`);
    expect(loose).toEqual([]);
  });

  it.each(files)('%s never runs on pull_request_target and never persists checkout credentials', (file) => {
    const wf = workflow(file);
    expect(Object.keys(wf.on)).not.toContain('pull_request_target');
    const persisted = stepsOf(wf)
      .filter(({ step }) => step.uses?.startsWith('actions/checkout@'))
      .filter(({ step }) => step.with?.['persist-credentials'] !== false)
      .map(({ job }) => job);
    expect(persisted).toEqual([]);
  });

  it('gives ci.yml and codeql.yml a read-only token at the top', () => {
    for (const file of ['ci.yml', 'codeql.yml']) expect(workflow(file).permissions, file).toEqual({ contents: 'read' });
  });

  it('gives release.yml and release-publish.yml no permission at the top, each job granting only what it uses', () => {
    expect(workflow('release.yml').permissions).toEqual({});
    expect(workflow('release-publish.yml').permissions).toEqual({});
  });

  it('grants no write a job of ci.yml, codeql.yml or release.yml is not listed for', () => {
    const extra: string[] = [];
    for (const file of GRANTING) {
      for (const [job, j] of Object.entries(workflow(file).jobs)) {
        const allowed = ALLOWED_WRITES[`${file}:${job}`] ?? {};
        const granted = j.permissions;
        if (granted === undefined) continue;
        if (typeof granted === 'string') {
          extra.push(`${file}:${job}: ${granted}`);
          continue;
        }
        for (const [scope, level] of Object.entries(granted)) {
          if (level === 'read' || level === 'none' || allowed[scope] === level) continue;
          extra.push(`${file}:${job}: ${scope}: ${level}`);
        }
      }
    }
    expect(extra).toEqual([]);
  });

  it('references no secret in ci.yml or codeql.yml', () => {
    for (const file of ['ci.yml', 'codeql.yml']) expect(text(file), file).not.toMatch(/secrets\./);
  });

  it('lets the release signing secret reach the sign job alone', () => {
    const holding = Object.entries(workflow('release.yml').jobs)
      .filter(([, j]) => /secrets\./.test(JSON.stringify(j)))
      .map(([job]) => job);
    expect(holding).toEqual(['sign']);
  });
});

describe('ci.yml — the dependency audit', () => {
  const ci = workflow('ci.yml');
  const scripts = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;

  it('defines deps:audit as the production audit at high and above', () => {
    expect(scripts['deps:audit']).toBe('pnpm audit --prod --audit-level=high');
  });

  it('runs it in the gate job, blocking, after the install and before the gate stages', () => {
    const runs = (ci.jobs['gate']?.steps ?? []).map((s) => ({ run: s.run?.trim(), soft: s['continue-on-error'] === true }));
    const install = runs.findIndex((s) => s.run === 'pnpm install --frozen-lockfile');
    const audit = runs.findIndex((s) => s.run === 'pnpm deps:audit');
    const stages = runs.findIndex((s) => s.run === 'pnpm symbols');
    expect(install).toBeGreaterThanOrEqual(0);
    expect(audit).toBeGreaterThan(install);
    expect(stages).toBeGreaterThan(audit);
    expect(runs[audit]?.soft).toBe(false);
  });

  it('audits the whole tree beside it, reporting to the run summary and never failing the job', () => {
    const whole = (ci.jobs['gate']?.steps ?? []).filter(
      (s) => /pnpm audit --audit-level=high/.test(s.run ?? '') && !/--prod/.test(s.run ?? ''),
    );
    expect(whole).toHaveLength(1);
    expect(whole[0]?.['continue-on-error']).toBe(true);
    expect(whole[0]?.run).toMatch(/GITHUB_STEP_SUMMARY/);
    expect(whole[0]?.run).toMatch(/exit \$code/);
  });

  it('excepts no advisory on an audit command line in any workflow', () => {
    const ignoring = files.flatMap((file) =>
      stepsOf(workflow(file))
        .map(({ step }) => step.run ?? '')
        .filter((run) => /pnpm audit/.test(run) && /--ignore/.test(run))
        .map((run) => `${file}: ${run}`),
    );
    expect(ignoring).toEqual([]);
  });

  it('excepts in pnpm-workspace.yaml only an advisory a dependency-alerts reading holds', () => {
    const workspace = parse(readFileSync(join(root, 'pnpm-workspace.yaml'), 'utf8')) as {
      auditConfig?: { ignoreGhsas?: string[]; ignoreCves?: string[] };
    };
    const alertsDir = join(root, 'docs', 'architecture', 'dependency-alerts');
    const readings = readdirSync(alertsDir)
      .filter((f) => f.endsWith('.md'))
      .map((f) => readFileSync(join(alertsDir, f), 'utf8'))
      .join('\n');
    const ids = [...(workspace.auditConfig?.ignoreGhsas ?? []), ...(workspace.auditConfig?.ignoreCves ?? [])];
    expect(ids.filter((id) => !readings.includes(id))).toEqual([]);
  });
});

describe('ci.yml — the gate runs once per head, each stage once', () => {
  const ci = workflow('ci.yml');
  const gate = ci.jobs['gate']?.steps ?? [];
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  const at = (run: string): number => gate.findIndex((s) => s.run?.trim() === run);

  it('starts on a pull request, a push to main and a manual dispatch, and on no other branch push', () => {
    expect(Object.keys(ci.on).sort()).toEqual(['pull_request', 'push', 'workflow_dispatch']);
    expect(ci.on['push']).toEqual({ branches: ['main'] });
  });

  it('cancels a superseded run of the same pull request or ref', () => {
    expect(ci.concurrency?.['cancel-in-progress']).toBe(true);
    expect(ci.concurrency?.group).toContain('github.ref');
  });

  it('builds the development packages on a push to main or a manual dispatch only', () => {
    for (const job of ['package', 'package-linux']) {
      const condition = (ci.jobs[job] as Job & { if?: string }).if ?? '';
      expect(condition, job).toContain("github.event_name == 'workflow_dispatch'");
      expect(condition, job).toContain("github.ref == 'refs/heads/main'");
      expect(condition, job).not.toContain('pull_request');
    }
  });

  it('runs symbols, then typecheck and lint side by side, then the tests — and never pnpm check or a plain pnpm test', () => {
    const symbols = at('pnpm symbols');
    const sideBySide = at('pnpm dev-time parallel typecheck lint');
    const tests = gate.findIndex((s) => /^pnpm test:coverage\b/m.test(s.run ?? ''));
    expect(symbols).toBeGreaterThanOrEqual(0);
    expect(sideBySide).toBeGreaterThan(symbols);
    expect(tests).toBeGreaterThan(sideBySide);
    expect(gate.filter((s) => /^pnpm (check|test)\s*$/m.test(s.run ?? ''))).toEqual([]);
    expect(gate.filter((s) => /\bvitest\b|pnpm test\b/.test(s.run ?? ''))).toHaveLength(1);
  });

  it('lays out the stages `pnpm check` runs: the same four scripts, and the test stage is vitest over the same files', () => {
    expect(pkg.scripts['check']).toBe('node tools/dev-time/cli.mjs gate');
    for (const stage of ['symbols', 'typecheck', 'lint', 'test']) expect(pkg.scripts[stage], stage).toBeTypeOf('string');
    expect(pkg.scripts['test']).toMatch(/-- vitest run$/);
    expect(pkg.scripts['test:coverage']).toMatch(/-- vitest run --coverage$/);
  });
});

describe('ci.yml — coverage (R-091; hardening F1 measures, G2 runs it in CI)', () => {
  const gate = workflow('ci.yml').jobs['gate']?.steps ?? [];
  const scripts = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;
  const measures = (s: Step): boolean => /^pnpm test:coverage\b/m.test(s.run ?? '');
  const uploads = (s: Step): boolean =>
    s.uses?.startsWith('actions/upload-artifact@') === true && String(s.with?.['path']).replace(/\/$/, '') === 'coverage';

  it('runs pnpm test:coverage, the script F1 defines, in the gate job after the static checks, failing the job below the floor', () => {
    expect(scripts['test:coverage']).toMatch(/vitest run --coverage/);
    const staticChecks = gate.findIndex((s) => s.run?.trim() === 'pnpm dev-time parallel typecheck lint');
    const at = gate.findIndex(measures);
    expect(gate.filter(measures)).toHaveLength(1);
    expect(at).toBeGreaterThan(staticChecks);
    expect(staticChecks).toBeGreaterThanOrEqual(0);
    expect(gate[at]?.['continue-on-error']).not.toBe(true);
    expect(gate[at]?.run).toMatch(/\$code = \$LASTEXITCODE/);
    expect(gate[at]?.run).toMatch(/exit \$code\s*$/);
  });

  it('writes the text summary to the run page', () => {
    const run = gate.find(measures)?.run ?? '';
    expect(run).toMatch(/Coverage summary/);
    expect(run).toMatch(/GITHUB_STEP_SUMMARY/);
  });

  it('uploads coverage/ as an artifact after the measurement, even when the floor fails it', () => {
    expect(gate.filter(uploads)).toHaveLength(1);
    expect(gate.findIndex(uploads)).toBeGreaterThan(gate.findIndex(measures));
    expect(gate.find(uploads)?.if).toBe('${{ !cancelled() }}');
  });
});

describe('codeql.yml', () => {
  const codeql = workflow('codeql.yml');
  const steps = codeql.jobs['analyze']?.steps ?? [];
  const action = (name: string): number => steps.findIndex((s) => s.uses?.startsWith(`github/codeql-action/${name}@`));

  it('runs on push to main, pull requests and a weekly schedule', () => {
    expect(codeql.on['push']).toEqual({ branches: ['main'] });
    expect(Object.keys(codeql.on)).toEqual(expect.arrayContaining(['pull_request', 'schedule']));
    const schedule = codeql.on['schedule'] as Array<{ cron: string }>;
    expect(schedule).toHaveLength(1);
    expect(schedule[0]?.cron.split(/\s+/)[4]).toMatch(/^[0-6]$/);
  });

  it('cancels a superseded run', () => {
    expect(codeql.concurrency?.['cancel-in-progress']).toBe(true);
  });

  it('has one job, granted exactly contents read, security-events write and actions read', () => {
    expect(Object.keys(codeql.jobs)).toEqual(['analyze']);
    expect(codeql.jobs['analyze']?.permissions).toEqual({ contents: 'read', 'security-events': 'write', actions: 'read' });
  });

  it('initialises javascript-typescript with security-and-quality, then analyses', () => {
    expect(action('init')).toBeGreaterThanOrEqual(0);
    expect(action('analyze')).toBeGreaterThan(action('init'));
    expect(steps[action('init')]?.with).toMatchObject({ languages: 'javascript-typescript', queries: 'security-and-quality' });
    expect(steps[action('init')]?.uses?.split('@')[1]).toBe(steps[action('analyze')]?.uses?.split('@')[1]);
  });
});

describe('release.yml — the SBOM, published beside the artifacts (R-091; PD-STARTUP-012, ruled on OQ-487)', () => {
  const release = workflow('release.yml');
  const jobSteps = (job: string): Step[] => release.jobs[job]?.steps ?? [];
  const build = jobSteps('build');
  const at = (steps: Step[], match: (s: Step) => boolean): number => steps.findIndex(match);
  const writes = (s: Step): boolean => /^pnpm sbom:write "\$env:TAG" release-assets "\$env:PLATFORM"$/.test(s.run?.trim() ?? '');
  const uploadsReleaseDirectory = (s: Step): boolean =>
    s.uses?.startsWith('actions/upload-artifact@') === true && String(s.with?.['path']) === 'release-assets/';
  const said = (s: Step): string => `${s.run ?? ''} ${JSON.stringify(s.with ?? {})}`;

  it('writes the SBOM in the build job, after pnpm package, into the release directory for the matrix\'s platform key', () => {
    const pkg = at(build, (s) => s.run?.trim() === 'pnpm package');
    expect(pkg).toBeGreaterThanOrEqual(0);
    const write = at(build, writes);
    expect(write).toBeGreaterThan(pkg);
    expect(build[write]?.env).toEqual({ PLATFORM: '${{ matrix.platform }}' });
    expect(at(build, uploadsReleaseDirectory)).toBeGreaterThan(write);
  });

  it('keeps no workflow artifact of its own beside the published one', () => {
    const separate = stepsOf(release)
      .filter(({ step }) => step.uses?.startsWith('actions/upload-artifact@') === true && /sbom/i.test(said(step)))
      .map(({ job, step }) => `${job}: ${step.name ?? step.uses ?? ''}`);
    expect(separate).toEqual([]);
  });

  it('reaches the manifest the sign job writes and signs, and the draft that attaches the verified directory', () => {
    const sign = jobSteps('sign');
    const download = at(sign, (s) => s.uses?.startsWith('actions/download-artifact@') === true && s.with?.['pattern'] === 'release-assets-*');
    const manifest = at(sign, (s) => s.run?.trim() === 'node tools/release-pipeline/cli.mjs manifest release-assets "$TAG"');
    const signs = at(sign, (s) => s.run?.trim() === 'node tools/release-pipeline/cli.mjs sign release-assets');
    expect(download).toBeGreaterThanOrEqual(0);
    expect(manifest).toBeGreaterThan(download);
    expect(signs).toBeGreaterThan(manifest);
    expect(jobSteps('draft').some((s) => /gh release create "\$TAG" "\$\{flags\[@\]\}" release-assets\/\*/.test(s.run ?? ''))).toBe(true);
    expect(text('release.yml')).toMatch(/PD-STARTUP-012/);
  });
});

describe('release.yml — dispatched on main, the tag made after signing (PD-STARTUP-015, R-145)', () => {
  const release = workflow('release.yml');
  const publish = workflow('release-publish.yml');
  const runs = (wf: Workflow, job: string): string[] => (wf.jobs[job]?.steps ?? []).map((s) => s.run ?? '');

  it('is started by a dispatch naming the tag, and by no pushed tag', () => {
    expect(Object.keys(release.on).sort()).toEqual(['pull_request', 'workflow_dispatch']);
    const inputs = (release.on['workflow_dispatch'] as { inputs: Record<string, { type: string; required?: boolean }> }).inputs;
    expect(inputs['tag']).toMatchObject({ type: 'string', required: true });
    expect(inputs['publish']).toMatchObject({ type: 'boolean' });
  });

  it('guards the ref and the tag before any build', () => {
    const guard = runs(release, 'guard').join('\n');
    expect(guard).toContain('pnpm release:guard "$TAG"');
    expect(guard).toContain('refs/heads/main');
    expect(guard).toContain('git ls-remote --exit-code --tags origin "refs/tags/$TAG"');
  });

  it('makes the tag in the draft job, after verifying again and before the draft is created', () => {
    const draft = runs(release, 'draft');
    const verify = draft.findIndex((r) => r.includes('cli.mjs verify release-assets'));
    const tag = draft.findIndex((r) => r.includes('git/refs') && r.includes('sha="$GITHUB_SHA"'));
    const create = draft.findIndex((r) => r.includes('gh release create'));
    expect(verify).toBeGreaterThanOrEqual(0);
    expect(tag).toBeGreaterThan(verify);
    expect(create).toBeGreaterThan(tag);
  });

  it('publishes only when the dispatch asked, through release-publish.yml, and counts a skip as a pass only then', () => {
    const job = release.jobs['publish'] as Job & { uses?: string; if?: string; needs?: unknown };
    expect(job.uses).toBe('./.github/workflows/release-publish.yml');
    expect(job.if).toContain('inputs.publish');
    expect(job.needs).toBe('draft');
    expect(runs(release, 'status').join('\n')).toContain('process.env.PUBLISH !== "true"');
    expect(Object.keys(publish.on).sort()).toEqual(['workflow_call', 'workflow_dispatch']);
    expect(runs(publish, 'publish').join('\n')).toContain('node tools/release-owner/cli.mjs publish-draft "$TAG"');
  });

  it.each(['release.yml', 'release-publish.yml'])('%s interpolates no input into a script', (file) => {
    const interpolated = stepsOf(workflow(file)).filter(({ step }) => /\$\{\{[^}]*inputs\./.test(step.run ?? ''));
    expect(interpolated).toEqual([]);
  });
});
