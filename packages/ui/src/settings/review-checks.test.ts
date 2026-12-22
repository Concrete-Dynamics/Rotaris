import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DICTATION_CONFIG_DEFAULT, VERIFIER_CONFIG_DEFAULT, type ConfigSnapshot, type VerifierView } from '@rotaris/contracts';
import { ReviewSettings, checkNote, checkRoleWords, gateRows, verifierOf } from './ReviewSettings.js';
import { SETTINGS_INDEX } from './pages.js';
import { pendingFrom } from './config-state.js';
import type { ConfigSettingsProps } from './ConfigSettings.js';

/**
 * PD-CONFIG-018 (R-155): Settings › Review holds the checks and the judgments and gates read off the `verifier:`
 * section beside the improvement loop that was already the page's (PD-CONFIG-012 clause 1). These hold what the page
 * DRAWS: the facts of every declared check, both empty states, and — as firmly as anything drawn — what it must not
 * draw, because calibrating the gate is not built: no calibration action, no coverage figure, no gap count, no
 * "not covered" status.
 *
 * Two sentences that once stood on every row and held for one are held here as well: a failure pattern declared by a
 * role that does not read it, and the skipped check two live rules disagree about — which the page names as a
 * disagreement and not as a fact — beside the sentence saying no suite runs yet.
 */
const snapshotWith = (verifier?: VerifierView): ConfigSnapshot => ({
  workspaceRoot: '/ws', loadOk: true, fatal: null, defaultPersona: 'orchestrator', moneySlider: { stop: 'regular', origin: 'default' }, moneyLevers: null,
  slots: [{ slot: 'large_model', value: 'gpt-4o', origin: 'default', thinking: null, thinkingOrigin: 'default', follows: null, afterRemoval: null }],
  models: ['gpt-4o'], modelProviders: { 'gpt-4o': null }, imageInputModels: [], modelReasoning: { 'gpt-4o': ['low', 'medium', 'high', 'max'] },
  roles: [],
  runtime: {
    max_depth: 3, max_active_children: 6, child_timeout: 1200, max_iterations: 20, allow_outside_workspace: false, permission_mode: 'ask',
    improvement_collector_enabled: true, improvement_collector_timeout: 60, retrospective_timeout: 120, keep_going: false, run_start_mode: 'auto',
    memory_diagnostics_enabled: false, sandbox_mode: 'off', sandbox_writable_roots: [], sandbox_allow_network: false,
    network_egress_policy: 'ask', network_allowed_hosts: [], network_denied_hosts: [],
    additional_read_only_roots: [], tool_call_timeout: 30, approval_timeout_seconds: 300,
  },
  rawRuntime: { workspace: null, global: null },
  circuitBreakerEnabled: true,
  circuitBreakerReview: { review_mode: 'on_signal', review_interval_tool_calls: 20, review_interval_messages: 20, max_redirects: 5, escalation: 'warn', model: 'small_model' },
  advisor: { enabled: true, max_uses: 3 }, compressorThresholdPercentage: 60,
  display: { show_tool_results: true, show_tool_inputs: true, tool_result_lines: 10, tool_input_lines: 2 },
  skills: { enabled: true, overrides: {}, invocation_overrides: {} }, instructionsPolicy: { overrides: {} },
  dictation: DICTATION_CONFIG_DEFAULT, injectAgentsMd: true, worktreeStorageSubpath: 'worktrees', delegationStrategy: 'orchestrator',
  instructions: [], referential: [], warnings: [],
  files: { workspace: '/ws/.rotaris/agents.yaml', global: '/cfg/agents.yaml' },
  ...(verifier === undefined ? {} : { verifier }),
});
const outcome = async () => ({ ok: true as const });
function render(snapshot: ConfigSnapshot): string {
  const saved = pendingFrom(snapshot);
  const props: ConfigSettingsProps = {
    snapshot, pending: saved, dirty: false, loading: false, error: null, serviceAvailable: true,
    onChange: () => {}, onSave: outcome, onDiscard: () => {}, onSetField: outcome,
  };
  return renderToStaticMarkup(createElement(ReviewSettings, props));
}
const SUITE: VerifierView = {
  ...VERIFIER_CONFIG_DEFAULT,
  suiteDeclared: true,
  gateCompletion: false,
  suiteTimeout: null,
  probeTimeout: 45,
  maxRepairAttempts: 0,
  checks: [
    { name: 'unit tests', command: 'pnpm vitest run', role: 'test', severity: 'blocking', timeout: 420, cwd: null, failurePattern: null },
    { name: 'lint', command: 'npm run lint', role: 'lint', severity: 'advisory', timeout: 600, cwd: 'packages/ui', failurePattern: 'warning' },
  ],
};

