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
 *   request would otherwise run twice) or tag; only a superseded run of the same pull request is cancelled; it runs the
 *   gate's four stages — symbols, then typecheck and lint side by side, then the tests — with the tests measured for
 *   coverage in that one run, so Vitest runs once, and neither `pnpm check` nor a plain `pnpm test` runs a second time,
 *   read through the scripts each step reaches; every job that tests the tree names the commit and tree it tests;
 * - `ci.yml`'s gate runs `pnpm test:coverage` after the static checks, failing below the floor, its summary on the run page and
 *   `coverage/` uploaded;
 * - `ci.yml`'s `proofs` job runs, on a pull request alone, on a GitHub-hosted Linux runner, bounded, the proofs
 *   `pnpm verify:plan` names for the test merge against the event's base, strictly (a review, an unmapped path or an
 *   unsupported proof fails it), its results held to the planned ids, never `live-run` or `slice-proof`, never a package;
 *   linux-acceptance-proof alone is set apart, run by `package-linux` on a dispatch — since 2026-12-16 against exactly
 *   the Debian package that job built, identified by its digest and installed by the package manager on that runner,
 *   with nothing in the job writing host policy, disabling the sandbox or running anything but the package manager as
 *   root (PD-STARTUP-013 revision 2);
 * - the job and step names `pnpm worktree:land --pr` reads (`tools/worktree/pr.mjs`) are the ones this file declares;
 * - `codeql.yml` analyses `javascript-typescript` with `security-and-quality`, on push to main, pull requests and a
 *   schedule, a superseded run cancelled;
 * - an audit exception in `pnpm-workspace.yaml` names an advisory a reading in `docs/architecture/dependency-alerts/`
 *   holds;
 * - `release.yml`'s build job writes the CycloneDX SBOM after `pnpm package` into the release directory, for its matrix's
 *   platform key, so the `sign` job's manifest lists it, the signature covers it and the draft attaches it
 *   (PD-STARTUP-012, ruled on OQ-487); no workflow artifact of its own is kept beside it.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { GATE_STAGES } from './dev-time/dev-time.mjs';
import { PROOF_SCREEN_MIN_WIDTH } from '../apps/desktop/scripts/preflight.mjs';
import { SEPARATE, plannerArgs } from './proof-run/ci.mjs';
import { ACCEPTANCE_JOB, ACCEPTANCE_STEP, DISPATCH_PROOF, GATE_JOB, PROOFS_JOB, PROOF_JOBS, RELEASE_ONLY_JOBS, RELEASE_PROBE_JOB, RELEASE_WORKFLOW_PATH, REQUIRED_JOBS, REQUIRED_WORKFLOW_PATH, SKIPPABLE_JOBS } from './worktree/pr.mjs';

const root = join(import.meta.dirname, '..');
const workflowsDir = join(root, '.github', 'workflows');

type Permissions = Record<string, string> | 'read-all' | 'write-all' | undefined;
type Step = { id?: string; name?: string; uses?: string; run?: string; with?: Record<string, unknown>; env?: Record<string, unknown>; 'continue-on-error'?: boolean; if?: string };
type Job = { needs?: string | string[]; strategy?: unknown; outputs?: unknown; name?: string; if?: string; 'runs-on'?: unknown; 'timeout-minutes'?: number; env?: Record<string, unknown>; permissions?: Permissions; steps?: Step[]; environment?: unknown };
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

