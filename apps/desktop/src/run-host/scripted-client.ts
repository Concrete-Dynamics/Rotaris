import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { millis, ok, type Clocks, type Ok } from '@rotaris/kernel';
import { type ChatMessage, type ModelClient, type ModelRequest, type StreamPart } from '@rotaris/model';
import { offersToldIn } from '@rotaris/engine';

/**
 * One call as the scripted client received it: the model it was addressed to, the agent it answered as, and the
 * system text — the role's instructions with the session's context units after them (REQ-WORKSPACE-060).
 */
export interface ScriptedCallRecord {
  readonly call: number;
  readonly who: string;
  readonly model: string;
  readonly system: string;
  /**
   * The sha256 of each image the call's messages carried, in order — what a proof compares with a user row's stored
   * digest to read that the images a prompt was sent with reached the model port (REQ-CHAT-173, REQ-NOTIFY-045's retry).
   */
  readonly images: readonly string[];
  /** The names of the tools the call offered, in listing order — what a proof reads to see a grant reach the model port. */
  readonly tools: readonly string[];
  /**
   * The `delegate` tool's description as the call offered it, or null where it was not offered — what a proof reads to see
   * the delegation catalogue the agent was told, a `delegates_to` narrowing included (OQ-229).
   */
  readonly delegateDescription: string | null;
  /**
   * The text of the call's first user message — for a continued session's fresh root, the continuation payload with its
   * artifact handoff (REQ-SESSION-115, PD-LIBRARY-003 (e)).
   */
  readonly firstUser: string;
  /** The text of the call's last user message, where a fresh root carries its continuation payload after the history (PD-ORCH-022). */
  readonly lastUser: string;
}

/**
 * THE SCRIPTED MODEL CLIENT — verification only, and the reason every proof script in this repository runs
 * without a provider, a key or a network.
 *
 * It answers the shape a real client answers (`ModelClient`) from a STEP LIST read out of the environment:
 * the script variable (`…_SCRIPT`) names the orchestrator's steps, comma-separated, one per model call, and
 * the child script variable (`…_CHILD_SCRIPT`) every child's. `glob`, `read`, `write`, `writeinfer`, `rm`, `git`, `push`, `edit`, `todo`, `plan`, `planopen`, `plandone`, `plan:<n>`, `done`, `donereplace` request a tool
 * call; `silent` ends the call with neither text nor a tool call (PD-ORCH-009's silent root); `fetch:<url>` a fetch of that URL; `readfile:<path>` a `read_file` of that path (PD-CHAT-016); `workflow:<name>` a `workflow` start of a fixed two-agent script (PD-ORCH-019); `configure:<key>=<json>` a `configure` set and `configure:<key>` its read (PD-CONFIG-014); `advisor:<question>` a consult of the advisor (PD-TOOLS-022); `switchworkspace:<path>` a `switch_workspace` call for that folder with a fixed prompt (PD-WORKSPACE-012); `continue:<persona>:<name>` a delegation taking up the newest continuation offer
 * the conversation was told (`offeredTaskId`, PD-ORCH-004 revisions 3 and 4); `wait:<ms>` holds the call that long ON THE CLOCK PORT and then
 * answers (the Overview proof needs a run longer than one token-sample period); anything else, or the end of
 * the list, answers with a short streamed reply, one delta per 120 ms so the growth tick is visible.
 *
 * Each agent keeps its own place in its list: the orchestrator, and each child by its TASK line. A resumed agent
 * (PD-ORCH-005's continue, in this process or after a relaunch) carries on with the step after the ones it had taken
 * (`resumedAt`, `takenFrom`), so a proof scripts "the resumed agent takes its next step" in one list. Each step marks its
 * place in the message it answers with — its tool call's id, or ` (scripted step <n>)` at the end of a streamed answer —
 * so a record that no longer holds every step (a later iteration's root, a compressed conversation) still says where the
 * agent stood. A call that ends with no message leaves no mark, so where the record is silent the client reads its
 * `ledger` — where each agent stood when its last call began, kept by the client before it (`StandingLedger`).
 *
 * Nothing here decides anything about a run: the loop, the permission gate and the store see exactly what they
 * would see from a model that chose the same steps, which is what keeps a proof's assertion about the product
 * rather than about the double.
 *
 * It was two hundred and fifty-seven lines in the middle of the run host's composition root, read past by
 * everyone editing the dispatch and edited by almost no one. Its interface is four dependencies: the clocks it
 * waits on, the line it writes for a proof to read back, and — optionally — `record`, which is handed every call
 * as it was received, and `ledger`, where it keeps each agent's place for the next client (absent: no ledger, and a
 * resumed agent is placed from its record alone, as before).
 *
 * `record` is the injection proof's reading of what the model port RECEIVED — the model-call capture seam `host.ts`
 * wires, compiled out of a packaged build (the variable is not named here because this comment ships in the bundle).
 * It sits in the scripted client and nowhere else, so it can only ever see a call no provider was going to answer:
 * there is no path by which it records traffic bound for a real endpoint.
 *
 * IT DOES NOT SHIP. `host.ts` builds it only behind `__ROTARIS_SEAMS__`, and with the flag false nothing references this module,
 * so rollup leaves it out of a packaged build's `run-host.js`: no configuration reaches it there, an entry naming the `scripted`
 * provider included (OQ-312, ruled 2026-10-14 under R-072: such an entry is then refused as a provider the build knows no
 * endpoint for). Its script reads still sit behind the flag on their own lines, as the seam check holds every verification read.
 * Until 2026-10-14 a packaged build read its variables, and a variable chose which tools it called and with which arguments
 * (docs/archive/defects/a-packaged-build-still-answers-the-scripted-model-clients-variables.md); after that repair it still
 * answered a `scripted` entry with a fixed one-step script until OQ-312's build removed it
 * (docs/archive/defects/a-packaged-build-answers-a-scripted-provider-entry-with-the-scripted-client.md).
 */

/** A step that answers with no assistant message, so an agent's record never shows it: a failure, a hang, a wait prefix. */
const LEAVES_NO_MESSAGE = /^(fail(:.*)?|hang|wait:\d+)$/;

/**
 * PD-ORCH-005 (the repair of the-scripted-client-restarts-its-script-for-every-run.md): the index in `script` of the step
 * an agent takes next when its request already carries `taken` steps of its own record. A continue — in the same process
 * or after a relaunch — builds a new client, and the resumed agent's first request carries its record, so the double
 * reads where the agent stood from the record rather than from a counter the old client took with it.
 *
 * One assistant message stands for each step that answered (`turn.ts` pushes exactly one per step); a step that answers
 * with none is counted as consumed wherever it falls before the last step the record shows. A fresh agent carries no
 * assistant message, so it starts from the first step exactly as before. How many such steps the agent has taken is read
 * by `takenFrom`, from the ordinal each step leaves in the record, not from how many messages the record still holds.
 */
function resumedAt(script: readonly string[], taken: number): number {
  let index = 0;
  for (let shown = 0; shown < taken && index < script.length; index += 1) {
    if (!LEAVES_NO_MESSAGE.test(script[index]!)) shown += 1;
  }
  return index;
}

/** `resumedAt`'s inverse: how many steps up to and including `index` answered with a message — the step's ordinal. */
function ordinalAt(script: readonly string[], index: number): number {
  let shown = 0;
  for (let i = 0; i <= index && i < script.length; i += 1) if (!LEAVES_NO_MESSAGE.test(script[i]!)) shown += 1;
  return shown + Math.max(0, index + 1 - script.length);
}

/*
 * The repair of fixed/the-scripted-client-counts-only-the-steps-a-resumed-record-still-shows.md. Counting a resumed record's
 * messages placed an agent too early wherever the record does not hold every step it took: a root resumed in a later
 * iteration of its run holds only that iteration's steps, where an unbroken client's counter counted every iteration's,
 * and a record the compressing pass rewrote holds only the steps it kept. So each step now leaves its ordinal — how many
 * steps that answered with a message this agent had taken, this one included, across every iteration — in the message
 * it answers with: in the tool call's id where it calls a tool (`call-<n>-s<ordinal>`, which no surface prints), and at
 * the end of its text where it only answers. The scripted compressor restates every agent's ordinal in its summary,
 * which the rebuilt conversation carries, so a record whose tagged steps were all condensed away still says where the
 * agent stood. Nothing here reaches the product's own record other than as a model's words and call ids would.
 */
const ORDINAL_IN_CALL_ID = /-s(\d+)$/;
const ORDINAL_IN_TEXT = /\(scripted step (\d+)\)/g;
const RESTATED = /^Scripted steps taken: (\{.*\})$/m;
const COMPRESSION_SUMMARY = '[Context compression]';

/** The ordinal a scripted step left in this assistant message, or `null` for a message that carries none. */
function ordinalOf(message: ChatMessage): number | null {
  let found: number | null = null;
  for (const part of message.content) {
    if (part.kind === 'tool-call') { const m = ORDINAL_IN_CALL_ID.exec(part.callId); if (m) found = Number(m[1]); }
    // The last mark in the text is the step's own: an answer can quote a tool's result, which could carry another's.
    if (part.kind === 'text') for (const m of part.text.matchAll(ORDINAL_IN_TEXT)) found = Number(m[1]);
  }
  return found;
}

/**
 * How many steps that answered with a message the agent `key` had taken when its request was built: the last ordinal
 * its record carries — in an assistant message, or restated by a compression summary — plus one for each assistant
 * message after it that carries none. A record no step marked (one an earlier build wrote) counts its messages, as
 * before.
 */
