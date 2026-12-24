import { withRunOverride, type RunOverrides } from '@rotaris/contracts';
import type { SessionId } from '@rotaris/kernel';
import type { StoreDal } from '@rotaris/store';
import type { HeldRunProfile } from './configuration.js';

/**
 * PD-CONFIG-021 clause 2: the profile a session was started with, from the store that holds the session. Null is a session known
 * to be on Standard; with no store open, or no such session in it, nothing is known, and that is not the same answer.
 */
export function heldRunProfile(store: Pick<StoreDal, 'getSession' | 'getRunProfile'> | null | undefined, sessionId: SessionId): HeldRunProfile | 'unreadable' | null {
  return store?.getSession(sessionId) ? store.getRunProfile(sessionId) : 'unreadable';
}

/**
 * PD-CONFIG-021 clause 1: the composer's choices for the next run of a session that holds a run profile. They are held in this
 * process, where every way of continuing a session resolves its setup, and written nowhere. They last until the run they were
 * made for has finished: one that was stopped, paused or met a limit and is continued, or failed and is retried, goes on under
 * them, never on another model unsaid. A choice made while a run is live is for the run after it, alone, unless that run comes to rest
 * unfinished: what continues it is then that run still, under its own choices with the newer one over them.
 */
export class NextRunOverrides {
  readonly #held = new Map<string, RunOverrides>();
  /** What each run started and not yet at rest was set up under; undefined, it had no choice. */
  readonly #live = new Map<string, RunOverrides | undefined>();

  of(sessionId: string): RunOverrides | undefined { return this.#held.get(sessionId); }

  /** `shown` is the persona the next run is announced as: choosing that one again changes nothing, its model least of all. */
  choose(sessionId: string, choice: RunOverrides, shown?: string): void {
    const chosen = withoutPersona(choice, shown);
    if (Object.keys(chosen).length === 0) return;
    const held = this.#held.get(sessionId);
    if (held === undefined || (this.#live.has(sessionId) && held === this.#live.get(sessionId))) this.#hold(sessionId, chosen);
    else this.#hold(sessionId, withRunOverride(held, chosen));
  }

  /** A run of the session starts, set up under what is held now. */
  started(sessionId: string): void { this.#live.set(sessionId, this.#held.get(sessionId)); }

  /**
   * The run came to rest. `goesOnAs` is the persona its open iteration resumes as, where it left one. A persona chosen meanwhile
   * cannot be that iteration's, so it is let go with the model and reasoning chosen for it, and answered for the person to be told.
   */
  ended(sessionId: string, executionStatus: string, goesOnAs?: string): RunOverrides | null {
    if (!this.#live.has(sessionId)) return null;
    const used = this.#live.get(sessionId);
    this.#live.delete(sessionId);
    const held = this.#held.get(sessionId);
    if (executionStatus === 'completed') {
      if (held === used) this.#held.delete(sessionId);
      return null;
    }
    if (held === undefined || held === used) return null;
    if (goesOnAs === undefined || held.persona === undefined || held.persona === goesOnAs) {
      this.#hold(sessionId, withRunOverride(used ?? {}, withoutPersona(held, goesOnAs)));
      return null;
    }
    const { strategy, ...lapsed } = held;
    this.#hold(sessionId, { ...used, ...(strategy === undefined ? {} : { strategy }) });
    return lapsed;
  }

  #hold(sessionId: string, choices: RunOverrides): void {
    if (Object.keys(choices).length === 0) this.#held.delete(sessionId);
    else this.#held.set(sessionId, choices);
  }
}

function withoutPersona(choice: RunOverrides, persona: string | undefined): RunOverrides {
  const { persona: chosen, ...rest } = choice;
  return chosen === undefined || chosen !== persona ? choice : rest;
}

/** What a person is told of a choice `ended` let go. */
export function lapsedChoice(lapsed: RunOverrides, goesOnAs: string): { readonly headline: string; readonly detail: string } {
  const on = [...(lapsed.model === undefined ? [] : [`model “${lapsed.model}”`]), ...(lapsed.reasoning === undefined ? [] : [`reasoning “${lapsed.reasoning}”`])];
  return {
    headline: 'Your persona choice for the next run no longer applies',
    detail: `The run stopped before it was finished and goes on as “${goesOnAs}”, so “${lapsed.persona ?? ''}”${on.length === 0 ? '' : ` with ${on.join(' and ')}`} was not taken. Choose it again once that work is finished.`,
  };
}
