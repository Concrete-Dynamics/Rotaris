import type { RunLimitsChange } from '@rotaris/contracts';
import { addAmounts, formatAmount, isAmount, isPositiveAmount, reachesShare } from '@rotaris/kernel';
import type { PricedUsage } from './pricing.js';

/**
 * PD-ORCH-027: what one RUN has used, and the limits it is held to. Pure — the count, the two shares, the words — so the
 * run (`run.ts`) decides only when to ask it and what a reached limit does.
 *
 * The run's count is not the session's. `Aggregates` holds the session's totals, which span every run it had; a limit is
 * on one run, whose count lasts through a pause, a stop, a quit and a crash (clause 2) and starts at zero after a run that
 * ended. A continue builds a new `Run`, so the count travels in `sessions.run_limits` with the limits chosen for the run
 * alone (clause 7) and the 80 percent notices already given (clause 5).
 */

/** The limits in force; null is no limit (clause 1). */
export interface RunLimits {
  readonly money: string | null;
  readonly tokens: number | null;
}
export const NO_RUN_LIMITS: RunLimits = { money: null, tokens: null };

export type RunLimitKind = keyof RunLimits;

/** Clause 5's share, in percent. */
export const RUN_LIMIT_NOTICE_PERCENT = 80;

/** One limit and what stands against it. Money carries the currency of its sum, '' where the provider named none. */
export type LimitUse =
  | { readonly kind: 'money'; readonly sum: string; readonly limit: string; readonly currency: string }
  | { readonly kind: 'tokens'; readonly sum: number; readonly limit: number };

/** A currency's name as the count keeps it: `usd` and `USD ` are one, and a text of any length is not a name. */
const CURRENCY_MAX = 16;
const currencyOf = (named: string | undefined): string => (named ?? '').trim().toUpperCase().slice(0, CURRENCY_MAX);

interface Stored {
  readonly tokens: number;
  readonly money: Readonly<Record<string, string>>;
  readonly chosen: { readonly money?: string; readonly tokens?: number };
  readonly told: readonly RunLimitKind[];
  readonly over: boolean;
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0);
const record = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});

export class RunLimitsCount {
  private tokens = 0;
  /** Clause 4: one sum per currency, never added to another. */
  private money = new Map<string, string>();
  private chosen: RunLimits = NO_RUN_LIMITS;
  private told = new Set<RunLimitKind>();
  private over = false;

  /** The count as the session's row holds it. A column that cannot be read is a run that counted nothing, as NULL is. */
  static from(stored: string | null | undefined): RunLimitsCount {
    const c = new RunLimitsCount();
    if (stored === null || stored === undefined) return c;
    let v: Record<string, unknown>;
    try { v = record(JSON.parse(stored)); } catch { return c; }
    const chosen = record(v['chosen']);
    c.tokens = count(v['tokens']);
    for (const [currency, sum] of Object.entries(record(v['money']))) if (typeof sum === 'string' && isAmount(sum)) c.money.set(currency, sum);
    c.chosen = {
      money: typeof chosen['money'] === 'string' && isPositiveAmount(chosen['money']) ? chosen['money'] : null,
      tokens: count(chosen['tokens']) > 0 ? count(chosen['tokens']) : null,
    };
    for (const kind of ['money', 'tokens'] as const) if (Array.isArray(v['told']) && v['told'].includes(kind)) c.told.add(kind);
    c.over = v['over'] === true;
    return c;
  }

  encode(): string {
    const stored: Stored = {
      tokens: this.tokens, money: Object.fromEntries(this.money),
      chosen: { ...(this.chosen.money === null ? {} : { money: this.chosen.money }), ...(this.chosen.tokens === null ? {} : { tokens: this.chosen.tokens }) },
      told: [...this.told], over: this.over,
    };
    return JSON.stringify(stored);
  }

  /** Clause 2: "a new run starts at zero" — after a run that ended, and with none of the limits chosen for that one. */
  begin(): this {
    if (!this.over) return this;
    this.tokens = 0;
    this.money = new Map();
    this.chosen = NO_RUN_LIMITS;
    this.told = new Set();
    this.over = false;
    return this;
  }

  /** The run ended: whatever the session does next is another run. */
  end(): void {
    this.over = true;
  }

  get ended(): boolean {
    return this.over;
  }

  /** An automatic restart of the run that just ended is that run going on (REQ-NOTIFY-070), so its count and its chosen limits stand. */
  reopen(): void {
    this.over = false;
  }

  /** Clause 7: the limits chosen for this run alone; a limit left out stands, and null returns it to the setting. */
  choose(change: RunLimitsChange): void {
    this.begin();
    this.chosen = {
      money: change.money === undefined ? this.chosen.money : change.money,
      tokens: change.tokenUsage === undefined ? this.chosen.tokens : change.tokenUsage,
    };
  }

  /** The limits chosen for the session's run, or null where it follows the settings; an ended run's are the next one's no more. */
  get choice(): { money: string | null; tokenUsage: number | null } | null {
    const { money, tokens } = this.chosen;
    return this.over || (money === null && tokens === null) ? null : { money, tokenUsage: tokens };
  }

  /** The limits in force: the ones chosen for this run over the configured ones. */
  under(configured: RunLimits): RunLimits {
    return { money: this.chosen.money ?? configured.money, tokens: this.chosen.tokens ?? configured.tokens };
  }