function takenFrom(messages: readonly ChatMessage[], key: string): number {
  let taken = 0;
  for (const message of messages) {
    if (message.role === 'assistant') { taken = ordinalOf(message) ?? taken + 1; continue; }
    if (message.role !== 'user') continue;
    const first = message.content[0];
    if (first?.kind !== 'text' || !first.text.startsWith(COMPRESSION_SUMMARY)) continue;
    const restated = RESTATED.exec(first.text)?.[1];
    if (restated === undefined) continue;
    try {
      const value = (JSON.parse(restated) as Record<string, unknown>)[key];
      if (typeof value === 'number') taken = value;
    } catch { /* a summary this client did not write */ }
  }
  return taken;
}

/*
 * The repair of fixed/the-scripted-client-places-a-root-resumed-before-its-first-reply-as-a-fresh-agent.md. A call that
 * ends with no message — a failure, a hang, a wait the quit cut, an answer cut mid-stream — leaves nothing in the record,
 * and the product sends a resumed agent its record and nothing else. So a root resumed in a later iteration before its
 * first reply there, whose record holds only the iteration's task, was placed as a fresh agent; and an agent whose last
 * step before a cross-client resume answered with no message took that step again. An unbroken client would have
 * carried on from its counter in both.
 *
 * No mark the double writes can reach such a record, so the client keeps the counter where the next client can read it:
 * when an agent's call begins, its entry records the script position its next call takes (every step it has taken, a
 * message-less step and a wait prefix included) over a digest of the conversation the call was handed; when the call
 * answers, the entry is cleared, since the record now carries the step's own mark. The next client reads an entry only
 * at an agent's first call, and only when the conversation it is handed begins with the one the entry was written over
 * — a resumed record, perhaps with a continue's message after it. A fresh agent whose prompt matches an entry left by a
 * call that never answered is the one reading this cannot tell from a resumed one; it is stated, not guarded.
 */

/** Where an agent stood when its last call began, kept until that call answers. */
export interface ScriptedStanding {
  /** The script position its next call takes: every step it has taken, a message-less step and a wait prefix included. */
  readonly next: number;
  /** How many conversation messages (the system text not counted) the call was handed, and their digest. */
  readonly length: number;
  readonly digest: string;
}

/**
 * The scripted client's place-keeping between clients: one entry per agent — its counter key (the orchestrator, a child by
 * its TASK line) and the digest of the message its conversation opens with.
 */
export interface StandingLedger {
  read(key: string): ScriptedStanding | undefined;
  /** `null` clears the key's entry. */
  write(key: string, standing: ScriptedStanding | null): void;
}

/** A ledger held in memory — shared between the clients of one process, gone with it. */
export function memoryLedger(): StandingLedger {
  const entries = new Map<string, ScriptedStanding>();
  return { read: (key) => entries.get(key), write: (key, standing) => { if (standing === null) entries.delete(key); else entries.set(key, standing); } };
}

/**
 * A ledger kept in one JSON file, read and written whole at every access, so a relaunch reads what the last process left.
 * A file that is missing or does not parse reads as empty; a write that fails is logged and the client goes on as if it
 * had no ledger for that call.
 */
export function fileLedger(path: string, log: (message: string) => void): StandingLedger {
  const load = (): Record<string, ScriptedStanding> => {
    try { const value: unknown = JSON.parse(readFileSync(path, 'utf8')); return value !== null && typeof value === 'object' ? value as Record<string, ScriptedStanding> : {}; } catch { return {}; }
  };
  return {
    read: (key) => { const entry = load()[key]; return entry !== undefined && typeof entry.next === 'number' && typeof entry.length === 'number' && typeof entry.digest === 'string' ? entry : undefined; },
    write: (key, standing) => {
      const entries = load();
      if (standing === null) { if (!(key in entries)) return; delete entries[key]; } else entries[key] = standing;
      try { writeFileSync(path, `${JSON.stringify(entries)}\n`); } catch (cause) { log(`scripted: the standing ledger could not be written (${String(cause)})`); }
    },
  };
}

/**
 * The digest a ledger entry is written over: each message's role and, per part, its text, its tool call's id or its tool
 * result's — what the record keeps of a message whatever a request's assembly does to the rest of it.
 */
function digestOf(messages: readonly ChatMessage[]): string {
  const hash = createHash('sha256');
  for (const message of messages) {
    hash.update(`\u0000${message.role}`);
    for (const part of message.content) {
      hash.update(`\u0001${part.kind}:`);
      if (part.kind === 'text') hash.update(part.text);
      else if (part.kind === 'tool-call' || part.kind === 'tool-result') hash.update(part.callId);
    }
  }
  return hash.digest('hex');
}

/** The conversation a request carries: its messages after the system text. */
function conversationOf(messages: readonly ChatMessage[]): readonly ChatMessage[] {
  return messages[0]?.role === 'system' ? messages.slice(1) : messages;
}

/**
 * PD-TOOLS-006 revision 6 (OQ-220): the plan the scripted coordinator's latest `todo` call left, read from that call's result
 * as the model reads it (REQ-TOOLS-147's rendered summary: `Phase <name> (<id>)`, then `  [<STATE>] <name> (<id>)`), and the
 * delegate results that came after it. A scripted delegation names the item a real coordinator would: the next open one.
 */
export interface ScriptedPlan {
  readonly phases: readonly { readonly id: string; readonly name: string; readonly tasks: readonly { readonly id: string; readonly name: string; readonly state: string }[] }[];
  /** How many delegations were admitted (their result carries a task id) since the todo result. */
  readonly admittedSince: number;
}

export function latestScriptedPlan(messages: readonly ChatMessage[]): ScriptedPlan | null {
  const results = messages.flatMap((m) => m.content.flatMap((p) => (p.kind === 'tool-result' ? [{ name: p.name, result: p.result }] : [])));
  let at = -1;
  for (let i = results.length - 1; i >= 0; i--) if (results[i]!.name === 'todo' && /^Todo state:/m.test(results[i]!.result)) { at = i; break; }
  if (at < 0) return null;
  const phases: { id: string; name: string; tasks: { id: string; name: string; state: string }[] }[] = [];
  for (const line of results[at]!.result.split('\n')) {
    const phase = /^Phase (.+) \(([0-9a-f]{8})\)$/.exec(line);
    if (phase) { phases.push({ id: phase[2]!, name: phase[1]!, tasks: [] }); continue; }
    const task = /^ {2}\[(PENDING|IN_PROGRESS|COMPLETED|ABANDONED)\] (.+?) \(([0-9a-f]{8})\)(?: — .*)?$/.exec(line);
    if (task && phases.length > 0) phases[phases.length - 1]!.tasks.push({ id: task[3]!, name: task[2]!, state: task[1]! });
  }
  const admittedSince = results.slice(at + 1).filter((r) => r.name === 'delegate' && /task_id: bg_[0-9a-f]{8}/.test(r.result)).length;
  return { phases, admittedSince };
}

/**
 * The `todo_item` a scripted delegation names: `@<k>` in its delegation-arguments entry (`…_SCRIPT_DELEGATE_ARGS`) is the k-th item (1-based) of
 * the latest plan, any other string is sent as it is, null names none; with no entry, the next open item after those the
 * admitted delegations since the plan took, or none where no plan or no such item exists.
 */
export function scriptedTodoItem(plan: ScriptedPlan | null, explicit: unknown): string | undefined {
  const items = plan?.phases.flatMap((p) => p.tasks) ?? [];
  if (explicit === null) return undefined;
  if (typeof explicit === 'string') {
    const k = /^@(\d+)$/.exec(explicit);
    return k ? items[Number(k[1]) - 1]?.id : explicit;
  }
  const open = items.filter((t) => t.state !== 'COMPLETED' && t.state !== 'ABANDONED');
  return open[plan?.admittedSince ?? 0]?.id;
}

/**
 * PD-ORCH-004 revisions 3 and 4 (verification only): the task id of the continuation offer a scripted root takes up with
 * `continue:<persona>:<name>` — the newest offer its conversation was told (a cut-off child's report, or an offers list in
 * a handoff, a first message or a continue: `offersToldIn`, the run's own reading) that none of its own `delegate` calls
 * has named in `continuation_of` yet. `null` when it holds none, and the step then answers as an unknown step does, so a
 * proof whose root was never told of an offer reads no continuation rather than one the double invented.
 */
export function offeredTaskId(messages: readonly ChatMessage[]): string | null {
  const taken = new Set<string>();
  for (const m of messages) for (const p of m.content) {
    if (p.kind !== 'tool-call' || p.name !== 'delegate') continue;
    const named = /"continuation_of":"(bg_[0-9a-f]{8})"/.exec(p.args)?.[1];
    if (named !== undefined) taken.add(named);
  }
  const open = [...offersToldIn(messages)].filter((id) => !taken.has(id));
  return open[open.length - 1] ?? null;
}

/**
 * `tool:<key>`'s arguments with every `@content_hash` value replaced by the newest `content_hash: <64 hex>` a tool result of
 * the conversation carries, newest result first (the last of a message's results before its earlier ones); left as written
 * when none does, so the gate's schema refuses it visibly.
 */
export function withLatestHash(args: unknown, messages: readonly ChatMessage[]): unknown {
  let hash: string | null = null;
  for (const m of [...messages].reverse()) {
    if (m.role !== 'tool') continue;
    for (const part of [...m.content].reverse()) {
      if (part.kind !== 'tool-result') continue;
      const all = [...part.result.matchAll(/content_hash: ([0-9a-f]{64})/g)];
      if (all.length > 0) { hash = all.at(-1)![1]!; break; }
    }
    if (hash !== null) break;
  }
  if (hash === null || args === null || typeof args !== 'object') return args;
  return Object.fromEntries(Object.entries(args as Record<string, unknown>).map(([k, v]) => [k, v === '@content_hash' ? hash : v]));
}

