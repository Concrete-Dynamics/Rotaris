import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AcpSurfaceState } from '@rotaris/contracts';
import { AcpSurfaceCard } from './McpSettings.js';

const state = (extra: Partial<AcpSurfaceState> = {}): AcpSurfaceState => ({ enabled: false, listening: false, connections: 0, active: 0, max: 4, problem: null, ...extra });
const render = (s: AcpSurfaceState | null): string => renderToStaticMarkup(createElement(AcpSurfaceCard, { acp: { state: s, onToggle: async () => ({ ok: true, message: '' }) } }));

/** PD-MCP-006 clause 2 / ADR-0069 point 4: the ACP switch in Settings › MCP, beside the inbound surface's. */
describe('AcpSurfaceCard', () => {
  it('is a switch, off until the user turns it on, that says what it opens and what it does not', () => {
    const html = render(state());
    expect(html).toContain('data-acp-toggle');
    expect(html).toContain('aria-checked="false"');
    expect(html).toContain('Agent Client Protocol');
    expect(html).toContain('rotaris --acp');
    expect(html).toMatch(/no network port/);
    expect(html).toMatch(/four/);
    expect(html).not.toContain('data-acp-state');
  });

  it('shows, while on, the connections and the sessions of the four that are active', () => {
    const html = render(state({ enabled: true, listening: true, connections: 2, active: 3 }));
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('data-acp-state');
    expect(html).toContain('2 hosts connected');
    expect(html).toContain('3 of 4 sessions active');
  });

  it('says why it is not listening when the switch is on but the surface could not start', () => {
    const html = render(state({ enabled: true, listening: false, problem: 'The ACP endpoint could not be bound: EADDRINUSE' }));
    expect(html).toContain('role="alert"');
    expect(html).toContain('EADDRINUSE');
  });

  it('draws nothing it cannot read yet', () => {
    expect(render(null)).toContain('aria-checked="false"');
  });
});
