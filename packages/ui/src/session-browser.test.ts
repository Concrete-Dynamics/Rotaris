import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { SessionListItemPayload } from '@rotaris/contracts';
import { SessionBrowser, type SessionBrowserProps } from './SessionBrowser.js';

/** PD-SESSION-007: the session browser's groups, its archive and the marks its rows carry, drawn from the listing alone. */
const row = (sessionId: string, over: Partial<SessionListItemPayload> = {}): SessionListItemPayload => ({
  sessionId, label: `session ${sessionId}`, status: 'completed', branch: '—', relativeTime: '2h ago', detail: '/ws', awaitingInput: false, stale: false, tokens: 0, durationLabel: '', busy: false,
  requirementId: null, worktree: null, checkpointCount: 0, unreadable: null, name: null, title: null, pinned: false, archivedAt: null, unlandedFiles: null, ...over,
});
const own = { worktree: { worktree_path: '/t', branch: 'b', base_branch: 'main', base_revision: 'r', created_by_session: true, merge_status: 'ready' as const, integration_session_id: null }, unlandedFiles: 2 };
const ok = async () => ({ ok: true as const });
const draw = (sessions: readonly SessionListItemPayload[], over: Partial<SessionBrowserProps> = {}) => renderToStaticMarkup(createElement(SessionBrowser, { sessions, loading: false, onOpen: ok, onDismiss: () => undefined, onRename: ok, onPin: ok, onArchive: ok, onReview: () => undefined, ...over }));
const ids = (markup: string) => [...markup.matchAll(/data-session-id="([^"]+)"/g)].map((m) => m[1]);

describe('the session browser\u2019s groups (PD-SESSION-007 clauses 1, 3, 6 and 7)', () => {
  it('heads each group with its name and count, in order, and a heading is never a session row', () => {
    const markup = draw([row('d'), row('p', { pinned: true }), row('r', own), row('n', { status: 'paused' })]);
    expect([...markup.matchAll(/<tbody data-session-group="([a-z]+)"><tr class="session-browser__group"><th scope="rowgroup" colSpan="6">([^<]+) <span class="session-browser__group-count">(\d+)</g)].map((m) => m.slice(1))).toEqual([['needs', 'Needs you', '1'], ['review', 'Ready to review', '1'], ['done', 'Done', '2']]);
    expect(ids(markup)).toEqual(['n', 'r', 'p', 'd']);
    expect(markup).toContain('>pinned</');
    expect(markup).toContain('>2 files to review</');
  });

  it('Open stays a row\u2019s first button, and Review stands on a row ready to review alone', () => {
    const markup = draw([row('r', own), row('d')]);
    const first = markup.split('data-session-id="r"')[1]!.match(/<button[^>]*>/)![0];
    expect(first).toContain('data-testid="session-open"');
    expect(markup.match(/data-testid="session-review"/g)).toHaveLength(1);
    expect(draw([row('r', own)], { onReview: undefined })).not.toContain('session-review');
  });

  it('keeps archived sessions out until asked for, counts them on the control, and says so where nothing else is left', () => {
    const archived = row('a', { archivedAt: '2026-12-01T00:00:00.000Z', status: 'paused' });
    const markup = draw([row('d'), archived]);
    expect(ids(markup)).toEqual(['d']);
    expect(markup).toContain('data-testid="session-show-archived" aria-pressed="false"');
    expect(markup).toContain('Show archived (1)');
    expect(draw([archived])).toContain('Every session of this workspace is archived.');
    expect(draw([row('d')])).not.toContain('session-show-archived');
    expect(draw([])).toContain('This workspace has no stored sessions here.');
  });
});
