#!/usr/bin/env node
// The orchestrated-build skill's tool: turns a plan into a runnable workflow script, recovers a stopped run from
// its journals, reports where every bundle stands, and dry-runs a script with stubbed agents before it spends any.
//
//   node orchestration.mjs render   --plan P.json --profile F.json --out run.js [--runs RUNS.txt] [--journal-root DIR] [--repo DIR]
//   node orchestration.mjs status   --runs RUNS.txt [--journal-root DIR]
//   node orchestration.mjs dry-run  run.js [--fail-review key=N ...] [--findings N] [--block key ...]
//   node orchestration.mjs self-test
//
// RUNS.txt lists the run ids of one orchestration in launch order, one per line ('#' starts a comment). `render`
// with --runs reads every journal named there and resumes each bundle where it stopped; without it, it renders a
// fresh run. Exit codes: 0 ok, 1 a check failed, 2 bad usage.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SKILL = path.dirname(HERE)
const TEMPLATE = path.join(HERE, 'workflow.template.js')
const ARGS_MARKER = '/*@@ARGS@@*/ null'
const KEY_RE = /^[a-z0-9][a-z0-9+-]*$/i
const REPAIR_KEY_RE = /^accept(\d+)-\d+$/
const PLAN_ID_RE = /^[a-z0-9]{1,8}$/
const DEFAULT_MAX_FIX_ROUNDS = 3
const BUDGETS_BEFORE_OWNER = 2

class UsageError extends Error {}

// ------------------------------------------------------------------------------------------------ journals
function defaultJournalRoot() { return path.join(os.homedir(), '.claude', 'projects') }
function safeList(dir) { try { return fs.readdirSync(dir) } catch { return [] } }

/** A run's journal lives at <root>/<project>/<session>/subagents/workflows/<runId>/journal.jsonl. */
export function findJournal(runId, root = defaultJournalRoot()) {
  const direct = path.join(root, runId, 'journal.jsonl')
  if (fs.existsSync(direct)) return direct
  for (const project of safeList(root)) {
    for (const session of safeList(path.join(root, project))) {
      const p = path.join(root, project, session, 'subagents', 'workflows', runId, 'journal.jsonl')
      if (fs.existsSync(p)) return p
    }
  }
  throw new Error('no journal found for run ' + runId + ' under ' + root)
}

/** The run ids of one orchestration. A runs file that is missing or names no run is an error, never a fresh start. */
export function readRuns(runsFile) {
  if (!fs.existsSync(runsFile)) throw new UsageError('runs file ' + runsFile + ' does not exist (omit --runs for a fresh render)')
  const ids = fs.readFileSync(runsFile, 'utf8').split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean)
  if (ids.length === 0) throw new UsageError('runs file ' + runsFile + ' names no run (omit --runs for a fresh render)')
  return ids
}

/** Every agent call of every run, in order: { run, stage, key, label, result|null }. */
export function readEvents(runIds, root) {
  const events = []
  for (const run of runIds) {
    const labels = {}, results = {}, order = []
    for (const line of fs.readFileSync(findJournal(run, root), 'utf8').split('\n')) {
      if (!line.trim()) continue
      const e = JSON.parse(line)
      if (e.type === 'started') { labels[e.key] = e.label; order.push(e.key) } else if (e.type === 'result') results[e.key] = e.result
    }
    for (const k of order) {
      const label = labels[k]
      const colon = label.indexOf(':')
      const stage = label.slice(0, colon)
      const key = label.slice(colon + 1).split('#')[0].replace(' (resumed)', '')
      events.push({ run, stage, key, label, result: results[k] ?? null })
    }
  }
  return events
}

// ------------------------------------------------------------------------------------------------ where each bundle stands
const MOVED_ON = (main) => 'If the base moved, rebase only this unpublished branch with `git fetch origin ' + main + ' && git rebase origin/' + main + '`, resolving conflicts as repository.md (Merge conflicts) says. Never rewrite a published branch. '
const INTERRUPTED = (who) => 'An earlier ' + who + ' of this bundle was stopped by a restart and may have committed part of its work or left an uncommitted edit. Read `git log` and `git status` first, decide what it already did and whether it is sound (keep an uncommitted edit only if it is right), then finish the rest. '
const REVIEWER_INTERRUPTED = 'An earlier reviewer was stopped by a restart, possibly while reverting a hunk, repairing or rebasing. Part C\'s step 0 comes first: check for an existing PR. Preserve unfinished work; abort only the interrupted agent\'s own operation (`git rebase --abort` or `git merge --abort`). Review any extra commits as repairs. Save the interrupted probe with `git diff --binary HEAD > <scratchpad>/interrupted-probe.diff`, preserve any untracked files separately, restore only confirmed probe paths to the committed state and report what you restored. Stop on uncertain ownership. Never publish or infer integration. '
const PUSH_FAILED = (problem) => 'A legacy push failed (' + (problem || 'no reason given') + '). Check for an existing integration first. Never retry a push; follow the local handoff rules. '
const STUBBORN = 'This bundle already spent a full repair budget and these findings survived it: find the ROOT cause of each (a finding that recurs in a new shape means an earlier repair treated a symptom), and prove each repair with a test that fails without it. '

/** A landing on main: a review (or, in journals before 2026-10-07, a merge agent) that pushed its bundle. */
const LANDED = (e) => (e.stage === 'review' || e.stage === 'merge') && e.result && !('verifiedHead' in e.result) && e.result.merged && e.result.pushed

/**
 * The pull request's checks on its head as `gh` rolls them up (`statusCheckRollup`): each of the profile's `prChecks`
 * completed green at least once, and nothing red, neutral or pending beside them; a skip passes (a package job on a pull
 * request, a dispatch's proofs job), a missing rollup does not. Since 2026-12-15 the suites a change owes run there, not
 * on the builder's host, so a merge without them confirms nothing.
 */
export function remoteCheckProblems(rollup, required) {
  if (!Array.isArray(rollup)) return ['no check rollup was read']
  const problems = []
  for (const name of required) if (!rollup.some((c) => c && c.name === name && c.status === 'COMPLETED' && c.conclusion === 'SUCCESS')) problems.push(name + ' never concluded green')
  for (const c of rollup) {
    if (!c) continue
    if (c.__typename === 'StatusContext' || (c.name === undefined && c.context !== undefined)) { if (c.state !== 'SUCCESS') problems.push('status ' + c.context + ' is ' + c.state); continue }
    if (c.status !== 'COMPLETED') problems.push(c.name + ' is ' + c.status)
    else if (!['SUCCESS', 'SKIPPED'].includes(c.conclusion)) problems.push(c.name + ' concluded ' + c.conclusion)
  }
  return problems
}

/**
 * The trees of `count` linear commits ending at `tip`, their base's first: each walked along the first parent must have
 * exactly one parent. Null when the walk meets a merge, a root or too few commits.
 */
function linearTrees(run, tip, count) {
  const lines = count === 0 ? [] : run('git', ['rev-list', '--first-parent', '--parents', '-n', String(count), tip]).split('\n').map((l) => l.trim().split(/\s+/)).filter((l) => l[0])
  if (lines.length !== count || lines.some((l) => l.length !== 2)) return null
  const commits = [count === 0 ? tip : lines[count - 1][1], ...lines.map((l) => l[0]).reverse()]
  return { base: commits[0], trees: commits.map((c) => run('git', ['rev-parse', c + '^{tree}'])) }
}

/**
 * The profile's `prEvidence` module (the repository's own reader of a pull request's GitHub evidence), loaded once a
 * receipt owes any proof: the id of the proof a manual dispatch carries, its step, and that dispatch's evidence at a head.
 */
export async function loadPrEvidence(file, run) {
  if (!fs.existsSync(file)) throw new UsageError('the profile\'s prEvidence module ' + file + ' is missing: the dispatch evidence cannot be read, so nothing that owes it is confirmed')
  const m = await import(pathToFileURL(file).href)
  const gh = (args) => { try { return { status: 0, stdout: run('gh', args), stderr: '' } } catch (e) { return { status: 1, stdout: '', stderr: String(e?.stderr || e?.message || e) } } }
  return {
    proof: m.DISPATCH_PROOF, step: m.ACCEPTANCE_STEP,
    evidence(at) {
      const repo = m.githubRepoOf(run('git', ['config', '--get', 'remote.origin.url']))
      if (!repo) return { problems: ['origin names no GitHub repository'], run: null }
      return m.dispatchEvidence(m.ghReader(gh), { repo, ...at })
    },
  }
}

/**
 * Only the renderer confirms integration, and only what the receipt and GitHub both show: a merged PR of this repository
 * at the verified head, its `prChecks` green; when the receipt owes the dispatched proof (the installed package's acceptance), a
 * green manual dispatch at that head, whose report stays the owner's to judge; and a linear rebase of the reviewed
 * commits on fetched main — GitHub's rebase rewrites their ids, so the sequence of trees (base included) is compared, which
 * no squash or merge commit of a multi-commit branch matches. A receipt without `owedProofs` confirms nothing.
 */