const rootScripts = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;
/** The gate's static stages as ci.yml spells them: symbols, then typecheck and lint side by side. */
const SYMBOLS = 'pnpm symbols';
const SIDE_BY_SIDE = 'pnpm dev-time parallel typecheck lint';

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
    // `pnpm dev-time parallel <script>…`: each named script, side by side.
    if (c.startsWith(`${DEV_TIME_CLI} parallel `)) {
      for (const script of c.slice(`${DEV_TIME_CLI} parallel `.length).split(/\s+/).filter(Boolean)) expand(`pnpm ${script}`, depth + 1);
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
 * stages each exactly once, blocking, after them; exactly one coverage merge after the static stages,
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
    if (t === 'cancelled' && tokens[at++] === '(' && tokens[at++] === ')') return false;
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

/** What ci.yml's triggers, concurrency and checkouts must hold. */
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
const GITHUB_HOSTED = ['ubuntu-22.04', 'ubuntu-24.04', 'ubuntu-latest', 'windows-latest', 'windows-2025'];
const IDENTITY_STEP = 'node tools/proof-run/ci.mjs identity';
const RUN_STEP = /^xvfb-run -a -s '-screen 0 (\d+)x\d+x24' node tools\/proof-run\/run\.mjs --no-build \$IDS$/;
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
  for (const banned of ['live-run', 'slice-proof', '--reviewed', '--smoke', '--full', '--only', '--skip-proofs', 'pnpm package', 'secrets.', 'continue-on-error']) {
    if (said.includes(banned)) findings.push(`it says ${banned}`);
  }
  const checkout = at((s) => s.uses?.startsWith('actions/checkout@') === true);
  if (checkout < 0 || steps[checkout]?.with?.['fetch-depth'] !== 0) findings.push('it does not check out the whole history');
  const identity = at((s) => s.run?.trim() === IDENTITY_STEP);
  const plan = at((s) => s.run?.trim() === 'node tools/proof-run/ci.mjs plan' && s.id === 'plan');
  const build = at((s) => s.run?.trim() === 'pnpm build');
  const proofs = at((s) => RUN_STEP.test(s.run?.trim() ?? ''));
  const runtime = at((s) => s.run?.includes('node node_modules/electron/install.js') === true);
  if (runtime < 0 || runtime >= proofs || /--no-sandbox|sudo |chmod |chrome-sandbox/.test(said)) findings.push('Electron must run with its normal sandbox, without privileged setup');
  const order = [checkout, identity, plan, build, proofs];
  if (order.some((i) => i < 0) || order.some((i, n) => n > 0 && i <= (order[n - 1] ?? -1))) findings.push(`its steps are not checkout, identity, plan, build, proofs in that order: ${order.join(', ')}`);
  for (const i of [build, proofs]) {
    if (i >= 0 && !(steps[i]?.if ?? '').includes('steps.plan.outputs.ids != \'\'')) findings.push(`${steps[i]?.name ?? i} runs when the plan names no proof`);
  }
  // The runner's own preflight reads the display, so the run's display is the one that counts.
  const width = Number(RUN_STEP.exec(steps[proofs]?.run?.trim() ?? '')?.[1] ?? 0);
  if (proofs >= 0 && width < PROOF_SCREEN_MIN_WIDTH) findings.push(`${steps[proofs]?.name ?? proofs} has no display at least ${PROOF_SCREEN_MIN_WIDTH} px wide`);
  if (proofs >= 0 && steps[proofs]?.env?.['IDS'] !== '${{ steps.plan.outputs.ids }}') findings.push('the run is not handed the planned ids alone');
  const bundle = at((s) => /pnpm code-intel:bundle --target=linux-x64/.test(s.run ?? ''));
  if (bundle >= 0 && steps[bundle]?.if !== 'steps.plan.outputs.bundle == \'true\'') findings.push('the code-intelligence bundle is fetched whether or not a planned proof needs it');
  if (bundle >= 0 && bundle > proofs) findings.push('the code-intelligence bundle is fetched after the run whose preflight checks it');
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

/** The steps `installedPackageFindings` reads, by name. */
const IDENTIFY_STEP = 'The Debian package under test';
const INSTALL_STEP = 'Install the Debian package under test (this runner only)';
/**
 * The one change a Linux package job makes to its host (CI run 49816803884 found the hosted image's /opt 0777): group and
 * other write off /opt itself, on a GitHub-hosted runner, where /opt is a real directory root owns — logged before and
 * after, refused otherwise. Held to this exact text in ci.yml and release.yml alike.
 */
const SECURE_OPT_STEP = 'Make /opt as a stock Ubuntu has it (this hosted runner only)';
const SECURE_OPT_RUN = [
  'test "${RUNNER_ENVIRONMENT:-unset}" = github-hosted || { echo "refused: /opt is changed on a GitHub-hosted runner alone, not on \'${RUNNER_ENVIRONMENT:-unset}\'" >&2; exit 1; }',
  'echo "before: $(stat -c \'%a %U:%G %F\' /opt)"',
  'if [ -L /opt ] || [ ! -d /opt ] || [ "$(stat -c %u /opt)" != 0 ]; then echo \'refused: /opt is not a real directory root owns\' >&2; exit 1; fi',
  'sudo chmod go-w /opt',
  'echo "after: $(stat -c \'%a %U:%G %F\' /opt)"',
].join('\n');
/** What no step of the Linux package job may do: write the kernel's or AppArmor's policy, disable or bypass the sandbox. */
const POLICY_OR_BYPASS = /sysctl\s+(-w|--write|-p|--load|\S+=)|(>|tee\s+(-a\s+)?)\s*\/proc\/sys|\/etc\/sysctl|apparmor_parser|aa-(complain|disable|enforce)|\/etc\/apparmor|setcap|chmod|chown|--no-sandbox|disable-setuid-sandbox|ELECTRON_DISABLE_SANDBOX|--no-zygote/;

/**
 * How `package-linux` measures the installed Debian package (PD-STARTUP-013 revision 2, RQ-20261216-K5ETNZ): it names
 * exactly the package it built (`installed-package.mjs identify`, step id `deb`) after `pnpm package`; it checks that
 * file's digest and installs it with the package manager, the one command run as root; and the acceptance step then
 * measures that file by path and digest, as the runner's own user. Between the two, `SECURE_OPT_STEP` and nothing else
 * changes the host. No other step writes host policy, disables the sandbox or hands the application a switch.
 */
function installedPackageFindings(wf: Workflow, name = 'package-linux'): string[] {
  const job = wf.jobs[name];
  if (job === undefined) return [`there is no ${name} job`];
  const findings: string[] = [];
  const steps = job.steps ?? [];
  const at = (name: string) => steps.findIndex((s) => s.name === name);
  const pkg = steps.findIndex((s) => /^xvfb-run -a pnpm package$/.test(s.run?.trim() ?? ''));
  const identify = at(IDENTIFY_STEP);
  const install = at(INSTALL_STEP);
  const acceptance = at(ACCEPTANCE_STEP);
  if (identify < 0 || steps[identify]?.id !== 'deb' || steps[identify]?.run?.trim() !== 'node apps/desktop/scripts/lib/installed-package.mjs identify apps/desktop/release') findings.push(`${name} does not identify the package it built (step id deb)`);
  if (identify >= 0 && identify < pkg) findings.push('the package is identified before pnpm package built it');
  const fromIdentify = (s: Step | undefined) => s?.env?.['DEB'] === '${{ steps.deb.outputs.deb }}' && s.env?.['DEB_SHA256'] === '${{ steps.deb.outputs.sha256 }}';
  const installRun = steps[install]?.run ?? '';
  if (install < 0) findings.push(`${name} has no step "${INSTALL_STEP}"`);
  else {
    if (install < identify) findings.push('the package is installed before it is identified');
    if (!fromIdentify(steps[install])) findings.push('the install step does not take the identified package and its digest');
    const check = installRun.indexOf('echo "$DEB_SHA256  $DEB" | sha256sum -c -');
    const apt = installRun.search(/sudo DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "\$DEB"/);
    if (check < 0 || apt < 0 || apt < check) findings.push('the install step does not check the digest before the package manager installs that file');
  }
  const secure = at(SECURE_OPT_STEP);
  if (secure < 0) findings.push(`${name} has no step "${SECURE_OPT_STEP}"`);
  else {
    if ((steps[secure]?.run ?? '').trim() !== SECURE_OPT_RUN) findings.push(`the /opt step of ${name} is not the reviewed one`);
    if (secure < identify || (install >= 0 && install < secure)) findings.push(`the /opt step of ${name} does not stand between the identification and the install`);
  }
  const acceptanceRun = steps[acceptance]?.run ?? '';
  if (acceptance >= 0) {
    if (acceptance < install) findings.push('the acceptance step runs before the package is installed');
    if (!fromIdentify(steps[acceptance]) || !acceptanceRun.includes('--deb="$DEB" --deb-sha256="$DEB_SHA256"')) findings.push('the acceptance step does not measure the identified package by path and digest');
  }
  for (const s of steps) {
    const reviewed = s.name === SECURE_OPT_STEP && (s.run ?? '').trim() === SECURE_OPT_RUN;
    const text = `${s.run ?? ''}\n${JSON.stringify(s.env ?? {})}\n${JSON.stringify(s.with ?? {})}`;
    if (!reviewed && POLICY_OR_BYPASS.test(text)) findings.push(`step "${s.name ?? s.uses}" writes host policy or disables the sandbox`);
    if (/--appimage/.test(s.run ?? '')) findings.push(`step "${s.name ?? s.uses}" measures an AppImage, deferred on this Ubuntu 24.04 runner`);
    for (const line of (s.run ?? '').split('\n')) {
      const packageManager = /^\s*sudo (DEBIAN_FRONTEND=noninteractive )?apt-get (update|install -y --no-install-recommends "\$DEB")\s*$/.test(line);
      if (/\bsudo\b/.test(line) && !packageManager && !(reviewed && line.trim() === 'sudo chmod go-w /opt')) findings.push(`step "${s.name ?? s.uses}" runs something other than the package manager as root: ${line.trim()}`);
    }
  }
  if (POLICY_OR_BYPASS.test(JSON.stringify(job.env ?? {}))) findings.push(`${name}'s environment disables the sandbox`);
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
    if (job === 'proof-status') continue; // no checkout or runtime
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

const gateSteps = (ci: Workflow): Step[] => [...ci.jobs['gate']!.steps!, ...ci.jobs['coverage']!.steps!];

describe('ci.yml — the gate runs once per head, each stage once', () => {
  const ci = workflow('ci.yml');
  const gate = gateSteps(ci);
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  const at = (run: string): number => gate.findIndex((s) => s.run?.trim() === run);

  it('starts on a pull request, a push to main and a manual dispatch, and on no other branch push', () => {
    expect(Object.keys(ci.on).sort()).toEqual(['pull_request', 'push', 'workflow_dispatch']);
    expect(ci.on['push']).toEqual({ branches: ['main'] });
  });

  it('cancels a superseded run of the same pull request alone: a run of main or a dispatch keeps its gate', () => {
    expect(ci.concurrency?.['cancel-in-progress']).toBe('${{ github.event_name == \'pull_request\' }}');
    expect(ci.concurrency?.group).toContain('github.event.pull_request.number');
    expect(ci.concurrency?.group).toContain('github.run_id');
  });

  it('builds the development packages on a push to main or a manual dispatch only', () => {
    for (const job of ['package', 'package-linux']) {
      const condition = (ci.jobs[job] as Job & { if?: string }).if ?? '';
      expect(condition, job).toContain("github.event_name == 'workflow_dispatch'");
      expect(condition, job).toContain("github.ref == 'refs/heads/main'");
      expect(condition, job).not.toContain('pull_request');
    }
  });

  it('runs symbols, then typecheck and lint side by side, then merges the reports — and never pnpm check or a plain pnpm test', () => {
    const symbols = at('pnpm symbols');
    const sideBySide = at('pnpm dev-time parallel typecheck lint');
    const tests = gate.findIndex((s) => /^pnpm test:coverage\b/m.test(s.run ?? ''));
    expect(symbols).toBeGreaterThanOrEqual(0);
    expect(sideBySide).toBeGreaterThan(symbols);
    expect(tests).toBeGreaterThan(sideBySide);
    expect(gate.filter((s) => /^pnpm (check|test)\s*$/m.test(s.run ?? ''))).toEqual([]);
    expect(gate.filter((s) => /(?:^|\s)vitest\b|pnpm test\b/.test(s.run ?? ''))).toHaveLength(1);
  });

  it('lays out the stages `pnpm check` runs: the same four scripts, and the test stage is vitest over the same files', () => {
    expect(pkg.scripts['check']).toBe('node tools/dev-time/cli.mjs gate');
    for (const stage of ['symbols', 'typecheck', 'lint', 'test']) expect(pkg.scripts[stage], stage).toBeTypeOf('string');
    expect(pkg.scripts['test']).toMatch(/-- vitest run$/);
    expect(pkg.scripts['test:coverage']).toMatch(/-- vitest run --coverage$/);
  });
});

describe('ci.yml — coverage (R-091; hardening F1 measures, G2 runs it in CI)', () => {
  const gate = gateSteps(workflow('ci.yml'));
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


describe('ci.yml — the gate runs the tests once, measured, read through the scripts each step reaches', () => {
  const gate = (): Step[] => structuredClone(gateSteps(workflow('ci.yml')));
  const sideBySide = (s: Step): boolean => s.run?.trim() === SIDE_BY_SIDE;
  const measures = (s: Step): boolean => /^pnpm test:coverage\b/m.test(s.run ?? '');

  it('reads a step through the scripts it reaches: pnpm check is four stages and one vitest run, the static steps none', () => {
    expect(reach('pnpm check').scripts.slice(0, 5)).toEqual(['check', 'symbols', 'typecheck', 'lint', 'lint:records']);
    expect(reach('pnpm check').leaves.filter(isVitestRun)).toEqual(['vitest run']);
    expect(reach(SIDE_BY_SIDE).scripts).toEqual(['dev-time', 'typecheck', 'lint', 'lint:records', 'lint:ui', 'lint:eslint']);
    expect([...reach(SYMBOLS).leaves, ...reach(SIDE_BY_SIDE).leaves].filter(isVitestRun)).toEqual([]);
    expect(reach('pnpm test:coverage *> coverage-run.log').leaves).toEqual(['vitest run --coverage']);
    expect(reach('"## Coverage (pnpm test:coverage)" | Out-File x').leaves).toEqual([]);
  });

  it('holds: both audits, the static stages once each, then exactly one coverage merge', () => {
    expect(gateFindings(gate())).toEqual([]);
  });

  it('counterexample — the old shape, pnpm check beside the measurement, runs the tests twice', () => {
    const steps = gate();
    steps.find(sideBySide)!.run = 'pnpm check';
    expect(gateFindings(steps)).toEqual(['the symbols stage runs in 2 steps, not one', 'the tests run 2 times, not once']);
  });

  it('counterexample — a static stage left out, or a soft one', () => {
    const missing = gate();
    missing.find(sideBySide)!.run = 'pnpm dev-time parallel lint';
    expect(gateFindings(missing)).toEqual(['the typecheck stage runs in 0 steps, not one']);
    const soft = gate();
    soft.find(sideBySide)!['continue-on-error'] = true;
    expect(gateFindings(soft)).toEqual(['the typecheck stage does not block: continue-on-error', 'the lint stage does not block: continue-on-error']);
  });

  it('counterexample — the tests beside the static stages, a soft measurement, or one that does not exit with its code', () => {
    const early = gate();
    early.find(sideBySide)!.run = 'pnpm dev-time parallel typecheck lint test';
    expect(gateFindings(early)).toEqual(['the tests run 2 times, not once']);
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
    filtered.find(measures)!.run = (filtered.find(measures)!.run ?? '').replace('pnpm test:coverage --merge-reports *>', 'pnpm test:coverage tools/ *>');
    expect(gateFindings(filtered)).toEqual(['the measured run is not the whole suite: vitest run --coverage tools/']);
  });

  it('local pnpm check is unchanged: the runner over all four stages', () => {
    expect(rootScripts['check']).toBe('node tools/dev-time/cli.mjs gate');
    expect([...GATE_STAGES]).toEqual(['symbols', 'typecheck', 'lint', 'test']);
  });
});

describe('ci.yml — which events run what', () => {
  const ci = workflow('ci.yml');
  const matrix: Array<[string, CiEvent, string[]]> = [
    ['a feature branch push', { name: 'push', ref: 'refs/heads/feat/x' }, []],
    ['a push to main', { name: 'push', ref: 'refs/heads/main' }, ['gate', 'tests', 'coverage', 'package', 'package-linux']],
    ['a pushed tag', { name: 'push', ref: 'refs/tags/v0.2.0' }, []],
    ['a pull request opened, updated or reopened', { name: 'pull_request', ref: 'refs/pull/7/merge' }, ['gate', 'tests', 'coverage', 'plan', 'proofs', 'proof-status']],
    ['a manual dispatch', { name: 'workflow_dispatch', ref: 'refs/heads/main' }, ['gate', 'tests', 'coverage', 'package', 'package-linux']],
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
    expect(jobsFor(old, { name: 'push', ref: 'refs/heads/feat/x' })).toEqual(['gate', 'tests', 'coverage']);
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
    bare.jobs['proofs'] = structuredClone(bare.jobs['proofs']!);
    bare.jobs['proofs'].steps!.find((s) => s.uses?.startsWith('actions/checkout@'))!.with!['ref'] = '${{ github.event.pull_request.head.sha }}';
    expect(eventFindings(bare)).toEqual(['proofs checks out ${{ github.event.pull_request.head.sha }}, not the event\'s commit']);
  });

  it('every job runs on a GitHub-hosted runner, never a self-hosted one; the gate on Windows, the proofs on Linux', () => {
    for (const [name, job] of Object.entries(ci.jobs)) expect(GITHUB_HOSTED, name).toContain(job['runs-on']);
    expect(String(ci.jobs['gate']?.['runs-on'])).toMatch(/^windows-/);
    expect(String(ci.jobs['proofs']?.['runs-on'])).toMatch(/^ubuntu-/);
  });

  it('every job that tests the tree names the commit, tree, base and head it tested, right after the setup', () => {
    for (const name of ['gate', 'tests', 'coverage', 'plan', 'proofs']) {
      const steps = ci.jobs[name]?.steps ?? [];
      const identity = steps.findIndex((s) => s.run?.trim() === IDENTITY_STEP);
      const setup = steps.findIndex((s) => s.uses?.startsWith('actions/setup-node@') === true);
      expect(identity, name).toBeGreaterThan(setup);
      expect(steps[identity]?.['continue-on-error'], name).not.toBe(true);
      const firstWork = steps.findIndex((s, i) => i > identity && /^(?:pnpm (?!install)|node tools\/proof-run\/ci.mjs plan)/.test(s.run?.trim() ?? ''));
      expect(identity, name).toBeLessThan(firstWork);
    }
  });

  it('the evaluator refuses an expression it cannot read rather than guessing', () => {
    expect(() => evaluate('github.actor == \'x\'', { event_name: 'push', ref: 'refs/heads/main' })).toThrow(/knows no github.actor/);
    expect(evaluate('${{ !(github.event_name == \'push\') }}', { event_name: 'pull_request', ref: '' })).toBe(true);
  });
});

describe('ci.yml — the pull request\'s proof job', () => {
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

  it('counterexamples — a self-hosted runner, no timeout, a soft run, live-run, a partial run, every event, an undersized display', () => {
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
    expect(variant((wf) => { runStep(wf).run = (runStep(wf).run ?? '').replace('$IDS', '--smoke'); })).toEqual(expect.arrayContaining(['it says --smoke']));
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
    expect(variant((steps) => { steps.find((s) => s.run?.includes('node node_modules/electron/install.js'))!.run += ' --no-sandbox'; })).toContain('Electron must run with its normal sandbox, without privileged setup');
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

describe('ci.yml — the installed Debian package: exactly the one built, installed by digest, measured unprivileged (PD-STARTUP-013 revision 2)', () => {
  const ci = workflow('ci.yml');
  const variant = (edit: (steps: Step[], wf: Workflow) => void): string[] => {
    const wf = structuredClone(ci);
    edit(wf.jobs['package-linux']!.steps!, wf);
    return installedPackageFindings(wf);
  };
  const named = (steps: Step[], name: string): Step => steps.find((s) => s.name === name)!;

  it('holds: identified after pnpm package, its digest checked before the package manager installs it, then measured by path and digest', () => {
    expect(installedPackageFindings(ci)).toEqual([]);
  });

  it('counterexamples — the package unidentified, installed unchecked or before it is named, measured by something else', () => {
    expect(variant((steps) => { named(steps, IDENTIFY_STEP).id = 'pkg'; })).toEqual(expect.arrayContaining(['package-linux does not identify the package it built (step id deb)']));
    expect(variant((steps) => { const [s] = steps.splice(steps.findIndex((x) => x.name === IDENTIFY_STEP), 1); steps.splice(steps.findIndex((x) => /pnpm package$/.test(x.run ?? '')), 0, s!); }))
      .toEqual(['the package is identified before pnpm package built it']);
    expect(variant((steps) => { named(steps, INSTALL_STEP).run = 'sudo DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "$DEB"'; }))
      .toEqual(['the install step does not check the digest before the package manager installs that file']);
    expect(variant((steps) => { named(steps, INSTALL_STEP).env = { DEB: 'apps/desktop/release/old.deb', DEB_SHA256: '${{ steps.deb.outputs.sha256 }}' }; }))
      .toEqual(['the install step does not take the identified package and its digest']);
    expect(variant((steps) => { const s = named(steps, ACCEPTANCE_STEP); s.run = (s.run ?? '').replace(' --deb-sha256="$DEB_SHA256"', ''); }))
      .toEqual(['the acceptance step does not measure the identified package by path and digest']);
    expect(variant((steps) => { const [s] = steps.splice(steps.findIndex((x) => x.name === INSTALL_STEP), 1); steps.push(s!); }))
      .toEqual(['the acceptance step runs before the package is installed']);
    expect(variant((steps) => { steps.splice(steps.findIndex((x) => x.name === INSTALL_STEP), 1); })).toEqual([`package-linux has no step "${INSTALL_STEP}"`]);
  });

  it('counterexamples — the /opt step widened, moved after the install, made recursive or gone', () => {
    const opt = (steps: Step[]) => named(steps, SECURE_OPT_STEP);
    expect(variant((steps) => { opt(steps).run = SECURE_OPT_RUN.replace('sudo chmod go-w /opt', 'sudo chmod -R go-w /opt'); })).toEqual([
      'the /opt step of package-linux is not the reviewed one',
      `step "${SECURE_OPT_STEP}" writes host policy or disables the sandbox`,
      `step "${SECURE_OPT_STEP}" runs something other than the package manager as root: sudo chmod -R go-w /opt`,
    ]);
    expect(variant((steps) => { opt(steps).run = SECURE_OPT_RUN.replace(/^test .*\n/, ''); }))
      .toEqual(expect.arrayContaining(['the /opt step of package-linux is not the reviewed one']));
    expect(variant((steps) => { const [s] = steps.splice(steps.findIndex((x) => x.name === SECURE_OPT_STEP), 1); steps.splice(steps.findIndex((x) => x.name === ACCEPTANCE_STEP), 0, s!); }))
      .toEqual(['the /opt step of package-linux does not stand between the identification and the install']);
    expect(variant((steps) => { steps.splice(steps.findIndex((x) => x.name === SECURE_OPT_STEP), 1); })).toEqual([`package-linux has no step "${SECURE_OPT_STEP}"`]);
    expect(variant((steps) => { named(steps, INSTALL_STEP).run += '\nsudo chmod go-w /opt'; })).toHaveLength(2);
  });

  it.skipIf(process.platform === 'win32')('the /opt step, run as written over a stand-in /opt: refuses off a hosted runner, a link or another owner, and takes only group and other write off', () => {
    const root = mkdtempSync(join(tmpdir(), 'rotaris-opt-step-'));
    try {
      const run = (opt: string, env: Record<string, string>, asRoot: boolean) => spawnSync('bash', ['-e', '-c', [
        // No privilege: `sudo` runs the command as this user and says so; `stat` answers uid 0 only where the case says
        // the stand-in is root's.
        'sudo() { echo "SUDO $*"; "$@"; }',
        asRoot ? 'stat() { if [ "$2" = "%u" ]; then echo 0; else command stat "$@"; fi; }' : '',
        SECURE_OPT_RUN.replaceAll('/opt', opt),
      ].join('\n')], { encoding: 'utf8', env: { PATH: process.env['PATH'] ?? '', ...env } });
      const opt = join(root, 'opt');
      mkdirSync(join(opt, 'hostedtoolcache'), { recursive: true });
      chmodSync(opt, 0o777);
      chmodSync(join(opt, 'hostedtoolcache'), 0o777);
      const hosted = { RUNNER_ENVIRONMENT: 'github-hosted' };
      const mode = (path: string) => (statSync(path).mode & 0o7777).toString(8);

      const elsewhere = run(opt, { RUNNER_ENVIRONMENT: 'self-hosted' }, true);
      expect([elsewhere.status, elsewhere.stderr]).toEqual([1, "refused: /opt is changed on a GitHub-hosted runner alone, not on 'self-hosted'\n".replace('/opt', opt)]);
      expect(run(opt, {}, true).stderr).toContain("not on 'unset'");
      const notRoot = run(opt, hosted, false);
      expect([notRoot.status, notRoot.stdout.includes('SUDO')]).toEqual([1, false]);
      expect(notRoot.stderr).toContain('is not a real directory root owns');
      const link = join(root, 'link');
      symlinkSync(opt, link);
      expect(run(link, hosted, true)).toMatchObject({ status: 1, stderr: expect.stringContaining('is not a real directory root owns') });
      expect(mode(opt)).toBe('777');

      const done = run(opt, hosted, true);
      expect(done.status, done.stderr).toBe(0);
      expect(done.stdout.split('\n').filter(Boolean)).toEqual([expect.stringMatching(/^before: 777 /), `SUDO chmod go-w ${opt}`, expect.stringMatching(/^after: 755 /)]);
      expect(mode(opt)).toBe('755');
      expect(mode(join(opt, 'hostedtoolcache'))).toBe('777');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('counterexamples — a policy written, the sandbox switched off, or the application run as root', () => {
    expect(variant((steps) => { steps.splice(1, 0, { name: 'loosen', run: 'sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0' }); })).toEqual([
      'step "loosen" writes host policy or disables the sandbox',
      'step "loosen" runs something other than the package manager as root: sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0',
    ]);
    expect(variant((steps) => { const s = named(steps, ACCEPTANCE_STEP); s.run = (s.run ?? '').replace('--out=', '--no-sandbox --out='); }))
      .toEqual([`step "${ACCEPTANCE_STEP}" writes host policy or disables the sandbox`]);
    expect(variant((steps) => { const s = named(steps, ACCEPTANCE_STEP); s.run = (s.run ?? '').replace('xvfb-run -a node', 'sudo xvfb-run -a node'); }))
      .toEqual([expect.stringMatching(new RegExp(`^step "${ACCEPTANCE_STEP.replace(/[()]/g, '\\$&')}" runs something other than the package manager as root: sudo xvfb-run`))]);
    expect(variant((steps) => { named(steps, INSTALL_STEP).run += '\nsudo chmod 4755 /opt/Rotaris/chrome-sandbox'; })).toHaveLength(2);
    expect(variant((steps) => { const s = named(steps, ACCEPTANCE_STEP); s.run = (s.run ?? '').replace('--out=', '--appimage=apps/desktop/release/x.AppImage --out='); }))
      .toEqual([`step "${ACCEPTANCE_STEP}" measures an AppImage, deferred on this Ubuntu 24.04 runner`]);
    expect(variant((_steps, wf) => { wf.jobs['package-linux']!.env = { ...wf.jobs['package-linux']!.env, ELECTRON_DISABLE_SANDBOX: '1' }; }))
      .toEqual(['package-linux\'s environment disables the sandbox']);
  });
});

describe('release.yml on a pull request — the probe and the release-only jobs `pnpm worktree:land --pr` reads by name', () => {
  const release = workflow('release.yml');
  type Gated = Job & { if?: string; needs?: string | string[]; strategy?: { matrix?: { include?: Array<Record<string, string>> } } };
  const jobs = release.jobs as Record<string, Gated>;
  const needs = (j: Gated) => (j.needs === undefined ? [] : Array.isArray(j.needs) ? j.needs : [j.needs]);

  it('the probe is the one job a pull request runs, its one matrix entry named as RELEASE_PROBE_JOB', () => {
    expect(RELEASE_WORKFLOW_PATH).toBe('.github/workflows/release.yml');
    const probe = jobs['build-probe']!;
    expect(probe.if).toBe("github.event_name == 'pull_request'");
    const include = probe.strategy?.matrix?.include ?? [];
    expect(include.map((m) => m['platform'])).toEqual(['macos-arm64']);
    expect(String(probe.name).replace('${{ matrix.platform }}', include[0]!['platform']!)).toBe(RELEASE_PROBE_JOB);
  });

  it('every other job is dispatch-only or needs one that is, and their names, as written, are exactly RELEASE_ONLY_JOBS', () => {
    const others = Object.entries(jobs).filter(([key]) => key !== 'build-probe');
    const gated = new Set<string>();
    for (let changed = true; changed;) {
      changed = false;
      for (const [key, j] of others) {
        if (gated.has(key)) continue;
        const dispatch = "github.event_name == 'workflow_dispatch'";
        const dispatchOnly = j.if === dispatch || j.if === `${dispatch} && inputs.publish` || j.if === `always() && ${dispatch}`;
        if (dispatchOnly || (j.if === undefined && needs(j).some((n) => gated.has(n)))) {
          gated.add(key);
          changed = true;
        }
      }
    }
    expect(others.map(([key]) => key).filter((key) => !gated.has(key))).toEqual([]);
    expect(others.map(([, j]) => String(j.name)).sort()).toEqual([...RELEASE_ONLY_JOBS].sort());
  });
});

describe('release.yml — build-linux measures and publishes the installed Debian package alone (PD-STARTUP-013 revision 2)', () => {
  const release = workflow('release.yml');
  const directory = (wf: Workflow) => (wf.jobs['build-linux']?.steps ?? []).find((s) => s.name === 'The release directory');

  it('holds: the package identified, /opt made stock, installed by digest and measured as in ci.yml; the release directory carries no AppImage', () => {
    expect(installedPackageFindings(release, 'build-linux')).toEqual([]);
    expect(directory(release)?.run).toMatch(/cp "apps\/desktop\/release\/Rotaris-\$version-linux-x86_64\.deb" release-assets\//);
    expect(directory(release)?.run).not.toMatch(/AppImage/);
    expect((release.jobs['build-linux']?.steps ?? []).some((s) => s.name === "The AppImage's acceptance criteria (ADR-0066)")).toBe(false);
  });

  it('counterexample — the acceptance run as root', () => {
    const wf = structuredClone(release);
    const steps = wf.jobs['build-linux']!.steps!;
    const s = steps.find((x) => x.name === ACCEPTANCE_STEP)!;
    s.run = `sudo ${s.run ?? ''}`;
    expect(installedPackageFindings(wf, 'build-linux')).toEqual([expect.stringMatching(/runs something other than the package manager as root: sudo xvfb-run/)]);
  });
});

describe('ci.yml — Electron\'s caches: the Windows path on Windows, RUNNER_TEMP on Linux, never inside a Linux checkout', () => {
  const ci = workflow('ci.yml');

  it('holds for every job', () => {
    expect(cacheFindings(ci)).toEqual([]);
    expect(Object.entries(ci.jobs).filter(([, j]) => String(j['runs-on']).startsWith('ubuntu')).map(([name]) => name)).toEqual(['plan', 'proofs', 'proof-status', 'package-linux']);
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
      'plan: ELECTRON_CACHE is not set under RUNNER_TEMP before the checkout',
      'plan: ELECTRON_BUILDER_CACHE is not set under RUNNER_TEMP before the checkout',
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

/**
 * `pnpm worktree:land --pr <n>` judges a pull request by the names in `tools/worktree/pr.mjs`: the workflow's file, its
 * required jobs exactly once each, the only jobs that may be skipped, and the dispatched job and step that carry the proof
 * the pull request sets apart. A name changed here and not there would read a green run as missing evidence — or a
 * missing one as green.
 */
describe('ci.yml — the names the pull request reader judges by (tools/worktree/pr.mjs)', () => {
  const ci = workflow('ci.yml');
  const named = (job: string): string | undefined => ci.jobs[job]?.name;
  const byName = (name: string): string[] => Object.entries(ci.jobs).filter(([, j]) => j.name === name).map(([id]) => id);

  it('is this file, and its required jobs are the gate and the proofs, each declared once', () => {
    expect(REQUIRED_WORKFLOW_PATH).toBe('.github/workflows/ci.yml');
    expect(files).toContain('ci.yml');
    expect([named('coverage'), named('proof-status')]).toEqual([GATE_JOB, PROOFS_JOB]);
    for (const name of REQUIRED_JOBS) expect(byName(name), name).toHaveLength(1);
  });

  it('on a pull request every job runs or is a skippable package; only proof jobs skip on a dispatch', () => {
    const pr = jobsFor(ci, { name: 'pull_request', ref: 'refs/pull/7/merge' });
    expect(pr.map(named)).toEqual(expect.arrayContaining(REQUIRED_JOBS));
    const skipped = Object.keys(ci.jobs).filter((id) => !pr.includes(id)).map(named);
    expect(skipped.every((name) => SKIPPABLE_JOBS.includes(name ?? ''))).toBe(true);
    expect([...SKIPPABLE_JOBS].sort()).toEqual([named('package'), named('package-linux')].sort());
    const dispatched = jobsFor(ci, { name: 'workflow_dispatch', ref: 'refs/heads/feat/x' });
    expect(Object.keys(ci.jobs).filter((id) => !dispatched.includes(id)).map(named).sort()).toEqual([...PROOF_JOBS].sort());
  });

  it('both required checks reject failed or skipped upstream jobs', () => {
    expect(ci.jobs['proof-status']).toMatchObject({
      needs: ['plan', 'proofs'], if: "github.event_name == 'pull_request' && !cancelled()",
      steps: [{ run: 'test "${{ needs.plan.result }}" = success && test "${{ needs.proofs.result }}" = success' }],
    });
    const merge = ci.jobs['coverage']!;
    expect(merge.needs).toEqual(['gate', 'tests']);
    expect(merge.if).toBe('${{ !cancelled() }}');
    expect(merge.steps![0]!.run).toContain("if ('${{ needs.gate.result }}' -ne 'success' -or '${{ needs.tests.result }}' -ne 'success') { throw");
    for (const id of ['tests', 'coverage', 'plan', 'proofs', 'proof-status']) {
      expect(JSON.stringify(ci.jobs[id])).not.toContain('continue-on-error');
    }
  });

  it('partitions the whole test stage once and merges all four required reports', () => {
    const tests = ci.jobs['tests']!;
    expect(tests.strategy).toEqual({ 'fail-fast': false, matrix: { index: [1, 2, 3, 4] } });
    expect(tests.steps!.filter((s) => s.run?.startsWith('pnpm test'))).toEqual([expect.objectContaining({
      run: 'pnpm test:coverage --config=tools/vitest.shard.ts --shard=${{ matrix.index }}/4 --reporter=default --reporter=blob',
    })]);
    expect(tests.steps!.at(-1)?.with).toMatchObject({
      name: 'vitest-${{ matrix.index }}', path: '.vitest/blob/blob-${{ matrix.index }}-4.json', 'if-no-files-found': 'error',
    });
    const steps = ci.jobs['coverage']!.steps!;
    expect(steps.at(-4)?.with).toMatchObject({ pattern: 'vitest-*', 'merge-multiple': true, path: '.vitest/blob' });
    expect(steps.at(-3)?.run).toContain(" -ne 'blob-1-4.json,blob-2-4.json,blob-3-4.json,blob-4-4.json') { throw");
    expect(steps.at(-2)?.run).toMatch(/^pnpm test:coverage --merge-reports \*>/);
  });

  it('fans out only the strict plan and keeps evidence from every worker', () => {
    expect(ci.jobs['plan']?.outputs).toEqual({ matrix: '${{ steps.plan.outputs.matrix }}' });
    expect(ci.jobs['plan']?.steps?.at(-1)).toMatchObject({ id: 'plan', run: 'node tools/proof-run/ci.mjs plan' });
    const workers = ci.jobs['proofs']!;
    expect(workers.needs).toBe('plan');
    expect(workers.strategy).toEqual({ 'fail-fast': false, matrix: { index: '${{ fromJSON(needs.plan.outputs.matrix) }}' } });
    expect(workers.steps!.find((s) => s.id === 'plan')?.env).toEqual({
      PROOF_MATRIX: '${{ needs.plan.outputs.matrix }}', PROOF_INDEX: '${{ matrix.index }}', PROOF_COUNT: '${{ strategy.job-total }}',
    });
    expect(workers.steps!.at(-1)?.with?.['name']).toBe('proof-evidence-${{ matrix.index }}');
  });

  it('the dispatched job and step carry the one proof set apart, its step named once', () => {
    expect(SEPARATE).toEqual([DISPATCH_PROOF]);
    expect(named('package-linux')).toBe(ACCEPTANCE_JOB);
    expect((ci.jobs['package-linux']?.steps ?? []).filter((s) => s.name === ACCEPTANCE_STEP)).toHaveLength(1);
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
