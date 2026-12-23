import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ConfigSnapshot } from '@rotaris/contracts';
import { RuntimeSettings } from './ConfigSettings.js';
import { applyChange, pendingFrom, type PendingChange } from './config-state.js';
import { DICTATION_CONFIG_DEFAULT } from '@rotaris/contracts';

/**
 * The Runtime category's run-start mode hint (REQ-CONFIG-320, REQ-ORCH-152 narrowed by PD-ORCH-003). Until 2026-09-29
 * it read "The plan gate itself is not built in this version." — the gate has been built since ADR-0062, so the
 * sentence told a user that choosing `plan` does nothing, and it said nothing of a session's release
 * (`docs/archive/defects/the-run-start-setting-says-the-plan-gate-is-not-built.md`). What a unit test can show is the
 * markup; the built app's reading is `settings-proof`'s run-start launches.
 */
const snapshot: ConfigSnapshot = {
  workspaceRoot: '/ws', loadOk: true, fatal: null, defaultPersona: 'orchestrator', moneySlider: { stop: 'regular', origin: 'default' }, moneyLevers: null,
  slots: [{ slot: 'large_model', value: 'gpt-4o', origin: 'default', thinking: null, thinkingOrigin: 'default', follows: null, afterRemoval: null }],
  models: ['gpt-4o'], modelProviders: { 'gpt-4o': null }, imageInputModels: [], modelReasoning: { 'gpt-4o': ['low', 'medium', 'high', 'max'] },
  roles: [],
  runtime: { max_depth: 3, max_active_children: 6, child_timeout: 1200, max_iterations: 20, allow_outside_workspace: false, permission_mode: 'ask', improvement_collector_enabled: true, improvement_collector_timeout: 60, retrospective_timeout: 120, keep_going: false, run_start_mode: 'plan', memory_diagnostics_enabled: false, sandbox_mode: 'off', sandbox_writable_roots: [], sandbox_allow_network: false, network_egress_policy: 'ask', network_allowed_hosts: [], network_denied_hosts: [], additional_read_only_roots: [], tool_call_timeout: 30, approval_timeout_seconds: 300 },
  rawRuntime: { workspace: null, global: null },
  circuitBreakerEnabled: true, circuitBreakerReview: { review_mode: 'on_signal', review_interval_tool_calls: 20, review_interval_messages: 20, max_redirects: 5, escalation: 'warn', model: 'small_model' }, advisor: { enabled: true, max_uses: 3 }, compressorThresholdPercentage: 60, display: { show_tool_results: true, show_tool_inputs: true, tool_result_lines: 10, tool_input_lines: 2 },
  skills: { enabled: true, overrides: {}, invocation_overrides: {} }, instructionsPolicy: { overrides: {} }, dictation: DICTATION_CONFIG_DEFAULT, injectAgentsMd: true, worktreeStorageSubpath: 'worktrees', delegationStrategy: 'orchestrator', instructions: [], referential: [], warnings: [],
  files: { workspace: '/ws/.rotaris/agents.yaml', global: '/cfg/agents.yaml' },
};

