import type { CommandKind, CommandRequest } from './commands.js';
import type { InboundToolName } from './inbound.js';

/**
 * THE INBOUND LEDGER — every way the desktop reaches the product, and what the inbound surface does about it (R-135).
 *
 * The inbound surface is closed on purpose (REQ-MCP-123/124/130): it serves six tools (four of the run, two of the
 * project chat), and a start carries a prompt and, for a follow-up, the caller's own handle. A closed surface drifts
 * silently: a feature lands on the desktop, nobody asks whether an external agent should reach it, and the surface
 * falls behind with no record that the question was ever put. This module is that record.
 *
 * It holds one disposition per **command family**, one per **`session.*` command** (the run-level commands, where a
 * family-wide answer would hide the cases worth deciding), and one per **field of `session.start`**. The three maps are
 * typed against `CommandRequestSchema`, so a new family, a new session command or a new start field fails `pnpm
 * typecheck` until its row is written. The row is the evaluation `AGENTS.md`'s definition of done asks for.
 *
 * Three dispositions:
 *
 * - `served`: reachable through the named tool.
 * - `withheld`: deliberately unreachable, with the requirement that says so.
 * - `open`: a candidate nobody has ruled. Widening the surface displaces REQ-MCP-123 or REQ-MCP-124, so it is a product
 *   directive and the owner's to decide (`docs/product/README.md`); the row keeps the question visible until then.
 *
 * This module decides nothing about the surface itself: `inbound.ts` holds the tools and their schemas, and
 * `inbound-ledger.test.ts` holds the two to each other.
 */

export type InboundDisposition =
  | { readonly disposition: 'served'; readonly via: InboundToolName }
  | { readonly disposition: 'withheld'; readonly cite: string; readonly reason: string }
  | { readonly disposition: 'open'; readonly since: string; readonly question: string };

const withheld = (cite: string, reason: string): InboundDisposition => ({ disposition: 'withheld', cite, reason });
const open = (question: string): InboundDisposition => ({ disposition: 'open', since: 'R-135', question });

/** A command's family: the part before its first dot, or the whole kind for the two bare ones. */
export type CommandFamily<K extends string = CommandKind> = K extends `${infer F}.${string}` ? F : K;
export type SessionCommandKind = Extract<CommandKind, `session.${string}`>;
export type SessionStartField = Exclude<keyof Extract<CommandRequest, { kind: 'session.start' }>, 'kind'>;

const DESKTOP_ONLY = 'the desktop’s own interface; an external agent drives the run and nothing else';
const NO_CAPABILITY = 'nothing reachable through the surface reads a file, runs a command, touches Git, returns a credential or manages MCP servers';
const A_PERSON_ANSWERS = 'answered by a person at the desktop, never by the calling agent';

