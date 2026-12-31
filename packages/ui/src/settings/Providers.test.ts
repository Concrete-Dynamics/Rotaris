import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ProviderRow } from '@rotaris/contracts';
import { authenticatePress, authenticateWords, KEY_PROVIDER_FIRST_SENTENCE, KEY_PROVIDER_REPLACE_SENTENCE, NO_PROVIDERS_HINT, ProvidersCard, READING_PROVIDERS, type ProvidersCardProps } from './Providers.js';
import { applyChange, pendingFrom } from './config-state.js';
import { health, modelsSnapshot, PROVIDER_ROWS, providerOrder, providerRow, providerRowMarkup, providersProps, renderModels } from './models-page.test-support.js';

/**
 * PD-CONFIG-009 and the 2026-11-11 critique's UIR-307/308/309: the providers card draws one filled control, its rows'
 * action cell is a table cell, and a key provider's Authenticate opens the settings its answer stands in.
 */
const row = (over: Partial<ProviderRow>): ProviderRow => ({
  id: 'deepseek', displayName: 'DeepSeek', method: 'api-key', methodLabel: 'Paste an API key', local: false, authenticated: false, status: 'unauthenticated',
  displayMask: null, baseUrl: null, modelCount: 0, userDefined: false, available: true, lastError: null, health: null, ...over,
});
const done = async () => ({ ok: true, message: '' });
const card = (rows: readonly ProviderRow[], over: Partial<ProvidersCardProps> = {}) => renderToStaticMarkup(createElement(ProvidersCard, {
  rows, loading: false, error: null, onAdd: () => undefined, onReauthenticate: () => undefined, onCheck: async () => undefined,
  onSave: done, onValidate: done, onSignOut: done, onDelete: done, onRefreshAll: done, ...over,
}));
/** A provider row's uses line as read: its text, the mono identifiers included; null where the row has none. */
const uses = (html: string, id: string): string | null => {
  const row = new RegExp(`<tr data-provider="${id}"[\\s\\S]*?</tr>`).exec(html)?.[0] ?? '';
  const line = /class="provider-row__uses">([\s\S]*?)<\/div>/.exec(row)?.[1];
  return line === undefined ? null : line.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
};
const filled = (html: string) => [...html.matchAll(/<button[^>]*class="[^"]*\bbtn-primary\b[^"]*"[^>]*>([^<]*)</g)].map((m) => m[1]);
const SIX: readonly ProviderRow[] = [
  row({ id: 'claude-code', displayName: 'Claude Code (subscription)' }),
  row({ id: 'codex', displayName: 'OpenAI Codex', method: 'browser-pkce', methodLabel: 'Sign in on a browser page' }),
  row({ id: 'concrete-cloud', displayName: 'Rotaris Cloud (recommended)', method: 'browser-pkce', available: false }),
  row({ id: 'copilot', displayName: 'GitHub Copilot', method: 'device-code' }),
  row({ id: 'deepseek' }),
  row({ id: 'openai-compatible', displayName: 'OpenAI-compatible', authenticated: true, status: 'authenticated', displayMask: 'sk-…1234' }),
];

