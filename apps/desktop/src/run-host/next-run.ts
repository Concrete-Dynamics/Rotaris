import { withRunOverride, type RunOverrides } from '@rotaris/contracts';
import type { SessionId } from '@rotaris/kernel';
import type { StoreDal } from '@rotaris/store';
import type { HeldRunProfile } from './configuration.js';

/**
 * PD-CONFIG-020 clause 2: the profile a session was started with, from the store that holds the session. Null is a session known
 * to be on Standard; with no store open, or no such session in it, nothing is known, and that is not the same answer.
 */
export function heldRunProfile(store: Pick<StoreDal, 'getSession' | 'getRunProfile'> | null | undefined, sessionId: SessionId): HeldRunProfile | 'unreadable' | null {
  return store?.getSession(sessionId) ? store.getRunProfile(sessionId) : 'unreadable';
}

/**
 * PD-CONFIG-020 clause 1: the composer's choices for the next run of a session that holds a run profile. They are held in this
 * process, where every way of continuing a session resolves its setup, and written nowhere. They last until the run they were
 * made for has finished: one that was stopped, paused or met a limit and is continued, or failed and is retried, goes on under
 * them, never on another model unsaid. A choice made while a run is live is for the run after it, alone, unless that run comes to rest
 * unfinished: what continues it is then that run still, under its own choices with the newer one over them.
 */
export class NextRunOverrides {
  readonly #held = new Map<string, RunOverrides>();
  readonly #inUse = new Map<string, RunOverrides>();

  of(sessionId: string): RunOverrides | undefined { return this.#held.get(sessionId); }

  choose(sessionId: string, choice: RunOverrides): void {
    const held = this.#held.get(sessionId);
    this.#held.set(sessionId, withRunOverride(held === undefined || held === this.#inUse.get(sessionId) ? {} : held, choice));
  }

  /** A run of the session was set up under what is held now. */
  started(sessionId: string): void {
    const held = this.#held.get(sessionId);
    if (held !== undefined) this.#inUse.set(sessionId, held);
  }

  ended(sessionId: string, executionStatus: string): void {
    const used = this.#inUse.get(sessionId);
    if (used === undefined) return;
    this.#inUse.delete(sessionId);
    const held = this.#held.get(sessionId);
    if (executionStatus !== 'completed') this.#held.set(sessionId, held === undefined || held === used ? used : withRunOverride(used, held));
    else if (held === used) this.#held.delete(sessionId);
  }
}
