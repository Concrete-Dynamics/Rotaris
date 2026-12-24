import { presetRank, type CommandOutcome, type LiveStatePayload } from '@rotaris/contracts';

/**
 * ADR-0037 Tier B / REQ-CONFIG-262 with REQ-SHELL-020 and REQ-NOTIFY-023: **which main window's Settings screen owns
 * a workspace's live state in the run host**, and what the run host must hold when windows come and go.
 *
 * The run host keeps one live state per workspace (`run-host/host.ts`: `liveStates`; one for the whole process until
 * 2026-12-23, which put one project's page over another project's runs, PD-CONFIG-022), and main forwards what a window
 * sends for the workspace that window holds (`commands/config.ts`). With two main windows on one workspace (REQ-SHELL-020)
 * each may hold its own Settings screen, so the state cannot simply be "whatever arrived last and stayed": a window
 * leaving must not leave the host holding the departed window's values while another window's screen is still open (that
 * would use one form's settings while the other is on screen), and it must not clear a screen still open either.
 *
 * The rule, therefore, is **each holding window keeps its own contribution, and the run host holds for a workspace the most
 * recently published one among the windows still holding a screen on it** — the product's existing last-write-wins
 * tie-break, narrowed to the windows that still have a form on screen. A window letting go re-publishes the surviving
 * owner's contribution (or "none", when it was the last), so what a run resolves is always some live screen's values and
 * never a departed one's. A window that publishes for another workspace than before has let go of the first.
 *
 * A contribution ends when its window's screen goes (`release`), when its DOCUMENT is replaced or lost (`gone` — a
 * close, a lost renderer, a reload), because a form nobody can look at must not outrank the file at the next run start.
 * Both are reported by `MainWindows`; the renderer's own cleanup covers only the ordinary case of leaving Settings,
 * since a close and a reload destroy the document without unmounting React.
 *
 * The EMPTY state is this product's established spelling of "no live values", not an invention here: the board
 * elevation sends `config.liveState {}` right after its granted start for the same purpose
 * (`02-process-view/02-message-families-3.md`), and every field of `LiveState` is optional, so it overlays nothing
 * (`overlayLiveState`, `packages/config/src/tiers.ts`).
 */
export interface LiveStateArbiter {
  /** `wcId`'s Settings screen, on the workspace at `root`, published what it changed; that becomes the workspace's live state. */
  readonly publish: (wcId: number, root: string, state: LiveStatePayload) => void;
  /** `wcId`'s Settings screen is gone. A surviving holder's contribution is restored, or "none" if it held the last. */
  readonly release: (wcId: number) => void;
  /** `wcId`'s DOCUMENT is gone — closed, reloaded, or its renderer lost. Same rule as `release`. */
  readonly gone: (wcId: number) => void;
  /** How many windows hold a published screen right now. Read by the log and a test; no surface reads it. */
  readonly holders: () => number;
}

/** What the arbiter needs: the one send to the run host, and a line to report a refusal with. */
export interface LiveStateArbiterDeps {
  readonly send: (root: string, state: LiveStatePayload) => Promise<CommandOutcome>;
  readonly log: (message: string, level?: 'info' | 'warn') => void;
}

/**
 * Whether a payload is the empty state — every field absent. `LiveStateSchema` holds each field optional, so this is
 * the state a run host process starts with, and the one that overlays nothing.
 */
export function isEmptyLiveState(state: LiveStatePayload): boolean {
  return Object.keys(state).length === 0;
}

/**
 * PD-CONFIG-022 clause 3: a guard one window holds tighter than the file stays in force when another window publishes a
 * different field. The owner's state supplies every other value; the four guards take the strictest any holding window states.
 */
