#!/usr/bin/env node
// @ts-check
/**
 * `pnpm release:owner <command> <tag>` — the owner's two acts on a tag's release, taken from a terminal instead of the
 * GitHub web interface (R-137). Both are the owner's (first-release-plan.md §6): no agent runs either unasked.
 *
 *   approve <tag> [--wait]   approves the `release` environment's deployment of the tag's Release run, which lets the
 *                            `sign` job read the signing key (§6 step 3: the owner is its required reviewer). The run
 *                            reaches that gate only once both platforms have built; `--wait` polls until it does.
 *   publish <tag>            makes the tag's draft public, passing the channel's prerelease flag both ways
 *                            (REQ-STARTUP-034), and reads the release back: `release-state … published`'s check. Taken
 *                            once §5's gate has passed on the gate machine (O-6).
 *
 * The network is reached only through `gh`, authenticated as the owner: GitHub decides whether that account may
 * approve (it must be a required reviewer, and "Prevent self-review" bars the account that pushed the tag). Exit codes
 * are the pipeline's (REQ-STARTUP-149): 0 done, 1 a handled refusal (every line `error: …`), 2 a usage error.
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseReleaseTag } from '../release-naming/src/index.ts';
import { releaseMetadata, releaseStateProblems } from '../release-pipeline/body.mjs';

/** The environment `release.yml`'s `sign` job names; its protection rules are the owner's. */
export const RELEASE_ENVIRONMENT = 'release';
export const RELEASE_WORKFLOW = 'release.yml';
/** How often `--wait` looks again, and for how long: the builds' own timeouts (20 + 90 minutes) and some slack. */
export const POLL_INTERVAL_MS = 30_000;
export const WAIT_LIMIT_MS = 3 * 60 * 60 * 1000;

const USAGE = 'usage: pnpm release:owner approve <tag> [--wait] | publish <tag>';

class Usage extends Error {}
class Refusal extends Error {}

/** @typedef {{ status: number, stdout: string, stderr: string }} GhResult */
/** @typedef {(args: readonly string[]) => GhResult} Gh */

/** @type {Gh} */
function ghOnPath(args) {
  const r = spawnSync('gh', [...args], { encoding: 'utf8' });
  if (r.error) return { status: 127, stdout: '', stderr: `gh could not be started: ${r.error.message}` };
  return { status: r.status ?? 1, stdout: r.stdout, stderr: r.stderr };
}

/** @param {number} ms */
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** One `gh` call whose output is JSON; a failed call is a refusal naming the command. */
/** @param {Gh} gh @param {readonly string[]} args @returns {unknown} */
function ghJson(gh, args) {
  const r = ghChecked(gh, args);
  try {
    return JSON.parse(r.stdout);
  } catch {
    throw new Refusal(`gh ${args.slice(0, 2).join(' ')} printed no JSON`);
  }
}

/** @param {Gh} gh @param {readonly string[]} args @returns {GhResult} */
function ghChecked(gh, args) {
  const r = gh(args);
  if (r.status !== 0) throw new Refusal(`gh ${args.slice(0, 2).join(' ')} failed: ${r.stderr.trim() || `exit ${r.status}`}`);
  return r;
}

/**
 * The newest Release run a push of `tag` started, or null. `gh run list` lists newest first; a tag push's run carries
 * the tag's name as its head branch.
 * @param {unknown} runs @param {string} tag
 * @returns {{ databaseId: number, status: string, url: string } | null}
 */
export function releaseRunFor(runs, tag) {
  if (!Array.isArray(runs)) return null;
  const run = runs.find((r) => r && typeof r === 'object' && r.headBranch === tag && r.event === 'push');
  return run ? { databaseId: Number(run.databaseId), status: String(run.status), url: String(run.url) } : null;
}

/**
 * The `release` environment's pending deployment this account may approve, or the sentence saying why there is none.
 * @param {unknown} pending the body of `GET …/actions/runs/{id}/pending_deployments`
 * @returns {{ environmentId: number } | { problem: string }}
 */
export function approvalTarget(pending) {
  const rows = Array.isArray(pending) ? pending : [];
  const row = rows.find((p) => p?.environment?.name === RELEASE_ENVIRONMENT);
  if (!row) {
    const names = rows.map((p) => String(p?.environment?.name)).join(', ');
    return { problem: `the run waits on no "${RELEASE_ENVIRONMENT}" deployment${names ? ` (it waits on: ${names})` : ''}` };
  }
  if (row.current_user_can_approve !== true) {
    return {
      problem: `GitHub says this gh account may not approve the "${RELEASE_ENVIRONMENT}" environment: it is not one of its required reviewers, or "Prevent self-review" bars the account that pushed the tag (Settings → Environments → ${RELEASE_ENVIRONMENT})`,
    };
  }
  return { environmentId: Number(row.environment.id) };
}

/**
 * Runs one command. `gh` and `sleep` are injected for the tests; `out`/`err` receive whole lines. Returns the exit code.
 * @param {string[]} argv
 * @param {{ gh?: Gh, sleep?: (ms: number) => void, now?: () => number, out?: (line: string) => void, err?: (line: string) => void }} [options]
 * @returns {0 | 1 | 2}
 */
