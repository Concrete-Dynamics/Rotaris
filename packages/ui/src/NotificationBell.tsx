import { formatDate, t } from '@rotaris/i18n';
import { Msg, useWorded } from './i18n.js';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { SEVERITY_GLYPHS, type NoticeAction, type NoticeEntry } from '@rotaris/contracts';
import { bellSummary, clearable } from '@rotaris/ui-core';
import { Button as DesignButton, layoutContractAttributes, MeterBar, PopoverPanel, type UiLayoutContract } from './design-system/index.js';
import { SEVERITY_WORDS } from './Notice.js';

/**
 * PD-NOTIFY-002 — the title bar's bell and the panel it opens: every notice of this window's project and of no project, newest
 * first. Its structure, words and states are `docs/design/briefs/notification-bell.md`'s. The bell takes its count from the
 * entries and nothing else; reading, removing and settling are main's, and the entries come back changed.
 */
const BELL_LAYOUT: UiLayoutContract = { id: 'notification-bell', relations: [{ kind: 'containment', target: 'shell-title' }, { kind: 'hit-test' }] };
const PANEL_LAYOUT: UiLayoutContract = { id: 'notification-panel', relations: [{ kind: 'containment' }] };
const TITLE_LAYOUT: UiLayoutContract = { id: 'notification-entry-title', relations: [{ kind: 'text-fit', axis: 'x' }] };
const METER_LAYOUT: UiLayoutContract = { id: 'notice-meter', relations: [{ kind: 'containment' }] };

