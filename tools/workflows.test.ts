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
 * - `ci.yml`'s gate audits the production tree, blocking, before the gate's static stages, and excepts nothing on its
 *   command line;
 * - `ci.yml`'s gate runs the tests once (the owner, 2026-12-15): `pnpm check`'s static stages through
 *   `pnpm dev-time gate --stage=…`, then `pnpm test:coverage` as the one full vitest run, read through the scripts it
 *   reaches, failing below the floor, its summary on the run page and `coverage/` uploaded — and the old shape (`pnpm
 *   check` and then the measurement), a stage left out, a soft measurement and a missing audit are each refused;
 * - `ci.yml` runs on a push to `main`, on a pull request's test merge and on a dispatch, never on a feature branch's push
 *   or a tag; only a superseded run of the same pull request is cancelled; every job names the commit and tree it tests;
 * - `ci.yml`'s `proofs` job runs, on a pull request alone, on a GitHub-hosted Linux runner, bounded, the proofs
 *   `pnpm verify:plan` names for the test merge against the event's base, strictly (a review, an unmapped path or an
 *   unsupported proof fails it), never `live-run` or `slice-proof`, never a package;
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
import { GATE_STAGES } from './dev-time/dev-time.mjs';
import { PROOF_SCREEN_MIN_WIDTH } from '../apps/desktop/scripts/preflight.mjs';
import { SEPARATE, plannerArgs } from './proof-run/ci.mjs';

const root = join(import.meta.dirname, '..');
const workflowsDir = join(root, '.github', 'workflows');

type Permissions = Record<string, string> | 'read-all' | 'write-all' | undefined;
type Step = { id?: string; name?: string; uses?: string; run?: string; with?: Record<string, unknown>; env?: Record<string, unknown>; 'continue-on-error'?: boolean; if?: string };
type Job = { name?: string; if?: string; 'runs-on'?: unknown; 'timeout-minutes'?: number; env?: Record<string, unknown>; permissions?: Permissions; steps?: Step[]; environment?: unknown };
type Workflow = {
  on: Record<string, unknown>;
  env?: Record<string, unknown>;
  permissions?: Permissions;
  concurrency?: { group: string; 'cancel-in-progress': boolean | string };
  jobs: Record<string, Job>;
};

const text = (file: string): string => readFileSync(join(workflowsDir, file), 'utf8');
const workflow = (file: string): Workflow => parse(text(file)) as Workflow;
const files = readdirSync(workflowsDir).filter((f) => /\.ya?ml$/.test(f)).sort();
const stepsOf = (wf: Workflow): Array<{ job: string; step: Step }> =>
  Object.entries(wf.jobs).flatMap(([job, j]) => (j.steps ?? []).map((step) => ({ job, step })));

/** The gate's static stages as ci.yml spells them: `pnpm check` without its test stage, through its own runner. */
const STATIC_STAGES = 'pnpm dev-time gate --stage=symbols --stage=typecheck --stage=lint';
const rootScripts = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;

/**
 * The commands a `run:` text starts — each `pnpm …`, `npx …`, `vitest …` or `xvfb-run …` at the start of a line or after an
 * assignment, `$(`, `&&` or `;`, up to a pipe, a redirection or the line's end. A command quoted inside a summary line is
 * text, not a command, and is not read.
 */
