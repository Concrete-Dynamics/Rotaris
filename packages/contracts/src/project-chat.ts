import { t } from '@rotaris/i18n';
import { z } from 'zod';
import { FREE_TEXT_MAX, NAME_MAX } from './limits.js'; // OQ-467
import { CONTRACT_SCHEMA_VERSION } from './version.js';

/**
 * PD-ORCH-024 (R-137) — THE PROJECT CHAT: one ledger per workspace in which the person states work in plain language,
 * a coordinator routes each ask into sessions of its own, and every session the chat started is reported back when its
 * run ends. This module holds the shapes that cross a boundary and the figures the directive fixes; the three owners are
 *
 * - the run host, which holds the ledger in the workspace store and asks the small model for the routing (clauses 1, 2);
 * - main, which starts what the ledger queued through the one start coordinator and records each run's end (clauses 3..5);
 * - the Overview, which draws the ledger and joins each started session to its live row (clause 6).
 *
 * Nothing here carries a credential, a workspace path or a field that would make a spawned session a stronger run: a
 * spawn is a title and a prompt, and everything else of the start is the desktop's own (clause 3).
 */

/** Clause 1: the five kinds of entry, in the order one ask usually produces them. */
export const PROJECT_CHAT_ENTRY_KINDS = ['ask', 'reply', 'spawn', 'report', 'notice'] as const;
export type ProjectChatEntryKind = (typeof PROJECT_CHAT_ENTRY_KINDS)[number];

/** Clause 4: a spawn waits (`queued`), was started as a session (`started`), or could not be started (`refused`). */
export const PROJECT_CHAT_SPAWN_STATES = ['queued', 'started', 'refused'] as const;
export type ProjectChatSpawnState = (typeof PROJECT_CHAT_SPAWN_STATES)[number];

/** Clause 1: the ledger keeps its newest entries up to this count; the oldest beyond it are trimmed at each write. */
export const PROJECT_CHAT_ENTRY_CAP = 500;
/** Clause 1: an ask's own bound, far under `FREE_TEXT_MAX` — an ask is a message, and the routing reads it whole. */
export const PROJECT_CHAT_ASK_MAX = 16_000;
/** Clause 2: the most sessions one ask may be routed into. */
export const PROJECT_CHAT_SPAWNS_PER_ASK = 4;
/** Clause 4: the most sessions the chat started that run at once; a spawn beyond it waits `queued`. */
export const PROJECT_CHAT_MAX_PARALLEL = 3;
/** Clause 4: the most spawns that may wait at once; an ask that would pass it is answered with a notice and queues nothing. */
export const PROJECT_CHAT_QUEUE_CAP = 20;
/** Clauses 2 and 5: the bounds on a spawn's title, a coordinator reply and a report's summary as the ledger keeps them. */
export const PROJECT_CHAT_TITLE_MAX = 80;
export const PROJECT_CHAT_REPLY_MAX = 4_000;
export const PROJECT_CHAT_SUMMARY_MAX = 2_000;

/**
 * One entry of the ledger. `seq` is the store's own, rising and never reused, so a surface orders by it and an entry
 * answers an ask by naming the ask's `seq` (`askSeq`; null on the ask itself and on a report, which answers a session).
 * The nullable fields belong to a kind each: `sessionId`, `title` and `spawnState` to a spawn (the session id once it
 * started), `sessionId`, `title`, `status`, `stopReason` and `cost` to a report.
 */
export const ProjectChatEntrySchema = z.object({
  seq: z.number().int().positive(),
  at: z.string().max(NAME_MAX),
  kind: z.enum(PROJECT_CHAT_ENTRY_KINDS),
  text: z.string().max(FREE_TEXT_MAX),
  askSeq: z.number().int().positive().nullable(),
  sessionId: z.string().max(NAME_MAX).nullable(),
  title: z.string().max(NAME_MAX).nullable(),
  spawnState: z.enum(PROJECT_CHAT_SPAWN_STATES).nullable(),
  status: z.string().max(NAME_MAX).nullable(),
  stopReason: z.string().max(NAME_MAX).nullable(),
  cost: z.string().max(NAME_MAX).nullable(),
});
export type ProjectChatEntry = z.infer<typeof ProjectChatEntrySchema>;

/** What a write hands the store: an entry without the two fields the store assigns. */
export const ProjectChatEntryInputSchema = ProjectChatEntrySchema.omit({ seq: true, at: true });
export type ProjectChatEntryInput = z.infer<typeof ProjectChatEntryInputSchema>;

/** The ledger as a surface reads it: the kept entries, oldest first. */
export const ProjectChatStateSchema = z.object({ entries: z.array(ProjectChatEntrySchema).max(PROJECT_CHAT_ENTRY_CAP) });
export type ProjectChatState = z.infer<typeof ProjectChatStateSchema>;

/**
 * Clause 2: one action of the coordinator's routing. `spawn` starts a session of its own under `prompt`, named `title`;
 * `reply` is the coordinator's own words to the person. The routing is model output and untrusted: `readProjectChatRouting`
 * is the one reader, and it keeps what holds and drops the rest.
 */
export const ProjectChatActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('spawn'), title: z.string().min(1).max(PROJECT_CHAT_TITLE_MAX), prompt: z.string().min(1).max(PROJECT_CHAT_ASK_MAX) }),
  z.object({ action: z.literal('reply'), text: z.string().min(1).max(PROJECT_CHAT_REPLY_MAX) }),
]);
export type ProjectChatAction = z.infer<typeof ProjectChatActionSchema>;

