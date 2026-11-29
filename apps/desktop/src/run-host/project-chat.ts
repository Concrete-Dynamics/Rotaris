import { PROJECT_CHAT_ENTRY_KINDS, PROJECT_CHAT_QUEUE_CAP, PROJECT_CHAT_SPAWN_STATES, presentationStatus, type ProjectChatEntry, type ProjectChatEntryInput, type ProjectChatEntryKind, type ProjectChatSpawnState, type ProjectChatState, type SessionListItemPayload } from '@rotaris/contracts';
import type { ProjectChatInsert, ProjectChatRow } from '@rotaris/store';
import type { ProjectChatRouteInput, ProjectChatRouting } from '@rotaris/engine';

/**
 * PD-ORCH-023 — the run host's half of the project chat: the ledger's rows as the contract's entries, what the
 * coordinator is told of the chat (clause 2), and the entries one routing becomes (clauses 2 and 4). Pure over its
 * arguments: `dispatch.ts` is the boundary that reads the store and asks the model, and holds no rule of its own.
 */

const isKind = (v: string): v is ProjectChatEntryKind => (PROJECT_CHAT_ENTRY_KINDS as readonly string[]).includes(v);
const isSpawnState = (v: string): v is ProjectChatSpawnState => (PROJECT_CHAT_SPAWN_STATES as readonly string[]).includes(v);

/** A stored row as an entry. A kind this build does not know reads as a notice, so a newer store's ledger still draws. */
export function entryOfRow(row: ProjectChatRow): ProjectChatEntry {
  return {
    seq: row.seq, at: row.at, kind: isKind(row.kind) ? row.kind : 'notice', text: row.text, askSeq: row.ask_seq,
    sessionId: row.session_id, title: row.title, spawnState: row.spawn_state !== null && isSpawnState(row.spawn_state) ? row.spawn_state : null,
    status: row.status, stopReason: row.stop_reason, cost: row.cost,
  };
}

export function rowOfInput(input: ProjectChatEntryInput): ProjectChatInsert {
  return { kind: input.kind, text: input.text, ask_seq: input.askSeq, session_id: input.sessionId, title: input.title, spawn_state: input.spawnState, status: input.status, stop_reason: input.stopReason, cost: input.cost };
}

export function stateOfRows(rows: readonly ProjectChatRow[]): ProjectChatState {
  return { entries: rows.map(entryOfRow) };
}

/** How many exchanges of the ledger the coordinator reads beside the ask (clause 2): enough to answer "and the other one?", no more. */
export const PROJECT_CHAT_ROUTE_RECENT = 12;

/**
 * Clause 2: what the coordinator is told — the ask, the ledger's last exchanges before it, and each session the chat
 * started with the state its listing row gives now (`queued` for a spawn not yet started; a started session the listing
 * no longer holds is left out, since nothing true can be said of it). Titles and states only: never a session's content.
 */
export function routeInputOf(entries: readonly ProjectChatEntry[], askSeq: number, ask: string, listing: readonly Pick<SessionListItemPayload, 'sessionId' | 'status' | 'awaitingInput'>[]): ProjectChatRouteInput {
  const rows = new Map(listing.map((row) => [row.sessionId, row]));
  const sessions: ProjectChatRouteInput['sessions'][number][] = [];
  for (const e of entries) {
    if (e.kind !== 'spawn' || e.title === null) continue;
    if (e.spawnState === 'queued') sessions.push({ title: e.title, state: 'queued', awaitingInput: false });
    else if (e.spawnState === 'started' && e.sessionId !== null) {
      const row = rows.get(e.sessionId);
      if (row) sessions.push({ title: e.title, state: presentationStatus(row.status), awaitingInput: row.awaitingInput });
    }
  }
  const recent = entries
    .filter((e) => e.seq < askSeq && (e.kind === 'ask' || e.kind === 'reply' || e.kind === 'report'))
    .slice(-PROJECT_CHAT_ROUTE_RECENT)
    .map((e) => (e.kind === 'ask' ? { who: 'person' as const, text: e.text } : e.kind === 'reply' ? { who: 'coordinator' as const, text: e.text } : { who: 'report' as const, text: `${e.title ?? 'a session'} ended ${e.status ?? ''}: ${e.text}` }));
  return { ask, recent, sessions };
}

const blank = { sessionId: null, title: null, spawnState: null, status: null, stopReason: null, cost: null } as const;

/** What the ledger says when clause 2's fallback carried an ask out. */
export function fallbackNotice(reason: string): string {
  return `The coordinator could not route this ask (${reason}), so it was started as one session under its own words.`;
}
/** What the ledger says when clause 4's queue is full. */
export const PROJECT_CHAT_QUEUE_FULL = `Nothing was queued: ${PROJECT_CHAT_QUEUE_CAP} sessions are already waiting to start. Ask again once some of them have started.`;

/**
 * Clauses 2 and 4: the entries one routing is recorded as, in order — the fallback's notice where it applied, the
 * coordinator's reply, then one `queued` spawn per session. Where the spawns would take the waiting set past
 * `PROJECT_CHAT_QUEUE_CAP`, NONE of them is queued and a notice says so: an ask is carried out whole or not at all,
 * never as the first few of its sessions.
 */
export function entriesOfRouting(askSeq: number, routing: ProjectChatRouting, queuedNow: number): ProjectChatInsert[] {
  const out: ProjectChatEntryInput[] = [];
  if (routing.fallback !== null) out.push({ ...blank, kind: 'notice', text: fallbackNotice(routing.fallback), askSeq });
  const spawns = routing.actions.filter((a) => a.action === 'spawn');
  for (const a of routing.actions) if (a.action === 'reply') out.push({ ...blank, kind: 'reply', text: a.text, askSeq });
  if (queuedNow + spawns.length > PROJECT_CHAT_QUEUE_CAP) out.push({ ...blank, kind: 'notice', text: PROJECT_CHAT_QUEUE_FULL, askSeq });
  else for (const a of spawns) out.push({ ...blank, kind: 'spawn', text: a.prompt, askSeq, title: a.title, spawnState: 'queued' });
  return out.map(rowOfInput);
}
