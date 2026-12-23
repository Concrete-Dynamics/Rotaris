import { withRunOverride, type RunOverrides } from '@rotaris/contracts';

/**
 * PD-CONFIG-020 clause 1: the composer's choices for the next run of a session that holds a run profile. They are held in this
 * process, where every way of continuing a session resolves its setup, and written nowhere. They last until the run they were
 * made for has finished: one that paused, or failed and is retried, goes on under them, never on another model unsaid. A choice
 * made while a run is live is for the run after it, alone.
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
    if (executionStatus !== 'completed' && executionStatus !== 'stopped') return;
    const used = this.#inUse.get(sessionId);
    if (used !== undefined && this.#held.get(sessionId) === used) this.#held.delete(sessionId);
    this.#inUse.delete(sessionId);
  }
}