/** Every family but `session`, whose commands are ruled one at a time below. */
export const INBOUND_FAMILY_LEDGER = {
  shell: withheld('REQ-MCP-123', DESKTOP_ONLY),
  theme: withheld('REQ-MCP-123', DESKTOP_ONLY),
  prefs: withheld('REQ-MCP-123', DESKTOP_ONLY),
  composer: withheld('REQ-MCP-123', DESKTOP_ONLY),
  sideChat: withheld('REQ-MCP-123', DESKTOP_ONLY), // PD-CHAT-020
  window: withheld('REQ-MCP-123', DESKTOP_ONLY),
  notice: withheld('REQ-MCP-123', DESKTOP_ONLY),
  onboarding: withheld('REQ-MCP-123', DESKTOP_ONLY),
  projectInit: withheld('REQ-MCP-123', DESKTOP_ONLY),
  // PD-SHELL-020 (R-147), evaluated: `update.about` and `diagnostics.capture` stay desktop-only (`withheld`, REQ-MCP-123).
  update: withheld('REQ-MCP-123', DESKTOP_ONLY),
  diagnostics: withheld('REQ-MCP-123', DESKTOP_ONLY),
  confinement: withheld('REQ-MCP-124', 'the sandbox is the open desktop session’s, and a caller neither sets nor inspects it'),
  // PD-CONFIG-015 revision 2 §6, evaluated: `permissions.modes` is Settings › Permissions' read of the gate, desktop-only.
  permissions: withheld('REQ-MCP-124', 'the permission modes are the open desktop’s, and a caller neither sets nor inspects them'),
  inbound: withheld('REQ-MCP-120', 'the user turns the surface on; nothing reachable through it may'),
  acp: withheld('PD-MCP-006', 'the user switches the ACP surface on at the desktop; no caller of this surface may'),
  artifacts: withheld('REQ-MCP-130', NO_CAPABILITY),
  repository: withheld('REQ-MCP-130', NO_CAPABILITY),
  git: withheld('REQ-MCP-130', NO_CAPABILITY),
  // PD-GIT-004 and PD-ORCH-025 (R-143), evaluated: no command is added; a run the surface started holds `enter_worktree`, `exit_worktree` and `start_session` like any run, under the mode, and the caller names no tree, branch or session.
  worktree: withheld('REQ-MCP-130', NO_CAPABILITY),
  checkpoints: withheld('REQ-MCP-130', NO_CAPABILITY),
  terminal: withheld('REQ-MCP-130', NO_CAPABILITY),
  // PD-WORKSPACE-012 (R-140), evaluated: a run the surface started holds `switch_workspace` like any run, and the person at the desktop approves each call; the caller names no folder.
  // PD-SESSION-006 (R-149), evaluated: `workspace.storeStatus` stays desktop-only (`withheld`, REQ-MCP-124).
  workspace: withheld('REQ-MCP-124', 'the workspace is the open one, and a caller cannot choose, back up or restore one'),
  // PD-CONFIG-015 (R-148), evaluated: no command family is added; per-role permission edits travel through the existing desktop `config.save` command, which stays withheld (REQ-MCP-124).
  config: withheld('REQ-MCP-124', 'configuration decides a run’s permissions and models, which a caller never sets'),
  hooks: withheld('REQ-MCP-124', 'a hook decision changes what a run may execute'),
  playbooks: withheld('REQ-MCP-123', DESKTOP_ONLY),
  skills: withheld('REQ-MCP-130', NO_CAPABILITY),
  prompts: withheld('REQ-MCP-126', 'the queue would be a second run waiting on the first, which the surface never holds'),
  improvements: withheld('REQ-MCP-123', 'an improvement run is started and reviewed at the desktop'),
  requirements: withheld('REQ-MCP-123', 'the board releases its own runs at the desktop'),
  initialization: withheld('REQ-MCP-123', DESKTOP_ONLY),
  providers: withheld('REQ-MCP-130', NO_CAPABILITY),
  provider: withheld('REQ-MCP-130', NO_CAPABILITY),
  reauth: withheld('REQ-MCP-130', NO_CAPABILITY),
  authRecovery: withheld('REQ-MCP-130', NO_CAPABILITY),
  dictation: withheld('REQ-MCP-130', NO_CAPABILITY),
  // PD-WORKSPACE-013 (R-152), evaluated: no command is added; the raster's one row action presses the existing `mcp.setup`, which this row already withholds.
  mcp: withheld('REQ-MCP-130', NO_CAPABILITY),
  // PD-ORCH-024 clause 7: the chat's two commands are its two tools, `projectChat.post` and `projectChat.read`.
  projectChat: { disposition: 'served', via: 'rotaris_project_chat_post' },
  approval: withheld('REQ-MCP-125', A_PERSON_ANSWERS),
  pause: withheld('REQ-MCP-125', A_PERSON_ANSWERS),
} as const satisfies Record<Exclude<CommandFamily, 'session'>, InboundDisposition>;

/** The run-level commands, one row each. */
export const INBOUND_SESSION_LEDGER = {
  'session.start': { disposition: 'served', via: 'rotaris_start_run' },
  'session.list': withheld('REQ-MCP-123', 'a caller reads the run it started by its handle; the desktop’s other sessions are not its to see'),
  /** PD-MCP-005 clause 1: a follow-up into the caller's own ended run, named by `rotaris_start_run`'s `run`. */
  'session.prompt': { disposition: 'served', via: 'rotaris_start_run' },
  /** PD-MCP-005 clause 2: stop, plus pause and root steering via rotaris_control_run (PD-MCP-007). */
  'session.control': { disposition: 'served', via: 'rotaris_stop_run' },
  'session.retry': withheld('REQ-MCP-123', 'retrying a failed run is a start the surface does not serve; a caller starts a new one'),
  'session.continue': { disposition: 'served', via: 'rotaris_control_run' },
  'session.planDecision': withheld('REQ-MCP-125', A_PERSON_ANSWERS),
  'session.planEdit': withheld('REQ-MCP-125', A_PERSON_ANSWERS),
  'session.planRearm': withheld('REQ-MCP-125', A_PERSON_ANSWERS),
  'session.chooseNextModel': withheld('REQ-MCP-124', 'the model is the open desktop session’s choice'),
  'session.overrideNextRun': withheld('REQ-MCP-124', 'the model, persona and strategy are the open desktop session’s choice'),
  'session.delete': withheld('REQ-MCP-130', NO_CAPABILITY),
  'session.export': withheld('REQ-MCP-130', NO_CAPABILITY),
  'session.exportTrajectory': withheld('REQ-MCP-130', NO_CAPABILITY),
  'session.readAttachment': withheld('REQ-MCP-130', NO_CAPABILITY),
  'session.openLog': withheld('REQ-MCP-130', NO_CAPABILITY),
  'session.revealFiles': withheld('REQ-MCP-130', NO_CAPABILITY),
  'session.newId': withheld('REQ-MCP-123', DESKTOP_ONLY),
  'session.resume': withheld('REQ-MCP-123', DESKTOP_ONLY),
  'session.focusFromNotice': withheld('REQ-MCP-123', DESKTOP_ONLY),
  'session.focusReady': withheld('REQ-MCP-123', DESKTOP_ONLY),
  'session.subscribe': withheld('REQ-MCP-123', DESKTOP_ONLY),
  'session.unsubscribe': withheld('REQ-MCP-123', DESKTOP_ONLY),
  'session.release': withheld('REQ-MCP-123', DESKTOP_ONLY),
  'session.reconcile': withheld('REQ-MCP-123', DESKTOP_ONLY),
  'session.pageOlder': withheld('REQ-MCP-123', DESKTOP_ONLY),
  'session.repair': withheld('REQ-MCP-123', DESKTOP_ONLY),
} as const satisfies Record<SessionCommandKind, InboundDisposition>;