function commandsIn(run: string): string[] {
  const out: string[] = [];
  for (const line of run.split('\n')) {
    for (const m of line.matchAll(/(?:^\s*|=\s*|\$\(\s*|&&\s*|;\s*)((?:pnpm|npx|vitest|xvfb-run)\s[^|;>\n]*)/g)) {
      out.push((m[1] ?? '').replace(/\s+[\d*&]+$/, '').trim());
    }
  }
  return out;
}

/** What one step reaches through the root package's scripts: the scripts named on the way, and the commands at the end. */
type Reach = { scripts: string[]; leaves: string[] };
const DEV_TIME_CLI = 'node tools/dev-time/cli.mjs';
function reach(run: string, scripts: Record<string, string> = rootScripts): Reach {
  const out: Reach = { scripts: [], leaves: [] };
  const expand = (command: string, depth: number): void => {
    if (depth > 12) throw new Error(`the script chain is deeper than 12 at ${command}`);
    const c = command.trim().replace(/^"(.*)"$/s, '$1').trim();
    if (c.includes('&&')) {
      for (const part of c.split('&&')) expand(part, depth + 1);
      return;
    }
    const pnpm = /^pnpm\s+(?:--silent\s+)?(?:run\s+)?([\w:.-]+)(.*)$/s.exec(c);
    const name = pnpm?.[1];
    if (pnpm && name !== undefined && Object.hasOwn(scripts, name)) {
      out.scripts.push(name);
      expand(`${scripts[name]}${pnpm[2] ?? ''}`, depth + 1);
      return;
    }
    // `pnpm check`'s runner: the stages it is asked for, or all four, in their own order (tools/dev-time/cli.mjs).
    if (c === `${DEV_TIME_CLI} gate` || c.startsWith(`${DEV_TIME_CLI} gate `)) {
      const asked = c.split(/\s+/).filter((a) => a.startsWith('--stage=')).map((a) => a.slice('--stage='.length));
      for (const stage of GATE_STAGES.filter((s) => asked.length === 0 || asked.includes(s))) expand(`pnpm ${stage}`, depth + 1);
      return;
    }
    const measured = /^node tools\/dev-time\/cli\.mjs run (?:--[\w-]+\s+)*[\w-]+:[\w.-]+ -- (.+)$/s.exec(c);
    if (measured?.[1] !== undefined) {
      expand(measured[1], depth + 1);
      return;
    }
    out.leaves.push(c);
  };
  for (const command of commandsIn(run)) expand(command, 0);
  return out;
}
const isVitestRun = (leaf: string): boolean => /(?:^|\s)vitest(?:\.mjs)?\s+run\b/.test(leaf);
/** A whole-suite run: nothing after `vitest run` but flags. */
const isWholeRun = (leaf: string): boolean => leaf.replace(/^.*?vitest(?:\.mjs)?\s+run\b/, '').trim().split(/\s+/).filter(Boolean).every((a) => a.startsWith('-'));
const uploadsCoverage = (s: Step): boolean =>
  s.uses?.startsWith('actions/upload-artifact@') === true && String(s.with?.['path']).replace(/\/$/, '') === 'coverage';

/**
 * What the gate job must hold, read through the scripts each step reaches: both audits blocking; `pnpm check`'s static
 * stages each exactly once, blocking, after them; exactly one full vitest run, the measured one, after the static stages,
 * blocking and exiting with its code; the requirement summary; `coverage/` uploaded after it even when the floor fails it;
 * the whole tree audited for the report alone. Answers what it finds missing — an empty list is a gate that holds.
 */
function gateFindings(steps: Step[], scripts: Record<string, string> = rootScripts): string[] {
  const findings: string[] = [];
  const reached = steps.map((s) => reach(s.run ?? '', scripts));
  const soft = (i: number): boolean => steps[i]?.['continue-on-error'] === true;
  const reaching = (script: string): number[] => reached.flatMap((r, i) => (r.scripts.includes(script) ? [i] : []));
  const once = (script: string, what: string): number => {
    const at = reaching(script);
    if (at.length !== 1) {
      findings.push(`${what} runs in ${at.length} steps, not one`);
      return -1;
    }
    if (soft(at[0]!)) findings.push(`${what} does not block: continue-on-error`);
    return at[0]!;
  };
  const audits = [once('deps:audit', 'the production audit'), once('deps:audit:runtime', 'the shipped runtime\'s audit')];
  const statics = ['symbols', 'typecheck', 'lint'].map((stage) => once(stage, `the ${stage} stage`));
  if (audits.every((i) => i >= 0) && statics.some((i) => i >= 0 && i < Math.max(...audits))) findings.push('a static stage runs before the audits');
  const runs = reached.flatMap((r, i) => r.leaves.filter(isVitestRun).map((leaf) => ({ i, leaf })));
  if (runs.length !== 1) findings.push(`the tests run ${runs.length} times, not once`);
  const measured = runs.find((r) => /--coverage\b/.test(r.leaf));
  if (measured === undefined) {
    findings.push('no test run measures coverage');
  } else {
    if (!isWholeRun(measured.leaf)) findings.push(`the measured run is not the whole suite: ${measured.leaf}`);
    if (soft(measured.i)) findings.push('the coverage step does not block: continue-on-error');
    const text = (steps[measured.i]?.run ?? '').trim();
    const bare = !text.includes('\n') && commandsIn(text).length === 1;
    if (!bare && !(/\$code = \$LASTEXITCODE/.test(text) && /exit \$code\s*$/.test(text))) findings.push('the coverage step does not exit with the measurement\'s code');
    if (statics.some((i) => i >= measured.i)) findings.push('the tests run before the static stages have passed');
    const upload = steps.findIndex(uploadsCoverage);
    if (upload < measured.i) findings.push('coverage/ is not uploaded after the measurement');
    else if (steps[upload]?.if !== '${{ !cancelled() }}') findings.push('coverage/ is not uploaded when the floor fails the measurement');
  }
  if (reaching('req-coverage').length !== 1) findings.push('the requirement coverage summary is not on the run\'s page');
  const whole = steps.filter((s) => /pnpm audit --audit-level=high/.test(s.run ?? '') && !/--prod/.test(s.run ?? ''));
  if (whole.length !== 1 || whole[0]?.['continue-on-error'] !== true) findings.push('the whole tree is not audited for the report alone');
  return findings;
}

/** A job's `if:`, read for the two facts ci.yml's job conditions turn on; any other name is refused, never guessed. */
function evaluate(expression: string, ctx: { event_name: string; ref: string }): boolean {
  const src = expression.trim().replace(/^\$\{\{\s*([\s\S]*?)\s*\}\}$/, '$1');
  const tokens = (src.match(/\s*(\|\||&&|==|!=|!|\(|\)|'[^']*'|[\w.]+)/g) ?? []).map((t) => t.trim());
  if (tokens.join('') !== src.replace(/\s+/g, '')) throw new Error(`this reader cannot read ${src}`);
  let at = 0;
  const truthy = (v: string | boolean): boolean => v !== false && v !== '';
  const primary = (): string | boolean => {
    const t = tokens[at++];
    if (t === '(') {
      const v = or();
      if (tokens[at++] !== ')') throw new Error(`unbalanced ${src}`);
      return v;
    }
    if (t === '!') return !truthy(primary());
    if (t?.startsWith('\'')) return t.slice(1, -1);
    if (t === 'github.event_name') return ctx.event_name;
    if (t === 'github.ref') return ctx.ref;
    throw new Error(`this reader knows no ${t} in ${src}`);
  };
  const comparison = (): string | boolean => {
    let left = primary();
    while (tokens[at] === '==' || tokens[at] === '!=') {
      const op = tokens[at++];
      const right = primary();
      left = op === '==' ? left === right : left !== right;
    }
    return left;
  };
  const and = (): string | boolean => {
    let v = comparison();
    while (tokens[at] === '&&') { at += 1; const r = comparison(); v = truthy(v) && truthy(r); }
    return v;
  };
  function or(): string | boolean {
    let v = and();
    while (tokens[at] === '||') { at += 1; const r = and(); v = truthy(v) || truthy(r); }
    return v;
  }
  const result = or();
  if (at !== tokens.length) throw new Error(`trailing tokens in ${src}`);
  return truthy(result);
}

type CiEvent = { name: 'push' | 'pull_request' | 'workflow_dispatch'; ref: string };
/** Whether an event starts the workflow at all: GitHub's reading of `on:` for the filters ci.yml may use. */
function triggered(on: Record<string, unknown>, ev: CiEvent): boolean {
  if (!(ev.name in on)) return false;
  if (ev.name !== 'push') return true;
  const push = (on['push'] ?? {}) as { branches?: string[]; tags?: string[] };
  // With `branches` alone a tag push starts nothing; with neither filter every push starts it.
  if (ev.ref.startsWith('refs/tags/')) return push.tags !== undefined || push.branches === undefined;
  if (push.branches === undefined) return push.tags === undefined;
  const branch = ev.ref.replace(/^refs\/heads\//, '');
  return push.branches.some((p) => p === '**' || p === branch || (p.endsWith('/**') && branch.startsWith(p.slice(0, -2))) || (p === '*' && !branch.includes('/')));
}
const jobsFor = (wf: Workflow, ev: CiEvent): string[] => (triggered(wf.on, ev)
  ? Object.entries(wf.jobs).filter(([, j]) => j.if === undefined || evaluate(j.if, { event_name: ev.name, ref: ev.ref })).map(([name]) => name)
  : []);

/** What ci.yml's triggers, concurrency and checkouts must hold (P02). */
function eventFindings(wf: Workflow): string[] {
  const findings: string[] = [];
  const keys = Object.keys(wf.on).sort();
  if (keys.join(',') !== 'pull_request,push,workflow_dispatch') findings.push(`it runs on ${keys.join(', ')}, not on push, pull_request and workflow_dispatch alone`);
  const push = (wf.on['push'] ?? {}) as Record<string, unknown>;
  const pr = (wf.on['pull_request'] ?? {}) as Record<string, unknown>;
  if (JSON.stringify(push['branches']) !== '["main"]') findings.push('a push to a branch other than main runs it');
  for (const [event, filter] of [['push', push], ['pull_request', pr]] as const) {
    for (const key of ['paths', 'paths-ignore', 'branches-ignore', 'tags', 'tags-ignore']) {
      if (key in filter) findings.push(`${event} has a ${key} filter, which can leave a required check out`);
    }
  }
  const types = pr['types'] as string[] | undefined;
  if (types !== undefined && !['opened', 'synchronize', 'reopened'].every((t) => types.includes(t))) findings.push('a pull request opened, updated or reopened does not run it');
  const group = wf.concurrency?.group ?? '';
  if (!group.includes('github.event.pull_request.number') || !group.includes('github.run_id')) findings.push('runs are not grouped one pull request at a time, every other run alone');
  if (String(wf.concurrency?.['cancel-in-progress']) !== '${{ github.event_name == \'pull_request\' }}') findings.push('a run other than a superseded pull request run can be cancelled');
  for (const { job, step } of stepsOf(wf)) {
    const ref = step.with?.['ref'];
    if (step.uses?.startsWith('actions/checkout@') && ref !== undefined) findings.push(`${job} checks out ${typeof ref === 'string' ? ref : JSON.stringify(ref)}, not the event's commit`);
  }
  return findings;
}

/** The runner labels GitHub hosts. A public repository's pull request never reaches a self-hosted machine. */
const GITHUB_HOSTED = ['ubuntu-24.04', 'ubuntu-latest', 'windows-latest', 'windows-2025'];
const IDENTITY_STEP = 'node tools/proof-run/ci.mjs identity';
/** What the pull request's proof job must hold. */
function proofJobFindings(wf: Workflow): string[] {
  const job = wf.jobs['proofs'];
  if (job === undefined) return ['there is no proofs job'];
  const findings: string[] = [];
  const steps = job.steps ?? [];
  const at = (match: (s: Step) => boolean): number => steps.findIndex(match);
  const said = JSON.stringify(job);
  if (job.if !== 'github.event_name == \'pull_request\'') findings.push('the proof job does not run on pull requests alone');
  if (typeof job['runs-on'] !== 'string' || !job['runs-on'].startsWith('ubuntu-') || !GITHUB_HOSTED.includes(job['runs-on'])) findings.push(`it runs on ${JSON.stringify(job['runs-on'])}, not a GitHub-hosted Linux runner`);
  const minutes = job['timeout-minutes'];
  if (typeof minutes !== 'number' || minutes <= 0 || minutes > 240) findings.push('it is not bounded by a timeout of at most four hours');
  if (job.permissions !== undefined) findings.push('it grants itself permissions');
  for (const banned of ['live-run', 'slice-proof', '--reviewed', '--skip-proofs', 'pnpm package', 'secrets.', 'continue-on-error']) {
    if (said.includes(banned)) findings.push(`it says ${banned}`);
  }
  const checkout = at((s) => s.uses?.startsWith('actions/checkout@') === true);
  if (checkout < 0 || steps[checkout]?.with?.['fetch-depth'] !== 0) findings.push('it does not check out the whole history');
  const identity = at((s) => s.run?.trim() === IDENTITY_STEP);
  const plan = at((s) => s.run?.trim() === 'node tools/proof-run/ci.mjs plan' && s.id === 'plan');
  const build = at((s) => s.run?.trim() === 'pnpm build');
  const preflight = at((s) => /apps\/desktop\/scripts\/preflight\.mjs \$IDS$/.test(s.run?.trim() ?? ''));
  const proofs = at((s) => /node tools\/proof-run\/run\.mjs --no-build \$IDS$/.test(s.run?.trim() ?? ''));
  const runtime = at((s) => s.run?.includes('node node_modules/electron/install.js') === true);
  const sandbox = at((s) => s.run?.includes('ln -sf /opt/google/chrome/chrome-sandbox node_modules/electron/dist/chrome-sandbox') === true);
  if (runtime < 0 || sandbox < runtime || sandbox >= preflight || /--no-sandbox|sudo |chmod /.test(said)) findings.push('Electron needs the runner’s installed Chrome sandbox before preflight');
  const order = [checkout, identity, plan, build, preflight, proofs];
  if (order.some((i) => i < 0) || order.some((i, n) => n > 0 && i <= (order[n - 1] ?? -1))) findings.push(`its steps are not checkout, identity, plan, build, preflight, proofs in that order: ${order.join(', ')}`);
  for (const i of [build, preflight, proofs]) {
    if (i >= 0 && !(steps[i]?.if ?? '').includes('steps.plan.outputs.ids != \'\'')) findings.push(`${steps[i]?.name ?? i} runs when the plan names no proof`);
  }
  for (const i of [preflight, proofs]) {
    const width = Number(/-screen 0 (\d+)x\d+x24/.exec(steps[i]?.run ?? '')?.[1] ?? 0);
    if (i >= 0 && !(/^xvfb-run -a -s/.test(steps[i]?.run?.trim() ?? '') && width >= PROOF_SCREEN_MIN_WIDTH)) findings.push(`${steps[i]?.name ?? i} has no display at least ${PROOF_SCREEN_MIN_WIDTH} px wide`);
  }
  const bundle = at((s) => /pnpm code-intel:bundle --target=linux-x64/.test(s.run ?? ''));
  if (bundle >= 0 && steps[bundle]?.if !== 'steps.plan.outputs.bundle == \'true\'') findings.push('the code-intelligence bundle is fetched whether or not a planned proof needs it');
  if (bundle >= 0 && bundle > preflight) findings.push('the code-intelligence bundle is fetched after the preflight that checks it');
  const results = at((s) => s.run?.trim() === 'node tools/proof-run/ci.mjs results $IDS');
  const reported = steps[results];
  if (results <= proofs || reported?.env?.['IDS'] !== '${{ steps.plan.outputs.ids }}' || !(reported.if ?? '').includes('!cancelled()') || !(reported.if ?? '').includes('steps.plan.outputs.ids != \'\'')) {
    findings.push('the results are not held to the planned ids after the run, red or green');
  }
  const evidence = at((s) => s.uses?.startsWith('actions/upload-artifact@') === true);
  if (evidence < proofs || !(steps[evidence]?.if ?? '').includes('!cancelled()')) findings.push('the proof evidence is not uploaded after the run, red or green');
  if (evidence >= 0 && steps[evidence]?.with?.['if-no-files-found'] !== 'error') findings.push('the proof evidence may be missing where a proof was planned');
  if (evidence >= 0 && steps[evidence]?.with?.['include-hidden-files'] !== true) findings.push('upload-artifact ignores the hidden .proof directory');
  return findings;
}

const ACCEPTANCE_STEP = 'The AppImage\'s acceptance criteria (ADR-0066)';
/**
 * Where the proof the pull request's job sets apart (`SEPARATE`, linux-acceptance-proof) is run: ci.yml's
 * `package-linux` job, on a dispatch of any branch, on a GitHub-hosted Linux runner, its acceptance step blocking and
 * after `pnpm package` — the evidence `ci.mjs plan` sends a pull request to before its merge.
 */
function dispatchAcceptanceFindings(wf: Workflow): string[] {
  const job = wf.jobs['package-linux'];
  if (job === undefined) return ['there is no package-linux job'];
  const findings: string[] = [];
  if (job.if !== 'github.event_name == \'workflow_dispatch\' || (github.event_name == \'push\' && github.ref == \'refs/heads/main\')') findings.push('package-linux does not run on every dispatch and every push to main');
  if (job['runs-on'] !== 'ubuntu-24.04') findings.push('package-linux does not run on the GitHub-hosted Linux runner');
  const steps = job.steps ?? [];
  const pkg = steps.findIndex((s) => /^xvfb-run -a pnpm package$/.test(s.run?.trim() ?? ''));
  const acceptance = steps.findIndex((s) => s.name === ACCEPTANCE_STEP);
  const step = steps[acceptance];
  if (acceptance < 0) return [...findings, `package-linux has no step "${ACCEPTANCE_STEP}"`];
  if (pkg < 0 || acceptance < pkg) findings.push('the acceptance step does not follow pnpm package');
  for (const id of SEPARATE) if (!(step?.run ?? '').includes(`node apps/desktop/scripts/${id}.mjs`)) findings.push(`the acceptance step does not run ${id}`);
  if (step?.['continue-on-error'] === true || /always\(\)|failure\(\)/.test(step?.if ?? '')) findings.push('the acceptance step does not block');
  return findings;
}

const CACHES = ['ELECTRON_CACHE', 'ELECTRON_BUILDER_CACHE'];
/**
 * Where each job keeps Electron's and electron-builder's caches: a Windows job its `${{ github.workspace }}\.ci-cache\…`,
 * a Linux job a path under RUNNER_TEMP set before its checkout — never the Windows spelling, whose backslashes name one
 * oddly named directory on Linux.
 */
function cacheFindings(wf: Workflow): string[] {
  const findings: string[] = [];
  for (const name of CACHES) if (wf.env?.[name] !== undefined) findings.push(`${name} is set for every job, the Windows spelling on Linux too`);
  for (const [job, j] of Object.entries(wf.jobs)) {
    const text = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v ?? ''));
    const runsOn = text(j['runs-on']);
    const steps = j.steps ?? [];
    if (runsOn.startsWith('windows')) {
      for (const name of CACHES) if (!/^\$\{\{ github\.workspace \}\}\\\.ci-cache\\[\w-]+$/.test(text(j.env?.[name]))) findings.push(`${job}: ${name} is not the Windows job's cache`);
      continue;
    }
    const checkout = steps.findIndex((s) => s.uses?.startsWith('actions/checkout@') === true);
    for (const name of CACHES) {
      if (j.env?.[name] !== undefined) findings.push(`${job}: ${name} is set in the job's env, not under RUNNER_TEMP`);
      const at = steps.findIndex((s) => (s.run ?? '').split('\n').some((line) => line.trim() === `echo "${name}=$RUNNER_TEMP/${name === 'ELECTRON_CACHE' ? 'electron' : 'electron-builder'}" >> "$GITHUB_ENV"`));
      if (at < 0 || at > checkout) findings.push(`${job}: ${name} is not set under RUNNER_TEMP before the checkout`);
    }
    if (JSON.stringify([j.env ?? {}, ...steps.map((s) => s.env ?? {})]).includes('\\\\')) findings.push(`${job}: a Linux job's env holds a backslash`);
  }
  return findings;
}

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

  it('runs it in the gate job, blocking, after the install and before the static stages', () => {
    const runs = (ci.jobs['gate']?.steps ?? []).map((s) => ({ run: s.run?.trim(), soft: s['continue-on-error'] === true }));
    const install = runs.findIndex((s) => s.run === 'pnpm install --frozen-lockfile');
    const audit = runs.findIndex((s) => s.run === 'pnpm deps:audit');
    const check = runs.findIndex((s) => s.run === STATIC_STAGES);
    expect(install).toBeGreaterThanOrEqual(0);
    expect(audit).toBeGreaterThan(install);
    expect(check).toBeGreaterThan(audit);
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

describe('ci.yml — coverage (R-091; hardening F1 measures, G2 runs it in CI)', () => {
  const gate = workflow('ci.yml').jobs['gate']?.steps ?? [];
  const scripts = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;
  const measures = (s: Step): boolean => /^pnpm test:coverage\b/m.test(s.run ?? '');
  const uploads = (s: Step): boolean =>
    s.uses?.startsWith('actions/upload-artifact@') === true && String(s.with?.['path']).replace(/\/$/, '') === 'coverage';

  it('runs pnpm test:coverage, the script F1 defines, in the gate job after the static stages, failing the job below the floor', () => {
    expect(scripts['test:coverage']).toMatch(/vitest run --coverage/);
    const check = gate.findIndex((s) => s.run?.trim() === STATIC_STAGES);
    const at = gate.findIndex(measures);
    expect(gate.filter(measures)).toHaveLength(1);
    expect(at).toBeGreaterThan(check);
    expect(check).toBeGreaterThanOrEqual(0);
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

describe('ci.yml — the gate runs the tests once, measured (the owner, 2026-12-15; P01)', () => {
  const gate = (): Step[] => structuredClone(workflow('ci.yml').jobs['gate']?.steps ?? []);
  const isStatic = (s: Step): boolean => s.run?.trim() === STATIC_STAGES;
  const measures = (s: Step): boolean => /^pnpm test:coverage\b/m.test(s.run ?? '');

  it('reads a step through the scripts it reaches: pnpm check is four stages and one vitest run, the static subset no test', () => {
    expect(reach('pnpm check').scripts).toEqual(['check', 'symbols', 'typecheck', 'lint', 'test']);
    expect(reach('pnpm check').leaves.filter(isVitestRun)).toEqual(['vitest run']);
    expect(reach(STATIC_STAGES).scripts).toEqual(['dev-time', 'symbols', 'typecheck', 'lint']);
    expect(reach(STATIC_STAGES).leaves.filter(isVitestRun)).toEqual([]);
    expect(reach('pnpm test:coverage *> coverage-run.log').leaves).toEqual(['vitest run --coverage']);
    expect(reach('"## Coverage (pnpm test:coverage)" | Out-File x').leaves).toEqual([]);
  });

  it('holds: both audits, the static stages once each, then exactly one full vitest run, the measured one', () => {
    expect(gateFindings(gate())).toEqual([]);
    expect(gate().filter(isStatic)).toHaveLength(1);
    expect(gate()[gate().findIndex(isStatic)]?.['continue-on-error']).not.toBe(true);
  });

  it('counterexample — the old shape, pnpm check and then the measurement, runs the tests twice', () => {
    const steps = gate();
    steps.find(isStatic)!.run = 'pnpm check';
    expect(gateFindings(steps)).toEqual(['the tests run 2 times, not once']);
  });

  it('counterexample — a static stage left out', () => {
    const steps = gate();
    steps.find(isStatic)!.run = 'pnpm dev-time gate --stage=symbols --stage=lint';
    expect(gateFindings(steps)).toEqual(['the typecheck stage runs in 0 steps, not one']);
  });

  it('counterexample — a soft static stage, and a soft measurement or one that does not exit with its code', () => {
    const softStatic = gate();
    softStatic.find(isStatic)!['continue-on-error'] = true;
    expect(gateFindings(softStatic)).toEqual(['the symbols stage does not block: continue-on-error', 'the typecheck stage does not block: continue-on-error', 'the lint stage does not block: continue-on-error']);
    const soft = gate();
    soft.find(measures)!['continue-on-error'] = true;
    expect(gateFindings(soft)).toEqual(['the coverage step does not block: continue-on-error']);
    const swallowed = gate();
    swallowed.find(measures)!.run = (swallowed.find(measures)!.run ?? '').replace(/exit \$code\s*$/, 'exit 0');
    expect(gateFindings(swallowed)).toEqual(['the coverage step does not exit with the measurement\'s code']);
  });

  it('counterexample — a missing audit, and a filtered measurement', () => {
    expect(gateFindings(gate().filter((s) => s.run?.trim() !== 'pnpm deps:audit'))).toEqual(['the production audit runs in 0 steps, not one']);
    expect(gateFindings(gate().filter((s) => s.run?.trim() !== 'pnpm deps:audit:runtime'))).toEqual(['the shipped runtime\'s audit runs in 0 steps, not one']);
    const filtered = gate();
    filtered.find(measures)!.run = (filtered.find(measures)!.run ?? '').replace('pnpm test:coverage *>', 'pnpm test:coverage tools/ *>');
    expect(gateFindings(filtered)).toEqual(['the measured run is not the whole suite: vitest run --coverage tools/']);
  });

  it('keeps the job\'s name, the status check a branch rule may name, until the owner changes it', () => {
    expect(workflow('ci.yml').jobs['gate']?.name).toBe('gate (pnpm check)');
  });

  it('local pnpm check is unchanged: the runner over all four stages', () => {
    expect(rootScripts['check']).toBe('node tools/dev-time/cli.mjs gate');
    expect([...GATE_STAGES]).toEqual(['symbols', 'typecheck', 'lint', 'test']);
  });
});

describe('ci.yml — which events run what (P02)', () => {
  const ci = workflow('ci.yml');
  const matrix: Array<[string, CiEvent, string[]]> = [
    ['a feature branch push', { name: 'push', ref: 'refs/heads/feat/x' }, []],
    ['a push to main', { name: 'push', ref: 'refs/heads/main' }, ['gate', 'package', 'package-linux']],
    ['a pushed tag', { name: 'push', ref: 'refs/tags/v0.2.0' }, []],
    ['a pull request opened, updated or reopened', { name: 'pull_request', ref: 'refs/pull/7/merge' }, ['gate', 'proofs']],
    ['a manual dispatch', { name: 'workflow_dispatch', ref: 'refs/heads/main' }, ['gate', 'package', 'package-linux']],
  ];

  it.each(matrix)('%s runs %j', (_what, ev, jobs) => {
    expect(jobsFor(ci, ev)).toEqual(jobs);
  });

  it('holds: main, pull requests and a dispatch, no filter that can leave a check out, a superseded pull request run cancelled alone', () => {
    expect(eventFindings(ci)).toEqual([]);
  });

  it('counterexample — the old push on every branch runs the gate on a feature push beside its pull request', () => {
    const old = structuredClone(ci);
    old.on['push'] = { branches: ['**'] };
    expect(jobsFor(old, { name: 'push', ref: 'refs/heads/feat/x' })).toEqual(['gate']);
    expect(eventFindings(old)).toEqual(['a push to a branch other than main runs it']);
  });

  it('counterexample — a privileged trigger, a path filter, a cancelled main run, a checkout of the bare head', () => {
    const privileged = structuredClone(ci);
    privileged.on['pull_request_target'] = null;
    expect(eventFindings(privileged)).toEqual(['it runs on pull_request, pull_request_target, push, workflow_dispatch, not on push, pull_request and workflow_dispatch alone']);
    const filtered = structuredClone(ci);
    filtered.on['pull_request'] = { paths: ['packages/**'] };
    expect(eventFindings(filtered)).toEqual(['pull_request has a paths filter, which can leave a required check out']);
    const cancelling = structuredClone(ci);
    cancelling.concurrency = { group: 'ci-${{ github.event.pull_request.number || github.ref }}', 'cancel-in-progress': true };
    expect(eventFindings(cancelling)).toEqual(['runs are not grouped one pull request at a time, every other run alone', 'a run other than a superseded pull request run can be cancelled']);
    const bare = structuredClone(ci);
    bare.jobs['proofs']!.steps!.find((s) => s.uses?.startsWith('actions/checkout@'))!.with!['ref'] = '${{ github.event.pull_request.head.sha }}';
    expect(eventFindings(bare)).toEqual(['proofs checks out ${{ github.event.pull_request.head.sha }}, not the event\'s commit']);
  });

  it('every job runs on a GitHub-hosted runner, never a self-hosted one', () => {
    for (const [name, job] of Object.entries(ci.jobs)) expect(GITHUB_HOSTED, name).toContain(job['runs-on']);
  });

  it('every job that tests or builds the tree names the commit, tree, base and head it tested, right after the setup', () => {
    for (const name of ['gate', 'proofs']) {
      const steps = ci.jobs[name]?.steps ?? [];
      const identity = steps.findIndex((s) => s.run?.trim() === IDENTITY_STEP);
      const setup = steps.findIndex((s) => s.uses?.startsWith('actions/setup-node@') === true);
      expect(identity, name).toBeGreaterThan(setup);
      expect(steps[identity]?.['continue-on-error'], name).not.toBe(true);
      const firstWork = steps.findIndex((s, i) => i > identity && /^pnpm (?!install)/.test(s.run?.trim() ?? ''));
      expect(identity, name).toBeLessThan(firstWork);
    }
  });

  it('the evaluator refuses an expression it cannot read rather than guessing', () => {
    expect(() => evaluate('github.actor == \'x\'', { event_name: 'push', ref: 'refs/heads/main' })).toThrow(/knows no github.actor/);
    expect(evaluate('${{ !(github.event_name == \'push\') }}', { event_name: 'pull_request', ref: '' })).toBe(true);
  });
});

describe('ci.yml — the pull request\'s proof job (the owner, 2026-12-15; P05, the change depth of P08)', () => {
  const ci = workflow('ci.yml');

  it('holds: Linux, hosted, bounded, read-only, the plan strict against the event\'s base, a display, the evidence kept', () => {
    expect(proofJobFindings(ci)).toEqual([]);
  });

  it('plans with ci.mjs, which runs verify:plan --json --strict against the event\'s base by its full id', () => {
    const base = 'a'.repeat(40);
    const args = plannerArgs(base);
    expect(args[0]).toMatch(/tools[\\/]verify-plan[\\/]plan\.mjs$/);
    expect(args.slice(1)).toEqual(['--json', '--strict', `--base=${base}`]);
  });

  it('runs no proof beside the gate\'s tests on one machine, and holds no secret', () => {
    expect(ci.jobs['proofs']?.['runs-on']).not.toBe(ci.jobs['gate']?.['runs-on']);
    expect(JSON.stringify(ci.jobs['proofs'])).not.toMatch(/secrets\./);
  });

  it('counterexamples — a self-hosted runner, no timeout, a soft run, live-run, a run on every event, an undersized display', () => {
    const variant = (edit: (wf: Workflow) => void): string[] => {
      const wf = structuredClone(ci);
      edit(wf);
      return proofJobFindings(wf);
    };
    const runStep = (wf: Workflow): Step => wf.jobs['proofs']!.steps!.find((s) => /proof-run\/run\.mjs/.test(s.run ?? ''))!;
    expect(variant((wf) => { wf.jobs['proofs']!['runs-on'] = 'self-hosted'; })).toEqual(['it runs on "self-hosted", not a GitHub-hosted Linux runner']);
    expect(variant((wf) => { delete wf.jobs['proofs']!['timeout-minutes']; })).toEqual(['it is not bounded by a timeout of at most four hours']);
    expect(variant((wf) => { runStep(wf)['continue-on-error'] = true; })).toEqual(['it says continue-on-error']);
    expect(variant((wf) => { runStep(wf).run = 'pnpm live-run --confirm'; })).toEqual(expect.arrayContaining(['it says live-run']));
    expect(variant((wf) => { delete wf.jobs['proofs']!.if; })).toEqual(['the proof job does not run on pull requests alone']);
    expect(variant((wf) => { runStep(wf).run = (runStep(wf).run ?? '').replace(/-screen 0 \d+x/, '-screen 0 1024x'); })).toEqual([`${runStep(ci).name} has no display at least ${PROOF_SCREEN_MIN_WIDTH} px wide`]);
    expect(variant((wf) => { wf.jobs['proofs']!.steps = wf.jobs['proofs']!.steps!.filter((s) => s.run?.trim() !== 'node tools/proof-run/ci.mjs plan'); })).toEqual([expect.stringMatching(/^its steps are not checkout, identity, plan/)]);
  });

  it('counterexamples — results not held to the planned ids, or held only when the run was green; evidence optional', () => {
    const variant = (edit: (steps: Step[]) => void): string[] => {
      const wf = structuredClone(ci);
      edit(wf.jobs['proofs']!.steps!);
      return proofJobFindings(wf);
    };
    const results = (steps: Step[]): Step => steps.find((s) => /ci\.mjs results/.test(s.run ?? ''))!;
    const upload = (steps: Step[]): Step => steps.find((s) => s.uses?.startsWith('actions/upload-artifact@') === true)!;
    expect(variant((steps) => { results(steps).run = 'node tools/proof-run/ci.mjs results'; })).toEqual(['the results are not held to the planned ids after the run, red or green']);
    expect(variant((steps) => { results(steps).if = 'steps.plan.outputs.ids != \'\''; })).toEqual(['the results are not held to the planned ids after the run, red or green']);
    expect(variant((steps) => { upload(steps).with!['if-no-files-found'] = 'warn'; })).toEqual(['the proof evidence may be missing where a proof was planned']);
    expect(variant((steps) => { delete upload(steps).with!['include-hidden-files']; })).toEqual(['upload-artifact ignores the hidden .proof directory']);
    expect(variant((steps) => { steps.find((s) => s.run?.includes('node node_modules/electron/install.js'))!.run = 'node node_modules/electron/install.js'; })).toContain('Electron needs the runner’s installed Chrome sandbox before preflight');
  });
});

describe('ci.yml — linux-acceptance-proof: set apart from the pull request, run by the dispatched package-linux job', () => {
  const ci = workflow('ci.yml');

  it('holds: package-linux on every dispatch, hosted Linux, the acceptance step blocking after pnpm package', () => {
    expect(SEPARATE).toEqual(['linux-acceptance-proof']);
    expect(dispatchAcceptanceFindings(ci)).toEqual([]);
  });

  it('a dispatch on the pull request\'s branch runs it; the pull request\'s own run never packages', () => {
    expect(jobsFor(ci, { name: 'workflow_dispatch', ref: 'refs/heads/feat/x' })).toContain('package-linux');
    expect(jobsFor(ci, { name: 'pull_request', ref: 'refs/pull/7/merge' })).not.toContain('package-linux');
    expect(JSON.stringify(ci.jobs['proofs'])).not.toMatch(/pnpm package|linux-acceptance-proof/);
  });

  it('counterexamples — the step gone, soft, before the package, or the job no longer dispatched', () => {
    const variant = (edit: (wf: Workflow) => void): string[] => {
      const wf = structuredClone(ci);
      edit(wf);
      return dispatchAcceptanceFindings(wf);
    };
    const steps = (wf: Workflow): Step[] => wf.jobs['package-linux']!.steps!;
    const acceptance = (wf: Workflow): Step => steps(wf).find((s) => s.name === ACCEPTANCE_STEP)!;
    expect(variant((wf) => { wf.jobs['package-linux']!.steps = steps(wf).filter((s) => s.name !== ACCEPTANCE_STEP); })).toEqual([`package-linux has no step "${ACCEPTANCE_STEP}"`]);
    expect(variant((wf) => { acceptance(wf)['continue-on-error'] = true; })).toEqual(['the acceptance step does not block']);
    expect(variant((wf) => { acceptance(wf).if = 'always()'; })).toEqual(['the acceptance step does not block']);
    expect(variant((wf) => { acceptance(wf).run = 'echo skipped'; })).toEqual(['the acceptance step does not run linux-acceptance-proof']);
    expect(variant((wf) => {
      const all = steps(wf);
      const at = all.findIndex((s) => s.name === ACCEPTANCE_STEP);
      const [moved] = all.splice(at, 1);
      all.splice(all.findIndex((s) => /pnpm package$/.test(s.run?.trim() ?? '')), 0, moved!);
    })).toEqual(['the acceptance step does not follow pnpm package']);
    expect(variant((wf) => { wf.jobs['package-linux']!.if = 'github.event_name == \'push\' && github.ref == \'refs/heads/main\''; })).toEqual(['package-linux does not run on every dispatch and every push to main']);
  });
});

describe('ci.yml — Electron\'s caches: the Windows path on Windows, RUNNER_TEMP on Linux, never inside a Linux checkout', () => {
  const ci = workflow('ci.yml');

  it('holds for every job', () => {
    expect(cacheFindings(ci)).toEqual([]);
    expect(Object.entries(ci.jobs).filter(([, j]) => String(j['runs-on']).startsWith('ubuntu')).map(([name]) => name)).toEqual(['proofs', 'package-linux']);
  });

  it('counterexample — the old workflow-wide Windows spelling reaches the Linux jobs', () => {
    const old = structuredClone(ci);
    old.env = { ...old.env, ELECTRON_CACHE: '${{ github.workspace }}\\.ci-cache\\electron', ELECTRON_BUILDER_CACHE: '${{ github.workspace }}\\.ci-cache\\electron-builder' };
    for (const name of ['proofs', 'package-linux']) {
      const first = old.jobs[name]!.steps![0]!;
      first.run = (first.run ?? '').split('\n').filter((line) => !line.includes('GITHUB_ENV')).join('\n');
    }
    expect(cacheFindings(old)).toEqual([
      'ELECTRON_CACHE is set for every job, the Windows spelling on Linux too',
      'ELECTRON_BUILDER_CACHE is set for every job, the Windows spelling on Linux too',
      'proofs: ELECTRON_CACHE is not set under RUNNER_TEMP before the checkout',
      'proofs: ELECTRON_BUILDER_CACHE is not set under RUNNER_TEMP before the checkout',
      'package-linux: ELECTRON_CACHE is not set under RUNNER_TEMP before the checkout',
      'package-linux: ELECTRON_BUILDER_CACHE is not set under RUNNER_TEMP before the checkout',
    ]);
  });

  it('counterexample — a Windows path in a Linux job\'s env, and a Windows job without its cache', () => {
    const mixed = structuredClone(ci);
    mixed.jobs['proofs']!.env = { ELECTRON_CACHE: '${{ github.workspace }}\\.ci-cache\\electron' };
    delete mixed.jobs['gate']!.env;
    expect(cacheFindings(mixed)).toEqual([
      'gate: ELECTRON_CACHE is not the Windows job\'s cache',
      'gate: ELECTRON_BUILDER_CACHE is not the Windows job\'s cache',
      'proofs: ELECTRON_CACHE is set in the job\'s env, not under RUNNER_TEMP',
      'proofs: a Linux job\'s env holds a backslash',
    ]);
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
