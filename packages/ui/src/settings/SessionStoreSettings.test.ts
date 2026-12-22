import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DICTATION_CONFIG_DEFAULT, STORE_CONFIG_DEFAULT, type ConfigSnapshot, type StoreStatus } from '@rotaris/contracts';
import type { ConfigSettingsProps } from './ConfigSettings.js';
import { applyChange, pendingFrom, storeFieldUpdate } from './config-state.js';
import { SETTINGS_INDEX } from './pages.js';
import {
  formatCompactCount,
  formatStoreBytes,
  meterToneFor,
  SessionStoreSettings,
  type SessionStoreDiscoverySummary,
  type SessionStoreSettingsProps,
} from './SessionStoreSettings.js';

const baseSnapshot: ConfigSnapshot = {
  workspaceRoot: '/repo/demo',
  loadOk: true,
  fatal: null,
  defaultPersona: 'orchestrator',
  moneySlider: { stop: 'regular', origin: 'default' },
  moneyLevers: null,
  slots: [
    { slot: 'large_model', value: 'gpt-4o', origin: 'default', thinking: null, thinkingOrigin: 'default', follows: null, afterRemoval: null },
    { slot: 'small_model', value: 'gpt-4o-mini', origin: 'workspace', thinking: null, thinkingOrigin: 'default', follows: null, afterRemoval: { value: 'gpt-4o-mini', origin: 'default', follows: null, thinking: null, thinkingOrigin: 'default' } },
  ],
  models: ['gpt-4o', 'gpt-4o-mini'],
  modelProviders: { 'gpt-4o': null, 'gpt-4o-mini': null },
  imageInputModels: [],
  modelReasoning: {},
  roles: [],
  runtime: {
    max_depth: 3,
    max_active_children: 6,
    child_timeout: 1200,
    max_iterations: 20,
    allow_outside_workspace: false,
    permission_mode: 'ask',
    improvement_collector_enabled: true,
    improvement_collector_timeout: 60,
    retrospective_timeout: 120,
    keep_going: false,
    run_start_mode: 'auto',
    memory_diagnostics_enabled: false,
    sandbox_mode: 'off',
    sandbox_writable_roots: [],
    sandbox_allow_network: false,
    network_egress_policy: 'ask',
    network_allowed_hosts: [],
    network_denied_hosts: [],
    additional_read_only_roots: [],
    tool_call_timeout: 30,
    approval_timeout_seconds: 300,
  },
  rawRuntime: { workspace: null, global: null },
  circuitBreakerEnabled: true,
  circuitBreakerReview: {
    review_mode: 'on_signal',
    review_interval_tool_calls: 20,
    review_interval_messages: 20,
    max_redirects: 5,
    escalation: 'warn',
    model: 'small_model',
  },
  advisor: { enabled: true, max_uses: 3 },
  compressorThresholdPercentage: 60,
  display: { show_tool_results: true, show_tool_inputs: true, tool_result_lines: 10, tool_input_lines: 2 },
  skills: { enabled: true, overrides: {}, invocation_overrides: {} },
  instructionsPolicy: { overrides: {} },
  dictation: DICTATION_CONFIG_DEFAULT,
  injectAgentsMd: true,
  worktreeStorageSubpath: 'worktrees',
  storeConfig: {
    resolved: { ...STORE_CONFIG_DEFAULT },
    workspace: {},
    global: {},
  },
  delegationStrategy: 'orchestrator',
  instructions: [],
  referential: [],
  warnings: [],
  files: { workspace: '/repo/demo/.rotaris/agents.yaml', global: '/cfg/agents.yaml' },
};

const healthyStatus: StoreStatus = {
  workspaceId: '4a7f9c12e0b44b1ca8f21e0d9b3c4d5e',
  storeHealth: 'healthy',
  schemaVersion: 40,
  journalMode: 'WAL',
  storeBytes: 42 * 1024 * 1024,
  sessionCount: 14,
  isolatedSessionCount: 3,
  maxCheckpointsPerSession: 18,
  maxEventsPerSession: 16_500,
  activeWorktrees: 2,
  sessionLogBytes: 1_572_864,
  sessionLogCount: 6,
  displacedCopies: 1,
  activeRuns: 0,
};

const discovery: SessionStoreDiscoverySummary = {
  signedIn: 2,
  models: 9,
  assignedSlots: 4,
  totalSlots: 5,
};

const noop = () => {};
const decoded = (html: string): string => html.replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&');

function makeConfigProps(snapshot: ConfigSnapshot = baseSnapshot, pending = pendingFrom(snapshot)): ConfigSettingsProps {
  return {
    snapshot,
    loading: false,
    pending,
    dirty: pending !== pendingFrom(snapshot),
    serviceAvailable: true,
    error: null,
    onChange: noop,
    onSave: async () => ({ ok: true }),
    onDiscard: noop,
    onSetField: async () => ({ ok: true }),
  };
}

function draw(overrides: Partial<SessionStoreSettingsProps> = {}): string {
  const props: SessionStoreSettingsProps = {
    workspace: '/repo/demo',
    config: makeConfigProps(),
    storeStatus: healthyStatus,
    discoverySummary: discovery,
    storeHeld: null,
    runActive: false,
    busyAction: null,
    message: null,
    onBackup: noop,
    onRestore: noop,
    onEstablishStore: noop,
    ...overrides,
  };
  return decoded(renderToStaticMarkup(createElement(SessionStoreSettings, props)));
}

