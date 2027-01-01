import { readFileSync } from 'node:fs';
import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { NoticeEntry } from '@rotaris/contracts';
import { bellName, noticeAge, NotificationBell, NotificationEntry, NotificationPanel, resolvedText } from './NotificationBell.js';

/** PD-NOTIFY-002 as `docs/design/briefs/notification-bell.md` draws it: the bell, the panel's groups and one entry's states. */
const AT = '2026-12-22T12:00:00.000Z';
const NOW = Date.parse(AT);
const entry = (id: number, over: Partial<NoticeEntry> = {}): NoticeEntry => ({
  id, severity: 'error', title: `n${id}`, message: '', detail: '', persistent: true, sessionId: '', project: '/w/atlas', rank: id,
  at: AT, count: 1, read: false, open: false, condition: false, resolvedAt: null, earlier: false, ...over,
});
const bell = (entries: NoticeEntry[]) => renderToStaticMarkup(createElement(NotificationBell, { entries, open: false, onOpenChange: () => undefined }));
const panel = (entries: NoticeEntry[]) => renderToStaticMarkup(createElement(NotificationPanel, { entries, heading: createRef<HTMLHeadingElement>() }));
const one = (over: Partial<NoticeEntry>, sessionLabel?: (id: string) => string | null) => renderToStaticMarkup(createElement(NotificationEntry, { entry: entry(1, over), now: NOW, onRemove: () => undefined, sessionLabel }));

describe('the bell (clause 3)', () => {
  it('is drawn with nothing to list, without a count', () => {
    const html = bell([]);
    expect(html).toContain('data-testid="notification-bell"');
    expect(html).toContain('aria-label="Notifications"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).not.toContain('bell__count');
  });

  it('counts the unread, writes `99+` above 99 and keeps the full number in its name', () => {
    expect(bell([entry(1), entry(2, { read: true })])).toContain('>1</span>');
    const many = bell(Array.from({ length: 120 }, (_, i) => entry(i + 1)));
    expect(many).toContain('>99+</span>');
    expect(many).toContain('Notifications, 120 unread');
  });

  it('marks an open error by another icon and by words, also once it is read', () => {
    const html = bell([entry(1, { open: true, read: true })]);
    expect(html).toContain('ph-bell-ringing');
    expect(html).toContain('aria-label="Notifications, an error is open"');
    expect(bellName({ unread: 3, errorOpen: true })).toBe('Notifications, 3 unread, an error is open');
  });
});

describe('the panel (clauses 4, 8 and 9)', () => {
  it('says what the bell collects where there is nothing, and offers no "Clear all"', () => {
    const html = panel([]);
    expect(html).toContain('No notifications for this project.');
    expect(html).toContain('Failures, finished background runs and updates are listed here.');
    expect(html).not.toContain('Clear all');
  });

  it('draws the unread under New and the read under Earlier, and no empty group', () => {
    const html = panel([entry(3), entry(2, { read: true }), entry(1)]);
    expect(html).toMatch(/>New<.*n3.*n1.*>Earlier<.*n2/s);
    expect(panel([entry(1)])).not.toContain('Earlier');
  });

  it('offers no "Clear all" where every entry states a condition still holding', () => {
    expect(panel([entry(1, { condition: true, open: true })])).not.toContain('Clear all');
  });
});

describe('an entry', () => {
  it('names its severity and title, describes its message, and names its session or its earlier start', () => {
    const html = one({ message: 'why', sessionId: 's1' }, () => 'Fix the test');
    expect(html).toContain('aria-label="Error: n1"');
    expect(html).toContain('aria-description="why"');
    expect(html).toContain('Fix the test · now');
    expect(one({ sessionId: 's1' }, () => null)).toContain('Session s1 · now');
    expect(one({ earlier: true })).toContain('From an earlier start · now');
  });

  it('draws the count of a repeat, the detail with its copy control, and the remove control by the title', () => {
    const html = one({ count: 4, detail: 'HTTP 401' });
    expect(html).toContain('×4');
    expect(html).toContain('aria-label="Copy the technical detail"');
    expect(html).toContain('aria-label="Remove “n1”"');
    expect(one({})).not.toContain('notice-detail');
  });

  it('a resolved one says since when in its message\'s place', () => {
    const html = one({ message: 'why', resolvedAt: AT, read: true });
    expect(html).toContain('data-resolved="1"');
    expect(html).toContain(resolvedText(AT, NOW));
    expect(html).not.toContain('why');
  });

  it('an action withheld for a reason says the reason (REQ-SHELL-118)', () => {
    const html = one({ action: { label: 'Update now', action: { kind: 'install-update' }, disabled: 'The download is in progress.' } });
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-description="The download is in progress\."/);
  });
});

describe('the words for time (brief §6)', () => {
  const local = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);
  it.each([
    [local(22, 12), 'now'], [local(22, 11, 58), '2 min'], [local(22, 9), '3 h'], [local(21, 13), '23 h'], [local(21, 9), 'yesterday'], [local(20, 9), '20 December'],
  ])('%s reads %s', (at, text) => { expect(noticeAge(at.toISOString(), local(22, 12).getTime())).toBe(text); });

  it('a condition resolved today reads the time, on another day the date', () => {
    expect(resolvedText(local(22, 14, 20).toISOString(), local(22, 15).getTime())).toBe('Resolved 14:20');
    expect(resolvedText(local(21, 14, 20).toISOString(), local(22, 15).getTime())).toBe('Resolved 21 December');
  });
});

describe('the panel covers the view and never moves it (clause 1)', () => {
  const css = readFileSync(new URL('./shell.css', import.meta.url), 'utf8');
  it('is fixed under the title bar, and the shell has no row for a notice', () => {
    expect(css).toMatch(/\.popover-panel\.bell-panel\s*\{[^}]*top: calc\(var\(--rt-title-bar-height\)/);
    expect(css).not.toContain('.notice-slot');
    expect(readFileSync(new URL('./AppShell.tsx', import.meta.url), 'utf8')).not.toContain('NoticeBanner');
  });

  it('stands outside the title bar\'s drag region, so its buttons take the press (PD-SHELL-003)', () => {
    expect(css).toMatch(/\.title-bar\s*\{[^}]*-webkit-app-region: drag;/);
    expect(css).toMatch(/\.popover-panel\.bell-panel\s*\{[^}]*-webkit-app-region: no-drag;/);
  });
});
