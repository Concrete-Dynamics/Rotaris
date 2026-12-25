import { t } from '@rotaris/i18n';
import { clipValue, redact } from '@rotaris/kernel';

/**
 * REQ-CHAT-175 — **what a tool call is doing, in one line a reader can follow without opening it.**
 *
 * The header of a tool row used to be the tool's own name (`terminal`, `read_file`), which says which mechanism ran
 * and nothing about the work. This module derives the sentence a reader wants — `Runs npm test`, `Reads src/app.ts`,
 * `Searches for release.yml` — from the two facts the row already carries: the tool's name and the arguments the
 * model sent.
 *
 * Four properties, each a requirement:
 *
 * - **REQ-CHAT-175, deterministic and pure.** No model call, no clock, no store, no side effect: the same name and
 *   the same arguments always give the same line. It is display only — it changes no call, no argument, no guard and
 *   no recorded row, and a name this build does not know falls back to the tool's own name rather than to a guess.
 * - **REQ-CHAT-176, redacted.** The arguments can carry a credential (a token on a command line, a key in a URL), so
 *   the line goes through `@rotaris/kernel`'s `redact` — the one pass the row's output goes through — and is clipped
 *   *after* masking, as REQ-EVENTS-063 orders. A secret that would have been masked in the output is masked here.
 * - **REQ-CHAT-177, the header at every stop.** `display/toolVerbosity` decides what else a tool row draws (grouping,
 *   preview, openness); it never decides whether the description is drawn. That directive's slider is recorded and not
 *   built (PD-CHAT-010), and this line is drawn unconditionally, so the five stops cannot disagree about it.
 * - **REQ-CHAT-178, the accessible name.** It is the header's own text, so a screen reader reads the meaning of the
 *   call first and the outcome after it, and the row is not a name-shaped button with no name.
 *
 * **What it deliberately does not do.** It does not read a tool's executor, its `label` function or its schema: those
 * live below the UI (`@rotaris/agent-tools`) and a surface that reached for them would take the whole tool layer with
 * it. It reads the argument JSON the row records and nothing else, so it works on history exactly as on a live row and
 * on a session recorded by an older build — the derivation happens at draw time, which is also why no store migration
 * and no `body` rewrite is owed.
 */

/** REQ-CHAT-175: the longest line drawn before it is cut, in code points, plus REQ-CHAT-176's `…`. */
export const TOOL_DESCRIPTION_MAX = 120;

type Args = Readonly<Record<string, unknown>>;

/** The arguments a row records, as an object; anything unreadable reads as none rather than as an error. */
function argsOf(inputJson: string | undefined): Args {
  if (inputJson === undefined || inputJson.trim() === '') return {};
  try {
    const parsed: unknown = JSON.parse(inputJson);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Args) : {};
  } catch {
    return {};
  }
}

/** The first non-empty string among `names`; the alias pairs a tool's arguments spell the same fact two ways. */
function textOf(args: Args, ...names: readonly string[]): string {
  for (const name of names) {
    const value = args[name];
    if (typeof value === 'string' && value.trim() !== '') return value.trim();
  }
  return '';
}

/** The length of an array argument, or 0 — `steps`, `task_ids`. */
function countOf(args: Args, name: string): number {
  const value = args[name];
  return Array.isArray(value) ? value.length : 0;
}

/**
 * REQ-CHAT-175: the phrase for one tool, or null where this build derives none for it. One entry per public tool name
 * of REQ-TOOLS-001's registry; a name outside the table is null and falls back to itself.
 */