function withGuards(owner: LiveStatePayload, held: readonly LiveStatePayload[]): LiveStatePayload {
  const modes = held.map((s) => s.runtime?.['permission_mode']).filter((v): v is string => typeof v === 'string');
  const outside = held.map((s) => s.runtime?.['allow_outside_workspace']).filter((v): v is boolean => typeof v === 'boolean');
  const starts = held.map((s) => s.runtime?.['run_start_mode']).filter((v): v is string => typeof v === 'string');
  const breakers = held.map((s) => s.circuitBreakerEnabled).filter((v): v is boolean => typeof v === 'boolean');
  const runtime: Record<string, unknown> = { ...(owner.runtime ?? {}) };
  let touched = false;
  if (modes.length > 0) { runtime['permission_mode'] = modes.reduce((a, b) => (presetRank(b) < presetRank(a) ? b : a)); touched = true; }
  if (outside.length > 0) { runtime['allow_outside_workspace'] = !outside.includes(false); touched = true; }
  if (starts.length > 0) { runtime['run_start_mode'] = starts.includes('plan') ? 'plan' : 'auto'; touched = true; }
  const breaker = breakers.length === 0 ? undefined : breakers.includes(true);
  return { ...owner, ...(touched ? { runtime } : {}), ...(breaker === undefined ? {} : { circuitBreakerEnabled: breaker }) };
}

export function createLiveStateArbiter({ send, log }: LiveStateArbiterDeps): LiveStateArbiter {
  /**
   * Each holding window's last contribution, in the order they were published: a `Map` iterates in insertion order, and
   * a re-publish deletes before it sets, so the LAST entry of a workspace is the owner whose values the run host holds.
   */
  const contributions = new Map<number, { readonly root: string; readonly state: LiveStatePayload }>();
  const ownerOf = (root: string) => [...contributions].filter(([, held]) => held.root === root).pop();
  const statesFor = (root: string): LiveStatePayload[] => [...contributions].filter(([, held]) => held.root === root).map(([, held]) => held.state);
  const mergedFor = (root: string, owner: LiveStatePayload): LiveStatePayload => withGuards(owner, statesFor(root));
  /**
   * One send, its outcome logged and never rethrown. Every caller is either a command answer or a window's teardown,
   * and neither may throw — a teardown that threw would take the window's close with it.
   */
  const forward = (root: string, state: LiveStatePayload, why: string): void => {
    void send(root, state).then((r) => { if (!r.ok) log(`the live settings (${why}) were refused: ${r.headline}${r.detail === undefined ? '' : ` — ${r.detail}`}`, 'warn'); }, (cause: unknown) => { log(`the live settings (${why}) could not be handed over: ${cause instanceof Error ? cause.message : String(cause)}`, 'warn'); });
  };
  /** One window lets go: a surviving owner is restored, or the run host is told "none" when it was the last holder. */
  const letGo = (wcId: number, why: string): void => {
    const left = contributions.get(wcId);
    if (left === undefined) return;
    const owner = ownerOf(left.root);
    const before = owner === undefined ? {} : mergedFor(left.root, owner[1].state);
    contributions.delete(wcId);
    const next = ownerOf(left.root);
    /*
     * The run host holds the MOST RECENT publisher's state with the strictest guards every holding window states, so it
     * has to be told something when the window letting go was that publisher — or when its guards were the stricter ones.
     */
    if (next === undefined) { forward(left.root, {}, why); return; }
    const after = mergedFor(left.root, next[1].state);
    if (wcId !== owner?.[0] && JSON.stringify(before) === JSON.stringify(after)) { log(`${why}; window ${next[0]} still holds the live settings and the run host already has them`); return; }
    log(`${why}; window ${next[0]}'s settings screen still holds the live settings, so the run host is given its values`);
    forward(left.root, after, `window ${next[0]}'s settings screen (restored after ${why})`);
  };
  return {
    publish: (wcId, root, state) => {
      if (isEmptyLiveState(state)) { log(`window ${wcId} published an empty live state; a window lets go with \`release\`, so its 'none' is ignored here`); return; }
      const before = contributions.get(wcId);
      if (before !== undefined && before.root !== root) letGo(wcId, `window ${wcId} opened another workspace`);
      // Delete first so this window becomes the most recent publisher, which is the one the run host holds.
      contributions.delete(wcId);
      contributions.set(wcId, { root, state });
      forward(root, mergedFor(root, state), `window ${wcId}'s settings screen`);
    },
    release: (wcId) => { letGo(wcId, `window ${wcId} left Settings`); },
    gone: (wcId) => { letGo(wcId, `window ${wcId} went with live settings published`); },
    holders: () => contributions.size,
  };
}