const outcome = async () => ({ ok: true as const });
function render(extra: Partial<Parameters<typeof RuntimeSettings>[0]> = {}): string {
  const props: Parameters<typeof RuntimeSettings>[0] = {
    snapshot, pending: pendingFrom(snapshot), dirty: false, loading: false, error: null, serviceAvailable: true,
    onChange: () => {}, onSave: outcome, onDiscard: () => {}, onSetField: outcome, ...extra,
  };
  return renderToStaticMarkup(createElement(RuntimeSettings, props));
}
/** The hint the run-start control carries — the first hint after the selector — with the markup's entities read back as text. */
function hint(markup: string): { released: string | null; text: string } {
  const after = markup.slice(markup.indexOf('id="run-start-mode"'));
  const m = /<span[^>]*settings__hint[^>]*>(.*?)<\/span>/.exec(after);
  if (!m) throw new Error('the run-start mode control carries no hint');
  expect(m[0]).toContain('data-testid="run-start-hint"');
  const released = /data-released="(true|false)"/.exec(m[0])?.[1] ?? null;
  return { released, text: m[1]!.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&') };
}

describe('the run-start mode hint (REQ-ORCH-152, REQ-CONFIG-320, PD-ORCH-003)', () => {
  it('REQ-ORCH-152: says what `plan` does — the next run held at the plan gate — and never that the gate is not built', () => {
    const { text, released } = hint(render());
    expect(text).not.toMatch(/not built/i);
    expect(text).toMatch(/next run/);
    expect(text).toMatch(/plan gate/);
    expect(text).toMatch(/before it changes anything/);
    // REQ-ORCH-153's answer group is not held, and the hint does not promise that it is.
    expect(text).toMatch(/question or an exploration is not held/);
    expect(released).toBe('false');
    expect(text).not.toMatch(/released/);
  });

  it('PD-ORCH-003: for a followed session holding a release, it states that the session is released and names the gesture that re-arms it', () => {
    const { text, released } = hint(render({ planReleased: true }));
    expect(released).toBe('true');
    expect(text).not.toMatch(/not built/i);
    expect(text).toMatch(/This session is released/);
    expect(text).toMatch(/whatever this setting says/);
    // OQ-137: the settings control defers to Save and re-arms nothing, so the hint names the control that does.
    expect(text).toMatch(/Plan first/);
    expect(text).toMatch(/composer's run-start control/);
  });

  it('a session that holds no release reads as the base hint', () => {
    expect(hint(render({ planReleased: false })).text).toBe(hint(render()).text);
  });
});

/**
 * PD-CONFIG-022 clause 3: the page says when a guard changed and not saved counts. A run takes the stricter value at once and the
 * looser one after Save, so a page that showed only the picked value read as in force where it was not.
 */
describe('the guards of the Runs page say when an unsaved change counts (PD-CONFIG-022)', () => {
  const page = (saved: Partial<ConfigSnapshot>, change?: PendingChange): { start: string; breaker: string } => {
    const from = { ...snapshot, ...saved };
    const html = render({ part: 'runs', snapshot: from, pending: change === undefined ? pendingFrom(from) : applyChange(pendingFrom(from), change) });
    const row = (id: string): string => (new RegExp(`<div class="settings__action"><(?:label for|span id)="${id}">[\\s\\S]*?</div>`).exec(html)?.[0] ?? 'no row').replace(/<option[\s\S]*?<\/option>/g, '').replace(/<[^>]+>/g, ' ');
    return { start: row('run-start-mode'), breaker: row('cb-label') };
  };
  const started = (run_start_mode: 'auto' | 'plan') => ({ runtime: { ...snapshot.runtime, run_start_mode } });

  it('says nothing while the page shows what is saved', () => {
    expect(page({}).start).toContain('Run-start mode');
    expect(page({}).breaker).toContain('Circuit breaker');
    expect(`${page({}).start}${page({}).breaker}`).not.toContain('Not saved');
  });

  it('the plan gate: `auto` over a saved `plan` waits for Save, `plan` over a saved `auto` holds the next run', () => {
    expect(page(started('plan'), { kind: 'runtime', key: 'run_start_mode', value: 'auto' }).start).toContain('Not saved · applies after Save');
    expect(page(started('auto'), { kind: 'runtime', key: 'run_start_mode', value: 'plan' }).start).toContain('Not saved · next run uses this');
  });

  it('the circuit breaker: off waits for Save, on watches the next run', () => {
    expect(page({ circuitBreakerEnabled: true }, { kind: 'circuitBreaker', value: false }).breaker).toContain('Not saved · applies after Save');
    expect(page({ circuitBreakerEnabled: false }, { kind: 'circuitBreaker', value: true }).breaker).toContain('Not saved · next run uses this');
  });
});
