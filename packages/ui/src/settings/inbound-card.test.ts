import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type * as React from 'react';
import type { InboundExposure, McpListing } from '@rotaris/contracts';
import type { McpSettingsProps } from './McpSettings.js';

/**
 * REQ-MCP-120/121 (MAJOR, 2026-11-25): the inbound surface's CARD, driven without a window — the same harness the web
 * search card's test uses (a cell store behind `useState`, the JSX runtime recording every element so a control is found
 * by its `data-inbound-` attribute and its own handler called).
 *
 * The defect this file pins: the card read `inbound.exposure` (the CLOSED-OVER prop, i.e. the previous render) AFTER
 * awaiting the toggle, so the token the enabling press's answer carries was never shown on the first switch-on. It reads
 * the answer of the press now.
 */
const harness = vi.hoisted(() => ({
  elements: [] as { props: Record<string, unknown> }[],
  cells: [] as { initialised: boolean; value: unknown }[],
  cursor: 0,
}));
const record = (fn: unknown) => (type: unknown, props: Record<string, unknown> | null, ...rest: unknown[]) => {
  harness.elements.push({ props: props ?? {} });
  return (fn as (...a: unknown[]) => unknown)(type, props, ...rest);
};
vi.mock('react/jsx-runtime', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return { ...real, jsx: record(real['jsx']), jsxs: record(real['jsxs']) };
});
vi.mock('react/jsx-dev-runtime', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return { ...real, jsxDEV: record(real['jsxDEV']) };
});
vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof React>();
  return {
    ...real,
    useState: (init: unknown) => {
      const idx = harness.cursor;
      const cell = (harness.cells[idx] ??= { initialised: false, value: undefined });
      harness.cursor += 1;
      if (!cell.initialised) { cell.value = typeof init === 'function' ? (init as () => unknown)() : init; cell.initialised = true; }
      const set = (v: unknown) => { cell.value = typeof v === 'function' ? (v as (p: unknown) => unknown)(cell.value) : v; };
      return [cell.value, set];
    },
  };
});
const { McpSettings } = await import('./McpSettings.js');

const listing = (): McpListing => ({ configFile: '/ws/.rotaris/agents.yaml', rows: [] });

function props(inbound: McpSettingsProps['inbound']): McpSettingsProps {
  return {
    listing: listing(), loading: false, error: null, health: {}, probing: false,
    onRefresh: () => undefined, onProbeAll: async () => undefined,
    onToggle: async () => ({ ok: true, message: '' }),
    secrets: null, webSearchSecrets: null, onSecretsServer: () => undefined, setup: null,
    onSetupStart: async () => ({ ok: true, message: '' }), onSetupCancel: async () => undefined,
    webSearchSetup: {
      onOpenFile: async () => ({ ok: true as const }),
      onGetKey: async () => ({ ok: true as const }),
      onSaveAndTest: async () => ({ ok: false as const, message: 'not pressed here', lines: [] }),
      onEnableAndTest: async () => ({ ok: false as const, message: 'not pressed here', lines: [] }),
      onUseProvider: async () => ({ ok: false as const, message: 'not pressed here', lines: [] }),
      onDeleteKey: async () => ({ ok: false as const, message: 'not pressed here' }),
      onProbe: async () => ({ state: 'unknown' as const }),
    },
    inbound,
  } satisfies McpSettingsProps;
}

function draw(inbound: McpSettingsProps['inbound']): { html: string } {
  harness.elements.length = 0; harness.cursor = 0;
  const html = renderToStaticMarkup(createElement(McpSettings, props(inbound)));
  return { html };
}
const settle = async (): Promise<void> => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };
const press = (): void => { (harness.elements.find((e) => e.props['data-inbound-toggle'] !== undefined)!.props['onClick'] as () => void)(); };