  /** Clauses 2 to 4: one completed request. False where it moved nothing — an attempt the provider counted nothing for. */
  add(u: PricedUsage): boolean {
    this.tokens += u.input + u.output;
    if (u.cost !== undefined && isAmount(u.cost)) {
      // A figure the product priced itself is at rates that name no currency (REQ-CONFIG-088).
      const currency = u.pricing === 'reported' ? currencyOf(u.currency) : '';
      this.money.set(currency, addAmounts(this.money.get(currency) ?? '0', u.cost));
    }
    return u.input > 0 || u.output > 0 || u.cost !== undefined;
  }

  /** Every limit whose use has reached `percent` of it: money once per currency that has, then the tokens. */
  reaching(limits: RunLimits, percent: number): LimitUse[] {
    const { money, tokens } = limits;
    const out: LimitUse[] = [];
    if (money !== null) for (const [currency, sum] of this.money) if (reachesShare(sum, money, percent)) out.push({ kind: 'money', sum, limit: money, currency });
    if (tokens !== null && this.tokens * 100 >= tokens * percent) out.push({ kind: 'tokens', sum: this.tokens, limit: tokens });
    return out;
  }

  /**
   * Clause 5: the limits that have just come to 80 percent, each told once in this run — marked here, so the next request
   * tells nothing. A limit already reached is left unmarked: its pause is what the person is told, and a raise may bring
   * 80 percent of the new number later.
   */
  takeNear(limits: RunLimits): LimitUse[][] {
    const reached = new Set(this.reaching(limits, 100).map((u) => u.kind));
    const near = this.reaching(limits, RUN_LIMIT_NOTICE_PERCENT).filter((u) => !reached.has(u.kind) && !this.told.has(u.kind));
    return (['money', 'tokens'] as const).flatMap((kind) => {
      const uses = near.filter((u) => u.kind === kind);
      if (uses.length === 0) return [];
      this.told.add(kind);
      return [uses];
    });
  }

  /** The uses of `kinds` as they stand now, against the limits a pause was taken at: requests in flight have finished since. */
  standing(limits: RunLimits, kinds: ReadonlySet<RunLimitKind>): LimitUse[] {
    return this.reaching(limits, 100).filter((u) => kinds.has(u.kind));
  }
}

const grouped = (n: number): string => n.toLocaleString('en-US');

/** A limit as it was stated: rounded for display only where the rounding is the same number. */
function limitAmount(limit: string): string {
  const shown = formatAmount(limit);
  return shown !== null && reachesShare(shown, limit, 100) && reachesShare(limit, shown, 100) ? shown : limit;
}

function usePhrase(u: LimitUse): string {
  if (u.kind === 'tokens') return `used ${grouped(u.sum)} of its limit of ${grouped(u.limit)} tokens`;
  const code = u.currency === '' ? '' : ` ${u.currency}`;
  return `spent ${formatAmount(u.sum) ?? u.sum}${code} of its money limit of ${limitAmount(u.limit)}${code}`;
}

/** What the run used against the limits named, as a sentence's end: "spent 5.02 of its money limit of 5.00 and used …". */
export function limitUseText(uses: readonly LimitUse[]): string {
  return uses.map(usePhrase).join(' and ');
}

export function limitNames(uses: readonly LimitUse[]): string {
  const kinds = [...new Set(uses.map((u) => (u.kind === 'money' ? 'money' : 'token')))];
  return `${kinds.join(' and ')} ${kinds.length === 1 ? 'limit' : 'limits'}`;
}
const itOrThey = (uses: readonly LimitUse[]): string => (new Set(uses.map((u) => u.kind)).size === 1 ? 'the limit is' : 'the limits are');

export interface LimitWords {
  readonly headline: string;
  readonly detail: string;
  /** The transcript row. */
  readonly row: string;
}

/** Clause 5: a notice and no row. */
export function nearLimitWords(uses: readonly LimitUse[]): Omit<LimitWords, 'row'> {
  return { headline: `Run reached ${RUN_LIMIT_NOTICE_PERCENT}% of its ${limitNames(uses)}`, detail: `The run ${limitUseText(uses)}. It pauses when the limit is reached.` };
}

/** Clause 6: the pause, in one wording for the notice and the row. */
export function limitPauseWords(uses: readonly LimitUse[]): LimitWords {
  const after = `It can continue once ${itOrThey(uses)} raised.`;
  return { headline: `Run paused at its ${limitNames(uses)}`, detail: `The run ${limitUseText(uses)}. ${after}`, row: `Run paused: it ${limitUseText(uses)}. ${after}` };
}

/** A limit reached while the run wrote the plan it now waits on: the gate already holds it, and what follows will not start. */
export function limitAtGateWords(uses: readonly LimitUse[]): LimitWords {
  const detail = `The run ${limitUseText(uses)}. Its plan is ready for your decision; it can be approved or revised once ${itOrThey(uses)} raised.`;
  return { headline: `Run reached its ${limitNames(uses)}`, detail, row: detail };
}

/** The answer to an approve or a revise given while the limit is still reached: the gate stays held and nothing is lost. */
export function limitDecisionWords(uses: readonly LimitUse[]): string {
  return `The run ${limitUseText(uses)}. Its plan can be approved or revised once ${itOrThey(uses)} raised.`;
}

/** A limit reached by the request that finished the work: there was nothing left to pause, and the person is still told. */
export function limitAtEndWords(uses: readonly LimitUse[]): LimitWords {
  const detail = `The run ${limitUseText(uses)}. Its work was already finished, so nothing was paused.`;
  return { headline: `Run finished at its ${limitNames(uses)}`, detail, row: detail };
}