export async function confirmPRs(state, { repo, main, prChecks, prEvidence }, run = (file, args) => execFileSync(file, args, { cwd: repo, encoding: 'utf8', timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'] }).trim(), loadDispatch = () => loadPrEvidence(prEvidence, run)) {
  const pending = Object.values(state.seed).filter((s) => s.status === 'awaiting-pr')
  if (!pending.length) return
  run('git', ['fetch', 'origin', main])
  let dispatch = null
  for (const item of pending) {
    const { branch, verifiedHead, owedProofs } = item
    if (!Array.isArray(owedProofs) || owedProofs.some((id) => typeof id !== 'string' || !/^[a-z0-9-]+-proof$/.test(id))) {
      throw new UsageError(`${item.key}: the review receipt names no owed proofs (owedProofs), so what the PR owed cannot be checked; a fresh review of ${verifiedHead} records them — stop for reconciliation`)
    }
    const prs = JSON.parse(run('gh', ['pr', 'list', '--state', 'merged', '--base', main, '--head', branch, '--json', 'number,state,baseRefName,headRefName,headRefOid,isCrossRepository,mergeCommit,statusCheckRollup']))
    const pr = prs.find((p) => p.state === 'MERGED' && p.isCrossRepository === false && p.baseRefName === main && p.headRefName === branch && p.headRefOid === verifiedHead)
    const sha = pr?.mergeCommit?.oid
    if (!/^[a-f0-9]{40}$/.test(sha)) throw new UsageError(`${item.key}: awaiting a merged PR for ${branch} at ${verifiedHead}; do not rebuild or publish automatically`)
    const remote = remoteCheckProblems(pr.statusCheckRollup, prChecks)
    if (remote.length) throw new UsageError(`${item.key}: PR #${pr.number}'s remote checks on ${verifiedHead} are not all green (${remote.join('; ')}); stop for reconciliation`)
    if (owedProofs.length) dispatch ??= await loadDispatch()
    if (dispatch && owedProofs.includes(dispatch.proof)) {
      const got = dispatch.evidence({ branch, head: verifiedHead })
      if (got.problems.length || !got.run) throw new UsageError(`${item.key}: ${dispatch.proof} is owed and no green manual dispatch at ${verifiedHead} shows it (${got.problems.join('; ') || 'no run'}); a person dispatches it and judges its report — stop for reconciliation`)
      item.dispatch = { proof: dispatch.proof, step: dispatch.step, url: got.run.html_url }
    }
    run('git', ['merge-base', '--is-ancestor', sha, `origin/${main}`])
    const base = run('git', ['merge-base', verifiedHead, `origin/${main}`])
    const count = Number(run('git', ['rev-list', '--count', `${base}..${verifiedHead}`]))
    const reviewed = linearTrees(run, verifiedHead, count)
    const integrated = linearTrees(run, sha, count)
    if (!reviewed || !integrated || reviewed.base !== base || (count === 0 && sha !== verifiedHead) || reviewed.trees.join() !== integrated.trees.join()) {
      throw new UsageError(`${item.key}: PR #${pr.number} is not a linear integration of the ${count} reviewed commit(s) and their trees (a squash or a merge commit is not); stop for reconciliation`)
    }
    Object.assign(item, { status: 'merged', mainCommit: sha, pr: pr.number })
  }
}

/**
 * The blocking findings an agent's result hands a repairer, or null: a review that did not land (its unrepaired
 * findings, or a red gate on the rebased head), and in journals before 2026-10-07 a failed verification or a refused
 * merge. The template's `drive` hands a repairer the same.
 */
function findingsOf(e, mainBranch) {
  const r = e.result
  if (!r) return null
  const red = () => [{ title: 'The gate is red on the bundle rebased onto origin/' + mainBranch, detail: r.problem || r.checkOnMain }]
  if (e.stage === 'verify') return r.pass ? null : r
  if (e.stage === 'merge') return r.merged ? null : { pass: false, blocking: red(), optional: [] }
  if (e.stage === 'review') return r.merged && !('verifiedHead' in r) ? null : { ...r, pass: false, blocking: r.blocking && r.blocking.length ? r.blocking : red() }
  return null
}

/**
 * Where each bundle stands across all runs of one orchestration:
 * `seed` (settled: merged, blocked, or needs-owner), `resume` (the stage to pick up at, with what the agent needs),
 * and `cache` (finished acceptance agents still valid for replay). Journals written before 2026-10-07 by the old
 * verify and merge stages resume in the new ones: a passed verification or an interrupted merge at `review`, a failed
 * verification or a refused merge at `fix`.
 */
export function deriveState(events, { mainBranch = 'main', maxFixRounds = DEFAULT_MAX_FIX_ROUNDS, reopen = {}, freshAcceptance = false } = {}) {
  const byKey = {}
  const cache = {}
  events.forEach((e, i) => {
    if (e.stage === 'accept') {
      // A finished acceptance agent is replayed only while nothing but repair bundles merged after it.
      const planMergeAfter = events.slice(i + 1).some((x) => LANDED(x) && !REPAIR_KEY_RE.test(x.key))
      if (e.result && !freshAcceptance && !planMergeAfter) cache[e.label] = e.result
      return
    }
    ;(byKey[e.key] ??= []).push(e)
  })
  const seed = {}, resume = {}
  for (const [key, evs] of Object.entries(byKey)) {
    const done = evs.filter((e) => e.result)
    const landing = done.filter(LANDED).pop()
    const report = done.filter((e) => e.stage === 'implement' || e.stage === 'fix').pop()?.result
    // Every repair a reviewer made in place, across runs, for the completion result.
    const repaired = done.filter((e) => e.stage === 'review').flatMap((e) => e.result.repaired || [])
    if (landing) {
      // A review that landed while still listing blocking findings: on main, flagged, its findings kept (SKILL.md §4).
      const left = (landing.stage === 'review' && landing.result.blocking) || []
      seed[key] = { key, status: 'merged', mainCommit: landing.result.mainCommit, notesMoved: report?.notesMoved, notesRecorded: report?.notesRecorded, questionsRaised: report?.questionsRaised, repaired, ...(left.length ? { landedWithBlocking: true, lastBlocking: left } : {}) }
      continue
    }
    const last = evs[evs.length - 1]
    if (last.stage === 'review' && last.result?.pass && last.result.blocking?.length === 0 &&
        /^[a-f0-9]{40}$/.test(last.result.verifiedHead) && report?.branch) {
      seed[key] = { key, status: 'awaiting-pr', branch: report.branch, verifiedHead: last.result.verifiedHead,
        evidence: last.result.checkOnMain, owedProofs: last.result.owedProofs, manualItems: last.result.manualItems, notesMoved: report.notesMoved, notesRecorded: report.notesRecorded, questionsRaised: report.questionsRaised, repaired }
      continue
    }
    const failedAt = done.filter((e) => findingsOf(e, mainBranch)).pop()
    const failedVerdict = failedAt ? findingsOf(failedAt, mainBranch) : undefined
    const fixes = done.filter((e) => e.stage === 'fix').length
    if (last.result && last.result.blocked) {
      if (reopen[key]) resume[key] = { stage: 'review', impl: last.result, roundBase: fixes, note: 'This bundle stopped as blocked. The orchestrator reopens it with this scope: ' + reopen[key] }
      else seed[key] = { key, status: 'blocked', blockedReason: last.result.blockedReason }
      continue
    }
    const stubborn = fixes >= maxFixRounds
    const handedBack = findingsOf(last, mainBranch)
    let r
    if (last.stage === 'implement' && !last.result) {
      r = { stage: 'implement', existing: INTERRUPTED('builder') + MOVED_ON(mainBranch) }
    } else if (last.stage === 'fix' && !last.result) {
      r = { stage: 'fix', impl: report, verdict: failedVerdict, roundBase: fixes, note: INTERRUPTED('repairer') + (stubborn ? STUBBORN : '') + MOVED_ON(mainBranch) }
    } else if (!last.result) {
      // An interrupted reviewer (or an old verifier or merge agent): a review runs again, its landing's step 0 first.
      const lastFix = done.filter((e) => e.stage === 'fix').pop()
      const answered = failedAt && lastFix && evs.indexOf(failedAt) < evs.indexOf(lastFix)
      r = { stage: 'review', impl: report, roundBase: fixes, previous: answered ? failedVerdict : undefined, note: REVIEWER_INTERRUPTED }
    } else if (handedBack) {
      if (fixes >= maxFixRounds * BUDGETS_BEFORE_OWNER) { seed[key] = { key, status: 'needs-owner', lastBlocking: handedBack.blocking, reason: BUDGETS_BEFORE_OWNER + ' repair budgets spent; the owner decides' }; continue }
      r = { stage: 'fix', impl: report, verdict: handedBack, roundBase: fixes, note: (stubborn ? STUBBORN : '') + MOVED_ON(mainBranch) }
    } else if (last.stage === 'implement' || last.stage === 'fix') {
      // A builder's or repairer's report with no review after it.
      r = { stage: 'review', impl: report, roundBase: fixes, previous: last.stage === 'fix' ? failedVerdict : undefined }
    } else {
      // An old passed verification, or a review or merge whose push failed: a review lands it.
      r = { stage: 'review', impl: report, roundBase: fixes, note: last.result.merged ? PUSH_FAILED(last.result.problem) : undefined }
    }
    if (stubborn && r.stage === 'fix') r.efforts = { fix: 'max' }
    if (r.stage !== 'implement' && !r.impl) throw new Error('bundle ' + key + ' has no report to resume from')
    if (r.stage === 'fix' && !r.verdict) throw new Error('bundle ' + key + ' has no verdict to repair')
    if (repaired.length && r.stage !== 'implement') r.repaired = repaired
    resume[key] = r
  }
  return { seed, resume, cache }
}

// ------------------------------------------------------------------------------------------------ lanes
/**
 * Lane order: each lane sorted by its own dependencies (stable in plan order); resumed bundles first; a bundle that
 * waits on an unsettled bundle of another lane, and every bundle of its lane that depends on it, last (so the lane
 * keeps working meanwhile). Then lanes are balanced by moving a bundle nothing waits on and that waits on nothing,
 * never a pinned one. A pinned set must already sit in one lane: it runs one bundle after another there.
 */
export function orderLanes(lanes, bundles, { seed = {}, resume = {}, pins = [] } = {}) {
  const laneOf = {}
  lanes.forEach((keys, i) => keys.forEach((k) => { laneOf[k] = i }))
  for (const set of pins) {
    if (set.some((k) => laneOf[k] === undefined)) throw new UsageError('pinned set names an unknown bundle: ' + set.join(', '))
    if (new Set(set.map((k) => laneOf[k])).size > 1) throw new UsageError('pinned set spans lanes (put its bundles in one lane): ' + set.join(', '))
  }
  const pinned = new Set(pins.flat())
  const dependents = {}
  for (const [k, b] of Object.entries(bundles)) for (const d of b.after || []) (dependents[d] ??= []).push(k)
  const out = lanes.map((keys, i) => {
    const live = keys.filter((k) => !seed[k])
    const inLane = new Set(live)
    const sorted = []
    const placed = new Set()
    const place = (k, trail) => {
      if (placed.has(k)) return
      if (trail.includes(k)) throw new UsageError('bundles wait on each other in a cycle: ' + [...trail, k].join(' -> '))
      for (const d of bundles[k].after || []) if (inLane.has(d)) place(d, [...trail, k])
      placed.add(k); sorted.push(k)
    }
    for (const k of live) place(k, [])
    const waiter = new Set()
    for (const k of sorted) if ((bundles[k].after || []).some((d) => (laneOf[d] !== i && !seed[d]) || waiter.has(d))) waiter.add(k)
    const first = sorted.filter((k) => resume[k])
    const rest = sorted.filter((k) => !resume[k])
    return [...first, ...rest.filter((k) => !waiter.has(k)), ...rest.filter((k) => waiter.has(k))]
  })
  const movable = (k) => (bundles[k].after || []).length === 0 && !(dependents[k] || []).length && !resume[k] && !pinned.has(k)
  while (out.length >= 2) {
    const sizes = out.map((l) => l.length)
    const long = sizes.indexOf(Math.max(...sizes)), short = sizes.indexOf(Math.min(...sizes))
    if (sizes[long] - sizes[short] <= 1) break
    const i = out[long].map(movable).lastIndexOf(true)
    if (i < 0) break
    const [k] = out[long].splice(i, 1)
    const firstWaiter = out[short].findIndex((x) => (bundles[x].after || []).some((d) => !seed[d] && !out[short].includes(d)))
    out[short].splice(firstWaiter < 0 ? out[short].length : firstWaiter, 0, k)
  }
  return out.filter((l) => l.length > 0)
}

// ------------------------------------------------------------------------------------------------ plan → arguments
function slug(key) { return key.replace(/[^a-z0-9]/gi, '').slice(0, 12).toLowerCase() }

/**
 * A plan's per-stage efforts. Plans written before 2026-10-07 may name the old `verify` stage: it is read as `review`,
 * which took over its checklist. `merge` never set the old merge stage's effort (always `high`) and is dropped.
 */
export function stageEfforts(efforts) {
  if (!efforts || (efforts.verify === undefined && efforts.merge === undefined)) return efforts
  const { verify, merge: _merge, ...rest } = efforts
  return verify !== undefined && rest.review === undefined ? { ...rest, review: verify } : rest
}
/** The bundles whose plan entry names an old stage's effort, for render to say how it read them. */
export function oldEfforts(plan) {
  return (plan.bundles || []).filter((b) => b.efforts && (b.efforts.verify !== undefined || b.efforts.merge !== undefined)).map((b) => b.key)
}

/** The PATH export a shell needs for Node >= 24, or the no-op ':' when the default node already is. */
export function node24Prefix() {
  const major = Number(process.versions.node.split('.')[0])
  if (major >= 24 && !process.execPath.startsWith('/opt/node24/')) return ':'
  return fs.existsSync('/opt/node24/bin/node') ? 'export PATH=/opt/node24/bin:$PATH' : ':'
}

/** The Node >= 24 binary for a command that names its own (a live-run launch, which takes no shell prefix). */
export function node24Bin() { return node24Prefix() === ':' ? 'node' : '/opt/node24/bin/node' }

/** Resolves the profile's tokens ({repo}, {id}, {node24}, {node}), nested values included, and lays the plan's session values over it. */
export function resolveProfile(profile, plan, repo) {
  const sub = (v) => (typeof v === 'string' ? v.replaceAll('{repo}', repo).replaceAll('{id}', plan.id || 'noid').replaceAll('{node24}', node24Prefix()).replaceAll('{node}', node24Bin())
    : Array.isArray(v) ? v.map(sub) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sub(x)])) : v)
  const run = Object.fromEntries(Object.entries(profile.run).map(([k, v]) => [k, sub(v)]))
  // The builder runs `quickGate` and `tests`; the reviewer runs `gate` on the head it lands and `plan` for the suites
  // the pull request's checks (`prChecks`, which render --runs requires green) owe.
  for (const k of ['gate', 'quickGate', 'tests', 'plan']) if (!run[k]) throw new UsageError('the profile names no `' + k + '` command (profiles/<repo>.json, run.' + k + ')')
  if (!Array.isArray(run.prChecks) || run.prChecks.length === 0 || run.prChecks.some((x) => typeof x !== 'string' || !x)) throw new UsageError('the profile names no `prChecks`, the pull request\'s required checks (profiles/<repo>.json, run.prChecks)')
  if (typeof run.prEvidence !== 'string' || !run.prEvidence) throw new UsageError('the profile names no `prEvidence`, the module that reads a dispatch\'s evidence (profiles/<repo>.json, run.prEvidence)')
  if (!plan.trailers) throw new UsageError('the plan names no commit trailers (copy them from this session\'s attribution instructions)')
  run.trailers = plan.trailers
  if (plan.extraPushTargets?.length) throw new UsageError('remove extraPushTargets: workflows stop at local PR review')
  if (plan.model) run.model = plan.model
  // A live run renders only with the owner's authorization, quoted, in the plan.
  const live = plan.live
  const words = live && typeof live.ownerWords === 'string' ? live.ownerWords.trim() : ''
  if (live && live.authorized === true && /^<[^>]*>$/.test(words)) throw new UsageError('plan.live.ownerWords is still the placeholder: quote the owner\'s words, or drop `live`')
  if (live && live.authorized === true && words && run.live) run.live = { ...run.live, ownerWords: words }
  else delete run.live
  return { ...profile, run }
}

// `<repo>-wt-skillref-<id>` and `<repo>-wt-integ-<id>` would read as bundle worktrees of a plan with these ids.
const RESERVED_IDS = ['skillref', 'integ']

