#!/usr/bin/env node
// @ts-check
/**
 * `pnpm release:owner <command> <tag>` — a release, started and followed from a terminal (R-142, R-145,
 * PD-STARTUP-015). The release runs on GitHub's runners; this file only dispatches it and reads it back, so it works
 * wherever `gh api` reaches the repository: the owner's machine and an agent's cloud container alike.
 *
 *   cut <tag> [--publish] [--wait]   checks that `main` declares the tag's version and carries its key-record row and that
 *                                    the tag does not exist yet, then dispatches `release.yml` on `main` with the tag
 *                                    (and `publish`). The workflow guards, builds, signs, creates the tag at the commit
 *                                    it built, drafts the release and, with `--publish`, publishes it. `--wait` follows
 *                                    the run to its end.
 *   watch <tag>                      follows the newest Release run for the tag to its end: exit 0 when every stage
 *                                    passed, 1 naming the failed jobs.
 *   publish <tag> [--wait]           dispatches `release-publish.yml`, which publishes the tag's draft.
 *   publish-draft <tag>              the act `release-publish.yml` runs: makes the draft public, passing the prerelease
 *                                    flag both ways (REQ-STARTUP-034, as PD-STARTUP-015 sets it: see `publishedFlag`),
 *                                    and reads the release back. A draft carrying an asset this release does not publish
 *                                    — an AppImage a draft made before PD-STARTUP-013 revision 2 among them — is refused
 *                                    unedited (`draftAssetProblems`). It needs a token that may edit releases (the
 *                                    workflow's `contents: write`).
 *
 * Starting and publishing are the owner's acts (first-release-plan.md §6): an agent runs `cut` and `publish` on the
 * owner's ask alone. Exit codes are the pipeline's (REQ-STARTUP-149): 0 done, 1 a handled refusal (every line
 * `error: …`), 2 a usage error.
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHECKSUM_MANIFEST_NAME, CHECKSUM_SIGNATURE_NAME, parseReleaseTag, tryParseReleaseVersion } from '../release-naming/src/index.ts';
import { expectedAssets, expectedSboms } from '../release-pipeline/assets.mjs';
import { releaseMetadata, releaseStateProblems } from '../release-pipeline/body.mjs';
import { checkKeyRecordShape } from '../release-pipeline/signing.mjs';

export const RELEASE_WORKFLOW = 'release.yml';
export const PUBLISH_WORKFLOW = 'release-publish.yml';
/** The branch every release is cut from; the `release` environment admits deployments from it alone. */
export const RELEASE_BRANCH = 'main';
/** How often a wait looks again, and for how long: the builds' own timeouts (20 + 90 minutes) and some slack. */
export const POLL_INTERVAL_MS = 30_000;
export const WAIT_LIMIT_MS = 3 * 60 * 60 * 1000;
/** How long a dispatched run may take to appear in the run list, looked for every few seconds. */
export const FIND_INTERVAL_MS = 5_000;
export const FIND_LIMIT_MS = 2 * 60 * 1000;

const REPO = 'repos/{owner}/{repo}';
const USAGE = 'usage: pnpm release:owner cut <tag> [--publish] [--wait] | watch <tag> | publish <tag> [--wait] | publish-draft <tag>';

/** The run names the two workflows give themselves (`run-name:`), which is how a dispatched run is found again. */
export const releaseRunName = (/** @type {string} */ tag) => `Release ${tag}`;
export const publishRunName = (/** @type {string} */ tag) => `Publish ${tag}`;

class Usage extends Error {}
class Refusal extends Error {}

/** @typedef {{ status: number, stdout: string, stderr: string }} GhResult */
/** @typedef {(args: readonly string[]) => GhResult} Gh */
/** @typedef {{ id: number, status: string, conclusion: string | null, url: string }} Run */
/** @typedef {{ gh: Gh, sleep: (ms: number) => void, now: () => number, out: (line: string) => void }} Io */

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

/** @param {Gh} gh @param {readonly string[]} args @returns {GhResult} */
function ghChecked(gh, args) {
  const r = gh(args);
  if (r.status !== 0) throw new Refusal(`gh ${args.slice(0, 2).join(' ')} failed: ${r.stderr.trim() || `exit ${r.status}`}`);
  return r;
}

/** One `gh` call whose output is JSON; a failed call is a refusal naming the command. */
/** @param {Gh} gh @param {readonly string[]} args @returns {any} */
function ghJson(gh, args) {
  const r = ghChecked(gh, args);
  try {
    return JSON.parse(r.stdout);
  } catch {
    throw new Refusal(`gh ${args.slice(0, 2).join(' ')} printed no JSON`);
  }
}