describe('PD-SESSION-006 — Settings › Session store Rules Ledger', () => {
  it('renders the toolbar, three ruled section headings, column headers, and every SETTINGS_INDEX label for store', () => {
    const html = draw();
    expect(html).toContain('data-testid="session-store-ledger"');
    expect(html).toContain('Edit scope');
    expect(html).toContain('Workspace');
    expect(html).toContain('Global');
    expect(html).toContain('data-ledger-filter="all"');
    expect(html).toContain('data-ledger-filter="changed"');
    expect(html).toContain('data-ledger-filter="readonly"');
    expect(html).toContain('Reset to defaults');

    for (const heading of ['Checkpoints', 'Retention and logs', 'Store actions and bindings']) {
      expect(html).toContain(`>${heading}</h2>`);
    }
    for (const col of ['Setting', 'Value', 'Observed', 'Origin']) {
      expect(html).toContain(`<th scope="col">${col}</th>`);
    }

    const storeIndexLabels = SETTINGS_INDEX.filter((entry) => entry.page === 'store').map((entry) => entry.label);
    expect(storeIndexLabels).toHaveLength(11);
    for (const label of storeIndexLabels) {
      expect(html).toContain(label);
    }
  });

  it('displays live observed store telemetry, retention meters, recovery health, workspace identity, and discovery summary', () => {
    const html = draw();
    expect(html).toContain('18 / 50');
    expect(html).toContain('16.5k / 20k');
    expect(html).toContain('2 active');
    expect(html).toContain('1.5 MB across 6 logs');
    expect(html).toContain('42.0 MB · 14 sessions');
    expect(html).toContain('Ready · 0 active runs');
    expect(html).toContain('Healthy: no recovery needed');
    expect(html).toContain('SQLite v40 · WAL');
    expect(html).toContain(healthyStatus.workspaceId!);
    expect(html).toContain('1 displaced copy');
    expect(html).toContain('2 signed in · 9 models');
    expect(html).toContain('4/5 slots');
    expect(html).not.toContain('data-testid="store-pending-summary"');

    const lockedHtml = draw({ storeStatus: { ...healthyStatus, activeRuns: 2, displacedCopies: 2 }, runActive: true });
    expect(lockedHtml).toContain('Locked · 2 active runs');
    expect(lockedHtml).toContain('2 displaced copies');
    expect(lockedHtml).toContain('Locked while a run is active');
  });

  it('shows the pending summary strip with diffs and target scope sentence when store rules have staged edits', () => {
    const saved = pendingFrom(baseSnapshot);
    const fields = storeFieldUpdate(baseSnapshot, saved, 'workspace', 'checkpointsMaxPerSession', 40);
    const pending = applyChange(saved, { kind: 'store', scope: 'workspace', fields });
    const html = draw({ config: makeConfigProps(baseSnapshot, pending) });
    expect(html).toContain('data-testid="store-pending-summary"');
    expect(html).toContain('Checkpoints per session');
    expect(html).toContain('50 → 40');
    expect(html).toContain('Writes to workspace configuration on Save');
  });

  it('preserves store-resolution recovery controls and proof selectors for missing and corrupt stores (REQ-SESSION-202, OQ-477)', () => {
    const missingHtml = draw({
      storeHeld: 'missing',
      storeStatus: { ...healthyStatus, storeHealth: 'missing', schemaVersion: null, journalMode: null },
    });
    expect(missingHtml).toContain('data-ui="settings-establish-store"');
    expect(missingHtml).toContain('class="settings__action store-ledger__recovery-action"');
    expect(missingHtml).toContain('Start a new session store…');
    expect(missingHtml).toContain('Missing store');

    const corruptHtml = draw({
      storeHeld: 'corrupt',
      storeStatus: { ...healthyStatus, storeHealth: 'corrupt', schemaVersion: null, journalMode: null },
    });
    expect(corruptHtml).toContain('data-ui="settings-set-aside-store"');
    expect(corruptHtml).toContain('class="settings__action store-ledger__recovery-action"');
    expect(corruptHtml).toContain('Set the damaged store aside and start a new one…');
    expect(corruptHtml).toContain('Damaged store');
  });

  it('formats byte sizes, compact counts, and meter tones deterministically', () => {
    expect(formatStoreBytes(0)).toBe('0 B');
    expect(formatStoreBytes(512)).toBe('512 B');
    expect(formatStoreBytes(2048)).toBe('2.0 KB');
    expect(formatStoreBytes(15 * 1024)).toBe('15 KB');
    expect(formatStoreBytes(3 * 1024 * 1024)).toBe('3.0 MB');
    expect(formatStoreBytes(2.5 * 1024 * 1024 * 1024)).toBe('2.50 GB');

    expect(formatCompactCount(0)).toBe('0');
    expect(formatCompactCount(999)).toBe('999');
    expect(formatCompactCount(20_000)).toBe('20k');
    expect(formatCompactCount(18_420)).toBe('18.4k');
    expect(formatCompactCount(125_000)).toBe('125k');

    expect(meterToneFor(10, 24)).toBe('accent');
    expect(meterToneFor(20, 24)).toBe('waiting');
    expect(meterToneFor(23, 24)).toBe('danger');
  });

  it('appends the .store-ledger CSS block in shell.css using design tokens with zero raw px, pt, or ms literals', () => {
    const css = readFileSync(new URL('../shell.css', import.meta.url), 'utf8');
    const marker = '/* ── Settings › Session store: Rules ledger';
    const start = css.indexOf(marker);
    expect(start).toBeGreaterThan(0);
    const block = css.slice(start);
    expect(block).toContain('.store-ledger__table');
    expect(block).toContain('.store-ledger__pending');
    expect(block).not.toMatch(/\b\d+(?:\.\d+)?(?:px|pt|ms)\b/);
  });
});