export function runOwnerCommand(argv, options = {}) {
  const gh = options.gh ?? ghOnPath;
  const sleep = options.sleep ?? sleepSync;
  const now = options.now ?? Date.now;
  const out = options.out ?? ((line) => process.stdout.write(`${line}\n`));
  const err = options.err ?? ((line) => process.stderr.write(`${line}\n`));
  const [command, tagArg, ...flags] = argv;
  try {
    if (tagArg === undefined) throw new Usage(USAGE);
    switch (command) {
      case 'approve': {
        if (flags.some((f) => f !== '--wait')) throw new Usage(USAGE);
        approve(gh, parseReleaseTag(tagArg).tag, flags.includes('--wait'), { sleep, now, out });
        return 0;
      }
      case 'publish': {
        if (flags.length > 0) throw new Usage(USAGE);
        publish(gh, tagArg, out);
        return 0;
      }
      default:
        throw new Usage(USAGE);
    }
  } catch (e) {
    if (e instanceof Usage) {
      err(e.message);
      return 2;
    }
    err(`error: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

/**
 * @param {Gh} gh @param {string} tag @param {boolean} wait
 * @param {{ sleep: (ms: number) => void, now: () => number, out: (line: string) => void }} io
 */
function approve(gh, tag, wait, { sleep, now, out }) {
  const listArgs = ['run', 'list', '--workflow', RELEASE_WORKFLOW, '--event', 'push', '--limit', '50', '--json', 'databaseId,headBranch,event,status,url'];
  const deadline = now() + WAIT_LIMIT_MS;
  let run = releaseRunFor(ghJson(gh, listArgs), tag);
  if (!run) throw new Refusal(`no Release run for ${tag}: push the tag first (git push origin ${tag})`);
  // One line per status the run passes through, so a background wait's output stays short.
  let reported = '';
  while (wait && run && (run.status === 'queued' || run.status === 'in_progress' || run.status === 'requested' || run.status === 'pending')) {
    if (now() >= deadline) throw new Refusal(`${run.url} did not reach the "${RELEASE_ENVIRONMENT}" gate within ${WAIT_LIMIT_MS / 60_000} minutes`);
    if (run.status !== reported) out(`approve: ${run.url} is ${run.status}; waiting for the "${RELEASE_ENVIRONMENT}" gate (every ${POLL_INTERVAL_MS / 1000} s)`);
    reported = run.status;
    sleep(POLL_INTERVAL_MS);
    run = releaseRunFor(ghJson(gh, listArgs), tag);
  }
  if (!run) throw new Refusal(`the Release run for ${tag} is gone from the run list`);
  if (run.status !== 'waiting') {
    throw new Refusal(`${run.url} is ${run.status}, not waiting for the "${RELEASE_ENVIRONMENT}" approval${run.status === 'completed' ? '' : ' (the gate is reached after both builds; pass --wait to wait for it)'}`);
  }
  const path = `repos/{owner}/{repo}/actions/runs/${run.databaseId}/pending_deployments`;
  const target = approvalTarget(ghJson(gh, ['api', path]));
  if ('problem' in target) throw new Refusal(target.problem);
  ghChecked(gh, [
    'api', '--method', 'POST', path,
    '-F', `environment_ids[]=${target.environmentId}`,
    '-f', 'state=approved',
    '-f', `comment=Approved by the owner from the terminal (pnpm release:owner approve ${tag})`,
  ]);
  out(`approve: the "${RELEASE_ENVIRONMENT}" deployment of ${run.url} is approved; follow it with: gh run watch ${run.databaseId} --exit-status`);
}

/** @param {Gh} gh @param {string} tag @param {(line: string) => void} out */
function publish(gh, tag, out) {
  const meta = releaseMetadata(tag);
  const viewArgs = ['release', 'view', meta.tag, '--json', 'tagName,name,isDraft,isPrerelease'];
  const before = /** @type {Record<string, unknown>} */ (ghJson(gh, viewArgs));
  if (releaseStateProblems(meta, before, 'published').length === 0) {
    out(`publish: "${meta.name}" is already published, prerelease=${meta.prerelease}`);
    return;
  }
  const asDraft = releaseStateProblems(meta, before, 'draft');
  if (asDraft.length > 0) throw new Refusal(`the draft is not what the pipeline made, so it is not published: ${asDraft.join('; ')}`);
  // REQ-STARTUP-034: `--draft=false` alone has lost the flag once (v0.1.0rc1); the channel's flag goes with the act.
  ghChecked(gh, ['release', 'edit', meta.tag, '--draft=false', `--prerelease=${meta.prerelease}`]);
  const problems = releaseStateProblems(meta, /** @type {Record<string, unknown>} */ (ghJson(gh, viewArgs)), 'published');
  if (problems.length > 0) throw new Refusal(problems.join('; '));
  out(`publish: "${meta.name}" is published, prerelease=${meta.prerelease}, as its channel says`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runOwnerCommand(process.argv.slice(2));
}