/** A file of `main`, read through the contents API (base64, as GitHub answers it). */
/** @param {Gh} gh @param {string} path @returns {any} */
function jsonOnMain(gh, path) {
  const body = ghJson(gh, ['api', `${REPO}/contents/${path}?ref=${RELEASE_BRANCH}`]);
  const text = Buffer.from(String(body?.content ?? ''), 'base64').toString('utf8');
  try {
    return JSON.parse(text);
  } catch {
    throw new Refusal(`${path} on ${RELEASE_BRANCH} is not JSON`);
  }
}

/**
 * Why `main` cannot be released as `meta`, one sentence each; none when it can. Read before the dispatch so a release
 * that the guard would stop is refused here, in seconds, rather than on a runner.
 * @param {{ tag: string, version: string }} meta
 * @param {{ declared: unknown, keyRecord: unknown, refs: unknown }} remote
 * @returns {string[]}
 */
export function cutProblems(meta, { declared, keyRecord, refs }) {
  const problems = [];
  if (declared !== meta.version) {
    problems.push(`${RELEASE_BRANCH} declares version ${String(declared)} in apps/desktop/package.json, not ${meta.version}: land the version and the key-record row first (cut-release step 1)`);
  }
  const shape = checkKeyRecordShape(keyRecord, 'tools/release-pipeline/key-record.json');
  if ('problems' in shape) problems.push(...shape.problems);
  else if (!shape.record.releases.some((r) => r.version === meta.version)) {
    problems.push(`tools/release-pipeline/key-record.json on ${RELEASE_BRANCH} has no row for ${meta.version}: append the row \`pnpm release:pipeline keys\` prints (cut-release step 1)`);
  }
  const taken = Array.isArray(refs) && refs.some((r) => r?.ref === `refs/tags/${meta.tag}`);
  if (taken) problems.push(`the tag ${meta.tag} already exists, and a pushed tag is never moved: take the next version`);
  return problems;
}

/**
 * The run a dispatch started, from the run list, or null: the newest run named `name` created no earlier than the
 * dispatch (less a minute of clock skew).
 * @param {unknown} body the body of `GET …/actions/workflows/<file>/runs`
 * @param {string} name @param {number} since epoch milliseconds
 * @returns {Run | null}
 */
export function dispatchedRun(body, name, since) {
  const runs = /** @type {any} */ (body)?.workflow_runs;
  if (!Array.isArray(runs)) return null;
  const run = runs.find((r) => r?.display_title === name && Date.parse(String(r.created_at)) >= since - 60_000);
  return run ? toRun(run) : null;
}

/** The newest run named `name`, whenever it started, or null. */
/** @param {unknown} body @param {string} name @returns {Run | null} */
export function newestRun(body, name) {
  const runs = /** @type {any} */ (body)?.workflow_runs;
  if (!Array.isArray(runs)) return null;
  const run = runs.find((r) => r?.display_title === name);
  return run ? toRun(run) : null;
}

/** @param {any} r @returns {Run} */
function toRun(r) {
  return { id: Number(r.id), status: String(r.status), conclusion: r.conclusion == null ? null : String(r.conclusion), url: String(r.html_url) };
}

/** @param {string} workflow */
const runsOf = (workflow) => ['api', `${REPO}/actions/workflows/${workflow}/runs?event=workflow_dispatch&branch=${RELEASE_BRANCH}&per_page=30`];

/**
 * Dispatches `workflow` on `main` and finds the run it started. GitHub answers the run's id directly when asked
 * (`return_run_details`); where it answers 204 the run is found in the list by its name.
 * @param {Io} io @param {string} workflow @param {Record<string, string>} inputs @param {string} name
 * @returns {Run}
 */
function dispatch({ gh, sleep, now }, workflow, inputs, name) {
  const since = now();
  const fields = Object.entries(inputs).flatMap(([k, v]) => ['-f', `inputs[${k}]=${v}`]);
  const r = ghChecked(gh, ['api', '--method', 'POST', `${REPO}/actions/workflows/${workflow}/dispatches`, '-f', `ref=${RELEASE_BRANCH}`, ...fields, '-F', 'return_run_details=true']);
  let answered = null;
  try {
    answered = r.stdout.trim() ? JSON.parse(r.stdout) : null;
  } catch {
    answered = null;
  }
  if (answered && Number.isInteger(answered.workflow_run_id)) {
    return toRun(ghJson(gh, ['api', `${REPO}/actions/runs/${answered.workflow_run_id}`]));
  }
  const deadline = since + FIND_LIMIT_MS;
  for (;;) {
    const run = dispatchedRun(ghJson(gh, runsOf(workflow)), name, since);
    if (run) return run;
    if (now() >= deadline) throw new Refusal(`${workflow} was dispatched, but no run named "${name}" appeared within ${FIND_LIMIT_MS / 1000} s`);
    sleep(FIND_INTERVAL_MS);
  }
}