export function buildArgs(plan, profile, state = { seed: {}, resume: {}, cache: {} }) {
  if (!PLAN_ID_RE.test(plan.id || '')) throw new UsageError('the plan needs an `id` of 1-8 lower-case letters or digits; it prefixes every branch and worktree, so pick one no earlier orchestration used')
  if (RESERVED_IDS.includes(plan.id)) throw new UsageError('plan id ' + plan.id + ' is reserved: it names the reference and integration worktrees')
  const bundles = {}
  const laneKeys = {}
  const branches = new Set()
  const bases = {}
  for (const b of plan.bundles || []) if (b.key && !b.short) (bases[plan.id + '-' + slug(b.key)] ??= []).push(b.key)
  for (const b of plan.bundles || []) {
    if (!KEY_RE.test(b.key || '')) throw new UsageError('bundle key ' + JSON.stringify(b.key) + ' must match ' + KEY_RE)
    if (REPAIR_KEY_RE.test(b.key)) throw new UsageError('bundle key ' + b.key + ' is reserved for acceptance repairs')
    if (bundles[b.key]) throw new UsageError('duplicate bundle key ' + b.key)
    if (!Array.isArray(b.tasks) || b.tasks.length === 0) throw new UsageError('bundle ' + b.key + ' has no tasks')
    // A worktree name depends on the key alone, so a later render that adds a bundle never renames a resumed one.
    const base = plan.id + '-' + slug(b.key)
    const short = b.short || (bases[base].length > 1 ? base + '-' + createHash('sha1').update(b.key).digest('hex').slice(0, 4) : base)
    const branch = b.branch || plan.id + '-' + b.key
    if (branches.has(branch)) throw new UsageError('two bundles share branch ' + branch)
    branches.add(branch)
    // A reopened bundle's scope travels in its notes, so every repairer and reviewer of it sees it.
    const notes = [b.notes, b.reopen ? 'Reopened by the orchestrator with this scope (it binds every stage): ' + b.reopen : ''].filter(Boolean).join('\n')
    bundles[b.key] = { title: b.title || b.tasks.map((t) => t.title).join('; and '), branch, short, tasks: b.tasks, after: b.after || [], notes, effort: b.effort || 'high', efforts: stageEfforts(b.efforts) }
    ;(laneKeys[b.lane || 'A'] ??= []).push(b.key)
  }
  for (const [k, b] of Object.entries(bundles)) for (const d of b.after) if (!bundles[d]) throw new UsageError('bundle ' + k + ' waits on unknown bundle ' + d)
  const seen = new Set(), stack = new Set()
  const visit = (k, trail) => {
    if (seen.has(k)) return
    if (stack.has(k)) throw new UsageError('bundles wait on each other in a cycle: ' + [...trail, k].join(' -> '))
    stack.add(k); for (const d of bundles[k].after) visit(d, [...trail, k]); stack.delete(k); seen.add(k)
  }
  for (const k of Object.keys(bundles)) visit(k, [])
  const shortsSeen = new Set()
  for (const b of Object.values(bundles)) { if (shortsSeen.has(b.short)) throw new UsageError('two bundles share worktree name ' + b.short); shortsSeen.add(b.short) }
  // Acceptance judged a main that a plan bundle still to land will change: none of its results may be replayed.
  const pending = Object.keys(bundles).filter((k) => !state.seed[k])
  const cache = pending.length ? {} : state.cache
  const rounds = plan.acceptance?.rounds ?? 2
  for (const k of Object.keys(state.resume)) {
    if (bundles[k]) continue
    const m = REPAIR_KEY_RE.exec(k)
    if (!m) throw new UsageError('the journals resume bundle ' + k + ', which the plan no longer has; restore it to the plan or start a new orchestration')
    if (!cache['accept:autopsy#' + m[1]]) throw new UsageError('the journals resume repair bundle ' + k + ' but acceptance round ' + m[1] + ' is no longer replayable (' + (pending.length ? 'plan bundles still have to land: ' + pending.join(', ') : 'something merged after it') + '); start a new RUNS.txt to re-accept')
    if (Number(m[1]) >= rounds) throw new UsageError('the journals resume repair bundle ' + k + ' of round ' + m[1] + ', but acceptance.rounds (' + rounds + ') no longer repairs that round')
  }
  const lanes = orderLanes(Object.keys(laneKeys).sort().map((l) => laneKeys[l]), bundles, { seed: state.seed, resume: state.resume, pins: plan.pins || [] })
  return {
    run: { ...profile.run, planId: plan.id, brief: plan.brief || '' },
    bundles, lanes, pins: plan.pins || [], seed: state.seed, resume: state.resume,
    acceptance: { rounds, cache },
  }
}

/** Agents read the skill's references from `skillDir`: they must exist there and match the copy that renders. */
export function checkSkillDir(skillDir, own = SKILL) {
  if (path.resolve(skillDir) === path.resolve(own)) return
  const stale = []
  for (const f of ['SKILL.md', ...safeList(path.join(own, 'references')).map((x) => path.join('references', x))]) {
    const theirs = path.join(skillDir, f)
    if (!fs.existsSync(theirs) || fs.readFileSync(theirs, 'utf8') !== fs.readFileSync(path.join(own, f), 'utf8')) stale.push(f)
  }
  if (stale.length) throw new UsageError('agents would read a missing or stale skill at ' + skillDir + ' (' + stale.join(', ') + '): refresh the reference worktree to origin/main (SKILL.md §3) and render with its copy of this tool')
}

/** A fresh orchestration's id must be new: an old one's unmerged branches and worktrees would be picked up. */
export function checkPlanIdFresh(repo, id) {
  const branches = execFileSync('git', ['-C', repo, 'branch', '--list', id + '-*'], { encoding: 'utf8' }).trim()
  const worktrees = safeList(path.dirname(repo)).filter((d) => d.startsWith(path.basename(repo) + '-wt-' + id + '-'))
  if (branches || worktrees.length) throw new UsageError('plan id ' + id + ' was used before (' + [...branches.split('\n').map((x) => x.trim()).filter(Boolean), ...worktrees].slice(0, 5).join(', ') + '): pick another id for a fresh orchestration')
}

export function render(args) {
  const template = fs.readFileSync(TEMPLATE, 'utf8')
  if (!template.includes(ARGS_MARKER)) throw new Error('template lost its args marker')
  // A function replacement: a plan's text may hold `$&`, `$$` or `$'`, which a string replacement would rewrite.
  return template.replace(ARGS_MARKER, () => JSON.stringify(args))
}

function compile(script) {
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
  return new AsyncFunction('agent', 'parallel', 'log', 'phase', 'args', script.replace('export const meta', 'const meta'))
}

// ------------------------------------------------------------------------------------------------ dry run
/**
 * Runs a rendered script against stub agents. A bundle's first `failReview[key]` reviews hand back a blocking finding
 * they did not repair (beside one they did); its next `landRefuse[key]` find the gate red on the rebased head;
 * `pendingPR` keys wait at handoff; the other successful PRs are simulated for planning. `block` keys report blocked; `lose` labels (or every label, with `loseAll`) come
 * back empty; `liveRefused` has the permission system refuse the live-runner's first launch (`'second'`: its second,
 * the first judged). Each agent's schema is kept beside its prompt.
 */
export async function dryRun(script, { failReview = {}, landRefuse = {}, pendingPR = [], firstReview = {}, findings = [], block = [], lose = [], loseAll = false, liveRefused = false, quiet = true } = {}) {
  const calls = [], prompts = {}, schemas = {}, logs = []
  let active = 0, peak = 0, activeLandings = 0, peakLandings = 0
  const counts = {}
  const agent = async (prompt, o) => {
    active++; peak = Math.max(peak, active)
    const [stage, rest] = [o.label.slice(0, o.label.indexOf(':')), o.label.slice(o.label.indexOf(':') + 1)]
    if (stage === 'review') { activeLandings++; peakLandings = Math.max(peakLandings, activeLandings) }
    calls.push(o.label + ' [' + o.effort + ']'); prompts[o.label] = prompt; schemas[o.label] = o.schema
    await new Promise((r) => setTimeout(r, 2))
    active--; if (stage === 'review') activeLandings--
    if (loseAll || lose.includes(o.label)) return null
    const key = rest.split('#')[0].replace(' (resumed)', '')
    const n = (counts[stage + key] = (counts[stage + key] || 0) + 1)
    if (stage === 'implement' || stage === 'fix') return { worktree: '/wt/' + key, branch: key, commits: ['c'], summary: 's', verified: 'v', notVerified: '', blocked: block.includes(key), blockedReason: block.includes(key) ? 'stub' : undefined }
    if (stage === 'review') {
      const reviewed = { blocking: [], repaired: [], evidence: 'e', optional: ['opt'], verifiedHead: '' }
      if (n <= (failReview[key] || 0)) return { ...reviewed, pass: false, blocking: [{ title: 'stub finding ' + n, detail: 'd' }], repaired: [{ finding: 'stub repair ' + n, commit: 'r' + n }], checkOnMain: 'not run: a blocking finding remains' }
      if (n <= (failReview[key] || 0) + (landRefuse[key] || 0)) return { ...reviewed, pass: false, checkOnMain: 'red', problem: 'rebased gate red' }
      return { ...reviewed, pass: true, verifiedHead: 'a'.repeat(40), checkOnMain: 'green', owedProofs: ['git-proof'], manualItems: [], ...(n === 1 ? firstReview[key] : {}) }
    }
    if (rest.startsWith('sweep')) return { head: 'h', gate: 'green', results: [{ proof: 'p', status: 'pass', summary: '', evidence: '' }] }
    if (rest.startsWith('live')) {
      if (!liveRefused) return { head: 'h', runs: [] }
      const sent = [...prompt.matchAll(/^\d+\. [^:\n]*: `(.*)`$/gm)].map((m) => m[1])
      return { head: 'h', runs: sent.map((command, i) => {
        const judged = liveRefused === 'second' && i === 0
        return { what: 'run ' + (i + 1), command, passed: judged, refused: !judged, pack: judged ? '/pack' : '', checks: judged ? 'PASS' : 'none', fails: judged ? [] : ['Permission for this action was denied'] }
      }) }
    }
    if (rest.startsWith('autopsy')) return { report: 'r', findings: findings.map((f, i) => ({ id: 'F' + i, kind: 'product-defect', severity: 'degrades', title: 't' + i, detail: 'd', evidence: 'e', files: 'f', ...f })) }
    throw new Error('unexpected agent label ' + o.label)
  }
  const parallel = async (fns) => Promise.all(fns.map((f) => f()))
  const log = (m) => { logs.push(m); if (!quiet) console.log('LOG', m) }
  let timer
  const stalled = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('the dry run never finished: a bundle waits on one that never settles (last calls: ' + calls.slice(-3).join(', ') + ')')), 15000) })
  // The dry run alone simulates the external PR boundary. No stub or switch is written to the rendered workflow.
  const simulate = (handoff) => pendingPR.includes(handoff.key) ? handoff : { ...handoff, status: 'merged', mainCommit: 'm-' + handoff.key }
  const stub = script.replace('const handBack = /*@@PR_HANDOFF@@*/ (result) => result', 'const handBack = args')
  try { return { result: await Promise.race([compile(stub)(agent, parallel, log, () => {}, simulate), stalled]), calls, prompts, schemas, logs, peak, peakLandings } } finally { clearTimeout(timer) }
}

// ------------------------------------------------------------------------------------------------ status
export function status(runIds, root) {
  const events = readEvents(runIds, root)
  const { seed, resume, cache } = deriveState(events)
  const rows = []
  for (const [k, s] of Object.entries(seed)) rows.push([k, s.status, (s.verifiedHead ? `${s.branch} ${s.verifiedHead}` : s.mainCommit || s.blockedReason || s.reason || '') + (s.landedWithBlocking ? ' LANDED WITH ' + s.lastBlocking.length + ' BLOCKING FINDING(S): record each one' : '')])
  for (const [k, r] of Object.entries(resume)) rows.push([k, 'next: ' + r.stage, r.verdict && !r.verdict.pass ? r.verdict.blocking.length + ' blocking' : ''])
  // A live launch the permission system refused is the orchestrator's to run (SKILL.md §5): a check-in sees it here.
  const handoff = events.filter((e) => e.label.startsWith('accept:live#') && e.result).flatMap((e) => (e.result.runs || []).filter((x) => x.refused).map((x) => e.label + ' (head ' + e.result.head + '): ' + (x.command || x.what)))
  return { rows: rows.sort((a, b) => a[0].localeCompare(b[0])), acceptance: Object.keys(cache), handoff }
}

// ------------------------------------------------------------------------------------------------ self-test
const settledStatus = (run, key) => run.result.bundles.find((b) => b.key === key)?.status