/**
 * What a desktop start may carry, one row per field. A `withheld` field here is one `rotaris_start_run` refuses by
 * name, so it stands in `INBOUND_FORBIDDEN_FIELDS` too; the test holds the two lists to each other.
 */
export const INBOUND_START_FIELD_LEDGER = {
  prompt: { disposition: 'served', via: 'rotaris_start_run' },
  /** PD-ORCH-023 clause 8: the session goal the run is held to, exactly as `/goal` sets one at the desktop. */
  goal: { disposition: 'served', via: 'rotaris_start_run' },
  profileName: { disposition: 'served', via: 'rotaris_start_run' },
  attachments: open('May a caller attach images to its prompt? The desktop composer accepts up to ten.'),
  moneyStop: open('May a caller name a money stop (PD-ORCH-021)? REQ-MCP-126 reserves a per-run ceiling for the owner, and a caller-chosen stop above the Settings default would spend more than the user set.'),
  contextSize: open('May a caller name a context size (PD-MONITOR-014)? A size above the Settings default sends more tokens with every call than the user set.'),
  runOverrides: withheld('REQ-MCP-124', 'the composer’s choices over a profile; a caller names the profile alone'),
  isolation: withheld('REQ-MCP-124', 'a worktree is an execution field'),
  attach: withheld('REQ-MCP-124', 'a caller-chosen path is a caller-chosen workspace'),
  sandboxMode: withheld('REQ-MCP-124', 'the sandbox mode is the open desktop session’s'),
} as const satisfies Record<SessionStartField, InboundDisposition>;

/**
 * The fields `rotaris_start_run` accepts that are no field of the desktop's `session.start`, each with the command it
 * stands for. The test holds the tool's schema to the two maps together, so a field added to the tool is written here
 * or above, with its directive.
 */
export const INBOUND_START_OWN_FIELDS = {
  /** PD-MCP-005 clause 1: the ended run a prompt follows up; with it the call is the desktop's `session.prompt`. */
  run: 'session.prompt',
} as const satisfies Record<string, SessionCommandKind>;

/** What a run publishes beyond its state and stop reason, and whether `rotaris_run_status` answers it. No schema enumerates these, so the list is by hand. */
export const INBOUND_STATUS_LEDGER = {
  /** PD-MCP-005 clause 3: the entry role's last answer, once the run has ended. */
  result: { disposition: 'served', via: 'rotaris_run_status' },
  usage: open('May `rotaris_run_status` carry the run’s token and cost totals? A calling agent cannot account for what its ask spent.'),
  transcript: withheld('REQ-MCP-130', 'a transcript carries file content and command output'),
} as const satisfies Record<string, InboundDisposition>;

/** The disposition of one command kind: its own row for `session.*`, its family’s otherwise. */
export function inboundDispositionOf(kind: CommandKind): InboundDisposition {
  if (kind in INBOUND_SESSION_LEDGER) return INBOUND_SESSION_LEDGER[kind as SessionCommandKind];
  const family = (kind.includes('.') ? kind.slice(0, kind.indexOf('.')) : kind) as Exclude<CommandFamily, 'session'>;
  return INBOUND_FAMILY_LEDGER[family];
}

/** Every `open` row across the four maps, named, for the record and the test that counts them. */
export function openInboundQuestions(): readonly { readonly subject: string; readonly question: string }[] {
  const maps: readonly (readonly [string, Record<string, InboundDisposition>])[] = [
    ['family', INBOUND_FAMILY_LEDGER], ['command', INBOUND_SESSION_LEDGER], ['session.start field', INBOUND_START_FIELD_LEDGER], ['run status', INBOUND_STATUS_LEDGER],
  ];
  return maps.flatMap(([label, map]) => Object.entries(map).flatMap(([key, row]) => (row.disposition === 'open' ? [{ subject: `${label} ${key}`, question: row.question }] : [])));
}

/** The start fields the ledger withholds, which `INBOUND_FORBIDDEN_FIELDS` must name. */
export function withheldStartFields(): readonly string[] {
  return Object.entries(INBOUND_START_FIELD_LEDGER).flatMap(([field, row]) => (row.disposition === 'withheld' ? [field] : []));
}