/**
 * Follows `run` until it completes. A success is exit 0; anything else is a refusal naming the jobs that did not pass.
 * @param {Io} io @param {Run} run @param {string} label
 */
function follow({ gh, sleep, now, out }, run, label) {
  const deadline = now() + WAIT_LIMIT_MS;
  let current = run;
  // One line per status the run passes through, so a background wait's output stays short.
  let reported = '';
  while (current.status !== 'completed') {
    if (now() >= deadline) throw new Refusal(`${current.url} did not complete within ${WAIT_LIMIT_MS / 60_000} minutes; follow it again with: pnpm release:owner watch <tag>`);
    if (current.status !== reported) out(`${label}: ${current.url} is ${current.status} (looked at every ${POLL_INTERVAL_MS / 1000} s)`);
    reported = current.status;
    sleep(POLL_INTERVAL_MS);
    current = toRun(ghJson(gh, ['api', `${REPO}/actions/runs/${current.id}`]));
  }
  if (current.conclusion === 'success') {
    out(`${label}: ${current.url} succeeded`);
    return;
  }
  const jobs = ghJson(gh, ['api', `${REPO}/actions/runs/${current.id}/jobs?per_page=100`])?.jobs;
  const failed = Array.isArray(jobs) ? jobs.filter((j) => j?.conclusion && !['success', 'skipped'].includes(j.conclusion)).map((j) => `${j.name} (${j.conclusion})`) : [];
  throw new Refusal(`${current.url} ended ${current.conclusion}${failed.length > 0 ? `; failed: ${failed.join(', ')}` : ''}`);
}

/**
 * Runs one command. `gh` and `sleep` are injected for the tests; `out`/`err` receive whole lines. Returns the exit code.
 * @param {string[]} argv
 * @param {{ gh?: Gh, sleep?: (ms: number) => void, now?: () => number, out?: (line: string) => void, err?: (line: string) => void }} [options]
 * @returns {0 | 1 | 2}
 */