describe('the providers card draws one filled control (PD-CONFIG-009, over REQ-CONFIG-371; §1.7)', () => {
  it('fills "Add endpoint" alone over six rows, five of them unauthenticated — it filled seven', () => {
    expect(filled(card(SIX))).toEqual(['Add endpoint']);
  });

  it('draws a row\'s Authenticate and Re-authenticate as the same hairline, first in the row', () => {
    const html = card(SIX);
    const actions = [...html.matchAll(/<div class="provider-row__actions">(.*?)<\/div>/g)].map((m) => m[1] ?? '');
    expect(actions).toHaveLength(6);
    for (const a of actions) expect(/^<button[^>]*class="btn btn-secondary btn-compact"[^>]*>(Authenticate|Re-authenticate)</.test(a)).toBe(true);
    expect(actions.filter((a) => a.includes('>Re-authenticate<'))).toHaveLength(1);
  });

  it('disables Authenticate on a provider that is not available, and on no other (REQ-CONFIG-371)', () => {
    const tags = [...card(SIX).matchAll(/<button[^>]*aria-label="Authenticate ([^"]*)"[^>]*>/g)];
    const disabled = tags.filter((m) => /\sdisabled=""/.test(m[0])).map((m) => m[1]);
    expect(disabled).toEqual(['Rotaris Cloud (recommended)']);
    // The tooltip is the provider's own detail: its status word where it reports none.
    expect(tags.find((m) => m[1] === 'Rotaris Cloud (recommended)')?.[0]).toContain('title="Coming soon"');
  });

  it('draws one "Add endpoint" when no provider is listed, the head\'s, and names it in the state\'s sentence (REQ-CONFIG-388, REQ-NOTIFY-006)', () => {
    const html = card([]);
    expect(filled(html)).toEqual(['Add endpoint']);
    expect([...html.matchAll(/>Add endpoint</g)]).toHaveLength(1);
    expect(html).toContain('data-providers-empty');
    expect(html).toContain(NO_PROVIDERS_HINT());
    expect(NO_PROVIDERS_HINT()).toMatch(/Add endpoint above\.$/);
  });

  it('states a read that failed by its error alone, never as an empty list', () => {
    const html = card([], { error: 'The provider list could not be read.' });
    expect(html).toContain('The provider list could not be read.');
    expect(html).not.toContain('data-providers-empty');
    expect(html).not.toContain('No providers were discovered');
  });

  it('states a read in flight as a read, never as an empty list', () => {
    const html = card([], { loading: true });
    expect(html).toContain(`data-providers-reading="true">${READING_PROVIDERS()}<`);
    expect(html).not.toContain('data-providers-empty');
    expect(html).not.toContain('No providers were discovered');
    expect(filled(html)).toEqual(['Add endpoint']);
  });
});

describe('the providers the models use stand first (PD-CONFIG-002 revision 2)', () => {
  it('used rows first: entry provider, then use count, then id', () => {
    // Claude Code serves the entry role's Large, Advisor and Architect; Codex and ds41 two uses each, Aaa one. DeepSeek none.
    expect(providerOrder(renderModels())).toEqual([
      { id: 'claude-code', hidden: false }, { id: 'codex', hidden: false }, { id: 'openai-compatible--ds41', hidden: false }, { id: 'aaa', hidden: false },
      { id: 'deepseek', hidden: true },
    ]);
  });

  it('a used row says what it is used for: the entry role, the slots in table order, the personas by id', () => {
    const html = renderModels();
    expect(html).toMatch(/<tr data-provider="claude-code"[^>]*>[\s\S]*?class="provider-row__uses"><span><strong>Required for Orchestrator<\/strong>/);
    expect(uses(html, 'claude-code')).toBe('Required for Orchestrator orchestrator · Large, Advisor · Architect architect');
    expect(uses(html, 'codex')).toBe('Summaries · Coding Agent coding-agent');
    expect(uses(html, 'openai-compatible--ds41')).toBe('Small, Fallback');
    expect(uses(html, 'deepseek')).toBeNull();
  });

  it('unused rows are hidden, mounted, behind \'{n} more providers\'', () => {
    const html = renderModels();
    expect(html).toContain('<div class="card-kicker">Providers your models use</div>');
    expect(html).toMatch(/<button[^>]*class="btn btn-ghost btn-compact providers-card__more"[^>]*aria-expanded="false"[^>]*title="DeepSeek"[^>]*>[\s\S]*?1 more provider<\/button>/);
    expect(html).toMatch(/<tr class="providers-card__group" hidden=""><td colSpan="2">No model uses these<\/td><\/tr>/i);
    // "Model slots" stands while the unused rows show, and they are closed.
    expect(html).not.toMatch(/>Model slots <i/);
    const two = renderModels(undefined, undefined, providersProps([...PROVIDER_ROWS, providerRow({ id: 'copilot', displayName: 'GitHub Copilot' })]));
    expect(two).toMatch(/title="GitHub Copilot, DeepSeek"[^>]*>[\s\S]*?2 more providers<\/button>/);
  });

  it('with no used provider every row is open and the kicker reads Providers', () => {
    const html = card([SIX[4]!, SIX[0]!, ...SIX.slice(1, 4), SIX[5]!], { used: [], onJumpToSlots: () => undefined });
    expect(html).toContain('<div class="card-kicker">Providers</div>');
    expect(providerOrder(html)).toEqual(SIX.map((r) => ({ id: r.id, hidden: false })));
    expect(html).not.toContain('more provider');
    expect(html).not.toContain('No model uses these');
    expect(html).toMatch(/<button[^>]*aria-controls="model-slots-heading"[^>]*>Model slots <i class="ph ph-arrow-down" aria-hidden="true"><\/i><\/button>/);
  });

  it('exactly one btn-primary', () => {
    expect(filled(renderModels())).toEqual(['Add endpoint']);
  });

  it('the order does not change when a pending pick changes', () => {
    const snapshot = modelsSnapshot();
    const picked = applyChange(pendingFrom(snapshot), { kind: 'slot', slot: 'large_model', value: 'tiny' });
    const html = renderModels(snapshot, picked);
    expect(providerOrder(html)).toEqual(providerOrder(renderModels(snapshot)));
    // The uses line follows the pick: Large and Advisor now run on Aaa's model, and the entry role with them.
    expect(uses(html, 'aaa')).toBe('Required for Orchestrator orchestrator · Large, Advisor · Librarian librarian');
    expect(uses(html, 'claude-code')).toBe('Architect architect');
  });
});

