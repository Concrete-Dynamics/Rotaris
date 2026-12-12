import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { McpListing, McpServerRow, McpSetupStatus, McpSetupStep } from '@rotaris/contracts';
import { McpSettings, type McpSettingsProps } from './McpSettings.js';

/**
 * PD-CONFIG-006 with REQ-MCP-115: the switch's words. A configured-off, AVAILABLE row's press is the DURABLE write
 * — the accessible name, the accessible description and the tooltip say so, and the row is the shipped `browser`'s
 * shape. An overridden row keeps REQ-MCP-115's session sentence verbatim (the packaged `mcp-proof` asserts it), and
 * an unavailable row keeps REQ-CONFIG-349's disabled switch with its reason.
 */
const listing = (over: Partial<McpServerRow> = {}): McpListing => ({
  configFile: '/ws/.rotaris/agents.yaml',
  rows: [{
    name: 'browser', type: 'stdio', line: 'npx -y @playwright/mcp@0.0.80 --headless', origin: 'default',
    enabled: false, overridden: false, available: true, availabilityDetail: '', unresolved: [], expectedKeys: [], ...over,
  }],
});

const render = (rows: McpListing, setup: McpSetupStatus | null = null) => renderToStaticMarkup(createElement(McpSettings, {
  setup,

  listing: rows, loading: false, error: null, health: {}, probing: false,
  onRefresh: () => undefined, onProbeAll: async () => undefined,
  onToggle: async () => ({ ok: true, message: '' }),
  secrets: null, webSearchSecrets: null, onSecretsServer: () => undefined,
  onSetupStart: async () => ({ ok: true, message: '' }), onSetupCancel: async () => undefined,
  // The web search panel: this file's cases are about the ROW's switch, so the presses it never makes are inert.
  webSearchSetup: {
    onOpenFile: async () => ({ ok: true as const }),
    onGetKey: async () => ({ ok: true as const }),
    onSaveAndTest: async () => ({ ok: false as const, message: 'not pressed here', lines: [] }),
    onEnableAndTest: async () => ({ ok: false as const, message: 'not pressed here', lines: [] }),
    onUseProvider: async () => ({ ok: false as const, message: 'not pressed here', lines: [] }),
    onDeleteKey: async () => ({ ok: false as const, message: 'not pressed here' }),
    onProbe: async () => ({ state: 'unknown' as const }),
  },
} satisfies McpSettingsProps));

describe('the configured-off, available row\'s switch (PD-CONFIG-006)', () => {
  it('names the durable write in its accessible name, description and tooltip — not a session toggle', () => {
    const html = render(listing());
    expect(html).toContain('aria-label="Enable browser"');
    expect(html).not.toContain('Enable browser for this session');
    expect(html).toContain('writes enabled: true to the configuration file');
    expect(html).toContain('persistent');
  });

  it('keeps REQ-MCP-115\'s session wording verbatim on an overridden row', () => {
    const html = render(listing({ enabled: true, overridden: true }));
    expect(html).toContain('aria-label="Enable browser for this session"');
    expect(html).toContain('Overridden for this session — not persistent. To make it durable, set enabled in the configuration file.');
  });

  it('an unavailable row stays disabled with its reason (REQ-CONFIG-349)', () => {
    const html = render(listing({ available: false, availabilityDetail: '' }));
    expect(html).toContain('disabled');
    expect(html).toContain('the command was not found on the executable search path');
    expect(html).not.toContain('writes enabled: true');
  });
});

/**
 * PD-WORKSPACE-013 with REQ-MCP-099: the card's steps state their elapsed time from the one reading the Settings ›
 * Initialization raster reads too (`mcp-setup.ts`), so the same status cannot be drawn with a duration on one surface
 * and without one on the other — and a step that failed states its time, because it ran.
 */
describe("the code-intelligence card's step times (PD-WORKSPACE-013)", () => {
  const step = (over: Partial<McpSetupStep> = {}): McpSetupStep => ({ id: 'create', label: 'Create the project', status: 'succeeded', detail: '', elapsedMs: 0, ...over });
  const card = (steps: McpSetupStep[]): McpSetupStatus => ({
    provisioning: { store: 'C:/store', servers: [] }, state: 'finished', steps, outcome: 'completed', message: '',
    containsCode: true, invocation: '', startedAt: null, applicable: true,
  });

  it('shows the time of a step that ran, the failed one included, and none of a step that never started', () => {
    const html = render(listing(), card([
      step({ elapsedMs: 1_200 }),
      step({ id: 'index', label: 'Index the project', status: 'failed', elapsedMs: 252_000 }),
      step({ id: 'memory', label: 'Seed project memories', status: 'not-attempted', elapsedMs: null }),
    ]));
    expect(html).toContain('<span data-step-text="true">Succeeded (1.2 s)</span>');
    expect(html).toContain('<span data-step-text="true">Failed (252.0 s)</span>');
    expect(html).toContain('<span data-step-text="true">Not attempted</span>');
  });
});