function phraseFor(toolName: string, args: Args): string | null {
  const path = textOf(args, 'path', 'file_path');
  switch (toolName) {
    case 'terminal': {
      const command = textOf(args, 'command');
      if (command !== '') return t('transcript.toolDescription.runs', { command });
      if (args['is_input'] === true) return t('transcript.toolDescription.typesIntoTheTerminal');
      const action = textOf(args, 'session_action');
      if (action !== '') return t('transcript.toolDescription.terminalSession', { action });
      return t('transcript.toolDescription.runsACommand');
    }
    case 'read_file':
    case 'haet_read':
      return path === '' ? t('transcript.toolDescription.readsAFile') : t('transcript.toolDescription.reads', { path });
    case 'write_file': {
      const operation = textOf(args, 'operation');
      const target = path === '' ? '' : ` ${path}`;
      switch (operation) {
        case 'create': return path === '' ? t('transcript.toolDescription.createsAFile') : t('transcript.toolDescription.createsPath', { path });
        case 'edit': return path === '' ? t('transcript.toolDescription.editsAFile') : t('transcript.toolDescription.editsPath', { path });
        case 'overwrite': return path === '' ? t('transcript.toolDescription.overwritesAFile') : t('transcript.toolDescription.overwritesPath', { path });
        case 'insert': return t('transcript.toolDescription.insertsIntoAFile', { target: String(target === ''), target2: target });
        case 'undo': return t('transcript.toolDescription.undoesTheLastWrite');
        default: return path === '' ? t('transcript.toolDescription.writesAFile') : t('transcript.toolDescription.writesPath', { path });
      }
    }
    case 'haet':
    case 'haet_edit':
      return path === '' ? t('transcript.toolDescription.editsAFile') : t('transcript.toolDescription.edits', { path });
    case 'grep': {
      const pattern = textOf(args, 'pattern');
      if (pattern === '') return t('transcript.toolDescription.searchesTheWorkspace');
      return path === '' ? t('transcript.toolDescription.searchesFor', { pattern }) : t('transcript.toolDescription.searchesForIn', { pattern, path });
    }
    case 'glob': {
      const pattern = textOf(args, 'pattern');
      return pattern === '' ? t('transcript.toolDescription.findsFiles') : t('transcript.toolDescription.findsFilesMatching', { pattern });
    }
    case 'fetch': {
      const url = textOf(args, 'url');
      return url === '' ? t('transcript.toolDescription.fetchesAURL') : t('transcript.toolDescription.fetches', { url });
    }
    case 'delegate': {
      const persona = textOf(args, 'persona');
      const task = textOf(args, 'task_name');
      if (persona === '' && task === '') return t('transcript.toolDescription.delegatesWork');
      if (persona === '') return t('transcript.toolDescription.delegates', { task });
      return task === '' ? t('transcript.toolDescription.delegatesTo', { persona }) : t('transcript.toolDescription.delegatesTo2', { persona, task });
    }
    case 'background_output': {
      const task = textOf(args, 'task_id');
      return task === '' ? t('transcript.toolDescription.readsAChildsOutput') : t('transcript.toolDescription.readsTheOutputOf', { task });
    }
    case 'wait_for_tasks': {
      const waiting = countOf(args, 'task_ids');
      return waiting === 0 ? t('transcript.toolDescription.waitsForItsChildren') : t('transcript.toolDescription.waitsForWaitingPluralOneOther', { waiting });
    }
    case 'todo': {
      switch (textOf(args, 'operation')) {
        case 'add_phase':
        case 'add_task': return t('transcript.toolDescription.addsToTheTodoList');
        case 'update': return t('transcript.toolDescription.updatesATodoItem');
        case 'remove_task': return t('transcript.toolDescription.removesATodoItem');
        default: return t('transcript.toolDescription.updatesTheTodoList');
      }
    }
    case 'ask_questions': {
      const steps = countOf(args, 'steps');
      if (steps === 0) return t('transcript.toolDescription.asksAQuestion');
      return t('transcript.toolDescription.asksStepsPluralOneOther', { steps });
    }
    // PD-TOOLS-022 clause 7: the consult, with the question the agent asked on the line.
    case 'advisor': {
      const question = textOf(args, 'question').replace(/\s+/g, ' ').trim();
      return question === '' ? t('transcript.toolDescription.asksTheAdvisor') : t('transcript.toolDescription.asksTheAdvisor2', { question });
    }
    // PD-ORCH-019: the workflow tool, by its action and the workflow it names.
    case 'workflow': {
      const named = textOf(args, 'name') || textOf(args, 'workflow_id');
      switch (textOf(args, 'action')) {
        case 'status': return named === '' ? t('transcript.toolDescription.readsItsWorkflowsProgress') : t('transcript.toolDescription.readsTheProgressOf', { named });
        case 'stop': return named === '' ? t('transcript.toolDescription.stopsAWorkflow') : t('transcript.toolDescription.stops', { named });
        default: return named === '' ? t('transcript.toolDescription.startsAWorkflow') : t('transcript.toolDescription.startsTheWorkflow', { named });
      }
    }
    // PD-WORKSPACE-012: the workspace change, by the folder it asks for.
    case 'switch_workspace': {
      const folder = textOf(args, 'path');
      return folder === '' ? t('transcript.toolDescription.asksToChangeTheWorkspace') : t('transcript.toolDescription.asksToChangeTheWorkspaceTo', { folder });
    }
    // PD-GIT-004: the worktree moves, by the branch or tree named.
    case 'enter_worktree': {
      const target = textOf(args, 'path') || textOf(args, 'branch');
      return target === '' ? t('transcript.toolDescription.movesTheSessionIntoANew') : t('transcript.toolDescription.movesTheSessionIntoTheWorktree', { target });
    }
    case 'exit_worktree': return args['remove'] === true ? t('transcript.toolDescription.movesTheSessionOutOfIts') : t('transcript.toolDescription.movesTheSessionOutOfIts2');
    // PD-ORCH-025: the separate session, by its branch where one is named.
    case 'start_session': {
      const branch = textOf(args, 'branch');
      return branch === '' ? t('transcript.toolDescription.startsASeparateSession') : t('transcript.toolDescription.startsASeparateSessionOn', { branch });
    }
    // PD-CONFIG-014: the configuration tool, by its operation and the setting it names.
    case 'configure': {
      const setting = textOf(args, 'setting');
      const op = textOf(args, 'operation');
      // No arguments drawn (display.show_tool_inputs off, found 2026-11-22): say nothing rather than guess the operation.
      if (setting === '') return op === 'set' ? t('transcript.toolDescription.changesASetting') : op === '' ? null : t('transcript.toolDescription.readsASetting');
      return op === 'set' ? t('transcript.toolDescription.changesTheSetting', { setting }) : op === 'explain' ? t('transcript.toolDescription.explainsTheSetting', { setting }) : t('transcript.toolDescription.readsTheSetting', { setting });
    }
    case 'git_commit': {
      const message = textOf(args, 'message');
      return message === '' ? t('transcript.toolDescription.commitsTheWorkspace') : t('transcript.toolDescription.commits', { message });
    }
    case 'git_read': {
      const ref = textOf(args, 'ref');
      return ref === '' ? t('transcript.toolDescription.readsTheGitState') : t('transcript.toolDescription.readsGitRef', { ref });
    }
    case 'artifact_write': {
      const slug = textOf(args, 'slug');
      return slug === '' ? t('transcript.toolDescription.writesAnArtifact') : t('transcript.toolDescription.writesTheArtifact', { slug });
    }
    case 'artifact_read': {
      const id = textOf(args, 'id_or_slug');
      return id === '' ? t('transcript.toolDescription.readsAnArtifact') : t('transcript.toolDescription.readsTheArtifact', { id });
    }
    case 'artifact_list':
      return t('transcript.toolDescription.listsArtifacts');
    default:
      return null;
  }
}

/**
 * REQ-CHAT-175/176: the description a tool row draws as its header.
 *
 * The fallback is the tool's own name (REQ-CHAT-175) — never an empty string for a named tool — and an unnamed tool
 * yields the empty string, which the row answers with the text it recorded. REQ-CHAT-176 masks before it clips.
 */
export function describeToolCall(toolName: string, inputJson: string | undefined): string {
  const name = toolName.trim();
  if (name === '') return '';
  const phrase = phraseFor(name, argsOf(inputJson)) ?? name;
  const line = phrase.replace(/\s+/gu, ' ').trim();
  return clipValue(redact(line), TOOL_DESCRIPTION_MAX);
}
