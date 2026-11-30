/**
 * `PD-CONFIG-015` / `PD-ORCH-025` / `PD-TOOLS-023`: the figures three shipped defaults now carry, and the harness
 * agreeing with them.
 *
 * The three directives move a *shipped* default only, and each is narrowed in `docs/spec/` rather than written into a
 * requirement's text. That leaves one class of defect with no unit test to catch it: **a second copy of the figure
 * somewhere a reading surface holds**, which keeps naming the old value after the product has moved. One such copy
 * existed in this very directory — `live-run.mjs` compared the duress launch's Per-agent timeout against a typed 1200 s,
 * so on the 1500 s default it would have called the product's own default a raised limit and written that into a duress
 * pack whose own `childTimeoutS` said otherwise.
 *
 * What is asserted here is only the pair of things a test can decide:
 *
 *  1. the shipped figures themselves, so that a later edit to `RUNTIME_DEFAULTS` or `COMPRESSOR_DEFAULTS` that does not
 *     mean to move them fails where it is made rather than in a proof six weeks later; and
 *  2. the harness's copy, which must equal the product's own default, because `PRODUCT_CHILD_TIMEOUT_S` is the only
 *     place a reader of the duress NOTE can learn what "the product's default" is.
 *
 * The directives' *behaviour* — that a workspace stating no strategy chooses per run, that a file stating the mode is
 * what makes a workspace unattended — is asserted against the code that implements it
 * (`packages/config/src/load.test.ts`, `apps/desktop/src/workspace-service/delivery.test.ts`), not here.
 */
import { describe, expect, it } from 'vitest';
import { COMPRESSOR_DEFAULTS, DELEGATION_STRATEGY_DEFAULT, RUNTIME_DEFAULTS } from '@rotaris/config';
import { COMPRESSION_THRESHOLD_PERCENT_DEFAULT, DEFAULT_DELEGATION_STRATEGY, DEFAULT_PRESET } from '@rotaris/contracts';
import { PRODUCT_CHILD_TIMEOUT_MIN, PRODUCT_CHILD_TIMEOUT_S } from './runtime-key.mjs';

describe('PD-CONFIG-015: the figures three shipped defaults carry', () => {
  it('the compression threshold ships 85, where REQ-CONFIG-132 fixed 60', () => {
    expect(COMPRESSOR_DEFAULTS.threshold_percentage).toBe(85);
  });

  it('the iteration cap ships 35, where REQ-CONFIG-112 and REQ-ORCH-070 fixed 20', () => {
    expect(RUNTIME_DEFAULTS.max_iterations).toBe(35);
  });

  it('the per-agent hard timeout ships 1500 s — 25 minutes — where REQ-CONFIG-113, REQ-ORCH-088, REQ-NOTIFY-100 and REQ-MONITOR-121 fixed 1200', () => {
    expect(RUNTIME_DEFAULTS.child_timeout).toBe(1500);
    expect(RUNTIME_DEFAULTS.child_timeout / 60).toBe(25);
  });

  it('the thresholds that are deliberately NOT moved keep their figures (PD-CONFIG-015 clause 3)', () => {
    // The directive states these stay apart: a longer hard limit is not a stall threshold and not a model-response
    // threshold, and conflating them is what REQ-ORCH-089/090 and REQ-MONITOR-121 exist to keep apart.
    expect(RUNTIME_DEFAULTS.child_stall_timeout).toBe(90);
    expect(RUNTIME_DEFAULTS.llm_response_timeout).toBe(120);
    expect(RUNTIME_DEFAULTS.task_consecutive_retry_limit).toBe(3);
  });

  it('the duress harness compares against the product\'s own default rather than a typed figure', () => {
    expect(PRODUCT_CHILD_TIMEOUT_S).toBe(RUNTIME_DEFAULTS.child_timeout);
    expect(PRODUCT_CHILD_TIMEOUT_MIN).toBe(RUNTIME_DEFAULTS.child_timeout / 60);
  });
});

describe('PD-TOOLS-023 and PD-ORCH-025: the two shipped defaults that are one constant each', () => {
  it('the permission preset a run starts from is autonomous, where REQ-TOOLS-046 fixed ask', () => {
    expect(DEFAULT_PRESET).toBe('autonomous');
    expect(RUNTIME_DEFAULTS.permission_mode).toBe(DEFAULT_PRESET);
  });

  it('the delegation strategy a workspace stating none takes is intelligent, where it was orchestrator', () => {
    expect(DELEGATION_STRATEGY_DEFAULT).toBe('intelligent');
    // The one definition, read by the loader and by the surfaces that may not import `@rotaris/config`.
    expect(DELEGATION_STRATEGY_DEFAULT).toBe(DEFAULT_DELEGATION_STRATEGY);
    // Both spellings read the same key, so neither can be renamed into a second definition by accident.
    expect(DELEGATION_STRATEGY_DEFAULT).toBe('intelligent');
  });
});

describe('the figures whose readers are not all in this package', () => {
  /**
   * `packages/ui` and `apps/desktop/src/renderer` each hold a fallback for a figure `@rotaris/config` owns, and the
   * boundary matrix (`eslint.config.js`) forbids both from importing that package. Each fallback therefore reads a
   * constant from `@rotaris/contracts`, which is the one place all three can reach — the arrangement `DEFAULT_PRESET`
   * already had. What this asserts is the pair: the shared constant and the defaults the loader actually ships.
   */
  it('the compression threshold has one figure, whichever package reads it', () => {
    expect(COMPRESSOR_DEFAULTS.threshold_percentage).toBe(COMPRESSION_THRESHOLD_PERCENT_DEFAULT);
    expect(COMPRESSION_THRESHOLD_PERCENT_DEFAULT).toBe(85);
  });
});