/** Every behaviour the skill relies on, each pinned by an assertion that fails when the behaviour breaks. */
export async function selfTest({ quiet = false } = {}) {
  // Inherited from a hook or `git rebase --exec`, these make the scratch repository below the caller's own, pushes included.
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_COMMON_DIR', 'GIT_NAMESPACE', 'GIT_PREFIX']) delete process.env[name]
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orch-'))
  try {
    const rawProfile = JSON.parse(fs.readFileSync(path.join(SKILL, 'profiles', 'rotaris-crw.json'), 'utf8'))
    const session = { id: 'st', trailers: 'Co-Authored-By: A <a@example.com>\nSession: S' }
    const profile = resolveProfile(rawProfile, session, '/srv/repo')
    const liveProfile = resolveProfile(rawProfile, { ...session, live: { authorized: true, ownerWords: 'run it as much as you want' } }, '/srv/repo')
    assert.equal(profile.run.integ, '/srv/repo-wt-integ-st', 'the {repo} and {id} tokens resolve')
    assert.notEqual(resolveProfile(rawProfile, { ...session, id: 'st2' }, '/srv/repo').run.integ, profile.run.integ, 'two plans merge in two integration worktrees, so they can run at once')
    assert.equal(profile.run.skillDir, '/srv/repo-wt-skillref-st/.agents/skills/orchestrated-build', 'agents read this orchestration\'s own reference worktree, never the owner\'s checkout')
    assert.throws(() => resolveProfile(rawProfile, { ...session, extraPushTargets: ['session-branch'] }, '/srv/repo'), /remove extraPushTargets/)
    assert.equal(profile.run.live, undefined, 'no live run renders without the owner\'s quoted authorization')
    assert.equal(liveProfile.run.live.ownerWords, 'run it as much as you want')
    assert.throws(() => resolveProfile(rawProfile, {}, '/srv/repo'), /trailers/, 'a plan without trailers is refused')
    for (const k of ['quickGate', 'tests', 'plan']) assert.throws(() => resolveProfile({ ...rawProfile, run: { ...rawProfile.run, [k]: undefined } }, session, '/srv/repo'), new RegExp('no `' + k + '`'), 'a profile without `' + k + '` is refused: the builder and the reviewer run it')
    for (const bad of [undefined, [], [''], 'gate']) assert.throws(() => resolveProfile({ ...rawProfile, run: { ...rawProfile.run, prChecks: bad } }, session, '/srv/repo'), /no `prChecks`/, 'a profile without the pull request\'s required checks is refused: render --runs requires them green')
    assert.match(profile.run.plan, /verify:plan --strict --base=origin\/main/, 'the reviewer\'s plan is strict against origin/main, as the pull request\'s proofs job reads it')
    assert.deepEqual(profile.run.prChecks, ['gate (pnpm check)', 'proofs (affected suites, linux-x86_64)'], 'the remote checks are the CI gate and the affected proof suites, by their exact job names')
    assert.throws(() => resolveProfile({ ...rawProfile, run: { ...rawProfile.run, prEvidence: undefined } }, session, '/srv/repo'), /no `prEvidence`/, 'a profile that cannot read a dispatch\'s evidence is refused')
    // The acceptance sweep lists the proof registry's entries a runner may start, never a glob: `slice-proof` and
    // `live-run` (the registry's `manual` entries) are never swept on either host.
    const checkout = path.resolve(SKILL, '..', '..', '..')
    const registry = await import(pathToFileURL(path.join(checkout, 'tools', 'proof-registry', 'registry.mjs')).href)
    const listCode = /^node -e "([^"]+)"$/.exec(rawProfile.run.proofs.list)
    assert.ok(listCode && !rawProfile.run.proofs.list.includes('*'), 'the sweep list is one node command reading the registry, no glob')
    const swept = execFileSync(process.execPath, ['-e', listCode[1]], { cwd: checkout, encoding: 'utf8' }).trim().split('\n')
    assert.deepEqual(swept, registry.PROOFS.filter((p) => p.id.endsWith('-proof') && !registry.MANUAL_ONLY.includes(p.id)).map((p) => p.id), 'the sweep lists every non-manual proof of the registry')
    assert.ok(registry.MANUAL_ONLY.includes('slice-proof') && registry.MANUAL_ONLY.includes('live-run') && !swept.includes('slice-proof') && !swept.includes('live-run') && swept.includes('git-proof'), 'slice-proof and live-run are never swept')
    assert.throws(() => resolveProfile(rawProfile, { ...session, live: { authorized: true, ownerWords: '<the owner\'s authorization, quoted>' } }, '/srv/repo'), /placeholder/, 'a placeholder never authorizes a live run')
    // A host profile (profiles/<repo>-<host>.json) differs from its repository's base (profiles/<repo>.json) by host
    // facts alone: it never narrows the gate, lowers the repair budget or changes the review's model, and runs no less
    // acceptance than the base: the same proofs, autopsy and live runs, each run with the base's bound and windows.
    const BASE_PROFILE = 'rotaris-crw.json'
    const hostPrefix = BASE_PROFILE.replace(/\.json$/, '-')
    for (const f of safeList(path.join(SKILL, 'profiles')).filter((x) => x.startsWith(hostPrefix) && x.endsWith('.json'))) {
      const host = JSON.parse(fs.readFileSync(path.join(SKILL, 'profiles', f), 'utf8')).run
      const base = rawProfile.run
      assert.deepEqual(Object.keys(host).sort(), Object.keys(base).sort(), f + ' names the base profile\'s keys')
      for (const k of ['gate', 'quickGate', 'tests', 'plan', 'prEvidence', 'model', 'mainBranch', 'defectsDir', 'repairedDefectsDir']) assert.equal(host[k], base[k], f + ' keeps the base profile\'s `' + k + '`')
      assert.deepEqual(host.prChecks, base.prChecks, f + ' requires the base profile\'s remote checks')
      assert.ok(host.maxFixRounds >= base.maxFixRounds, f + ' never lowers the repair budget')
      assert.equal(host.proofs.list, base.proofs.list, f + ' sweeps every proof the base sweeps')
      assert.equal(host.autopsy.method, base.autopsy.method, f + ' autopsies as the base does')
      // Each live run by its scenario set, with the figures that bound it: every `timeout N` and `LIVE_RUN_*=` assignment.
      const runsOf = (runs) => runs.map((r) => [(/--only=([^\s'"]+)/.exec(r.command) || [null, 'default'])[1], [...r.command.matchAll(/\btimeout \d+|\bLIVE_RUN_\w+=\S+/g)].map((m) => m[0]).join(' ')].join(' | ')).sort()
      assert.deepEqual(runsOf(host.live.runs), runsOf(base.live.runs), f + ' runs the base profile\'s live runs, no fewer, each with the base\'s bound and windows')
    }
    const task = (t, body = 'do ' + t) => ({ title: t, body })
    const plan = {
      id: 'st', brief: 'b', pins: [['p1', 'p2']],
      bundles: [
        { key: 'a1', lane: 'A', tasks: [task('x'), task('y', 'keep $& and $$ and $\' verbatim')] },
        { key: 'a3', lane: 'A', after: ['b2'], tasks: [task('x')] },
        { key: 'a4', lane: 'A', after: ['a3'], tasks: [task('x')] },
        { key: 'a2', lane: 'A', after: ['a1'], tasks: [task('x')] },
        { key: 'b1', lane: 'B', tasks: [task('x')] },
        { key: 'b2', lane: 'B', after: ['b1'], tasks: [task('x')] },
        { key: 'b3', lane: 'B', tasks: [task('x')] },
        { key: 'b4', lane: 'B', tasks: [task('x')] },
        { key: 'p1', lane: 'B', tasks: [task('x')] },
        { key: 'p2', lane: 'B', tasks: [task('x')] },
      ],
      acceptance: { rounds: 2 },
    }

    // Plan validation and lane order.
    let args = buildArgs(plan, profile)
    assert.deepEqual(args.lanes[0].slice(-2), ['a3', 'a4'], 'a cross-lane waiter goes last with the bundles of its lane that wait on it')
    assert.ok(args.lanes.some((l) => l.includes('p1') && l.includes('p2')), 'a pinned set stays in one lane')
    assert.ok(Math.abs(args.lanes[0].length - args.lanes[1].length) <= 1, 'lanes are balanced')
    assert.deepEqual(buildArgs({ id: 'st', bundles: [{ key: 'd', after: ['k'], tasks: [task('x')] }, { key: 'k', tasks: [task('x')] }] }, profile).lanes, [['k', 'd']], 'a lane is sorted by its dependencies')
    assert.throws(() => buildArgs({ id: 'st', bundles: [{ key: 'x', after: ['y'], tasks: [task('t')] }, { key: 'y', after: ['x'], tasks: [task('t')] }] }, profile), /cycle/)
    assert.throws(() => buildArgs({ ...plan, pins: [['a1', 'b1']] }, profile), /spans lanes/)
    assert.throws(() => buildArgs({ id: 'st', bundles: [{ key: 'a#b', tasks: [task('t')] }] }, profile), /must match/)
    assert.throws(() => buildArgs({ id: 'st', bundles: [{ key: 'accept1-2', tasks: [task('t')] }] }, profile), /reserved/)
    assert.throws(() => buildArgs({ bundles: [] }, profile), /id/)
    assert.throws(() => buildArgs({ id: 'skillref', bundles: [] }, profile), /reserved/, 'the reference worktrees\' name is no plan id')
    assert.throws(() => buildArgs({ id: 'integ', bundles: [] }, profile), /reserved/, 'the integration worktrees\' name is no plan id')
    const twins = buildArgs({ id: 'st', bundles: [{ key: 'record-hygiene', tasks: [task('t')] }, { key: 'record-hygiene+configdir', tasks: [task('t')] }] }, profile)
    assert.notEqual(twins.bundles['record-hygiene'].short, twins.bundles['record-hygiene+configdir'].short, 'two keys never share a worktree')
    const reordered = buildArgs({ id: 'st', bundles: [{ key: 'record-hygiene+configdir', tasks: [task('t')] }, { key: 'record-hygiene', tasks: [task('t')] }] }, profile)
    assert.equal(reordered.bundles['record-hygiene'].short, twins.bundles['record-hygiene'].short, 'a worktree name depends on its key alone')
    assert.equal(twins.bundles['record-hygiene'].branch, 'st-record-hygiene', 'branches carry the plan id')
    assert.deepEqual(buildArgs({ id: 'st', bundles: [] }, profile).lanes, [], 'an acceptance-only plan renders')
    assert.throws(() => readRuns(path.join(tmp, 'missing.txt')), /does not exist/)
    fs.writeFileSync(path.join(tmp, 'empty.txt'), '# nothing\n')
    assert.throws(() => readRuns(path.join(tmp, 'empty.txt')), /names no run/)

    // A fresh run: dependencies, concurrent landings from their own trees, the review-and-repair loop, a red rebased head, acceptance and its repairs.
    const script = render(args)
    assert.ok(script.includes(JSON.stringify('keep $& and $$ and $\' verbatim').slice(1, -1)), 'plan text survives rendering verbatim')
    let run = await dryRun(script, { failReview: { a1: 2 }, landRefuse: { b3: 1 }, findings: [{ area: 'pkg/a/x.ts' }, { area: 'pkg/a/y.ts' }, { area: 'other/z.ts' }] })
    assert.equal(run.result.status, 'complete')
    for (const k of Object.keys(args.bundles)) assert.equal(settledStatus(run, k), 'merged', k + ' merges')
    assert.ok(!run.calls.some((c) => /^(verify|merge):/.test(c)), 'no verify or merge stage drives a bundle: its reviewer lands it')
    assert.ok(run.calls.indexOf('implement:b2 [high]') > run.calls.indexOf('review:b1#1 [high]'), 'a dependent starts only after its dependency merged')
    assert.ok(run.calls.indexOf('implement:a3 [high]') > run.calls.indexOf('review:b2#1 [high]'), 'a cross-lane dependent waits too')
    const landOf = (k) => profile.run.integ + '-' + args.bundles[k].short
    assert.ok(run.prompts['review:a1#1'].includes('own landing worktree `' + landOf('a1') + '`') && landOf('a1') !== profile.run.worktreePrefix + args.bundles.a1.short && !run.prompts['review:a1#1'].includes('own landing worktree `/wt/a1`'), 'each reviewer gates in its own landing tree, never the one the bundle was built in')
    assert.ok(run.prompts['review:b1#1'].includes('own landing worktree `' + landOf('b1') + '`') && landOf('a1') !== landOf('b1'), 'two bundles land from two trees')
    const twoLanes = await dryRun(render(buildArgs({ id: 'st', bundles: [{ key: 'l1', lane: 'A', tasks: [task('x')] }, { key: 'l2', lane: 'B', tasks: [task('x')] }], acceptance: { rounds: 0 } }, profile)), {})
    assert.equal(twoLanes.peakLandings, 2, 'two lanes can prepare independent PRs at once')
    assert.ok(run.calls.includes('fix:a1#2 [high]') && run.calls.includes('review:a1#3 [high]'), 'a bundle handed back is repaired and reviewed again')
    assert.match(run.prompts['review:a1#2'], /previous round's BLOCKING findings[\s\S]*stub finding 1/, 'a reviewer sees the findings the repair answered')
    for (const label of ['implement:a1', 'review:a1#1', 'fix:a1#1']) assert.match(run.prompts[label], /Co-Authored-By: A/, label + ' sees the trailers it writes and checks')
    assert.ok(run.calls.includes('fix:b3#1 [high]') && run.calls.includes('review:b3#2 [high]'), 'a red gate on the rebased head the reviewer could not repair goes back to repair')
    assert.match(run.prompts['fix:b3#1'], /The gate is red on the bundle rebased onto origin\/main[\s\S]*rebased gate red/, 'the repairer is told what was red on the rebased head')
    assert.match(run.prompts['review:b3#1'], /Red: do not push\. A red you can repair [^\n]*repeat this step; any other red: report it in `blocking` with `verifiedHead` empty/, 'a red cannot produce a receipt')
    const landing = run.prompts['review:a1#1']
    assert.match(landing, /2\. Gate the exact rebased head in this bundle's own landing worktree `\/srv\/repo-wt-integ-st-st-a1` \(detached HEAD; a tree other than the one the bundle was built in\)[^\n]*worktree add --detach \/srv\/repo-wt-integ-st-st-a1 a1[^\n]*`git status --short` clean\. `git merge-base --is-ancestor origin\/main HEAD` must succeed/, 'the gate runs on the exact rebased head in a clean, separate tree')
    assert.match(landing, /1\. [^\n]*in progress is aborted \(`git rebase --abort`, `git merge --abort`\)[^\n]*`git fetch origin main && git rebase origin\/main`: the branch's own merges/, 'the reviewer rebases the bundle onto origin/main')
    assert.doesNotMatch(landing, /git push|gh pr (create|merge)|git .*worktree remove/, 'no reviewer publication, merge or cleanup')
    assert.match(landing, /4\. Stop for local review\. Never push, open or merge a PR, or remove the branch or either tree/)
    assert.match(landing, /If origin\/main moved, repeat steps 1 and 2/, 'a moving base requires fresh rebase and verification')
    assert.ok(!/merge --no-ff|Merge branch '[^']*': </.test(landing), 'the reviewer makes no merge commit')
    assert.match(landing, /Never force or reset, and never rewrite a branch but this bundle's own, unlanded one, by its rebase onto origin\/main\./, 'the reviewer forces nothing, resets nothing, and rewrites only its own unlanded branch')
    assert.doesNotMatch(landing, /owned (?:published )?PR topic|explicit lease|--force-with-lease/, 'the reviewer prompt carries no owner publication or lease instruction')
    assert.match(landing, /0\. [^\n]*check for an existing PR for `a1`[^\n]*local branch exists, is unpublished and has no PR[^\n]*Never infer a merge from a missing branch or commit subject/)
    assert.match(landing, /First do Part C's step 0/, 'a reviewer looks for an earlier landing before anything else')
    assert.match(landing, /Confirm both trees are clean at the same full SHA/)
    assert.match(landing, /2\. [^\n]*a test that fails without the repair, listed in `repaired`/, 'a repair made on the rebased head is listed too')
    assert.match(run.schemas['review:a1#1'].properties.verifiedHead.description, /Full commit SHA verified locally/)
    // The owner, 2026-10-07: one reviewer per bundle, which did not build it, reviews it, repairs in place what it can,
    // and verifies it with the full gate on the exact head it hands back; the builder runs the quick checks.
    assert.match(landing, /You did not build it\. Try to FAIL it/, 'the reviewer never built what it reviews')
    for (const step of [/1\. [^\n]*the FULL `git diff origin\/main\.\.\.HEAD`/, /2\. Read the requirement, directive and note texts yourself and check every clause/, /3\. [^\n]*revert one hunk, watch the test fail, restore\. Missing or vacuous tests are BLOCKING/, /5\. Record obligations[^\n]*BLOCKING/, /6\. Boundaries[^\n]*BLOCKING/, /7\. Adversarially/, /`ownerBlocked` is judged on its raise and its record/, /Pass \(`pass: true`\) ONLY with zero blocking findings across all tasks/]) assert.match(landing, step, 'the reviewer keeps every step of the verifier\'s checklist: ' + step)
    assert.match(landing, /Part B — Repair in place\n[^\n]*repair at its ROOT[^\n]*in your own commits[^\n]*each with a test beside the unit that fails without the repair[^\n]*list it in `repaired`[\s\S]*you do NOT repair: report it in `blocking` and leave `verifiedHead` empty/, 'the reviewer repairs what it can and hands the rest back unverified')
    assert.match(landing, /Part C — Local PR handoff, only with zero blocking findings remaining\n/)
    // The owner, 2026-12-15 (relayed for David): remote proofs instead of routine local proof runs. The reviewer still runs
    // the full gate on the exact head; the strict plan's suites are recorded as owed by the pull request's checks.
    assert.ok(landing.includes('Run `' + profile.run.gate + '` there, then `' + profile.run.plan + '`: return every proof id it names in `owedProofs`, owed remotely by the pull request\'s checks (repository.md, The gate), and launch none of them; a review, an unmapped path, or a non-manual proof a task names that it does not name is a blocking finding.'), 'the reviewer runs the full gate on the exact head and records the strict plan\'s suites as owed remotely')
    // CI runs only what the strict plan names: a task's extra proof is mapped into the plan, never promised remotely; a manual one stays explicit.
    assert.match(landing, /4\. [^\n]*Compare every proof the tasks name with the ones it names: a manual one \(repository\.md, The gate\) is an explicit manual item for `manualItems`; any other it does not name is BLOCKING until the plan names it, because CI runs only what the plan names/, 'the reviewer blocks a task proof the plan does not name')
    for (const label of ['implement:a1', 'fix:a1#1']) assert.match(/^5\. .*$/m.exec(run.prompts[label])[0], /Compare every proof your tasks name with the ones it names: a manual one \(repository\.md, The gate\) is an explicit manual item you report; any other it does not name is missing from the plan, and CI runs only what the plan names, so supply its mapping in this bundle[^\n]*never report it as covered remotely/, label + ' maps a task proof the plan misses and never promises it remotely')
    for (const k of ['owedProofs', 'manualItems']) assert.ok(run.schemas['review:a1#1'].required.includes(k), 'the receipt carries ' + k)
    assert.match(landing, /4\. Run `pnpm verify:plan --strict --base=origin\/main`: a review or an unmapped path it reports is BLOCKING/, 'the reviewer holds the plan strictly')
    assert.match(landing, /A claim you cannot reproduce with a test, a diagnostic or an authorised live scenario, and that no remote suite owes, is BLOCKING/, 'a claim no test shows and no remote suite owes still blocks')
    assert.match(run.schemas['review:a1#1'].properties.checkOnMain.description, /owes remotely/)
    for (const label of ['implement:a1', 'review:a1#1', 'fix:a1#1']) {
      assert.doesNotMatch(run.prompts[label], /all affected suites|every task proof|proofs:run|run the proofs|every proof \(and, if authorised|every proof the tasks name\. Return/, label + ' launches no routine local proof')
      assert.match(run.prompts[label], /only as an optional, focused diagnostic/, label + ' allows a proof only as an optional, focused diagnostic')
    }
    assert.ok(run.prompts['accept:sweep-1#1'].includes(profile.run.proofs.list) && run.prompts['accept:sweep-1#1'].includes(profile.run.proofs.run), 'acceptance keeps its full local proof sweep on merged main')
    assert.match(run.prompts['implement:accept1-1'], /pin it with a test that fails without the repair, name the proof[^\n]*owed remotely and the next acceptance round runs it again/, 'an acceptance repair is pinned by a test and its proof is owed remotely and re-swept')
    assert.match(landing, /The gate does not run here: it runs once, in Part C, on the exact head you hand back/)
    for (const label of ['implement:a1', 'fix:a1#1']) {
      const rule5 = /^5\. .*$/m.exec(run.prompts[label])[0]
      assert.ok(rule5.includes('`' + profile.run.quickGate + '`') && rule5.includes('`' + profile.run.tests + '`'), label + ' runs the quick checks and the tests beside every unit it changed')
      assert.ok(rule5.includes('The full gate (`' + profile.run.gate + '`) runs once, on the rebased head') && !rule5.includes('`' + profile.run.gate + '` fully green'), label + ' leaves the full gate to the landing')
      assert.ok(rule5.includes('`' + profile.run.plan + '`: every suite it names is owed REMOTELY'), label + ' reads the strict plan and owes its suites remotely')
    }
    assert.ok(['pass', 'blocking', 'repaired', 'verifiedHead', 'checkOnMain'].every((k) => run.schemas['review:a1#1'].required.includes(k)))
    const waiting = await dryRun(script, { pendingPR: ['b1'] })
    assert.equal(settledStatus(waiting, 'b1'), 'awaiting-pr')
    assert.deepEqual(waiting.result.bundles.find((b) => b.key === 'b1').owedProofs, ['git-proof'], 'a bundle awaiting its PR reports what the PR owes')
    assert.equal(settledStatus(waiting, 'b2'), 'waiting-for-pr')
    assert.equal(settledStatus(waiting, 'a3'), 'waiting-for-pr')
    assert.equal(waiting.result.status, 'incomplete')
    assert.ok(!waiting.calls.some((c) => /^(accept:|fix:b1|implement:b2|implement:a3)/.test(c)))
    const pinned = await dryRun(script, { pendingPR: ['p1'] })
    assert.equal(settledStatus(pinned, 'p2'), 'waiting-for-pr')
    assert.ok(!pinned.calls.some((c) => c.startsWith('implement:p2')))
    assert.match(run.prompts['implement:a1'], /Live runs are NOT authorised/, 'without authorization agents are told not to launch live runs')
    assert.match(run.prompts['implement:a1'], /Bash tool's own `timeout` parameter/, 'agents give a long background job an explicit timeout')
    assert.match(run.prompts['review:a1#1'], /completion notice or the Monitor tool/, 'agents wait on a long job without a sleep loop of their own')
    assert.match(run.prompts['review:a1#1'], /alone with nothing before it \(the shell prefix does not apply to it\)/, 'a polling loop is sent alone, without the shell prefix')
    for (const label of ['implement:a1', 'review:a1#1', 'fix:a1#1']) assert.match(run.prompts[label], /Never `git stash`/, label + ' is told that every worktree shares one stash')
    // A bundle that passes takes two agents; one handed back takes a repairer and a fresh review.
    const solo = render(buildArgs({ id: 'st', bundles: [{ key: 'solo', tasks: [task('x'), task('y')] }], acceptance: { rounds: 0 } }, profile))
    let pair = await dryRun(solo, {})
    assert.equal(settledStatus(pair, 'solo'), 'merged')
    assert.deepEqual(pair.calls, ['implement:solo [high]', 'review:solo#1 [high]'], 'a passing bundle lands with exactly two agents: its builder and one reviewer')
    pair = await dryRun(solo, { failReview: { solo: 1 } })
    assert.equal(settledStatus(pair, 'solo'), 'merged')
    assert.deepEqual(pair.calls, ['implement:solo [high]', 'review:solo#1 [high]', 'fix:solo#1 [high]', 'review:solo#2 [high]'], 'unrepaired blocking findings go to a repairer, then to a fresh review')
    assert.match(pair.prompts['fix:solo#1'], /BLOCKING findings[\s\S]*stub finding 1[\s\S]*already repaired in place[\s\S]*stub repair 1/, 'the repairer sees what is blocking and what the reviewer already repaired')
    assert.match(pair.prompts['review:solo#2'], /previous round's BLOCKING findings[\s\S]*stub finding 1/, 'the fresh review checks the previous findings first')
    assert.deepEqual(pair.result.bundles[0].repaired, [{ finding: 'stub repair 1', commit: 'r1' }], 'the completion result lists what reviewers repaired in place')
    assert.equal(pair.result.bundles[0].landedWithBlocking, false)
    const pendingRepair = await dryRun(script, { findings: [{ area: 'pkg/a/x.ts' }], pendingPR: ['accept1-1'] })
    assert.equal(pendingRepair.result.status, 'incomplete')
    assert.equal(pendingRepair.result.acceptance.length, 1, 'a repair PR must integrate before the next acceptance round')
    // The review stage lands bundles: a plan never lowers its effort below high; an old plan's `verify` effort is read as `review`.
    const effortOf = async (efforts) => (await dryRun(render(buildArgs({ id: 'st', bundles: [{ key: 'e', efforts, tasks: [task('x')] }], acceptance: { rounds: 0 } }, profile)), {})).calls.find((c) => c.startsWith('review:'))
    assert.equal(await effortOf({ review: 'low' }), 'review:e#1 [high]', 'a plan never lowers the review stage below high')
    assert.equal(await effortOf({ review: 'medium' }), 'review:e#1 [high]')
    assert.equal(await effortOf({ review: 'max' }), 'review:e#1 [max]', 'a plan may raise it to max')
    assert.equal(await effortOf({ verify: 'max', merge: 'high' }), 'review:e#1 [max]', 'an old plan\'s efforts.verify is read as efforts.review')
    assert.deepEqual(oldEfforts({ bundles: [{ key: 'e', efforts: { verify: 'max' } }, { key: 'f', efforts: { fix: 'max' } }] }), ['e'], 'render names the bundles whose old efforts it read')
    assert.ok(!run.calls.some((c) => c.startsWith('accept:live')), 'no live-runner without authorization')
    assert.equal(run.result.acceptance.length, 2)
    assert.ok(run.calls.includes('implement:accept1-1 [high]') && run.calls.includes('implement:accept1-2 [high]') && !run.calls.includes('implement:accept1-3 [high]'), 'findings that share a directory pair; the rest stand alone')
    assert.match(run.prompts['implement:accept1-1'], /st-accept1-1/, 'repair branches carry the plan id')
    assert.ok(profile.run.repairedDefectsDir && run.prompts['accept:autopsy#1'].includes(profile.run.defectsDir + ' (open) and ' + profile.run.repairedDefectsDir + ' (repaired)'), 'the autopsy checks its findings against the open notes and the repaired ones, wherever the profile keeps them')
    const liveRun = await dryRun(render(buildArgs(plan, liveProfile)), {})
    assert.ok(liveRun.calls.some((c) => c.startsWith('accept:live#1')), 'with authorization the live-runner runs')
    assert.match(liveRun.prompts['implement:a1'], /AUTHORISED[\s\S]*as much as you want/)
    // An agent's shell starts in the primary checkout: a live command is one absolute command, sent exactly as written.
    for (const x of liveProfile.run.live.runs) {
      assert.ok(x.command.includes(liveProfile.run.acceptTree + '/') && !/[{}]|&&|^cd /.test(x.command), 'a live command names its tree absolutely, every token resolved: ' + x.command)
      assert.ok(liveRun.prompts['accept:live#1'].includes('`' + x.command + '`'), 'the live-runner is given each command exactly')
    }
    assert.match(liveRun.prompts['accept:live#1'], /EXACTLY as written[\s\S]*no `cd`[\s\S]*launch nothing more[\s\S]*`refused: true`/, 'the live-runner sends each command as written and hands a refusal back')
    const liveNote = liveProfile.run.live.note
    assert.ok(typeof liveNote === 'string' && /code-intelligence bundle/.test(liveNote) && liveRun.prompts['accept:live#1'].includes(liveNote), 'the live-runner is told the profile\'s live note, the code-intelligence bundle included')
    assert.ok(['command', 'refused'].every((k) => liveRun.schemas['accept:live#1'].properties.runs.items.required.includes(k)), 'the live-runner must return each run\'s command and whether it was refused')
    assert.match(liveRun.prompts['implement:a1'], /report it as not verified with the exact command you sent/, 'an authorised agent reports a refused launch with its command')
    // A refused launch is handed to the orchestrator: no later live-runner, no repair bundle of it, never `complete`.
    const refused = await dryRun(render(buildArgs(plan, liveProfile)), { liveRefused: true, findings: [{ kind: 'live-check-failed', area: 'live/run' }, { area: 'pkg/a/x.ts' }] })
    assert.equal(refused.result.status, 'live-handoff', 'a run whose live launches went to the orchestrator never reads complete')
    assert.ok(!refused.calls.some((c) => c.startsWith('accept:live#2')) && refused.calls.some((c) => c.startsWith('accept:autopsy#2')), 'after a refusal no later round starts a live-runner, and every round still has its autopsy')
    assert.match(refused.prompts['accept:autopsy#1'], /none judged this round[\s\S]*handed to the orchestrator[\s\S]*exactly ONE `live-check-failed` finding[\s\S]*`live runs handed to the orchestrator`/, 'the autopsy records the handed-off runs as one finding, in the hand-off area')
    assert.deepEqual(refused.calls.filter((c) => c.startsWith('implement:accept1-')), ['implement:accept1-1 [high]'], 'a failed live check no run made becomes no repair bundle')
    assert.match(refused.prompts['implement:accept1-1'], /Acceptance finding F1/)
    for (const a of refused.result.acceptance) assert.deepEqual(a.handoff.map((x) => x.command), liveProfile.run.live.runs.map((x) => x.command), 'round ' + a.round + ' hands the exact commands to the orchestrator')
    const mixed = await dryRun(render(buildArgs(plan, liveProfile)), { liveRefused: 'second', findings: [{ kind: 'live-check-failed', area: 'live runs handed to the orchestrator' }, { kind: 'live-check-failed', area: 'live/x' }] })
    assert.deepEqual(mixed.calls.filter((c) => c.startsWith('implement:accept1-')), ['implement:accept1-1 [high]'], 'a judged live run\'s failed check is repaired; the hand-off finding is not')
    assert.match(mixed.prompts['implement:accept1-1'], /Acceptance finding F1/)
    assert.equal(mixed.result.status, 'live-handoff')
    run = await dryRun(render(buildArgs({ id: 'st', bundles: [], acceptance: { rounds: 2 } }, profile)), { findings: Array.from({ length: 12 }, (_, i) => ({ area: 'd' + i + '/f.ts' })) })
    assert.ok(run.peak <= profile.run.repairPool, 'the repair pool bounds concurrency (peak ' + run.peak + ')')

    // Endings: a spent budget, a blocked bundle, a halt, a lost autopsy.
    run = await dryRun(script, { failReview: { b3: 9 } })
    assert.equal(settledStatus(run, 'b3'), 'unverified')
    assert.equal(run.result.status, 'incomplete', 'acceptance is skipped while a plan bundle is unsettled')
    assert.ok(!run.calls.some((c) => c.startsWith('accept:')))
    run = await dryRun(script, { block: ['b1'] })
    assert.equal(settledStatus(run, 'b1'), 'blocked')
    assert.match(run.prompts['implement:b2'], /did NOT land[\s\S]*b1 ended blocked/, 'a dependent is told its dependency did not land')
    run = await dryRun(script, { loseAll: true })
    assert.equal(run.result.status, 'halted', 'a run of lost agents halts the run')
    assert.ok(run.calls.length <= 4, 'nothing new starts after the halt (' + run.calls.length + ' calls)')
    run = await dryRun(script, { lose: ['accept:autopsy#1'] })
    assert.equal(run.result.status, 'acceptance-incomplete', 'a lost autopsy never reads as a clean acceptance')

    // Resume from journals. wf_one and wf_two were written by the stages before 2026-10-07 (verify, then merge): a plan
    // rendered before that change and re-rendered after a restart resumes in the new stages.
    const jroot = path.join(tmp, 'journals')
    const journal = (id, entries) => {
      fs.mkdirSync(path.join(jroot, id), { recursive: true })
      const lines = []
      entries.forEach(([label, result], i) => { lines.push(JSON.stringify({ type: 'started', key: id + i, label })); if (result !== undefined) lines.push(JSON.stringify({ type: 'result', key: id + i, result })) })
      fs.writeFileSync(path.join(jroot, id, 'journal.jsonl'), lines.join('\n') + '\n')
    }
    const rep = (k) => ({ worktree: '/wt/' + k, branch: 'st-' + k, commits: ['c'], summary: 's', verified: 'v', notVerified: '', blocked: false })
    const verifiedHead = 'a'.repeat(40)
    const receipt = { pass: true, blocking: [], verifiedHead, checkOnMain: 'green', evidence: 'proofs passed', owedProofs: ['git-proof'], manualItems: ['live-run: the owner'] }
    const blocking = [{ title: 'UNREPAIRED', detail: 'still failing' }]
    for (const invalid of [{ pass: false }, { blocking }, { verifiedHead: 'abc' }, { blocking, merged: true, pushed: true }]) {
      const rejected = await dryRun(solo, { firstReview: { solo: invalid } })
      assert.ok(rejected.calls.includes('fix:solo#1 [high]'), 'a bad receipt goes to repair even with a SHA')
      journal('wf_rejected', [['implement:solo', rep('solo')], ['review:solo#1', { ...receipt, ...invalid }]])
      const rejectedState = deriveState(readEvents(['wf_rejected'], jroot))
      assert.equal(rejectedState.resume.solo.stage, 'fix')
      if (invalid.blocking) {
        assert.match(rejected.prompts['fix:solo#1'], /UNREPAIRED/)
        assert.deepEqual(rejectedState.resume.solo.verdict.blocking, blocking)
      }
    }
    journal('wf_handoff', [['implement:b1', rep('b1')], ['review:b1#1', receipt]])
    const handed = deriveState(readEvents(['wf_handoff'], jroot))
    assert.deepEqual(status(['wf_handoff'], jroot).rows, [['b1', 'awaiting-pr', 'st-b1 ' + verifiedHead]])
    assert.deepEqual(handed.resume, {}, 'waiting for a PR never starts a repair or another reviewer')
    assert.deepEqual([handed.seed.b1.owedProofs, handed.seed.b1.manualItems], [['git-proof'], ['live-run: the owner']], 'the receipt\'s obligations travel in the journal')

    // render --runs against a real repository: GitHub answered by a fake `gh`, integration simulated in a bare origin.
    const gitIn = (cwd, ...a) => execFileSync('git', ['-C', cwd, '-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
    const originDir = path.join(tmp, 'origin.git'), work = path.join(tmp, 'work')
    gitIn(tmp, 'init', '-q', '--bare', '-b', 'main', originDir)
    gitIn(tmp, 'clone', '-q', originDir, work)
    const commitFile = (name, text) => { fs.writeFileSync(path.join(work, name), text); gitIn(work, 'add', name); gitIn(work, 'commit', '-q', '-m', name); return gitIn(work, 'rev-parse', 'HEAD') }
    commitFile('a.txt', '0\n')
    const B = commitFile('a.txt', '1\n')
    gitIn(work, 'push', '-q', originDir, 'HEAD:main') // by path, never by name: a redirected 'origin' was once the real one
    gitIn(work, 'checkout', '-q', '-b', 'st-b1')
    const c1 = commitFile('b.txt', 'b\n'), H = commitFile('c.txt', 'c\n')
    const treeOf = (c) => gitIn(work, 'rev-parse', c + '^{tree}')
    const commitTree = (tree, ...parents) => gitIn(work, 'commit-tree', tree, ...parents.flatMap((x) => ['-p', x]), '-m', 'integrated')
    const i1 = commitTree(treeOf(c1), B), rebased = commitTree(treeOf(H), i1) // GitHub's rebase: new ids, the same trees in order
    const squash = commitTree(treeOf(H), B), mergeCommit = commitTree(treeOf(H), B, H)
    const resequenced = commitTree(treeOf(H), commitTree(treeOf(B), B)) // two commits, the tip's tree, another sequence
    const otherTree = commitTree(treeOf(c1), i1)
    const checkRun = (name, conclusion = 'SUCCESS', status = 'COMPLETED') => ({ __typename: 'CheckRun', name, status, conclusion, workflowName: 'CI' })
    const greenRollup = [checkRun('gate (pnpm check)'), checkRun('proofs (affected suites, linux-x86_64)'), checkRun('package (windows-x64, development)', 'SKIPPED'), checkRun('proofs (affected suites, linux-x86_64)', 'SKIPPED'), { __typename: 'StatusContext', context: 'ext', state: 'SUCCESS' }]
    const mergedPR = (oid) => ({ number: 1, state: 'MERGED', isCrossRepository: false, headRefName: 'st-b1', baseRefName: 'main', headRefOid: H, mergeCommit: { oid }, statusCheckRollup: greenRollup })
    const dispatched = []
    const greenDispatch = async () => ({ proof: 'linux-acceptance-proof', step: 'the step', evidence: (at) => { dispatched.push(at); return { problems: [], run: { html_url: 'https://dispatch/1' } } } })
    /** One awaiting bundle at H, main moved to `tip` in the origin, and GitHub's answer `pr`; resolves to the bundle's seed. */
    const confirm = async (tip, { pr = mergedPR(tip), owed = ['git-proof'], fault = null, loadDispatch = greenDispatch } = {}) => {
      gitIn(work, 'push', '-q', '--force', originDir, tip + ':refs/heads/main') // the scratch origin only: integration simulated
      const state = { seed: { b1: { key: 'b1', status: 'awaiting-pr', branch: 'st-b1', verifiedHead: H, ...(owed === 'absent' ? {} : { owedProofs: owed }) } } }
      await confirmPRs(state, { repo: work, main: 'main', prChecks: profile.run.prChecks, prEvidence: '/nonexistent' }, (file, args) => {
        if (file === 'gh') {
          assert.deepEqual(args.slice(0, 8), ['pr', 'list', '--state', 'merged', '--base', 'main', '--head', 'st-b1'])
          assert.ok(args[9].split(',').includes('statusCheckRollup'), 'render --runs reads the remote checks with the merged PR')
          return JSON.stringify([pr])
        }
        if (args[0] === 'fetch' && fault === 'fetch') throw new Error('fetch failed')
        return execFileSync(file, args, { cwd: work, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
      }, loadDispatch)
      return state.seed.b1
    }
    for (const mismatch of [{ state: 'OPEN' }, { headRefOid: rebased }, { isCrossRepository: true }, { baseRefName: 'other' }]) {
      await assert.rejects(confirm(rebased, { pr: { ...mergedPR(rebased), ...mismatch } }), /awaiting a merged PR/)
    }
    // A merged PR whose remote gate or proofs never went green on the verified head confirms nothing.
    for (const rollup of [undefined, greenRollup.filter((c) => c.name !== 'proofs (affected suites, linux-x86_64)'), [...greenRollup, checkRun('gate (pnpm check)', 'FAILURE')], [...greenRollup, checkRun('CodeQL', 'NEUTRAL')], [...greenRollup, checkRun('late', null, 'IN_PROGRESS')], [...greenRollup, { __typename: 'StatusContext', context: 'ext', state: 'FAILURE' }], greenRollup.map((c) => (c.name === 'gate (pnpm check)' ? { ...c, conclusion: 'SKIPPED' } : c))]) {
      await assert.rejects(confirm(rebased, { pr: { ...mergedPR(rebased), statusCheckRollup: rollup } }), new RegExp('remote checks on ' + H + ' are not all green'))
    }
    assert.deepEqual(remoteCheckProblems(greenRollup, profile.run.prChecks), [], 'a skipped package or a dispatch\'s skipped proofs job beside green required checks passes')
    // A receipt that never said what the PR owed confirms nothing; a missing evidence reader confirms nothing that owes it.
    for (const owed of ['absent', null, ['not a proof id']]) await assert.rejects(confirm(rebased, { owed }), /names no owed proofs/)
    await assert.rejects(confirm(rebased, { loadDispatch: () => loadPrEvidence(path.join(tmp, 'missing.mjs'), () => '') }), /prEvidence module .* is missing/)
    // The installed package's acceptance, owed, needs a green dispatch at the verified head; its report stays the owner's.
    await assert.rejects(confirm(rebased, { owed: ['linux-acceptance-proof'], loadDispatch: async () => ({ proof: 'linux-acceptance-proof', step: 's', evidence: () => ({ problems: ['no manual dispatch of ci.yml'], run: null }) }) }), /linux-acceptance-proof is owed and no green manual dispatch at [0-9a-f]{40} shows it \(no manual dispatch of ci\.yml\); a person dispatches it and judges its report/)
    const accepted = await confirm(rebased, { owed: ['git-proof', 'linux-acceptance-proof'] })
    assert.deepEqual([accepted.status, accepted.dispatch.url, dispatched.at(-1)], ['merged', 'https://dispatch/1', { branch: 'st-b1', head: H }], 'a green dispatch at the verified head is read for the owed AppImage acceptance')
    dispatched.length = 0
    assert.equal((await confirm(rebased)).dispatch, undefined)
    assert.deepEqual(dispatched, [], 'no dispatch is read when none is owed')
    // The repository's own reader, through the profile's module: a dispatch it cannot find is no evidence.
    const prModule = path.join(checkout, rawProfile.run.prEvidence)
    const ghAnswer = (answers) => (file, args) => (file === 'git' ? 'https://github.com/Concrete-Dynamics/Rotaris.git' : JSON.stringify(answers(args[3])))
    const reader = await loadPrEvidence(prModule, ghAnswer(() => ({ total_count: 0, workflow_runs: [] })))
    assert.equal(reader.proof, 'linux-acceptance-proof', 'the dispatched proof is the evidence module\'s own')
    assert.match(reader.evidence({ branch: 'st-b1', head: H }).problems.join('\n'), /no manual dispatch/)
    // Linear rebase only: the reviewed commits' trees, base included, in order — never a squash, a merge or another sequence.
    for (const tip of [squash, resequenced, otherTree]) await assert.rejects(confirm(tip), /not a linear integration of the 2 reviewed commit\(s\)/)
    await assert.rejects(confirm(mergeCommit), /not a linear integration/, 'a merge commit bringing in the reviewed head confirms nothing')
    await assert.rejects(confirm(rebased, { pr: mergedPR(squash) }), /merge-base --is-ancestor/, 'an integration that is not on main confirms nothing')
    await assert.rejects(confirm(rebased, { fault: 'fetch' }), /fetch failed/)
    const runs = path.join(tmp, 'pending.txt'), pendingPlan = path.join(tmp, 'pending.json')
    fs.writeFileSync(runs, 'wf_handoff\n')
    fs.writeFileSync(pendingPlan, JSON.stringify({ ...plan, ...session }))
    await assert.rejects(main(['render', '--plan', pendingPlan, '--runs', runs, '--journal-root', jroot,
      '--repo', tmp, '--profile', path.join(SKILL, 'profiles', BASE_PROFILE), '--out', path.join(tmp, 'pending.js')],
      () => { throw new Error('render must confirm integration') }), /render must confirm integration/)
    const landedSeed = await confirm(rebased)
    assert.deepEqual([landedSeed.status, landedSeed.mainCommit], ['merged', rebased], 'a rebase of the reviewed commits, trees in order, confirms')
    const fail = (t = 't') => ({ pass: false, blocking: [{ title: t, detail: 'd' }], evidence: 'e' })
    const pass = { pass: true, blocking: [], evidence: 'e' }
    const merged = (c) => ({ merged: true, pushed: true, mainCommit: c, checkOnMain: 'g' })
    const landed = (c) => ({ pass: true, blocking: [], repaired: [], evidence: 'e', merged: true, pushed: true, mainCommit: c, checkOnMain: 'g' })
    const handedBack = (t = 't') => ({ pass: false, blocking: [{ title: t, detail: 'd' }], repaired: [], evidence: 'e', merged: false, pushed: false, checkOnMain: 'not run' })
    journal('wf_one', [
      ['accept:sweep-1#1', { head: 'old', gate: 'g', results: [] }],
      ['implement:a1', rep('a1')], ['verify:a1#1', pass], ['merge:a1', merged('m1')],
      ['implement:b1', rep('b1')], ['verify:b1#1', fail()], ['fix:b1#1'],
      ['implement:a2', rep('a2')], ['verify:a2#1', pass], ['merge:a2'],
      ['implement:b3'],
      ['implement:p1', { ...rep('p1'), blocked: true, blockedReason: 'owner' }],
      ['implement:p2', rep('p2')], ['verify:p2#1', fail('first')], ['fix:p2#1', rep('p2')], ['verify:p2#2'],
      ['implement:a3', rep('a3')], ['verify:a3#1', pass], ['merge:a3', { merged: false, pushed: false, checkOnMain: 'red', problem: 'tests red after merging main' }],
      ['implement:b4', rep('b4')], ['verify:b4#1', fail()], ['fix:b4#1', rep('b4')],
    ])
    journal('wf_two', [
      ['verify:b4#2', fail()], ['fix:b4#2', rep('b4')], ['verify:b4#3', fail()], ['fix:b4#3', rep('b4')], ['verify:b4#4', fail('recurring')],
      ['implement:b2', rep('b2')],
      ['implement:a4', rep('a4')], ['verify:a4#1', fail()], ['fix:a4#1', rep('a4')], ['verify:a4#2', fail()], ['fix:a4#2', rep('a4')], ['verify:a4#3', fail()], ['fix:a4#3', rep('a4')],
      ['verify:a4#4', fail()], ['fix:a4#4', rep('a4')], ['verify:a4#5', fail()], ['fix:a4#5', rep('a4')], ['verify:a4#6', fail()], ['fix:a4#6', rep('a4')], ['verify:a4#7', fail()],
      ['accept:sweep-2#1', { head: 'h', gate: 'g', results: [] }],
    ])
    fs.writeFileSync(path.join(tmp, 'RUNS.txt'), '# runs\nwf_one\nwf_two\n')
    const events = readEvents(readRuns(path.join(tmp, 'RUNS.txt')), jroot)
    const st = deriveState(events)
    assert.equal(st.seed.a1.status, 'merged')
    assert.equal(st.seed.p1.status, 'blocked')
    assert.equal(st.resume.b1.stage, 'fix', 'an old failed verification resumes as a repair'); assert.match(st.resume.b1.note, /stopped by a restart/)
    assert.equal(st.resume.a2.stage, 'review', 'an old lost merge resumes at review (its landing\'s step 0 finds an earlier landing)'); assert.match(st.resume.a2.note, /step 0 comes first/)
    assert.equal(st.resume.b3.stage, 'implement'); assert.match(st.resume.b3.existing, /stopped by a restart/)
    assert.equal(st.resume.p2.stage, 'review', 'an old lost verifier resumes at review'); assert.match(st.resume.p2.note, /reverting a hunk/)
    assert.equal(st.resume.p2.previous.blocking[0].title, 'first', 'a resumed reviewer sees what the repair answered')
    assert.equal(st.resume.a3.stage, 'fix', 'an old merge refused on a red gate resumes as a repair'); assert.match(st.resume.a3.verdict.blocking[0].detail, /tests red/)
    assert.equal(st.resume.b4.stage, 'fix'); assert.equal(st.resume.b4.roundBase, 3); assert.equal(st.resume.b4.efforts.fix, 'max')
    assert.match(st.resume.b4.note, /ROOT cause/, 'a budget spent across a restart still earns the root-cause round')
    assert.equal(st.seed.a4.status, 'needs-owner', 'after two spent budgets a bundle goes to the owner')
    assert.equal(st.resume.b2.stage, 'review', 'a builder\'s report with no review after it resumes at review')
    assert.ok(!st.cache['accept:sweep-1#1'], 'an acceptance result older than a later merge is not replayed')
    assert.ok(st.cache['accept:sweep-2#1'], 'a current acceptance result is replayed')
    assert.equal(deriveState(events, { freshAcceptance: true }).cache['accept:sweep-2#1'], undefined)
    journal('wf_old', [['implement:v', rep('v')], ['verify:v#1', pass], ['implement:w', rep('w')], ['verify:w#1', pass], ['merge:w', merged('mw')]])
    const old = deriveState(readEvents(['wf_old'], jroot))
    assert.equal(old.resume.v.stage, 'review', 'an old passed verification resumes at review, which lands it')
    assert.equal(old.seed.w.status, 'merged', 'an old landing stays settled')
    const scope = 'task 2 stays open as an owner note'
    const reopened = deriveState(events, { reopen: { p1: scope } })
    assert.equal(reopened.resume.p1.stage, 'review')
    const reopenPlan = { ...plan, bundles: plan.bundles.map((b) => (b.key === 'p1' ? { ...b, reopen: scope } : b)) }
    run = await dryRun(render(buildArgs(reopenPlan, profile, reopened)), { failReview: { p1: 1 } })
    for (const label of ['review:p1#1', 'fix:p1#1', 'review:p1#2']) assert.match(run.prompts[label], /task 2 stays open/, 'the reopen scope reaches ' + label)
    args = buildArgs(plan, profile, st)
    run = await dryRun(render(args), {})
    assert.ok(!run.calls.some((c) => c.startsWith('implement:a1')), 'a merged bundle is not rebuilt')
    assert.ok(run.calls.includes('fix:b4#4 [max]') && run.calls.includes('review:a2#1 [high]') && run.calls.includes('implement:b3 (resumed) [high]') && run.calls.includes('fix:a3#1 [high]'))
    assert.ok(!run.calls.some((c) => /^(verify|merge):/.test(c)), 'old journals resume in the new stages only')
    assert.equal(settledStatus(run, 'a4'), 'needs-owner')
    assert.ok(run.calls.some((c) => c.startsWith('accept:sweep-2#1')), 'no acceptance result is replayed while plan bundles still have to land')
    assert.ok(run.calls.some((c) => c.startsWith('accept:sweep-1#1')), 'the stale sweep is run again')
    assert.throws(() => buildArgs({ ...plan, bundles: plan.bundles.filter((b) => b.key !== 'b3') }, profile, st), /no longer has/, 'resume state for a bundle the plan dropped is refused')
    // The same cases in journals of the review stage.
    journal('wf_seven', [
      ['accept:sweep-1#1', { head: 'old', gate: 'g', results: [] }],
      ['implement:a1', rep('a1')], ['review:a1#1', landed('m1')],
      ['implement:b1', rep('b1')], ['review:b1#1', { ...handedBack(), repaired: [{ finding: 'earlier', commit: 'e1' }] }], ['fix:b1#1'],
      ['implement:a2', rep('a2')], ['review:a2#1'],
      ['implement:b3'],
      ['implement:p1', { ...rep('p1'), blocked: true, blockedReason: 'owner' }],
      ['implement:p2', rep('p2')], ['review:p2#1', handedBack('first')], ['fix:p2#1', rep('p2')], ['review:p2#2'],
      ['implement:a3', rep('a3')], ['review:a3#1', { ...handedBack(), pass: true, blocking: [], checkOnMain: 'red', problem: 'tests red after the rebase' }],
      ['implement:b4', rep('b4')], ['review:b4#1', handedBack()], ['fix:b4#1', rep('b4')], ['review:b4#2', handedBack()], ['fix:b4#2', rep('b4')], ['review:b4#3', handedBack()], ['fix:b4#3', rep('b4')], ['review:b4#4', handedBack('recurring')],
      ['implement:b2', rep('b2')], ['review:b2#1', { ...landed(''), pushed: false, problem: 'push rejected' }],
      ['implement:a4', rep('a4')], ...[1, 2, 3, 4, 5, 6].flatMap((n) => [['review:a4#' + n, handedBack()], ['fix:a4#' + n, rep('a4')]]), ['review:a4#7', handedBack()],
      ['accept:sweep-2#1', { head: 'h', gate: 'g', results: [] }],
    ])
    const st7 = deriveState(readEvents(['wf_seven'], jroot))
    assert.equal(st7.seed.a1.status, 'merged', 'a review that landed settles its bundle')
    assert.equal(st7.seed.p1.status, 'blocked')
    assert.equal(st7.resume.b1.stage, 'fix'); assert.match(st7.resume.b1.note, /stopped by a restart/); assert.equal(st7.resume.b1.verdict.blocking[0].title, 't')
    assert.deepEqual(st7.resume.b1.repaired, [{ finding: 'earlier', commit: 'e1' }], 'repairs a reviewer made before a restart travel in the resume state')
    assert.equal(st7.resume.a2.stage, 'review', 'a lost reviewer is retried'); assert.match(st7.resume.a2.note, /reverting a hunk[\s\S]*step 0 comes first[\s\S]*`git rebase --abort`/, 'the retried reviewer is told what a lost one may have left')
    assert.match(st7.resume.a2.note, /interrupted-probe\.diff.*restore only confirmed probe paths/)
    assert.match(st.resume.b1.note, /git fetch origin main && git rebase origin\/main/)
    assert.match(st.resume.b1.note, /rebase only this unpublished branch[\s\S]*Never rewrite a published branch/, 'a resumed agent keeps the automation boundary: only its unpublished bundle branch is rebased and no published branch is rewritten')
    assert.equal(st7.resume.b3.stage, 'implement')
    assert.equal(st7.resume.p2.stage, 'review'); assert.equal(st7.resume.p2.previous.blocking[0].title, 'first', 'a resumed reviewer sees what the repair answered')
    assert.equal(st7.resume.a3.stage, 'fix', 'a red rebased head resumes as a repair'); assert.match(st7.resume.a3.verdict.blocking[0].detail, /tests red/)
    assert.equal(st7.resume.b4.stage, 'fix'); assert.equal(st7.resume.b4.roundBase, 3); assert.equal(st7.resume.b4.efforts.fix, 'max'); assert.match(st7.resume.b4.note, /ROOT cause/)
    assert.equal(st7.seed.a4.status, 'needs-owner', 'after two spent budgets a bundle goes to the owner')
    assert.equal(st7.resume.b2.stage, 'review', 'a landing whose push failed is retried by a review'); assert.match(st7.resume.b2.note, /push failed \(push rejected\)/)
    assert.ok(!st7.cache['accept:sweep-1#1'] && st7.cache['accept:sweep-2#1'], 'an acceptance result older than a later landing is not replayed')
    const rows7 = Object.fromEntries(status(['wf_seven'], jroot).rows.map((x) => [x[0], x[1]]))
    assert.deepEqual([rows7.a1, rows7.a2, rows7.b1, rows7.b3], ['merged', 'next: review', 'next: fix', 'next: implement'], 'status prints the new stages')
    run = await dryRun(render(buildArgs(plan, profile, st7)), {})
    assert.ok(run.calls.includes('fix:b4#4 [max]') && run.calls.includes('review:a2#1 [high]') && run.calls.includes('review:b2#1 [high]') && run.calls.includes('fix:a3#1 [high]') && run.calls.includes('fix:b1#1 [high]'))
    assert.match(run.prompts['review:a2#1'], /Orchestrator's note for this review\n[^\n]*stopped by a restart/, 'the resume note reaches the retried reviewer')
    assert.match(run.prompts['review:p2#2'], /previous round's BLOCKING findings[\s\S]*first/)
    assert.equal(settledStatus(run, 'a4'), 'needs-owner')
    assert.deepEqual(run.result.bundles.find((b) => b.key === 'b1').repaired, [{ finding: 'earlier', commit: 'e1' }], 'the completion result lists repairs journaled before a restart')
    journal('wf_eight', [['implement:z', rep('z')], ['review:z#1', { ...landed('mz'), pass: false, blocking: [{ title: 'UNREPAIRED', detail: 'd' }] }]])
    const eight = deriveState(readEvents(['wf_eight'], jroot))
    assert.ok(eight.seed.z.status === 'merged' && eight.seed.z.landedWithBlocking === true && eight.seed.z.lastBlocking[0].title === 'UNREPAIRED', 'a journaled landing with blocking findings stays flagged after a restart')
    assert.match(status(['wf_eight'], jroot).rows[0][2], /LANDED WITH 1 BLOCKING FINDING/, 'status shows it at a check-in')
    // A budget spent across a restart (one fix, then three) still earns the root-cause round at max effort.
    journal('wf_four', [
      ['implement:q', rep('q')], ['review:q#1', handedBack()], ['fix:q#1', rep('q')], ['review:q#2', handedBack()], ['fix:q#2', rep('q')], ['review:q#3', handedBack()],
      ['fix:q#3', rep('q')], ['review:q#4', handedBack()], ['fix:q#4', rep('q')], ['review:q#5', handedBack('recurring')],
    ])
    const four = deriveState(readEvents(['wf_four'], jroot)).resume.q
    assert.equal(four.efforts.fix, 'max', 'the second budget runs at max effort after four fixes')
    assert.match(four.note, /ROOT cause/, 'the second budget carries the root-cause note after four fixes')
    // Acceptance that ran before a plan bundle lands is never replayed: a reopened bundle is accepted afresh.
    journal('wf_five', [
      ['implement:a1', rep('a1')], ['review:a1#1', landed('m1')],
      ['implement:p1', { ...rep('p1'), blocked: true, blockedReason: 'owner' }],
      ['accept:sweep-1#1', { head: 'h', gate: 'g', results: [] }], ['accept:sweep-2#1', { head: 'h', gate: 'g', results: [] }], ['accept:autopsy#1', { report: 'r', findings: [] }],
    ])
    const five = deriveState(readEvents(['wf_five'], jroot), { reopen: { p1: scope } })
    const fivePlan = { id: 'st', bundles: [{ key: 'a1', tasks: [task('x')] }, { key: 'p1', reopen: scope, tasks: [task('x')] }], acceptance: { rounds: 1 } }
    run = await dryRun(render(buildArgs(fivePlan, profile, five)), {})
    assert.ok(run.calls.some((c) => c.startsWith('accept:autopsy#1')), 'acceptance runs again once the reopened bundle lands')
    // Repair bundles of a replayable round are resumed; settled ones are not driven again.
    journal('wf_three', [
      ['accept:sweep-1#1', { head: 'h', gate: 'g', results: [] }], ['accept:sweep-2#1', { head: 'h', gate: 'g', results: [] }],
      ['accept:autopsy#1', { report: 'r', findings: [{ id: 'F0', kind: 'product-defect', severity: 'degrades', title: 't0', detail: 'd', evidence: 'e', files: 'f', area: 'x/a.ts' }, { id: 'F1', kind: 'product-defect', severity: 'degrades', title: 't1', detail: 'd', evidence: 'e', files: 'f', area: 'y/b.ts' }] }],
      ['implement:accept1-1', rep('accept1-1')], ['review:accept1-1#1', landed('r1')],
      ['implement:accept1-2'],
    ])
    const acc = deriveState(readEvents(['wf_three'], jroot))
    run = await dryRun(render(buildArgs({ id: 'st', bundles: [], acceptance: { rounds: 2 } }, profile, acc)), {})
    assert.ok(!run.calls.some((c) => c.startsWith('implement:accept1-1')), 'a merged repair bundle is not driven again')
    assert.ok(run.calls.includes('implement:accept1-2 (resumed) [high]'), 'an interrupted repair bundle resumes')
    assert.ok(!run.calls.some((c) => c.startsWith('accept:autopsy#1')), 'its round\'s autopsy is replayed')
    assert.throws(() => buildArgs({ id: 'st', bundles: [], acceptance: { rounds: 1 } }, profile, acc), /no longer repairs/, 'lowering acceptance.rounds under a resuming repair is refused')
    journal('wf_six', [['accept:live#1', { head: 'h6', runs: [{ what: 'default', command: 'timeout 1 node /t/live-run.mjs', passed: false, refused: true, pack: '', checks: '' }] }]])
    assert.deepEqual(status(['wf_six'], jroot).handoff, ['accept:live#1 (head h6): timeout 1 node /t/live-run.mjs'], 'status shows a check-in the live runs handed to it')

    // Agents never read a missing or stale skill; a fresh orchestration never reuses an id.
    const stale = path.join(tmp, 'stale-skill')
    fs.mkdirSync(path.join(stale, 'references'), { recursive: true })
    assert.throws(() => checkSkillDir(stale), /refresh the reference worktree/)
    fs.cpSync(SKILL, stale, { recursive: true })
    checkSkillDir(stale)
    const repo = path.join(tmp, 'repo')
    fs.mkdirSync(repo)
    execFileSync('git', ['-C', repo, 'init', '-q', '-b', 'main'])
    execFileSync('git', ['-C', repo, '-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'root'])
    checkPlanIdFresh(repo, 'st')
    execFileSync('git', ['-C', repo, 'branch', 'st-old'])
    assert.throws(() => checkPlanIdFresh(repo, 'st'), /was used before/, 'an id with branches is refused')
    execFileSync('git', ['-C', repo, 'branch', '-D', 'st-old'])
    fs.mkdirSync(repo + '-wt-st-x')
    assert.throws(() => checkPlanIdFresh(repo, 'st'), /was used before/, 'an id with worktrees is refused')

    // The router stays in step with the canonical skill.
    const description = (f) => /^description:\s*(.*)$/m.exec(fs.readFileSync(f, 'utf8'))[1]
    assert.equal(description(path.join(SKILL, '..', '..', '..', '.claude', 'skills', 'orchestrated-build', 'SKILL.md')), description(path.join(SKILL, 'SKILL.md')), 'the router\'s description matches the canonical one')
    if (!quiet) console.log('self-test: all checks passed')
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

// ------------------------------------------------------------------------------------------------ cli
function opts(argv) {
  const o = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) { o._.push(a); continue }
    const eq = a.indexOf('=')
    const k = eq < 0 ? a.slice(2) : a.slice(2, eq)
    const v = eq < 0 ? argv[++i] : a.slice(eq + 1)
    ;(o[k] ??= []).push(v)
  }
  return o
}
const one = (o, k) => (o[k] ? o[k][o[k].length - 1] : undefined)

/** The primary checkout: the common git directory's parent, so a render from inside a worktree still names it. */
function gitTop() {
  let dir = process.cwd()
  for (;;) {
    const dotgit = path.join(dir, '.git')
    if (fs.existsSync(dotgit)) {
      if (fs.statSync(dotgit).isDirectory()) return dir
      const m = /gitdir:\s*(.+)/.exec(fs.readFileSync(dotgit, 'utf8'))
      if (m) return path.resolve(dir, m[1].trim(), '..', '..', '..')
    }
    const up = path.dirname(dir)
    if (up === dir) throw new UsageError('not inside a git checkout; pass --repo')
    dir = up
  }
}

async function main(argv = process.argv.slice(2), run) {
  const [cmd, ...rest] = argv
  const o = opts(rest)
  const root = one(o, 'journal-root')
  if (cmd === 'render') {
    for (const k of ['plan', 'profile', 'out']) if (!one(o, k)) throw new UsageError('render needs --' + k)
    const plan = JSON.parse(fs.readFileSync(one(o, 'plan'), 'utf8'))
    const profile = resolveProfile(JSON.parse(fs.readFileSync(one(o, 'profile'), 'utf8')), plan, one(o, 'repo') || gitTop())
    const reopen = Object.fromEntries((plan.bundles || []).filter((b) => b.reopen).map((b) => [b.key, b.reopen]))
    const state = one(o, 'runs')
      ? deriveState(readEvents(readRuns(one(o, 'runs')), root), { mainBranch: profile.run.mainBranch, maxFixRounds: profile.run.maxFixRounds, reopen, freshAcceptance: plan.acceptance?.fresh === true })
      : undefined
    const repo = one(o, 'repo') || gitTop()
    if (!state) checkPlanIdFresh(repo, plan.id)
    else await confirmPRs(state, { repo, main: profile.run.mainBranch, prChecks: profile.run.prChecks, prEvidence: path.resolve(SKILL, '..', '..', '..', profile.run.prEvidence) }, run)
    const args = buildArgs(plan, profile, state)
    for (const k of oldEfforts(plan)) console.log('bundle ' + k + ': `efforts.verify` is read as `efforts.review` and `efforts.merge` is dropped (the review stage replaced both on 2026-10-07)')
    checkSkillDir(args.run.skillDir)
    const script = render(args)
    const check = await dryRun(script, {})
    const unsettled = Object.keys(args.bundles).filter((k) => !['merged', 'blocked', 'needs-owner'].includes(settledStatus(check, k)))
    if (unsettled.length) throw new Error('the dry run leaves bundles unsettled: ' + unsettled.join(', '))
    fs.writeFileSync(one(o, 'out'), script)
    console.log('wrote ' + one(o, 'out') + ' (' + script.length + ' bytes); dry run: ' + check.calls.length + ' agent calls, every bundle settles')
    console.log('lanes: ' + (args.lanes.map((l, i) => String.fromCharCode(65 + i) + '=' + l.join(',')).join('  ') || 'none'))
    console.log('live runs: ' + (profile.run.live ? 'authorised ("' + profile.run.live.ownerWords + '")' : 'not authorised'))
    if (state) {
      console.log('settled: ' + (Object.entries(state.seed).map(([k, s]) => k + '(' + s.status + ')').join(', ') || 'none'))
      for (const s of Object.values(state.seed)) if (s.dispatch) console.log(s.key + ': ' + s.dispatch.proof + ' — dispatch ' + s.dispatch.url + ' passed "' + s.dispatch.step + '" at ' + s.verifiedHead + '; its report is the owner\'s to judge, never this tool\'s')
      console.log('resuming: ' + (Object.entries(state.resume).map(([k, r]) => k + '@' + r.stage).join(', ') || 'none'))
      console.log('acceptance replayed: ' + (Object.keys(state.cache).join(', ') || 'none'))
    }
  } else if (cmd === 'status') {
    if (!one(o, 'runs')) throw new UsageError('status needs --runs')
    const s = status(readRuns(one(o, 'runs')), root)
    for (const r of s.rows) console.log(r.join('  '))
    console.log('acceptance agents replayable: ' + (s.acceptance.join(', ') || 'none'))
    for (const h of s.handoff) console.log('live hand-off, yours to run: ' + h)
  } else if (cmd === 'dry-run') {
    const failReview = Object.fromEntries((o['fail-review'] || []).map((x) => { const [k, n] = x.split('='); return [k, Number(n)] }))
    const findings = Array.from({ length: Number(one(o, 'findings') || 0) }, (_, i) => ({ area: 'area' + i + '/f.ts' }))
    const run = await dryRun(fs.readFileSync(o._[0], 'utf8'), { failReview, findings, block: o.block || [], quiet: false })
    console.log(run.calls.join('\n'))
    console.log('status: ' + run.result.status + '; peak concurrency in the stub: ' + run.peak)
    for (const b of run.result.bundles) console.log(b.key + ': ' + b.status)
  } else if (cmd === 'self-test') {
    await selfTest()
  } else {
    throw new UsageError('usage: orchestration.mjs render|status|dry-run|self-test (see the header)')
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e instanceof UsageError ? e.message : e.stack || String(e)); process.exit(e instanceof UsageError ? 2 : 1) })
}