describe('PD-CONFIG-018 — Settings › Review draws the checks the configuration declares', () => {
  it('one row per check, the four facts in the columns the direction drew, the two unset facts in the row\'s explanation', () => {
    const html = render(snapshotWith(SUITE));
    expect(html).toMatch(/<table[^>]*class="[^"]*review__checks/);
    expect(html.match(/data-testid="review-check"/g)).toHaveLength(2);
    for (const heading of ['Check', 'Command', 'Role', 'Effect', 'Limit']) expect(html).toContain(`>${heading}</th>`);
    expect(html).toContain('unit tests');
    expect(html).toContain('pnpm vitest run');
    expect(html).toContain('>Test</td>');
    expect(html).toContain('>Blocking</td>');
    expect(html).toContain('>420 s</td>');
    expect(html).toContain('>Advisory</td>');
    // REQ-CONFIG-145: unset means deliberately unstated — never `other`, never a blank cell.
    const unstated = render(snapshotWith({ ...VERIFIER_CONFIG_DEFAULT, suiteDeclared: true, checks: [{ name: 'soak', command: 'pnpm soak', role: null, severity: 'blocking', timeout: 86_400, cwd: null, failurePattern: null }] }));
    expect(unstated).toContain('>Unstated</td>');
    expect(unstated).not.toContain('>Other</td>');
    expect(checkRoleWords(null)).toBe('Unstated');
    // A declared pattern is honoured for a check of role `test` and for no other role, so the sentence stands
    // on the row it is true of and nowhere else: the lint row declares a pattern the run will not read, and says so.
    expect(html).toContain('Runs in packages/ui, relative to the workspace root. Declares the failure pattern warning, which a run honours for a check of role test and for no other role; this row is recorded on its exit status alone.');
    expect(html).not.toContain('(a check of role test)');
    expect(html).toContain('Runs from the workspace root. Recorded on its exit status alone.');
    const testRole = render(snapshotWith({ ...VERIFIER_CONFIG_DEFAULT, suiteDeclared: true, checks: [{ name: 'unit tests', command: 'pytest -q', role: 'test', severity: 'blocking', timeout: 420, cwd: null, failurePattern: 'FAILED' }] }));
    expect(testRole).toContain('Also recorded failed where FAILED matches, whatever the exit status was.');
    expect(testRole).not.toContain('for no other role');
    // An unset role is not `test` either (REQ-CONFIG-145), so the row says what holds of it however the file reads.
    const unstatedRole = render(snapshotWith({ ...VERIFIER_CONFIG_DEFAULT, suiteDeclared: true, checks: [{ name: 'soak', command: 'pnpm soak', role: null, severity: 'blocking', timeout: 86_400, cwd: null, failurePattern: 'FAILED' }] }));
    expect(unstatedRole).toContain('Declares the failure pattern FAILED, which a run honours for a check of role test and for no other role');
  });

  it('names the suite that does not run yet, and the one point where two live rules disagree about a skipped check', () => {
    const html = render(snapshotWith(SUITE));
    // No runner: the checks table and the five gate rows are a rule and not a result, said in words rather than left
    // to the present tense.
    expect(html).toContain('data-testid="review-no-runner"');
    expect(html).toContain('No suite runs yet');
    expect(html).toContain('nothing in this build executes a check or puts a gate to a run');
    // The notice's scope is the two readouts: the improvement controls below it are not rows of a rule, so it says
    // "every row of the checks table and of the five judgments and gates", never "every row on this page".
    expect(html).toContain('Every row of the checks table and of the five judgments and gates');
    expect(html).not.toContain('Every row on this page');
    // REQ-CONFIG-141 reads a skipped check as withholding nothing; under REQ-ORCH-124 a blocking check skipped for an
    // exhausted budget leaves the gate unsatisfied. The row names the disagreement and takes no side.
    expect(html).toContain('is not settled between two rules that both stand');
    expect(html).toContain('leave the gate unsatisfied, since it never answered its question');
    expect(html).toContain('reads a skipped check as withholding completion from nothing');
    expect(html).not.toContain('a skipped check never withholds completion');
  });

  it('the two empty states are told apart: an unstated suite from a declared empty one (REQ-CONFIG-139)', () => {
    const unstated = render(snapshotWith());
    expect(unstated).toContain('data-testid="review-checks-empty"');
    expect(unstated).toContain('No checks are declared.');
    expect(unstated).not.toMatch(/<table[^>]*review__checks/);
    const declared = render(snapshotWith({ ...VERIFIER_CONFIG_DEFAULT, suiteDeclared: true }));
    expect(declared).toContain('declares an empty suite');
    // A snapshot that carries no section at all (an older projection) reads exactly as the unstated one.
    expect(verifierOf(snapshotWith())).toEqual(VERIFIER_CONFIG_DEFAULT);
  });

  it('the five judgments read the resolved values, and a stated null suite budget is not the default', () => {
    const html = render(snapshotWith(SUITE));
    expect(html).toContain('data-testid="review-gate-completion"');
    expect(html).toContain('data-testid="review-suite-timeout"');
    expect(html).toContain('data-testid="review-author-gate"');
    expect(html).toContain('data-testid="review-probe-timeout"');
    expect(html).toContain('data-testid="review-max-repair-attempts"');
    expect(html).toContain('>No suite budget</span>');
    expect(html).toContain('>45 s</span>');
    expect(html).toContain('>0</span>');
    expect(gateRows(VERIFIER_CONFIG_DEFAULT).map((row) => `${row.label}=${row.value}`)).toEqual(['Completion gate=On', 'Suite budget=900 s', 'Suite authoring=On', 'Probe budget=30 s', 'Repair passes=2']);
  });

  it('names the calibration and states that it is not built — and offers no action, no coverage figure, no gap count', () => {
    const html = render(snapshotWith(SUITE));
    expect(html).toContain('data-testid="review-calibration"');
    expect(html).toContain('Calibrate the gate');
    expect(html).toContain('>Not built</span>');
    expect(html).toContain('this page starts no calibration and reports no coverage');
    // No filled action, and no act of editing the suite: this page writes none of the section; its dedicated writer is
    // REQ-LIBRARY-063's gate application, and the generic writes reach it too.
    expect(html).not.toMatch(/btn-primary/);
    for (const forbidden of ['Add check', 'Edit check', 'Remove check', 'Not covered', 'Covered roles', 'Calibrate now']) expect(html).not.toContain(forbidden);
    expect(html).not.toMatch(/\d+ (of|\/) \d+ (roles|checks) covered/);
  });

  it('draws the page\'s own labels the find index names (PD-CONFIG-012 clause 6)', () => {
    const html = render(snapshotWith(SUITE));
    for (const entry of SETTINGS_INDEX.filter((e) => e.page === 'review')) expect(html).toContain(entry.label);
    // The improvement rows the page inherited stand under their own heading, with their hint unchanged.
    expect(html.indexOf('Improvement loop')).toBeGreaterThan(html.indexOf('Judgments and gates'));
    expect(html).toContain('data-testid="improvement-timeout-hint"');
  });

  it('a check\'s working directory and failure pattern are the row\'s explanation, and neither adds a column', () => {
    expect(checkNote({ name: 's', command: 'c', role: null, severity: 'blocking', timeout: 600, cwd: null, failurePattern: null })).toBe('Runs from the workspace root. Recorded on its exit status alone.');
    const html = render(snapshotWith(SUITE));
    expect(html.match(/<th scope="col"/g)).toHaveLength(6);
    expect(html).not.toContain('<th scope="col">Working directory</th>');
  });
});