describe('REQ-MCP-120/121: the inbound surface card shows the token the enabling press answers', () => {
  it('the FIRST switch-on shows the token the press’s own answer carries (not the stale prop)', async () => {
    harness.cells.length = 0;
    // The prop the card was drawn with is the OFF exposure (no token); the press answers the ON exposure WITH the token.
    let exposure: InboundExposure = { enabled: false, port: null };
    const onToggle = async (enabled: boolean): Promise<{ ok: boolean; message: string; exposure?: InboundExposure }> => {
      exposure = enabled ? { enabled: true, port: 51234, token: 'tok-first' } : { enabled: false, port: null };
      return { ok: true, message: '', exposure };
    };
    draw({ exposure, onToggle });
    press();
    await settle();
    // Draw again with the SAME stale prop the card closed over; the token must still be shown, because it came from the
    // press's answer, not from a re-read of `inbound.exposure`.
    const after = draw({ exposure, onToggle });
    expect(after.html).toContain('data-inbound-address');
    expect(after.html).toContain('tok-first');
    expect(after.html).not.toContain('data-inbound-token-hidden');
  });

  it('a later read (no token) does not show a token — it is shown once', async () => {
    harness.cells.length = 0;
    // The excepted stale-prop bug: a card whose prop carries no token, and whose press answered none either.
    draw({ exposure: { enabled: true, port: 51234 }, onToggle: async () => ({ ok: true, message: '', exposure: { enabled: true, port: 51234 } }) });
    const after = draw({ exposure: { enabled: true, port: 51234 }, onToggle: async () => ({ ok: true, message: '', exposure: { enabled: true, port: 51234 } }) });
    expect(after.html).toContain('data-inbound-token-hidden');
  });

  it('REQ-MCP-120 (Minor, 2026-11-25): a toggle whose IPC call REJECTS still clears the busy state', async () => {
    harness.cells.length = 0;
    // The IPC call itself throws (a handler that threw, dispatched as `command.failed`): the promise rejects, and the
    // card must not be left with `busy` true — the switch would hang disabled forever.
    const onToggle = async (): Promise<{ ok: boolean; message: string }> => { throw new Error('command.failed'); };
    draw({ exposure: { enabled: false, port: null }, onToggle });
    press();
    await settle();
    await settle();
    // Re-render with the cell state the rejection left; the switch must NOT be disabled, and the failure is shown.
    const after = draw({ exposure: { enabled: false, port: null }, onToggle });
    const toggleEl = harness.elements.find((e) => e.props['data-inbound-toggle'] !== undefined);
    expect(toggleEl?.props['disabled']).toBe(false);
    expect(after.html).toContain('command.failed');
  });
});

/**
 * PD-ORCH-024 clause 7 (rotaris_project_chat_post / rotaris_project_chat_read), PD-MCP-005 (follow-up, stop,
 * closing answer) and PD-MCP-007 (rotaris_control_run: pause, steer, continue, double; status names available
 * actions; human decisions stay at the desktop). The card's lede used to say "Two tools ... start and watch";
 * this pins the six-capability copy and its security details.
 */
describe('PD-ORCH-024 clause 7 / PD-MCP-005 / PD-MCP-007: the inbound card lede covers all six tools', () => {
  it('describes the six capabilities, keeps human approvals and security details, and drops the old two-tool claim', () => {
    const { html } = draw({ exposure: { enabled: false, port: null }, onToggle: async () => ({ ok: true, message: '' }) });
    expect(html).toContain('on the loopback interface only — <code class="mono">127.0.0.1</code> and <code class="mono">::1</code> — on an ephemeral port');
    expect(html).toContain('Six tools are offered');
    expect(html).toContain('follow up an ended run the surface started');
    expect(html).toContain('read that run’s state and available actions, and once it ends its stop reason and closing answer');
    expect(html).toContain('pause, steer it with text, continue unfinished work, and at the message limit continue or double and resume');
    expect(html).toContain('stop a run the surface started (a second call forces while pending)');
    expect(html).toContain('post an ask to the open workspace’s project chat');
    expect(html).toContain('read the project chat ledger — asks, replies, spawned sessions and their closing reports');
    expect(html).toContain('Sessions started from a project chat ask are ordinary sessions under the desktop’s own sandbox and permissions');
    expect(html).toContain('A new run may name a run profile, Standard included, which decides models, roles and how far permissions are narrowed');
    expect(html).toContain('Approvals and questions are still answered here, by you; the caller cannot answer them or set the sandbox or permission mode directly');
    expect(html).toContain('Off until you switch it on, and for this session only — quitting the application revokes it');
    expect(html).toContain('This is not an entry in your configuration file');
    expect(html).not.toContain('Two tools');
    expect(html).not.toContain('caller can only start and watch');
  });
});