describe('a used provider that is not signed in says so at its row (PD-CONFIG-020 clause 5)', () => {
  /** The row's status line as read, tags and the indicator's tooltip removed. */
  const status = (html: string, id: string): string => {
    const line = /<div class="provider-row__status">([\s\S]*?)<\/div>/.exec(providerRowMarkup(html, id))?.[1] ?? '';
    return line.replace(/<span class="tooltip-bubble[^"]*" role="tooltip">[\s\S]*?<\/span>/, '').replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  };

  it('says "Not signed in" beside its health word, which keeps its own word and tone', () => {
    const html = renderModels();
    expect(status(html, 'claude-code')).toBe('Claude Code (subscription) claude-code Not signed in · Not checked');
    const claude = providerRowMarkup(html, 'claude-code');
    // Authentication and health are two facts: "Not checked" stays idle, never drawn as a fault.
    expect(claude).toContain('data-state="unknown"');
    expect(claude).toMatch(/<span class="provider-row__word" style="color:var\(--rt-text-tertiary\)">Not checked<\/span>/);
    // The indicator belongs to the first word: a state colour stands beside its word (DESIGN.md "State twice"), so the dot
    // takes "Not signed in"'s failure colour, and the separator is as quiet as "Not checked".
    expect(claude).toMatch(/<span class="provider-row__dot" data-state="unknown" style="background:var\(--rt-fail\)">/);
    expect(claude).toMatch(/<span class="provider-row__word" data-sign-in="missing" style="color:var\(--rt-danger-300\)">Not signed in<\/span><span class="provider-row__word text-tertiary" aria-hidden="true">·<\/span>/);
    // A signed-in row keeps its health's dot.
    expect(providerRowMarkup(html, 'openai-compatible--ds41')).not.toContain('background:var(--rt-fail)');
  });

  it('says nothing more for a signed-in row, an unused row, or a row whose health already says it', () => {
    const html = renderModels();
    expect(status(html, 'openai-compatible--ds41')).not.toContain('Not signed in');
    expect(status(html, 'deepseek')).not.toContain('Not signed in');
    const checked = renderModels(undefined, undefined, providersProps(PROVIDER_ROWS.map((r) => (r.id === 'claude-code' ? { ...r, health: health('unauthenticated') } : r))));
    expect(status(checked, 'claude-code')).toBe('Claude Code (subscription) claude-code Not authenticated');
  });
});

describe('a provider row\'s action cell (UIR-308, UIR-309)', () => {
  it('is a table cell of its own class, never the wrapping flex line of a Settings row', () => {
    const html = card(SIX);
    expect([...html.matchAll(/<td class="provider-row__action-cell">/g)]).toHaveLength(6);
    expect(html).not.toContain('<td class="settings__action"');
  });

  it('keeps the column header for a screen reader only, as the approved drawing does', () => {
    expect(card(SIX)).toContain('<thead class="visually-hidden"><tr><th scope="col">Provider</th><th scope="col">Actions</th></tr></thead>');
  });
});

describe('what Authenticate does (REQ-PROVIDER-141, REQ-PROVIDER-050, REQ-PROVIDER-142)', () => {
  it('sends a key provider with no stored key to its key field, saying the provider signs in with a key', () => {
    expect(authenticatePress({ method: 'api-key', authenticated: false })).toEqual({ kind: 'key-field', message: KEY_PROVIDER_FIRST_SENTENCE() });
  });

  it('sends a key provider with a stored key to its key field, saying a replacement key must be entered and saved (REQ-PROVIDER-141)', () => {
    expect(authenticatePress({ method: 'api-key', authenticated: true })).toEqual({ kind: 'key-field', message: KEY_PROVIDER_REPLACE_SENTENCE() });
    expect(KEY_PROVIDER_REPLACE_SENTENCE()).toMatch(/replacement key/);
  });

  it('starts the flow for every other provider, and for one whose method is unknown', () => {
    expect(authenticatePress({ method: 'browser-pkce', authenticated: false })).toEqual({ kind: 'flow' });
    expect(authenticatePress({ method: 'device-code', authenticated: true })).toEqual({ kind: 'flow' });
    expect(authenticatePress({ method: null, authenticated: false })).toEqual({ kind: 'flow' });
  });
});

describe('the words on Authenticate (REQ-CONFIG-372)', () => {
  const health = (state: NonNullable<ProviderRow['health']>['state']): ProviderRow['health'] => ({ state, detail: '' } as ProviderRow['health']);

  it('takes its text from stored credentials', () => {
    expect(authenticateWords({ authenticated: false, health: null }).text).toBe('Authenticate');
    expect(authenticateWords({ authenticated: true, health: null }).text).toBe('Re-authenticate');
  });

  it('names a row nobody has checked "Authenticate": an unknown connection is not a connection — it was named "Re-authenticate"', () => {
    expect(authenticateWords({ authenticated: false, health: null }).name).toBe('Authenticate');
    expect(authenticateWords({ authenticated: true, health: null }).name).toBe('Authenticate');
    expect(card(SIX)).toContain('aria-label="Authenticate DeepSeek"');
    expect(card(SIX)).not.toContain('aria-label="Re-authenticate');
  });

  it('names a connected row "Re-authenticate": healthy, or partly usable', () => {
    expect(authenticateWords({ authenticated: true, health: health('healthy') }).name).toBe('Re-authenticate');
    expect(authenticateWords({ authenticated: true, health: health('warning') }).name).toBe('Re-authenticate');
  });

  it('names every row not known to be connected "Authenticate": unauthenticated, unknown, being checked, in error, unavailable', () => {
    expect(authenticateWords({ authenticated: true, health: health('unauthenticated') })).toEqual({ text: 'Re-authenticate', name: 'Authenticate' });
    for (const state of ['unknown', 'checking', 'error', 'coming_soon'] as const) expect(authenticateWords({ authenticated: true, health: health(state) }).name).toBe('Authenticate');
  });
});