export function scriptedClient(c: Clocks, log: (message: string) => void, record?: (call: ScriptedCallRecord) => void, ledger?: StandingLedger): ModelClient {
  /** The clocks under a name no inner `c` shadows (the survey's `walk:<ms>` paces on it). */
  const pacing = c;
  const parse = (v: string | undefined) => (v ?? '').split(',').map((x) => x.trim()).filter((x) => x.length > 0);
  // ROTARIS_SCRIPT drives the orchestrator; ROTARIS_CHILD_SCRIPT every child (a `delegate:<persona>:<name>` step delegates).
  // Both are read behind the build-time flag on the read's own line, as every verification read is (the seam check's rule).
  const orchestratorSetting = __ROTARIS_SEAMS__ ? process.env['ROTARIS_SCRIPT'] : undefined;
  // `fresh:<script>` restarts the script at its first step even when the request carries an earlier run's record:
  // a proof that reopens a stored session and sends a new prompt drives a new run with its own script.
  const freshStart = orchestratorSetting?.startsWith('fresh:') === true;
  const orchestratorScript = freshStart ? orchestratorSetting.slice('fresh:'.length) : orchestratorSetting;
  const childScript = __ROTARIS_SEAMS__ ? process.env['ROTARIS_CHILD_SCRIPT'] : undefined;
  const loopScript = /^loop:([^:]+):(\d+)$/.exec(orchestratorScript ?? '');
  const scripts: Record<string, string[]> = { orchestrator: loopScript ? Array.from({ length: Number(loopScript[2]) }, () => loopScript[1]!) : parse(orchestratorScript), child: parse(childScript) };
  const calls: Record<string, number> = { orchestrator: 0, child: 0, summariser: 0, compressor: 0, 'loop-classifier': 0 };
  // PD-ORCH-005: the keys whose counter has been placed by the record their first call in this client carried.
  const seeded = new Set<string>();
  // `calls` is each key's position in its script as the environment names it — the ledger's unit too. The lists are never
  // changed after this: every child shares `scripts.child`, so a completed wait moves only the child's own counter past it
  // (the repair of fixed/the-scripted-clients-wait-prefix-is-spliced-out-of-the-list-every-child-shares.md).
  let call = 0;
  const TOOL_STEPS: Record<string, { name: string; args: Record<string, unknown> }> = {
    glob: { name: 'glob', args: { pattern: '**/*.md' } },
    read: { name: 'read_file', args: { path: 'README.md' } },
    // Part P: the checkpoint proof edits NOTES.md in a later launch, and the edit tool wants the file read in this process first.
    readnotes: { name: 'read_file', args: { path: 'NOTES.md' } },
    write: { name: 'write_file', args: { operation: 'create', path: 'NOTES.md', content: '# Notes\n\nWritten by the scripted agent through the gate.\n' } },
    edit: { name: 'write_file', args: { operation: 'edit', path: 'NOTES.md', old_string: 'scripted agent', new_string: 'scripted agent (edited)' } },
    // PD-TOOLS-007: a `write_file` with a path and content and NO `operation`, the call the gate reads as a create when its file
    // does not exist (`tool-shapes-proof`; the scripted `write` always named its operation, so no proof sent the shape).
    writeinfer: { name: 'write_file', args: { path: 'INFERRED.md', content: 'inferred-ok\n' } },
    rm: { name: 'terminal', args: { command: 'rm -rf build' } },
    git: { name: 'terminal', args: { command: 'git status' } },
    push: { name: 'terminal', args: { command: 'git push origin main' } },
    todo: { name: 'todo', args: { operation: 'add_phase', name: 'main' } },
    // OQ-213 (REQ-ORCH-029): a scripted coordinator that delegates more than once writes its own todo list first, as the run
    // now requires before a task's second work item. The one item is written complete, so the scripted plan leaves nothing
    // open for REQ-ORCH-075 to hold the task by: the double keeps a list without changing how its run ends.
    plan: { name: 'todo', args: { operation: 'replace', phases: [{ name: 'Scripted plan', tasks: [{ name: 'The scripted work', description: 'Delegated by the scripted coordinator.', state: 'COMPLETED' }] }] } },
    // PD-ORCH-015 (OQ-225): a plan whose last item, the report, is left PENDING — what the root of live-run finding P1 answered
    // beside — and the same plan recorded done, the step a corrected root takes in its own conversation.
    planopen: { name: 'todo', args: { operation: 'replace', phases: [{ name: 'Scripted plan', tasks: [{ name: 'The scripted work', description: 'Done by the scripted coordinator.', state: 'COMPLETED' }, { name: 'Report the scripted work', description: 'One line for the person.', state: 'PENDING' }] }] } },
    plandone: { name: 'todo', args: { operation: 'replace', phases: [{ name: 'Scripted plan', tasks: [{ name: 'The scripted work', description: 'Done by the scripted coordinator.', state: 'COMPLETED' }, { name: 'Report the scripted work', description: 'One line for the person.', state: 'COMPLETED' }] }] } },
    // A terminal call its schema refuses (a negative timeout): settled `failed` with `outcome_kind: invalid_request`, never run,
    // and filed as a `tool_error` issue (REQ-SESSION-136) — the sessions proof reads it on summary.md's Tool errors line.
    badterm: { name: 'terminal', args: { command: 'echo proof', timeout: -1 } },
  };
  return {
    async *stream(req: ModelRequest) {
      const credential = await req.resolveCredential();
      const system = req.messages[0]?.content.map((p) => (p.kind === 'text' ? p.text : '')).join('') ?? '';
      const who = /^You are the orchestrator/.test(system) ? 'orchestrator' : /summarise a finished agent transcript/i.test(system) ? 'summariser' : /^You condense an agent conversation/.test(system) ? 'compressor' : /^You classify a user request/.test(system) ? 'classifier' : /^You choose how a software agent system/.test(system) ? 'strategy' : /^You are the coordinator of a project chat/.test(system) ? 'project-chat' : /^You classify an agent conversation/.test(system) ? 'loop-classifier' : 'child';
      call += 1;
      // Part S: every child instance follows the child script from its own first call (keyed by its TASK line), so a fan-out of
      // three children each takes the same steps; a single child reads exactly as before.
      const firstUser = req.messages.find((m) => m.role === 'user')?.content.find((p) => p.kind === 'text');
      const taskName = who === 'child' && firstUser && firstUser.kind === 'text' ? /TASK: ([^\n]+)/.exec(firstUser.text)?.[1] ?? '' : '';
      const counterKey = who === 'child' ? `child:${taskName}` : who;
      const agent = who === 'orchestrator' || who === 'child';
      const conversation = conversationOf(req.messages);
      // One entry per agent and opening message, so two sessions' roots in one process do not overwrite each other's.
      const entryKey = `${counterKey} ${digestOf(conversation.slice(0, 1))}`;
      if (!seeded.has(counterKey)) {
        seeded.add(counterKey);
        const fromRecord = freshStart && who === 'orchestrator' ? 0 : resumedAt(scripts[who] ?? [], takenFrom(req.messages, counterKey));
        // Where the record is silent — no step since the last mark answered — the entry the client before this one left.
        const left = agent ? ledger?.read(entryKey) : undefined;
        const fromLedger = left !== undefined && left.length <= conversation.length && digestOf(conversation.slice(0, left.length)) === left.digest ? left.next : 0;
        calls[counterKey] = Math.max(fromRecord, fromLedger);
      }
      calls[counterKey] = (calls[counterKey] ?? 0) + 1;
      // Verification only: the model each call went to, so a proof can read a fallback or an override from the log (Part Q).
      log(`scripted model call: ${req.model.providerId}/${req.model.modelId} (${who})`);
      const firstUserText = req.messages.find((m) => m.role === 'user')?.content.map((p) => (p.kind === 'text' ? p.text : '')).join('') ?? '';
      const lastUserText = [...req.messages].reverse().find((m) => m.role === 'user')?.content.map((p) => (p.kind === 'text' ? p.text : '')).join('') ?? '';
      record?.({ call, who, model: `${req.model.providerId}/${req.model.modelId}`, system, images: req.messages.flatMap((m) => m.content.flatMap((p) => (p.kind === 'image' ? [createHash('sha256').update(Buffer.from(p.base64, 'base64')).digest('hex')] : []))), tools: (req.tools ?? []).map((t) => t.name), delegateDescription: (req.tools ?? []).find((t) => t.name === 'delegate')?.description ?? null, firstUser: firstUserText, lastUser: lastUserText });
      if (who === 'classifier') {
        // ROTARIS_INTENT_SCRIPT: <category> | garbage | timeout | reject (the two JSON rungs refused, then text) — verification only.
        const want = ((__ROTARIS_SEAMS__ ? process.env['ROTARIS_INTENT_SCRIPT'] : undefined) ?? 'moderate_feature').trim();
        if (want === 'timeout') { await new Promise<void>((resolve) => req.signal.addEventListener('abort', () => resolve(), { once: true })); yield { ok: false as const, error: { code: 'aborted' as const, headline: 'aborted', transient: false } }; return; }
        if (want === 'reject' && req.output !== undefined) { yield { ok: false as const, error: { code: 'http' as const, headline: 'response_format is not supported by this model', status: 400, transient: false } }; return; }
        const text = want === 'garbage' ? 'lol no' : want === 'reject' ? 'small_feature\nfrom the text rung' : req.output === undefined ? `${want}\nscripted` : JSON.stringify({ intent: want, confidence: 0.75, reason: 'scripted classification' });
        yield ok<StreamPart>({ kind: 'text', delta: text });
        yield ok<StreamPart>({ kind: 'usage', usage: { input: 12, output: 8 } });
        yield ok<StreamPart>({ kind: 'finish', reason: 'stop' });
        return;
      }
      if (who === 'strategy') {
        // ROTARIS_STRATEGY_SCRIPT: lead | single | orchestrator | swarm (a name never taken) | garbage — verification only (PD-ORCH-020).
        const want = ((__ROTARIS_SEAMS__ ? process.env['ROTARIS_STRATEGY_SCRIPT'] : undefined) ?? 'lead').trim();
        const text = want === 'garbage' ? 'lol no' : req.output === undefined ? `${want}\nscripted` : JSON.stringify({ strategy: want, reason: 'scripted choice' });
        yield ok<StreamPart>({ kind: 'text', delta: text });
        yield ok<StreamPart>({ kind: 'usage', usage: { input: 10, output: 6 } });
        yield ok<StreamPart>({ kind: 'finish', reason: 'stop' });
        return;
      }
      // PD-CHAT-020: deterministic side turn for the desktop driver.
      if (system.startsWith('You are answering a side question.')) {
        yield ok<StreamPart>({ kind: 'text', delta: 'A **worktree** lets you check out another branch in a separate directory. Your current files and staged changes stay where they are.' });
        yield ok<StreamPart>({ kind: 'finish', reason: 'stop' });
        return;
      }
      if (who === 'project-chat') {
        // ROTARIS_PROJECT_CHAT_SCRIPT: spawn (the ask as one session, titled) | split (two sessions and a reply) | reply | garbage
        // — verification only (PD-ORCH-024 clause 2).
        const want = ((__ROTARIS_SEAMS__ ? process.env['ROTARIS_PROJECT_CHAT_SCRIPT'] : undefined) ?? 'spawn').trim();
        const asked = /<ask>\n([\s\S]*?)\n<\/ask>/.exec(firstUserText)?.[1] ?? 'the ask';
        const spawn = (title: string, prompt: string) => ({ action: 'spawn', title, prompt, text: '' });
        const text = want === 'garbage' ? 'lol no'
          : want === 'reply' ? JSON.stringify({ actions: [{ action: 'reply', title: '', prompt: '', text: 'Scripted reply: nothing was started.' }] })
            : want === 'split' ? JSON.stringify({ actions: [{ action: 'reply', title: '', prompt: '', text: 'Scripted split: two sessions.' }, spawn('Scripted first part', `${asked} (first part)`), spawn('Scripted second part', `${asked} (second part)`)] })
              : JSON.stringify({ actions: [spawn(`Scripted: ${asked.split('\n')[0]!.slice(0, 40)}`, asked)] });
        yield ok<StreamPart>({ kind: 'text', delta: text });
        yield ok<StreamPart>({ kind: 'usage', usage: { input: 20, output: 12 } });
        yield ok<StreamPart>({ kind: 'finish', reason: 'stop' });
        return;
      }
      if (who === 'loop-classifier') {
        const want = ((__ROTARIS_SEAMS__ ? process.env['ROTARIS_LOOP_SCRIPT'] : undefined) ?? 'detected').trim();
        if (want === 'timeout') { await new Promise<void>((resolve) => req.signal.addEventListener('abort', () => resolve(), { once: true })); yield { ok: false as const, error: { code: 'aborted' as const, headline: 'aborted', transient: false } }; return; }
        const loop_detected = want !== 'clear';
        yield ok<StreamPart>({ kind: 'text', delta: JSON.stringify({ loop_detected, reason: loop_detected ? 'scripted repeated work' : 'scripted progress', corrective_message: 'Pause and reassess the current path. Choose a different concrete approach and verify its viability first.' }) });
        yield ok<StreamPart>({ kind: 'usage', usage: { input: 12, output: 12 } });
        yield ok<StreamPart>({ kind: 'finish', reason: 'stop' });
        return;
      }
      if (who === 'compressor') {
        // ROTARIS_COMPRESSOR_SCRIPT=fail — the compressing pass itself failing, so REQ-ORCH-093's "the original
        // rejection is surfaced unchanged" has a producer. Verification only.
        // Part AO: `fail-if:<text>` fails only the pass whose compressible slice mentions the text — one agent of a
        // concurrent manual pass, so REQ-MONITOR-094's per-agent listing has a producer while the others succeed.
        const compressorScript = ((__ROTARIS_SEAMS__ ? process.env['ROTARIS_COMPRESSOR_SCRIPT'] : undefined) ?? '').trim();
        const failIf = /^fail-if:(.+)$/.exec(compressorScript);
        const slice = req.messages.map((m) => m.content.map((p) => (p.kind === 'text' ? p.text : '')).join('')).join('\n');
        if (compressorScript === 'fail' || (failIf !== null && slice.includes(failIf[1]!))) {
          yield { ok: false as const, error: { code: 'http' as const, headline: 'scripted compressor failure (HTTP 500)', status: 500, transient: false } };
          return;
        }
        // Part AH: the compressing pass's scripted answer. It states the three things REQ-MONITOR-082 asks for,
        // so the proof can assert the summary reached the rebuilt conversation rather than a placeholder.
        // The last line restates where every agent this client serves stood (`takenFrom` reads it back after a resume).
        const standing = Object.fromEntries(Object.entries(calls).filter(([key, n]) => (key === 'orchestrator' || key.startsWith('child:')) && n > 0).map(([key, n]) => [key, ordinalAt(scripts[key === 'orchestrator' ? 'orchestrator' : 'child'] ?? [], n - 1)]));
        yield ok<StreamPart>({ kind: 'text', delta: ['Work performed: the scripted agent read the repository and wrote NOTES.md.', 'Findings reached: the transcript renderer draws one row per event.', 'Questions left open: none.', `Scripted steps taken: ${JSON.stringify(standing)}`].join(String.fromCharCode(10)) });
        yield ok<StreamPart>({ kind: 'usage', usage: { input: 40, output: 24 } });
        yield ok<StreamPart>({ kind: 'finish', reason: 'stop' });
        return;
      }
      // PD-TOOLS-022: the advisor's one request, recognised by its own system text; the answer names what it was handed.
      if (/^You are the advisor to an AI agent/.test(system)) {
        const asked = /<question>\n([\s\S]*?)\n<\/question>/.exec(req.messages[1]?.content.map((p) => (p.kind === 'text' ? p.text : '')).join('') ?? '')?.[1] ?? '';
        yield ok<StreamPart>({ kind: 'text', delta: `Scripted advice on "${asked}": read the failing check first, change one thing, and run it again before you report.` });
        yield ok<StreamPart>({ kind: 'usage', usage: { input: 40, output: 20 } });
        yield ok<StreamPart>({ kind: 'finish', reason: 'stop' });
        return;
      }
      if (who === 'summariser') {
        yield ok<StreamPart>({ kind: 'text', delta: JSON.stringify({ summary: 'The child carried out its task (scripted summary).', key_findings: ['scripted'], tags: ['implementation'] }) });
        yield ok<StreamPart>({ kind: 'usage', usage: { input: 20, output: 10 } });
        yield ok<StreamPart>({ kind: 'finish', reason: 'stop' });
        return;
      }
      /**
       * Domain 22 (PD-TRACE-001): the adoption assistant's interpretation, recognised by its own system text. It answers
       * from the detection quoted in the request — the first candidate, the definition pattern its shape implies, the roots
       * the detection found — so a proof drives the strip's button through the real ask, forward, dispatch and validation.
       * `ROTARIS_ADOPTION_SCRIPT` (verification only): `garbage` (no JSON), `empty` (no content, the reasoning model's
       * answer), `escape` (a root outside the workspace); unset, the answer described.
       */
      if (/^You interpret the requirements layout/.test(system)) {
        const want = ((__ROTARIS_SEAMS__ ? process.env['ROTARIS_ADOPTION_SCRIPT'] : undefined) ?? '').trim();
        log(`scripted adoption interpretation: ${want === '' ? 'first candidate' : want}`);
        const quoted = /<detection>\n([\s\S]*)\n<\/detection>/.exec(firstUserText)?.[1] ?? '{}';
        let detection: { candidates?: { id: string; prefix: string; shape: string }[]; implRoots?: string[]; testRoots?: string[] } = {};
        try { detection = JSON.parse(quoted) as typeof detection; } catch { /* answered below as no candidate */ }
        const c = detection.candidates?.[0];
        const id = c === undefined ? '' : `(${c.prefix.replace(/[^A-Za-z0-9]/g, (ch) => `\\${ch}`)}-\\d+)`;
        const pattern = c === undefined || c.shape === 'frontmatter' ? null
          : c.shape === 'bullet' ? `^\\s*[-*+]\\s+\\*\\*${id}\\*\\*` : c.shape === 'heading' ? `^#{1,6}\\s+(?:\\*\\*)?${id}` : c.shape === 'bold-line' ? `^\\*\\*${id}\\*\\*` : `^\\|\\s*(?:\\*\\*)?${id}`;
        const answer = { candidate: c?.id ?? '', id_prefix: c?.prefix ?? '', definition_pattern: pattern, impl_roots: want === 'escape' ? ['../outside'] : (detection.implRoots ?? []).slice(0, 1), test_roots: (detection.testRoots ?? []).slice(0, 1), annotation_conventions: [], notes: 'scripted interpretation' };
        const text = want === 'garbage' ? 'The store is probably docs/requirements.' : want === 'empty' ? '' : JSON.stringify(answer);
        if (text !== '') yield ok<StreamPart>({ kind: 'text', delta: text });
        yield ok<StreamPart>({ kind: 'usage', usage: { input: 30, output: 20 } });
        yield ok<StreamPart>({ kind: 'finish', reason: 'stop' });
        return;
      }
      /**
       * PD-TRACE-002 clause 3: the survey, recognised by its own system text. Stateless over the conversation it is
       * handed: with no measurement behind it, it proposes the shape the quoted detection's first candidate implies;
       * once a proposal has been measured, it finishes. `ROTARIS_SURVEY_SCRIPT` (verification only): `garbage` (prose on
       * every step), `refused` (a proposal carrying an unknown key, every time), `look` (one `list` before proposing),
       * `walk:<ms>` (four reading steps, then propose and finish, each after <ms>).
       */
      if (/^You survey a software repository/.test(system)) {
        const want = ((__ROTARIS_SEAMS__ ? process.env['ROTARIS_SURVEY_SCRIPT'] : undefined) ?? '').trim();
        const users = req.messages.filter((m) => m.role === 'user').map((m) => m.content.map((p) => (p.kind === 'text' ? p.text : '')).join(''));
        const last = users[users.length - 1] ?? '';
        log(`scripted survey step: ${want === '' ? 'propose, then finish' : want}`);
        // It improves the draft the opening quotes, as the prompt asks: the draft's stores, each given a status place.
        const quoted = /<draft>\n([\s\S]*?)\n<\/draft>/.exec(firstUserText)?.[1] ?? '{}';
        let draft: { stores?: { dir: string; definition: string; criteria: boolean }[]; identifier?: string; implRoots?: string[]; testRoots?: string[] } = {};
        try { draft = JSON.parse(quoted) as typeof draft; } catch { /* answered below with a store that reads nothing */ }
        const status = { pattern: '^\\s*(?:[-*]\\s+)?\\**Status\\**:\\**\\s*(?<status>[A-Za-z][A-Za-z ]*?)\\s*$', words: [{ word: 'Todo', delivery: 'backlog' }, { word: 'In Progress', delivery: 'running' }, { word: 'In Review', delivery: 'review' }, { word: 'Done', delivery: 'done' }, { word: 'Draft', lifecycle: 'draft' }] };
        const shape = { version: 1, stores: (draft.stores ?? [{ dir: 'docs', definition: '^(?<id>REQ-\\d+)', criteria: true }]).map((x) => ({ ...x, status })), identifier: draft.identifier ?? 'REQ-\\d+', implRoots: draft.implRoots ?? [], testRoots: draft.testRoots ?? [], obligations: 'optional', notes: 'scripted survey' };
        const c = draft.stores?.[0];
        // The opening carries the draft's own measurement; a proposal of this client's has run once it is told so.
        const measured = users.some((u) => u.startsWith('Your proposal ran.'));
        const looked = users.some((u) => u.includes('<result>'));
        // `walk:<ms>` (R-123, verification only): a survey that takes its time — two listings, a read, a search, then the
        // proposal and the finish, each step answered after <ms> on the clock port — so the strip's progress can be seen
        // and measured in the built app. Stateless as the rest: the step is the count of results already handed back.
        const walk = /^walk:(\d+)$/.exec(want);
        if (walk) {
          await new Promise<void>((resolve) => pacing.timers.after(millis(Number(walk[1])), resolve));
          const results = users.filter((u) => u.includes('<result>')).length;
          const dir = draft.stores?.[0]?.dir ?? '.';
          const file = /([\w./-]+\.md)\b/.exec(users.filter((u) => u.includes('<result>')).at(-1) ?? '')?.[1];
          const stepAnswer = measured && !/<answer>/.test(last) ? { action: 'finish' }
            : results === 0 ? { action: 'list', path: '.' }
              : results === 1 ? { action: 'list', path: dir }
                : results === 2 ? { action: 'read', path: file === undefined ? dir : (file.includes('/') ? file : `${dir}/${file}`) }
                  : results === 3 ? { action: 'grep', pattern: 'SHALL', path: dir }
                    : { action: 'propose', shape };
          yield ok<StreamPart>({ kind: 'text', delta: JSON.stringify(stepAnswer) });
          yield ok<StreamPart>({ kind: 'usage', usage: { input: 30, output: 20 } });
          yield ok<StreamPart>({ kind: 'finish', reason: 'stop' });
          return;
        }
        const answer = want === 'garbage' ? 'The requirements are probably in docs.'
          : want === 'refused' ? JSON.stringify({ action: 'propose', shape: { ...shape, write_to: 'docs/out.md' } })
            : measured && !/<answer>/.test(last) ? JSON.stringify({ action: 'finish' })
              : want === 'look' && !looked ? JSON.stringify({ action: 'list', path: c?.dir ?? '.' })
                : JSON.stringify({ action: 'propose', shape });
        yield ok<StreamPart>({ kind: 'text', delta: answer });
        yield ok<StreamPart>({ kind: 'usage', usage: { input: 30, output: 20 } });
        yield ok<StreamPart>({ kind: 'finish', reason: 'stop' });
        return;
      }
      /**
       * PD-LIBRARY-002 (ADR-0065): the improvement analyst, BOTH passes, recognised by its own system text
       * rather than by a role, because `analystSystem` is the only thing that tells them apart on the wire.
       *
       * The improvement script variable (`…_IMPROVEMENT_SCRIPT`) is what a proof drives it with — `propose` (anything else, once set),
       * `empty`, `timeout` (never answers, so the analyst's own wall-clock bound is what ends the pass),
       * `crash` (the provider refuses the credential, HTTP 401, so the collector crashes: REQ-LIBRARY-023),
       * `garbage` (text that is no JSON, on the first call and on the retry: REQ-LIBRARY-022's parse failure) —
       * the two PD-LIBRARY-005 turns into the pass's failure warning — and `wait:<ms>[:<step>]` (the pass held
       * open long enough for a surface to be read WHILE it runs). Unset means this branch does not exist: every
       * proof written before it sees the answer it always saw.
       *
       * A proposal's evidence cites a session id taken out of the request's own `considered_session_ids`,
       * and the second proposal cites one that is not there — so the attribution the analyst enforces has
       * both a case it must keep and a case it must refuse, measured in the built product.
       */
      const analystScript = ((__ROTARIS_SEAMS__ ? process.env['ROTARIS_IMPROVEMENT_SCRIPT'] : undefined) ?? '').trim();
      if (analystScript !== '' && /improvement analyst for a software workspace/.test(system)) {
        log(`scripted improvement analyst: ${analystScript}`);
        let want = analystScript;
        const held = /^wait:(\d+)(?::(.+))?$/.exec(want);
        if (held) {
          await new Promise<void>((resolve) => { const t = c.timers.after(millis(Number(held[1])), resolve); req.signal.addEventListener('abort', () => { t.cancel(); resolve(); }, { once: true }); });
          if (req.signal.aborted) { yield { ok: false as const, error: { code: 'aborted' as const, headline: 'aborted', transient: false } }; return; }
          want = held[2] ?? 'propose';
        }
        if (want === 'timeout') { await new Promise<void>((resolve) => req.signal.addEventListener('abort', () => resolve(), { once: true })); yield { ok: false as const, error: { code: 'aborted' as const, headline: 'aborted', transient: false } }; return; }
        if (want === 'crash') { yield { ok: false as const, error: { code: 'http' as const, headline: 'Unauthorized', status: 401, transient: false } }; return; }
        if (want === 'garbage') {
          yield ok<StreamPart>({ kind: 'text', delta: 'I looked at the history and have some thoughts, but not in JSON.' });
          yield ok<StreamPart>({ kind: 'usage', usage: { input: 64, output: 16 } });
          yield ok<StreamPart>({ kind: 'finish', reason: 'stop' });
          return;
        }
        const prompt = req.messages.map((m) => m.content.map((p) => (p.kind === 'text' ? p.text : '')).join('')).join('\n');
        let considered: string[] = [];
        try { considered = JSON.parse(/"considered_session_ids":(\[[^\]]*\])/.exec(prompt)?.[1] ?? '[]') as string[]; } catch { considered = []; }
        const cited = considered[0] ?? null;
        const answer = want === 'empty' ? { proposals: [] } : {
          proposals: [
            { category: 'agents_md_update', summary: 'Name the build gate in AGENTS.md', recommended_action: 'Add one line to AGENTS.md naming the gate every run must pass.', risk: 'low', evidence: [{ kind: 'session', text: 'recent sessions ended without naming a gate', source_session_id: cited }] },
            { category: 'documentation_update', summary: 'Record how this workspace is set up', recommended_action: 'Add a paragraph to README.md.', risk: 'low', evidence: [{ kind: 'session', text: 'cited from a session this pass never read', source_session_id: 'session-never-read' }] },
          ],
        };
        yield ok<StreamPart>({ kind: 'text', delta: JSON.stringify(answer) });
        yield ok<StreamPart>({ kind: 'usage', usage: { input: 64, output: 48 } });
        yield ok<StreamPart>({ kind: 'finish', reason: 'stop' });
        return;
      }
      // The agent's entry, written as its call begins and cleared when it answers (`StandingLedger`).
      const stand = (): void => { if (agent) ledger?.write(entryKey, { next: calls[counterKey] ?? 0, length: conversation.length, digest: digestOf(conversation) }); };
      const finished = (reason: 'stop' | 'other'): Ok<StreamPart> => { if (agent) ledger?.write(entryKey, null); return ok<StreamPart>({ kind: 'finish', reason }); };
      stand();
      let step = scripts[who]?.[(calls[counterKey] ?? 1) - 1] ?? 'answer';
      const wait = /^wait:(\d+)$/.exec(step);
      if (wait) {
        // The wait is a prefix on this call, not a call of its own: the step after it answers in the same call.
        await new Promise<void>((resolve) => { const t = c.timers.after(millis(Number(wait[1])), resolve); req.signal.addEventListener('abort', () => { t.cancel(); resolve(); }, { once: true }); });
        if (req.signal.aborted) { yield { ok: false as const, error: { code: 'aborted' as const, headline: 'aborted', transient: false } }; return; }
        // The wait was a step of the script: the one after it is this call's too. Only this agent's counter moves past it.
        calls[counterKey] = (calls[counterKey] ?? 0) + 1;
        step = scripts[who]?.[(calls[counterKey] ?? 1) - 1] ?? 'answer';
        stand();
      }
      // The step's ordinal among this agent's steps that answer with a message, left in the message it answers with.
      const ordinal = ordinalAt(scripts[who] ?? [], (calls[counterKey] ?? 1) - 1);
      const callId = `call-${call}-s${ordinal}`;
      const marked = (text: string) => `${text} (scripted step ${ordinal})`;
      if (step === 'fail') {
        yield { ok: false as const, error: { code: 'http' as const, headline: 'scripted failure (HTTP 400)', status: 400, transient: false } };
        return;
      }
      if (step === 'fail:context') {
        // Part AH (REQ-ORCH-093): the context-window rejection, in one of the eight phrasings `classifyFailure` knows.
        yield { ok: false as const, error: { code: 'http' as const, headline: 'scripted rejection: prompt is too long', status: 400, providerMessage: 'The maximum context length of this model is 8192 tokens; reduce the length of the messages.', transient: false } };
        return;
      }
      // Part Q's fault steps (REQ-ORCH-088/090/091/092): `fail:429[:retry-after=<s>]`, `fail:quota`, `fail:503`, `fail:401`,
      // each optionally `:only=<provider>[+<provider>…]` or `:unless-key=<key>` (below);
      // tokens:<n> — Part AH: a step that REPORTS n prompt tokens and then calls a tool so the turn goes round
      // again. REQ-MONITOR-081 prefers the provider's own figure, so this is how a scripted run crosses the
      // automatic threshold without composing a genuinely enormous conversation. Verification only.
      const tokenStep = /^tokens:(\d+)$/.exec(step);
      if (tokenStep) {
        yield ok<StreamPart>({ kind: 'text', delta: 'Working, with a large reported prompt. ' });
        if ((req.tools ?? []).some((t) => t.name === 'glob')) yield ok<StreamPart>({ kind: 'tool-call', callId, name: 'glob', argsDelta: JSON.stringify({ pattern: '**/*.md' }) });
        yield ok<StreamPart>({ kind: 'usage', usage: { input: Number(tokenStep[1]), output: 12 } });
        yield finished('other');
        return;
      }
      // `<fault>:only=<provider>[+<provider>…]`: the fault answers a call addressed to one of those providers, and a call to any
      // other answers as `answer` does — a credential refused by one provider that a model on another does not share (the
      // automatic fallback restart, REQ-NOTIFY-070, and the authentication recovery dialog's restart on a chosen model,
      // REQ-NOTIFY-074, whose restarted root takes the script from its first step again, a failed call leaving nothing in
      // its record). Verification only.
      const scoped = /^(fail:(?:429|quota|503|401)(?::retry-after=\d+)?):only=([\w+-]+)$/.exec(step);
      if (scoped) step = scoped[2]!.split('+').includes(req.model.providerId) ? scoped[1]! : 'answer';
      // `<fault>:unless-key=<key>`: the fault answers a call whose resolved credential is not that key, and the call answers as
      // `answer` does once it is — a key the user replaced through the recovery dialog's re-authentication taking effect on
      // the restarted run (REQ-NOTIFY-076). The key is a proof's fixture value, compared and never logged. Verification only.
      const keyed = /^(fail:(?:429|quota|503|401)(?::retry-after=\d+)?):unless-key=(\S+)$/.exec(step);
      if (keyed) step = credential === keyed[2] ? 'answer' : keyed[1]!;
      // `hang` streams nothing until the caller aborts (the unresponsive-model timer or the child timeout).
      const fault = /^fail:(429|quota|503|401)(?::retry-after=(\d+))?$/.exec(step);
      if (fault) {
        const retry = fault[2] === undefined ? {} : { retryAfterMs: Number(fault[2]) * 1000, retryAfter: fault[2] };
        const error = fault[1] === '429' ? { code: 'http' as const, status: 429, headline: 'scripted rate limit (HTTP 429)', providerMessage: 'Too Many Requests', transient: false, ...retry }
          : fault[1] === 'quota' ? { code: 'http' as const, status: 429, headline: 'scripted quota exhaustion (HTTP 429)', providerMessage: '{"error":{"code":"insufficient_quota","message":"You exceeded your current quota, please check your plan and billing details."}}', transient: false }
            : fault[1] === '503' ? { code: 'http' as const, status: 503, headline: 'scripted service unavailable (HTTP 503)', providerMessage: 'Service Unavailable', transient: true }
              : { code: 'http' as const, status: 401, headline: 'scripted authentication failure (HTTP 401)', providerMessage: 'Incorrect API key provided', transient: false };
        yield { ok: false as const, error };
        return;
      }
      // Part Z (REQ-CHAT-163/062): `think` streams deliberation on the reasoning channel before the answer, so the
      // streamed-reasoning ROW has a producer in a scripted run. The three provider SHAPES that carry deliberation
      // are normalised inside the AI SDK client and are proven there; this proves what the engine does with one.
      if (step === 'think') {
        yield ok<StreamPart>({ kind: 'reasoning', delta: 'Weighing the request. ' });
        yield ok<StreamPart>({ kind: 'reasoning', delta: 'Two options remain, and the second is cheaper.' });
        yield ok<StreamPart>({ kind: 'text', delta: marked('The scripted answer, after deliberating.') });
        yield ok<StreamPart>({ kind: 'usage', usage: { input: 18, output: 9 } });
        yield finished('stop');
        return;
      }
      // `think:<deltas>:<ms>` streams a LONG deliberation: that many reasoning deltas, one every <ms> on the clock port, then the
      // answer — a reasoning model's minutes of thought, which the duress live run at a68f121 streamed from two children at
      // once when the renderer threw React error 185 ("Maximum update depth exceeded") (finding D8). Verification only.
      const longThink = /^think:(\d+):(\d+)$/.exec(step);
      if (longThink) {
        for (let i = 0; i < Number(longThink[1]); i += 1) {
          if (req.signal.aborted) { yield { ok: false as const, error: { code: 'aborted' as const, headline: 'aborted', transient: false } }; return; }
          await new Promise<void>((resolve) => c.timers.after(millis(Number(longThink[2])), resolve));
          yield ok<StreamPart>({ kind: 'reasoning', delta: `Checking citation ${i + 1} against the line it names. ` });
        }
        yield ok<StreamPart>({ kind: 'text', delta: marked('The scripted answer, after a long deliberation.') });
        yield ok<StreamPart>({ kind: 'usage', usage: { input: 18, output: Number(longThink[1]) } });
        yield finished('stop');
        return;
      }
      // `silent` (fin42, PD-ORCH-009 revisions 1 and 2): the call ends `stop` with neither text nor a tool call — the root of
      // OQ-199 that read and then wrote nothing, which the run asks once more for an answer. Its step pushes an empty assistant
      // message (`turn.ts`), so it is not one of `LEAVES_NO_MESSAGE`; the message carries no mark. Verification only.
      if (step === 'silent') {
        yield ok<StreamPart>({ kind: 'usage', usage: { input: 12, output: 0 } });
        yield finished('stop');
        return;
      }
      if (step === 'hang') {
        await new Promise<void>((resolve) => { if (req.signal.aborted) resolve(); else req.signal.addEventListener('abort', () => resolve(), { once: true }); });
        yield { ok: false as const, error: { code: 'aborted' as const, headline: 'aborted', transient: false } };
        return;
      }
      // delegate:<persona>:<name>[:after|:followup] — `after` depends on the last task id a tool result reported; `followup`
      // follows that child up (PD-TOOLS-006 revision 3's `session_id`, PD-ORCH-005 clause 22) with a task of its own,
      // `FOLLOW-UP: <name>`, and no `depends_on`. Further arguments for a
      // named delegation come from ROTARIS_SCRIPT_DELEGATE_ARGS by task name (a JSON map), in the shape of the artifact map
      // below: PD-TOOLS-006 revision 5's proof attaches artifacts (`attach_artifacts`). Verification only.
      const delegate = /^delegate:([a-z-]+):([^:]+)(:after|:followup)?$/.exec(step);
      if (delegate && (req.tools ?? []).some((t) => t.name === 'delegate')) {
        const lastId = delegate[3] ? [...req.messages].reverse().flatMap((m) => [...m.content] as { kind: string; result?: string }[]).map((p) => (p.kind === 'tool-result' && p.result ? /task_id: (bg_[0-9a-f]{8})/.exec(p.result)?.[1] : undefined)).find((x) => x !== undefined) : undefined;
        let extra: Record<string, unknown> = {};
        try {
          const map = JSON.parse((__ROTARIS_SEAMS__ ? process.env['ROTARIS_SCRIPT_DELEGATE_ARGS'] : undefined) ?? '{}') as Record<string, unknown>;
          const named = map[delegate[2]!];
          if (named !== null && typeof named === 'object' && !Array.isArray(named)) extra = named as Record<string, unknown>;
        } catch { extra = {}; }
        // PD-TOOLS-006 revision 6 (OQ-220): after a `todo` call, the delegation names the item it serves, as the run requires
        // of a coordinator that keeps a list (`scriptedTodoItem`); an entry's `todo_item` overrides it.
        const { todo_item: explicitItem, ...rest } = extra;
        const item = scriptedTodoItem(latestScriptedPlan(req.messages), 'todo_item' in extra ? explicitItem : undefined);
        if (delegate[3] === ':followup') {
          yield ok<StreamPart>({ kind: 'text', delta: `Following up ${delegate[2]}. ` });
          yield ok<StreamPart>({ kind: 'tool-call', callId, name: 'delegate', argsDelta: JSON.stringify({ persona: delegate[1], task_name: delegate[2], task: `FOLLOW-UP: ${delegate[2]}\nOne more question about the work you reported.`, ...(lastId ? { session_id: lastId } : {}) }) });
          yield ok<StreamPart>({ kind: 'usage', usage: { input: 30, output: 12 } });
          yield finished('other');
          return;
        }
        yield ok<StreamPart>({ kind: 'text', delta: `Delegating to ${delegate[1]}. ` });
        yield ok<StreamPart>({ kind: 'tool-call', callId, name: 'delegate', argsDelta: JSON.stringify({ persona: delegate[1], task_name: delegate[2], task: `TASK: ${delegate[2]}\nEXPECTED OUTCOME: done\nMUST DO: use your tools\nMUST NOT DO: nothing else\nCONTEXT: scripted`, ...(lastId ? { depends_on: [lastId] } : {}), ...rest, ...(item === undefined ? {} : { todo_item: item }) }) });
        yield ok<StreamPart>({ kind: 'usage', usage: { input: 30, output: 12 } });
        yield finished('other');
        return;
      }
      // continue:<persona>:<name> — PD-ORCH-004 revisions 3 and 4: the root takes up the newest open continuation offer it
      // was told of (`offeredTaskId`), a delegation naming the cut-off child in `continuation_of` with a brief of its own
      // (revision 5). With no offer told, it answers instead. Verification only.
      const continuation = /^continue:([a-z-]+):([^:]+)$/.exec(step);
      const offered = continuation && (req.tools ?? []).some((t) => t.name === 'delegate') ? offeredTaskId(req.messages) : null;
      if (continuation && offered !== null) {
        yield ok<StreamPart>({ kind: 'text', delta: `Continuing ${offered} with ${continuation[1]}. ` });
        yield ok<StreamPart>({ kind: 'tool-call', callId, name: 'delegate', argsDelta: JSON.stringify({ persona: continuation[1], task_name: continuation[2], task: `TASK: ${continuation[2]}\nEXPECTED OUTCOME: done\nMUST DO: finish the work ${offered} was cut off in\nMUST NOT DO: nothing else\nCONTEXT: scripted continuation`, continuation_of: offered }) });
        yield ok<StreamPart>({ kind: 'usage', usage: { input: 30, output: 12 } });
        yield finished('other');
        return;
      }
      // artifact:<tool>[:<key>] — Part Y's proof: one of the three artifact tools, with arguments taken from
      // ROTARIS_SCRIPT_ARTIFACT_ARGS by key (a JSON map) or the defaults below. Verification only.
      const artifactStep = /^artifact:(artifact_write|artifact_read|artifact_list)(?::([\w-]+))?$/.exec(step);
      if (artifactStep) {
        const toolName = artifactStep[1]!;
        if ((req.tools ?? []).some((t) => t.name === toolName)) {
          let scripted: Record<string, unknown> = {};
          try { scripted = JSON.parse((__ROTARIS_SEAMS__ ? process.env['ROTARIS_SCRIPT_ARTIFACT_ARGS'] : undefined) ?? '{}') as Record<string, unknown>; } catch { scripted = {}; }
          const key = artifactStep[2] ?? toolName;
          const fallback = toolName === 'artifact_write'
            ? { slug: 'scripted-plan', title: 'The scripted plan', body: 'The first line of the scripted body.\n\nA second paragraph with `code` and **bold**.', tags: ['research'] }
            : toolName === 'artifact_read' ? { id_or_slug: 'scripted-plan' } : {};
          const args = key in scripted ? scripted[key] : fallback;
          yield ok<StreamPart>({ kind: 'text', delta: `Calling ${toolName}. ` });
          yield ok<StreamPart>({ kind: 'tool-call', callId, name: toolName, argsDelta: JSON.stringify(args) });
          yield ok<StreamPart>({ kind: 'usage', usage: { input: 30, output: 12 } });
          yield finished('other');
          return;
        }
        log(`scripted: the step ${step} names no callable tool (the listing holds ${(req.tools ?? []).map((t) => t.name).join(', ')}); answering instead`);
      }
      // terminal:<key> — PD-LIBRARY-001's proof: one `terminal` call, with the arguments taken from
      // ROTARIS_SCRIPT_TERMINAL_ARGS by key (a JSON map) or the `git status` default below. Verification only,
      // in the shape of the artifact and MCP argument maps above: the proof needs a child that runs ordered
      // terminal commands whose exit statuses the command ledger can record, and the scripted dialect had no
      // deterministic terminal step.
      const terminalStep = /^terminal:([\w-]+)$/.exec(step);
      if (terminalStep) {
        if ((req.tools ?? []).some((t) => t.name === 'terminal')) {
          let scripted: Record<string, unknown> = {};
          try { scripted = JSON.parse((__ROTARIS_SEAMS__ ? process.env['ROTARIS_SCRIPT_TERMINAL_ARGS'] : undefined) ?? '{}') as Record<string, unknown>; } catch { scripted = {}; }
          const key = terminalStep[1]!;
          const args = key in scripted ? scripted[key] : { command: 'git status' };
          yield ok<StreamPart>({ kind: 'text', delta: `Running the terminal command for ${key}. ` });
          yield ok<StreamPart>({ kind: 'tool-call', callId, name: 'terminal', argsDelta: JSON.stringify(args) });
          yield ok<StreamPart>({ kind: 'usage', usage: { input: 30, output: 12 } });
          yield finished('other');
          return;
        }
        log(`scripted: the step ${step} names no callable tool (the listing holds ${(req.tools ?? []).map((t) => t.name).join(', ')}); answering instead`);
      }
      // tool:<key> — one call of any tool the agent holds, its `{ name, args }` taken from ROTARIS_SCRIPT_TOOL_ARGS by key (a JSON
      // map). An argument whose value is the string `@content_hash` is sent as the newest `content_hash: <64 hex>` a tool result
      // of this conversation carries (haet_read's header, a haet_edit success), as a model copies the hash it was handed. The
      // edits proof (N52) drives write_file's edit and insert and haet_edit over a CRLF file through it. Verification only.
      const toolStep = /^tool:([\w-]+)$/.exec(step);
      if (toolStep) {
        let scripted: Record<string, unknown> = {};
        try { scripted = JSON.parse((__ROTARIS_SEAMS__ ? process.env['ROTARIS_SCRIPT_TOOL_ARGS'] : undefined) ?? '{}') as Record<string, unknown>; } catch { scripted = {}; }
        const entry = scripted[toolStep[1]!] as { name?: unknown; args?: unknown } | undefined;
        const name = typeof entry?.name === 'string' ? entry.name : null;
        if (name !== null && (req.tools ?? []).some((t) => t.name === name)) {
          const args = withLatestHash(entry?.args, req.messages);
          yield ok<StreamPart>({ kind: 'text', delta: `Calling ${name} for ${toolStep[1]}. ` });
          yield ok<StreamPart>({ kind: 'tool-call', callId, name, argsDelta: JSON.stringify(args) });
          yield ok<StreamPart>({ kind: 'usage', usage: { input: 30, output: 12 } });
          yield finished('other');
          return;
        }
        log(`scripted: the step ${step} names ${name === null ? 'no entry in the tool steps\' arguments' : `'${name}', which is not callable here`} (the listing holds ${(req.tools ?? []).map((t) => t.name).join(', ')}); answering instead`);
      }
      // ask[:<key>] — Part AC's step: one `ask_questions` call, with the steps taken from ROTARIS_SCRIPT_QUESTIONS by
      // key (a JSON map) or the two-step default below. Verification only.
      const askStep = /^ask(?::([\w-]+))?$/.exec(step);
      if (askStep) {
        if ((req.tools ?? []).some((t) => t.name === 'ask_questions')) {
          let scripted: Record<string, unknown> = {};
          try { scripted = JSON.parse((__ROTARIS_SEAMS__ ? process.env['ROTARIS_SCRIPT_QUESTIONS'] : undefined) ?? '{}') as Record<string, unknown>; } catch { scripted = {}; }
          const key = askStep[1] ?? 'ask';
          const fallback = {
            steps: [
              { id: 'scope', title: 'Which scope should this change cover?', description: 'Pick the narrowest that still solves the problem.', options: [{ label: 'This file only' }, { label: 'The whole package', description: 'Slower, but consistent.' }] },
              { id: 'notes', title: 'Anything else the agent should know?', options: [], allow_freeform: true },
            ],
          };
          const args = key in scripted ? scripted[key] : fallback;
          yield ok<StreamPart>({ kind: 'text', delta: 'Asking the user. ' });
          yield ok<StreamPart>({ kind: 'tool-call', callId, name: 'ask_questions', argsDelta: JSON.stringify(args) });
          yield ok<StreamPart>({ kind: 'usage', usage: { input: 30, output: 12 } });
          yield finished('other');
          return;
        }
        log(`scripted: the step ${step} names no callable tool (the listing holds ${(req.tools ?? []).map((t) => t.name).join(', ')}); answering instead`);
      }
      // mcp:<server>.<tool> — the MCP proof's step: the callable name after `.` (a renamed tool by its replacement name); fixed arguments per tool.
      const mcpStep = /^mcp:([^.]+)\.(.+)$/.exec(step);
      if (mcpStep) {
        const toolName = mcpStep[2]!;
        if ((req.tools ?? []).some((t) => t.name === toolName)) {
          // ROTARIS_SCRIPT_MCP_ARGS: a JSON map from callable name to the arguments the scripted agent sends (Part T's proof; verification only).
          let scripted: Record<string, unknown> = {};
          try { scripted = JSON.parse((__ROTARIS_SEAMS__ ? process.env['ROTARIS_SCRIPT_MCP_ARGS'] : undefined) ?? '{}') as Record<string, unknown>; } catch { scripted = {}; }
          // A renamed or prefixed fixture tool (`beta_echo`, `gamma_slow`) takes its original's arguments: since the gate checks
          // an MCP call against the advertised input schema (REQ-TOOLS-032, live-run finding G3), `{}` for an `echo` is refused.
          const original = toolName.replace(/^.*_(?=(echo|slow)$)/, '');
          const args = toolName in scripted ? scripted[toolName] : original === 'echo' ? { text: 'hello from the scripted agent' } : original === 'slow' ? { ms: 4_000 } : {};
          yield ok<StreamPart>({ kind: 'text', delta: `Calling ${toolName} on ${mcpStep[1]}. ` });
          yield ok<StreamPart>({ kind: 'tool-call', callId, name: toolName, argsDelta: JSON.stringify(args) });
          yield ok<StreamPart>({ kind: 'usage', usage: { input: 30, output: 12 } });
          yield finished('other');
          return;
        }
        log(`scripted: the step ${step} names no callable tool (the listing holds ${(req.tools ?? []).map((t) => t.name).join(', ')}); answering instead`);
      }
      // reads4:varied | reads4:same — ONE step with four `read_file` calls, of four different files or of the same file four
      // times, behind a single sentence (fin32, PD-ORCH-016: `part-h-proof`'s raw-count fallback launches). Each other step
      // speaks "Calling read_file." before its one call, which is REQ-ORCH-104's message limb on its own, so four such steps
      // could never show the tool limb alone. Verification only.
      const reads = /^reads4:(varied|same)$/.exec(step);
      if (reads && (req.tools ?? []).some((t) => t.name === 'read_file')) {
        const paths = reads[1] === 'varied' ? ['README.md', 'NOTES.md', 'docs/a.md', 'docs/b.md'] : ['README.md', 'README.md', 'README.md', 'README.md'];
        yield ok<StreamPart>({ kind: 'text', delta: `Reading ${reads[1] === 'varied' ? 'four files' : 'one file four times'}. ` });
        for (const [i, path] of paths.entries()) yield ok<StreamPart>({ kind: 'tool-call', callId: `${callId}-${i}`, name: 'read_file', argsDelta: JSON.stringify({ path }) });
        yield ok<StreamPart>({ kind: 'usage', usage: { input: 30, output: 24 } });
        yield finished('other');
        return;
      }
      // readreorder — OQ-364's proof (`part-h-proof`'s `loop-reordered` launch, REQ-ORCH-101): one `read_file` value,
      // `{ path: 'README.md', offset: 1 }`, its keys written path first on two calls and offset first on the third, repeating
      // (A, A, B) by this agent's position in its script. Never a strict alternation: the build before OQ-364 already read one
      // as a width-2 cycle at the sixth call. Driven by `ROTARIS_SCRIPT=loop:readreorder:20`. Verification only.
      if (step === 'readreorder' && (req.tools ?? []).some((t) => t.name === 'read_file')) {
        const position = (calls[counterKey] ?? 1) - 1;
        const argsText = position % 3 === 2 ? JSON.stringify({ offset: 1, path: 'README.md' }) : JSON.stringify({ path: 'README.md', offset: 1 });
        yield ok<StreamPart>({ kind: 'text', delta: 'Calling read_file. ' });
        yield ok<StreamPart>({ kind: 'tool-call', callId, name: 'read_file', argsDelta: argsText });
        yield ok<StreamPart>({ kind: 'usage', usage: { input: 30, output: 12 } });
        yield finished('other');
        return;
      }
      // plan:<n> — PD-TOOLS-006 revision 6 (OQ-220): a todo list of n open items, which the delegations after it name in turn;
      // `done` completes every open item of the latest list, so REQ-ORCH-075 holds the task by none of them. Since PD-TOOLS-006
      // revision 7 (OQ-249) an admitted delegation marks its item IN_PROGRESS, and REQ-TOOLS-146 restored an IN_PROGRESS task
      // over a `replace`, so `done` was changed to send one `update` per open item. It was one `replace` writing every item
      // COMPLETED until then. Since PD-TOOLS-008 revision 3 (OQ-255) a `replace` closes a delegated item once its child has
      // ended, so a model may close either way: `done` keeps the per-item updates, and `donereplace` below is the one-replace
      // close.
      // `donereplace` — PD-TOOLS-008 revision 3 (OQ-255): that one `replace` again, the latest list re-sent whole by its ids with
      // every task COMPLETED, the close a model usually writes; once the delegations' children have ended it closes their items.
      // A proof scripts it after a wait long enough for them to end (`wait:<ms>,donereplace`).
      const planSteps = /^plan:(\d+)$/.exec(step);
      const latest = step === 'done' ? latestScriptedPlan(req.messages) : null;
      const open = latest ? latest.phases.flatMap((p) => p.tasks).filter((t) => t.state !== 'COMPLETED' && t.state !== 'ABANDONED') : [];
      if (latest && open.length > 0 && (req.tools ?? []).some((t) => t.name === 'todo')) {
        yield ok<StreamPart>({ kind: 'text', delta: 'Calling todo. ' });
        for (const [i, t] of open.entries()) yield ok<StreamPart>({ kind: 'tool-call', callId: open.length === 1 ? callId : `${callId}-${i}`, name: 'todo', argsDelta: JSON.stringify({ operation: 'update', task_id: t.id, state: 'COMPLETED' }) });
        yield ok<StreamPart>({ kind: 'usage', usage: { input: 30, output: 12 } });
        yield finished('other');
        return;
      }
      const closing = step === 'donereplace' ? latestScriptedPlan(req.messages) : null;
      const dynamic = planSteps
        ? { name: 'todo', args: { operation: 'replace', phases: [{ name: 'Scripted plan', tasks: Array.from({ length: Number(planSteps[1]) }, (_, i) => ({ name: `Scripted item ${i + 1}`, description: 'Delegated by the scripted coordinator.', state: 'PENDING' })) }] } }
        : closing
          ? { name: 'todo', args: { operation: 'replace', phases: closing.phases.map((p) => ({ id: p.id, name: p.name, tasks: p.tasks.map((t) => ({ id: t.id, name: t.name, state: 'COMPLETED' })) })) } }
          : null;
      // configure:<key>=<json> — a `configure` set of that key in the workspace scope; configure:<key> — its read (PD-CONFIG-014).
      // fetch:<url> — everything after the first `fetch:` is the URL (the fetch proof's step). readfile:<path> — a `read_file` of
      // that path, the skills proof's agent read of a catalogued SKILL.md (PD-CHAT-016).
      const tool = dynamic ?? (step.startsWith('fetch:') ? { name: 'fetch', args: { url: step.slice('fetch:'.length) } }
        : step.startsWith('readfile:') ? { name: 'read_file', args: { path: step.slice('readfile:'.length) } }
        : step.startsWith('configure:') ? configureStep(step.slice('configure:'.length))
        // advisor:<question> — a consult of the advisor with that question (PD-TOOLS-022).
        : step.startsWith('advisor:') ? { name: 'advisor', args: { question: step.slice('advisor:'.length) } }
        // switchworkspace:<path> — a `switch_workspace` call for that folder, carrying a fixed prompt (PD-WORKSPACE-012).
        : step.startsWith('switchworkspace:') ? { name: 'switch_workspace', args: { path: step.slice('switchworkspace:'.length), prompt: 'Carry on in the new workspace.' } }
        // PD-ORCH-019: `workflow:<name>` starts a workflow whose script runs two agents one after another and returns both reports.
        : step.startsWith('workflow:') ? { name: 'workflow', args: { action: 'start', name: step.slice('workflow:'.length), script: "await phase('First'); const a = await agent('TASK: workflow step one', { name: 'wf-one' }); await phase('Second'); const b = await agent('TASK: workflow step two', { name: 'wf-two' }); return { a, b };" } }
        : TOOL_STEPS[step]);
      if (tool && (req.tools ?? []).some((t) => t.name === tool.name)) {
        yield ok<StreamPart>({ kind: 'text', delta: `Calling ${tool.name}. ` });
        yield ok<StreamPart>({ kind: 'tool-call', callId, name: tool.name, argsDelta: JSON.stringify(tool.args) });
        yield ok<StreamPart>({ kind: 'usage', usage: { input: 30, output: 12 } });
        yield finished('other');
        return;
      }
      const last = req.messages.filter((m) => m.role === 'tool').at(-1)?.content[0];
      const seen = last && last.kind === 'tool-result' ? ` The last tool said: "${last.result.slice(0, 60).replace(/\s+/g, ' ')}".` : '';
      const first = req.messages.find((m) => m.role === 'user')?.content.find((p) => p.kind === 'text');
      const task = first && first.kind === 'text' ? first.text : '';
      const words = `I read your request — "${task.slice(0, 60)}" — and this is the scripted reply from the run loop.${seen}`.split(' ');
      // The mark rides on the last word, so the reply streams in exactly as many deltas as before.
      words[words.length - 1] = marked(words[words.length - 1]!);
      for (const w of words) {
        if (req.signal.aborted) { yield { ok: false as const, error: { code: 'aborted' as const, headline: 'aborted', transient: false } }; return; }
        await new Promise<void>((resolve) => c.timers.after(millis(120), resolve));
        yield ok<StreamPart>({ kind: 'text', delta: `${w} ` });
      }
      yield ok<StreamPart>({ kind: 'usage', usage: { input: 24, output: words.length } });
      yield finished('stop');
    },
  };
}

/** PD-CONFIG-014: `configure:<key>=<json>` sets the key (a value that is not JSON is taken as a string); `configure:<key>` reads it. */
function configureStep(rest: string): { name: string; args: Record<string, unknown> } {
  const eq = rest.indexOf('=');
  if (eq < 0) return { name: 'configure', args: { operation: 'read', setting: rest } };
  const raw = rest.slice(eq + 1);
  let value: unknown;
  try { value = JSON.parse(raw); } catch { value = raw; }
  return { name: 'configure', args: { operation: 'set', setting: rest.slice(0, eq), value } };
}
