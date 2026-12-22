import { isActiveStatus, SessionRecordSchema, type ProcessReply, type RunHostRequest, type ServiceAsk, type SessionListItemPayload } from '@rotaris/contracts';
import { asSessionId, err, millis, ok, type Millis, type Result, type Timers } from '@rotaris/kernel';
import type { Sessions, SessionsDeps } from '@rotaris/engine';
import { samePath } from '@rotaris/platform';
import type { StoreDal } from '@rotaris/store';

/**
 * PD-SESSION-007 — the run host's side of the session lists: the listing with its tidying, the user's acts on a session's
 * place in them, and the count of changed files, whose Git is the workspace service's and is reached through main (ADR-0002 c.4).
 */

/** The relay's own bound (60 s) and a margin; a count that misses it leaves the session unmeasured. */
export const UNLANDED_ASK_BOUND: Millis = millis(65_000);

export function unlandedCounter(ask: (request: ServiceAsk, boundMs: Millis) => Promise<ProcessReply>): NonNullable<SessionsDeps['measureUnlanded']> {
  return async ({ workspaceRoot, binding }): Promise<Result<number, string>> => {
    const r = await ask({ kind: 'worktree.unlanded', workspaceRoot, binding }, UNLANDED_ASK_BOUND);
    if (r.kind === 'worktree.unlandedCounted') return r.files === null ? err(r.detail ?? 'Git did not answer') : ok(r.files);
    return err(r.kind === 'refused' ? r.headline : `unexpected answer ${r.kind}`);
  };
}

/** Clause 7: the product archives when a window reads its list (`followed` present), and a failure of that never costs the list. */
export function listSessions(sessions: Pick<Sessions, 'list' | 'tidyLists'>, dal: StoreDal, root: string, req: Pick<Extract<RunHostRequest, { kind: 'session.list' }>, 'followed' | 'recount'>, warn: (m: string) => void): SessionListItemPayload[] {
  if (req.followed !== undefined) {
    try { sessions.tidyLists(dal, root, new Set(req.followed), req.recount === true); } catch (cause) { warn(`the session lists could not be tidied: ${String(cause)} (PD-SESSION-007 clause 7)`); }
  }
  return sessions.list(dal, root);
}

/** Clauses 5 to 7: one act of the user, answered or refused with the engine's reason. */
export function organiseSession(sessions: Pick<Sessions, 'organise'>, dal: StoreDal, root: string, req: Extract<RunHostRequest, { kind: 'session.organise' }>): ProcessReply {
  const r = sessions.organise(dal, root, asSessionId(req.sessionId), req.change);
  return r.ok ? { kind: 'ack' } : { kind: 'refused', code: `session.${r.error.code}`, headline: r.error.reason };
}

/** Clause 1: the sessions bound to a tree the user is about to delete, compared while both spellings still resolve. */
export function treeHolders(sessions: Pick<Sessions, 'treeHolders'>, dal: StoreDal, root: string, path: string): ProcessReply {
  return { kind: 'session.treeHolders', sessionIds: sessions.treeHolders(dal, root, path, (a, b) => samePath(a, b)) };
}

/** How long the moves of the lists are gathered before the windows are told once: twenty counts in a row are one or two reads. */
export const LISTS_CHANGED_WAIT: Millis = millis(250);

/**
 * PD-SESSION-007: when the windows read their session lists again. `changed` is told of what the store alone shows (a count
 * landed, the product archived a session); `observe` is given every snapshot of every session this process runs, and moves
 * the lists when the session's place in them did: which status (every active one is one place) and whether it waits for the
 * user. So a session no window follows moves the lists as a followed one does. Neither carries a row: the windows read.
 */
export function listsPublisher(timers: Timers, tell: () => void): { changed(): void; observe(snapshot: unknown): void } {
  const places = new Map<string, string>();
  let waiting = false;
  const changed = (): void => {
    if (waiting) return;
    waiting = true;
    timers.after(LISTS_CHANGED_WAIT, () => { waiting = false; tell(); });
  };
  return {
    changed,
    observe: (snapshot) => {
      const read = PlaceSchema.safeParse((snapshot as { session?: unknown } | null)?.session);
      if (!read.success) return;
      const { id, executionStatus, pendingApprovals, pendingQuestions } = read.data;
      const place = `${isActiveStatus(executionStatus) ? 'active' : executionStatus}|${pendingApprovals.length + pendingQuestions.length > 0}`;
      if (places.get(id) === place) return;
      places.set(id, place);
      changed();
    },
  };
}
const PlaceSchema = SessionRecordSchema.pick({ id: true, executionStatus: true, pendingApprovals: true, pendingQuestions: true });