const cut = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Clause 2's fallback title, and the title of any spawn whose own is blank: the prompt's first line, cut. */
export function projectChatTitleOf(prompt: string): string {
  const first = oneLine(prompt.split('\n').find((line) => line.trim() !== '') ?? '');
  return first === '' ? t('contracts.projectChat.untitledSession') : cut(first, PROJECT_CHAT_TITLE_MAX);
}

/**
 * Reads a routing answer — `{"actions":[…]}` — into the actions that may be carried out. Everything about it is held to
 * the directive here and nowhere else: an action of no known kind is dropped, a title or a reply past its bound is cut,
 * a spawn with no prompt is dropped, at most `PROJECT_CHAT_SPAWNS_PER_ASK` spawns are kept (the first ones), and replies
 * are joined into one. `null` when the value holds no usable action at all, which the caller answers with the fallback.
 */
export function readProjectChatRouting(value: unknown): readonly ProjectChatAction[] | null {
  if (typeof value !== 'object' || value === null) return null;
  const listed = (value as { actions?: unknown }).actions;
  if (!Array.isArray(listed)) return null;
  const spawns: Extract<ProjectChatAction, { action: 'spawn' }>[] = [];
  const replies: string[] = [];
  for (const raw of listed) {
    if (typeof raw !== 'object' || raw === null) continue;
    const o = raw as Record<string, unknown>;
    if (o['action'] === 'spawn' && typeof o['prompt'] === 'string' && o['prompt'].trim() !== '') {
      if (spawns.length >= PROJECT_CHAT_SPAWNS_PER_ASK) continue;
      const prompt = cut(o['prompt'].trim(), PROJECT_CHAT_ASK_MAX);
      const stated = typeof o['title'] === 'string' ? oneLine(o['title']) : '';
      spawns.push({ action: 'spawn', title: stated === '' ? projectChatTitleOf(prompt) : cut(stated, PROJECT_CHAT_TITLE_MAX), prompt });
    } else if (o['action'] === 'reply' && typeof o['text'] === 'string' && o['text'].trim() !== '') {
      replies.push(o['text'].trim());
    }
  }
  if (spawns.length === 0 && replies.length === 0) return null;
  return [...(replies.length === 0 ? [] : [{ action: 'reply' as const, text: cut(replies.join('\n\n'), PROJECT_CHAT_REPLY_MAX) }]), ...spawns];
}

/** Clause 2's fallback: the ask becomes one session under its own words, which is the chat's purpose stated plainly. */
export function projectChatFallbackRouting(ask: string): readonly ProjectChatAction[] {
  const prompt = cut(ask.trim(), PROJECT_CHAT_ASK_MAX);
  return [{ action: 'spawn', title: projectChatTitleOf(prompt), prompt }];
}

/** Clause 5: a report's summary as the ledger keeps it. */
export function projectChatSummaryOf(summary: string): string {
  return cut(summary.trim(), PROJECT_CHAT_SUMMARY_MAX);
}

/**
 * Clause 4, as one pure decision both main (which starts) and a surface (which labels) can make: the queued spawns that
 * may start now, oldest first, given how many sessions the chat started are busy.
 */
export function projectChatStartable(entries: readonly ProjectChatEntry[], busyLinked: number, maxParallel: number = PROJECT_CHAT_MAX_PARALLEL): readonly ProjectChatEntry[] {
  const room = Math.max(0, maxParallel - busyLinked);
  return entries.filter((e) => e.kind === 'spawn' && e.spawnState === 'queued').slice(0, room);
}

/** The session ids the ledger's started spawns name: the sessions the chat is answerable for (clauses 5 and 6). */
export function projectChatLinkedSessions(entries: readonly ProjectChatEntry[]): ReadonlyMap<string, ProjectChatEntry> {
  const linked = new Map<string, ProjectChatEntry>();
  for (const e of entries) if (e.kind === 'spawn' && e.spawnState === 'started' && e.sessionId !== null) linked.set(e.sessionId, e);
  return linked;
}

/**
 * Channel 18: a project chat's ledger changed; each window reads its own workspace's again. A REVISION and never the entries, for the reason
 * `library:changed` gives: a counter cannot be overtaken, so a surface that sees it move reads the ledger and holds
 * whatever is there now, and two writes racing to publish still end with the later state on screen.
 */
export const ProjectChatChangedSchema = z.object({ v: z.literal(CONTRACT_SCHEMA_VERSION), revision: z.number().int().nonnegative() });
export type ProjectChatChanged = z.infer<typeof ProjectChatChangedSchema>;

/**
 * The chat's two commands. Neither names a workspace: main answers for the window that asked (REQ-SHELL-020).
 * `projectChat.read` answers `{ state }`; `projectChat.post` records the ask, routes it and answers `{ state }` as it
 * stands once the routing is recorded — the sessions it queued start after the answer, and the channel says when.
 */
export const PROJECT_CHAT_COMMAND_SCHEMAS = [
  z.object({ kind: z.literal('projectChat.read') }),
  z.object({ kind: z.literal('projectChat.post'), text: z.string().max(PROJECT_CHAT_ASK_MAX).refine((v) => v.trim() !== '', { error: () => t('contracts.projectChat.anAskNeedsText') }) }),
] as const;