/** §6: how long ago, and after two days the date. */
export function noticeAge(at: string, now: number): string {
  const then = new Date(at);
  const minutes = Math.floor((now - then.getTime()) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return t('ui.notificationBell.min', { minutes });
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h`;
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  return then.toDateString() === yesterday.toDateString() ? 'yesterday' : dayOf(then);
}
const dayOf = (at: Date): string => formatDate(at, { day: 'numeric', month: 'long' });

/** §6: when the product found the condition ended. */
export function resolvedText(resolvedAt: string, now: number): string {
  const at = new Date(resolvedAt);
  const sameDay = at.toDateString() === new Date(now).toDateString();
  return t('ui.notificationBell.resolved', { value: sameDay ? formatDate(at, { hour: '2-digit', minute: '2-digit' }) : dayOf(at) });
}

/** §6: the bell's accessible name, which is also its tooltip. */
export function bellName({ unread, errorOpen }: ReturnType<typeof bellSummary>): string {
  return [t('ui.notificationBell.notifications'), ...(unread === 0 ? [] : [t('ui.notificationBell.unread', { unread })]), ...(errorOpen ? [t('ui.notificationBell.anErrorIsOpen')] : [])].join(', ');
}

/** The members whose result shows in the panel itself; any other leads somewhere else, so the panel closes. */
const STAYS_IN_PANEL: ReadonlySet<NoticeAction['kind']> = new Set(['install-update', 'cancel-update']);

export interface NotificationBellProps {
  readonly entries: readonly NoticeEntry[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onAction?: ((action: NoticeAction) => void) | undefined;
  readonly onRemove?: ((noticeIds: readonly number[]) => void) | undefined;
  /** The session list's own label for a session, or null where the list does not hold it. */
  readonly sessionLabel?: ((sessionId: string) => string | null) | undefined;
}

export function NotificationBell({ entries, open, onOpenChange, onAction, onRemove, sessionLabel }: NotificationBellProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const summary = bellSummary(entries);
  const name = bellName(summary);
  return (
    <PopoverPanel
      ariaLabel={t('ui.notificationBell.notifications')} open={open} onOpenChange={onOpenChange} initialFocus={heading} placement="css"
      panelClassName="bell-panel" panelTestId="notification-panel"
      renderTrigger={(trigger) => (
        <DesignButton {...trigger} type="button" variant="ghost" size="compact" className="bell" ui={BELL_LAYOUT} aria-label={name} title={name}
          data-testid="notification-bell" data-unread={summary.unread} data-error={summary.errorOpen ? '1' : '0'}>
          <i className={`ph ${summary.errorOpen ? 'ph-bell-ringing' : 'ph-bell'}`} aria-hidden="true" />
          {summary.unread > 0 && <span className="bell__count" aria-hidden="true">{summary.unread > 99 ? '99+' : summary.unread}</span>}
        </DesignButton>
      )}
    >
      {(close) => (
        <NotificationPanel entries={entries} heading={heading} onRemove={onRemove} sessionLabel={sessionLabel}
          onAction={(action) => { if (!STAYS_IN_PANEL.has(action.kind)) close(false); onAction?.(action); }} />
      )}
    </PopoverPanel>
  );
}

export interface NotificationPanelProps extends Pick<NotificationBellProps, 'entries' | 'onAction' | 'onRemove' | 'sessionLabel'> {
  readonly heading: React.RefObject<HTMLHeadingElement | null>;
}

/** The panel's content. Focus after a removal (§5): the next entry's remove control, else the previous one's, else the heading. */
export function NotificationPanel({ entries, heading, onAction, onRemove, sessionLabel }: NotificationPanelProps) {
  const root = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const focusAfter = useRef<{ readonly gone: number; readonly next: number | null } | null>(null);
  useLayoutEffect(() => {
    const waiting = focusAfter.current;
    if (waiting === null || entries.some((e) => e.id === waiting.gone)) return;
    focusAfter.current = null;
    const next = waiting.next === null ? null : root.current?.querySelector<HTMLElement>(`[data-notice-id="${waiting.next}"] .entry__remove`);
    (next ?? heading.current)?.focus();
  }, [entries, heading]);

  const groups = useWorded(() => [
    { label: t('ui.notificationBell.new'), entries: entries.filter((e) => !e.read) },
    { label: t('ui.notificationBell.earlier'), entries: entries.filter((e) => e.read) },
  ].filter((group) => group.entries.length > 0), [entries]);
  const drawn = groups.flatMap((group) => group.entries);
  const removable = clearable(entries);
  const headingId = useId();

  const remove = useCallback((id: number) => {
    const at = drawn.findIndex((e) => e.id === id);
    focusAfter.current = { gone: id, next: (drawn[at + 1] ?? drawn[at - 1])?.id ?? null };
    onRemove?.([id]);
  }, [drawn, onRemove]);

  return (
    <div ref={root} className="bell-panel__content" {...layoutContractAttributes(PANEL_LAYOUT)}>
      <header className="bell-panel__head">
        <h2 ref={heading} id={headingId} className="bell-panel__title" tabIndex={-1}>{t('ui.notificationBell.notifications')}</h2>
        {removable.length > 0 && (
          <DesignButton type="button" variant="link" size="compact" data-testid="notification-clear"
            onClick={() => { heading.current?.focus(); onRemove?.(removable); }}>{t('ui.notificationBell.clearAll')}</DesignButton>
        )}
      </header>
      {drawn.length === 0
        ? <p className="bell-panel__empty"><Msg id="ui.notificationBell.noNotificationsForThisProject" values={{ small: <small>{t('ui.notificationBell.failuresFinishedBackgroundRunsAndUpdates')}</small> }} /></p>
        : (
          <div className="bell-panel__list">
            {groups.map((group) => (
              <section key={group.label} aria-labelledby={`${headingId}-${group.label}`}>
                <h3 className="bell-panel__group" id={`${headingId}-${group.label}`}>{group.label}</h3>
                <ul className="bell-panel__entries">
                  {group.entries.map((entry) => <NotificationEntry key={entry.id} entry={entry} now={now} onAction={onAction} onRemove={remove} sessionLabel={sessionLabel} />)}
                </ul>
              </section>
            ))}
          </div>
        )}
    </div>
  );
}

export interface NotificationEntryProps extends Pick<NotificationBellProps, 'onAction' | 'sessionLabel'> {
  readonly entry: NoticeEntry;
  readonly now: number;
  readonly onRemove: (noticeId: number) => void;
}

/**
 * One entry. REQ-NOTIFY-035: severity is a glyph and, while the entry is open, a left rule, never a filled background.
 * REQ-NOTIFY-005/-037/-038: the title is always drawn, the message and the detail only where they have text, the detail
 * selectable and with a copy control. REQ-NOTIFY-043 (R-117): the update's download carries a meter, named in words.
 */
export function NotificationEntry({ entry, now, onAction, onRemove, sessionLabel }: NotificationEntryProps) {
  const word = SEVERITY_WORDS[entry.severity];
  const message = entry.resolvedAt === null ? entry.message : resolvedText(entry.resolvedAt, now);
  const session = entry.sessionId === '' ? null : sessionLabel?.(entry.sessionId) ?? t('ui.notificationBell.session', { sessionId: entry.sessionId });
  const { action } = entry;
  return (
    <li className={`entry notice--${entry.severity}`} data-testid="notification-entry" data-notice-id={entry.id} data-severity={entry.severity} data-session={entry.sessionId}
      data-new={entry.read ? '0' : '1'} data-open={entry.open ? '1' : '0'} data-resolved={entry.resolvedAt === null ? '0' : '1'}
      aria-label={`${word}: ${entry.title}`} {...(message === '' ? {} : { 'aria-description': message })}>
      <span className="notice__glyph" aria-hidden="true">{SEVERITY_GLYPHS[entry.severity]}</span>
      <div className="entry__text">
        <span className="entry__title" data-testid="notice-title" {...layoutContractAttributes(TITLE_LAYOUT)}>
          {entry.title}
          {entry.count > 1 && <NoticeCount count={entry.count} />}
        </span>
        {message !== '' && <span className="entry__message" data-testid="notice-message">{message}</span>}
        {entry.progress !== undefined && <MeterBar className="notice__meter" tone="accent" value={entry.progress} max={100} label={t('ui.notificationBell.downloaded', { progress: entry.progress })} data-testid="notice-meter" {...layoutContractAttributes(METER_LAYOUT)} />}
        <span className="entry__meta">
          {[session, entry.earlier ? t('ui.notificationBell.fromAnEarlierStart') : null, noticeAge(entry.at, now)].filter((part) => part !== null).join(' · ')}
        </span>
        {/*
          Review-ui UIR-U01 (R-117): the action is keyed by whether it restarts, so when `Cancel download` becomes `Restart now` the
          restart is a new control: a press begun on the cancel cannot land on it. REQ-SHELL-118: `disabled` is the reason, said as
          the description and the tooltip. `ph-arrow-square-out` marks an action that leaves for the browser (PD-STARTUP-014).
        */}
        {action !== undefined && (
          <DesignButton key={action.action.kind === 'restart' ? 'restart' : 'action'} type="button" variant="ghost" size="compact" className="entry__action"
            data-testid="notice-action" data-action={action.action.kind} disabled={action.disabled !== undefined} aria-description={action.disabled} title={action.disabled}
            {...(action.action.kind === 'open-release-page' ? { iconRight: 'ph-arrow-square-out' } : {})}
            onClick={() => onAction?.(action.action)}>{action.label}</DesignButton>
        )}
        {entry.detail !== '' && (
          <details className="notice__details">
            <summary>{t('ui.notificationBell.details')}</summary>
            <pre className="notice__detail mono" data-testid="notice-detail">{entry.detail}</pre>
            <DesignButton type="button" variant="ghost" size="compact" aria-label={t('ui.notificationBell.copyTheTechnicalDetail')} onClick={() => { void navigator.clipboard?.writeText(entry.detail); }}>{t('ui.notificationBell.copy')}</DesignButton>
          </details>
        )}
      </div>
      <DesignButton type="button" className="entry__remove" aria-label={t('ui.notificationBell.remove', { title: entry.title })} title={t('ui.notificationBell.remove2')} onClick={() => onRemove(entry.id)}>
        <i className="ph ph-x" aria-hidden="true" />
      </DesignButton>
    </li>
  );
}

/** Clause 10: how often the same notice came. */
export function NoticeCount({ count }: { readonly count: number }) {
  return <span className="notice-count" aria-label={t('ui.notificationBell.times', { count })}>×{count}</span>;
}