export function runOwnerCommand(argv, options = {}) {
  /** @type {Io} */
  const io = { gh: options.gh ?? ghOnPath, sleep: options.sleep ?? sleepSync, now: options.now ?? Date.now, out: options.out ?? ((line) => process.stdout.write(`${line}\n`)) };
  const err = options.err ?? ((line) => process.stderr.write(`${line}\n`));
  const [command, tagArg, ...flags] = argv;
  /** @param {readonly string[]} allowed */
  const only = (allowed) => {
    if (flags.some((f) => !allowed.includes(f)) || new Set(flags).size !== flags.length) throw new Usage(USAGE);
  };
  try {
    if (tagArg === undefined) throw new Usage(USAGE);
    switch (command) {
      case 'cut':
        only(['--publish', '--wait']);
        cut(io, tagArg, flags.includes('--publish'), flags.includes('--wait'));
        return 0;
      case 'watch': {
        only([]);
        const tag = parseReleaseTag(tagArg).tag;
        const run = newestRun(ghJson(io.gh, runsOf(RELEASE_WORKFLOW)), releaseRunName(tag));
        if (!run) throw new Refusal(`no Release run for ${tag} on ${RELEASE_BRANCH}: start one with pnpm release:owner cut ${tag}`);
        follow(io, run, 'watch');
        return 0;
      }
      case 'publish': {
        only(['--wait']);
        const tag = parseReleaseTag(tagArg).tag;
        const run = dispatch(io, PUBLISH_WORKFLOW, { tag }, publishRunName(tag));
        io.out(`publish: dispatched ${run.url}`);
        if (flags.includes('--wait')) follow(io, run, 'publish');
        return 0;
      }
      case 'publish-draft':
        only([]);
        publishDraft(io.gh, tagArg, io.out);
        return 0;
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

/** @param {Io} io @param {string} tagArg @param {boolean} publish @param {boolean} wait */
function cut(io, tagArg, publish, wait) {
  const meta = releaseMetadata(tagArg);
  const problems = cutProblems(meta, {
    declared: jsonOnMain(io.gh, 'apps/desktop/package.json')?.version,
    keyRecord: jsonOnMain(io.gh, 'tools/release-pipeline/key-record.json'),
    refs: ghJson(io.gh, ['api', `${REPO}/git/matching-refs/tags/${meta.tag}`]),
  });
  if (problems.length > 0) throw new Refusal(problems.join('; '));
  const run = dispatch(io, RELEASE_WORKFLOW, { tag: meta.tag, publish: String(publish) }, releaseRunName(meta.tag));
  io.out(`cut: dispatched ${run.url} for ${meta.tag} on ${RELEASE_BRANCH}${publish ? ', publishing at the end' : ', ending at the draft'}`);
  if (wait) follow(io, run, 'cut');
  else io.out(`cut: follow it with: pnpm release:owner watch ${meta.tag}`);
}

/**
 * Whether a published release is to carry GitHub's prerelease flag (PD-STARTUP-015). A tag of the stable channel never
 * does. A tag of the prerelease channel does once a stable release is published, and until then is published unflagged
 * and marked latest — the owner's choice for every candidate since v0.1.0rc2 (R-103) — because the updater's feed and
 * the download link read `releases/latest`, which skips a flagged release, and a product with no stable release would
 * otherwise offer nothing.
 * @param {{ prerelease: boolean }} meta
 * @param {unknown} releases the body of `GET …/releases`
 * @returns {boolean}
 */
export function publishedFlag(meta, releases) {
  if (!meta.prerelease) return false;
  const rows = Array.isArray(releases) ? releases : [];
  return rows.some((r) => r?.draft === false && tryParseReleaseVersion(String(r?.tag_name ?? '').replace(/^v/, ''))?.channel === 'stable');
}

/**
 * The assets a draft of `version` carries that the release may not publish: every name but the artifacts of
 * `PUBLISHED_KINDS` (`expectedAssets`), the SBOMs, the manifest and its signature. Since PD-STARTUP-013 revision 2 an
 * AppImage is one of them: deferred on Ubuntu 24.04, it is published by no release, however old the draft. A list that
 * cannot be read is a problem, never a pass.
 * @param {string} version
 * @param {unknown} assets the `assets` field of `gh release view --json`
 * @returns {string[]}
 */
export function draftAssetProblems(version, assets) {
  if (!Array.isArray(assets)) return ['the draft\'s assets cannot be read, so it is not published'];
  const allowed = new Set([...expectedAssets(version).map((a) => a.name), ...expectedSboms(version).map((a) => a.name), CHECKSUM_MANIFEST_NAME, CHECKSUM_SIGNATURE_NAME]);
  return assets
    .map((a) => String(a?.name ?? ''))
    .filter((name) => !allowed.has(name))
    .map((name) => `the draft carries "${name}", which this release does not publish (PD-STARTUP-013 revision 2: linux-x86_64 publishes its Debian package alone, the AppImage deferred on Ubuntu 24.04), so it is not published`);
}

/** @param {Gh} gh @param {string} tag @param {(line: string) => void} out */
function publishDraft(gh, tag, out) {
  const meta = releaseMetadata(tag);
  const viewArgs = ['release', 'view', meta.tag, '--json', 'tagName,name,isDraft,isPrerelease,assets'];
  const before = /** @type {Record<string, unknown>} */ (ghJson(gh, viewArgs));
  const flagged = publishedFlag(meta, ghJson(gh, ['api', `${REPO}/releases?per_page=100`]));
  const published = { ...meta, prerelease: flagged };
  if (releaseStateProblems(published, before, 'published').length === 0) {
    out(`publish: "${meta.name}" is already published, prerelease=${flagged}`);
    return;
  }
  const asDraft = releaseStateProblems(meta, before, 'draft');
  if (asDraft.length > 0) throw new Refusal(`the draft is not what the pipeline made, so it is not published: ${asDraft.join('; ')}`);
  const foreign = draftAssetProblems(meta.version, before['assets']);
  if (foreign.length > 0) throw new Refusal(foreign.join('; '));
  // REQ-STARTUP-034: `--draft=false` alone has lost the flag once (v0.1.0rc1); the flag goes with the act, both ways.
  ghChecked(gh, ['release', 'edit', meta.tag, '--draft=false', `--prerelease=${flagged}`, ...(flagged ? [] : ['--latest'])]);
  const problems = releaseStateProblems(published, /** @type {Record<string, unknown>} */ (ghJson(gh, viewArgs)), 'published');
  if (problems.length > 0) throw new Refusal(problems.join('; '));
  out(`publish: "${meta.name}" is published, prerelease=${flagged}${flagged ? '' : ', marked latest'}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runOwnerCommand(process.argv.slice(2));
}
