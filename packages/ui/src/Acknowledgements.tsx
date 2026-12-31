import { t } from '@rotaris/i18n';
import { useEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { ACKNOWLEDGEMENT_KIND_WORDS, ACKNOWLEDGEMENT_SEVERITY, SEVERITY_GLYPHS, type NoticeAction } from '@rotaris/contracts';
import { type Acknowledgement, type AcknowledgementStore } from '@rotaris/ui-core';
import { markMotionStart } from './motion.js';
import { NoticeCount } from './NotificationBell.js';
import { startNewSessionFromOffer } from './workspace-host.js';
import { Button as DesignButton } from './design-system/index.js';

/**
 * REQ-NOTIFY-013 / REQ-SHELL-112 / REQ-SHELL-113 — the window's ONE transient acknowledgement surface. There is no
 * second transient surface: a lone acknowledgement is this stack holding one member, and every transient the window
 * raises is shown here. It is drawn once per window (the main window and each persona window own their own stack).
 *
 * REQ-NOTIFY-012 as PD-NOTIFY-002 clause 12 narrows it: anchored to the top right of the host WINDOW's content area with 16 px
 * margins, drawn over all other content, clear of the title bar; moving or resizing the window restores the position with no user action,
 * which a fixed inset gives for nothing. Narrower host: the width reduces and the margins are kept (the CSS `min()`).
 * REQ-NOTIFY-013: at most 520 px while one is visible, at most 360 px while two or three are.
 * REQ-NOTIFY-017: newest nearest the corner, so on top, with an 8 px gap and no reordering.
 * REQ-NOTIFY-014: neutral and error presentations, told apart by a border and a 3× left rule, never a filled
 * background; the presentation belongs to the message, so a theme change leaves a visible one as it is.
 * PD-NOTIFY-002 clause 5: one that announces a notice carries that notice's action, or "Open project" for a project no window
 * holds. Clause 7: closing it by hand is told to main; its expiry is not, and leaves the entry unread.
 * REQ-NOTIFY-015: it never takes keyboard focus. Nothing here is autofocused and the container is not focusable.
 * REQ-NOTIFY-018/019: four kinds, each drawing its severity's glyph, each announcing its kind word then its title.
 * REQ-NOTIFY-020: a timeout of zero or less never expires; only the close control interacts with it.
 * REQ-NOTIFY-022: it enters by translating in from the right edge over the travel token while its opacity rises, and
 * leaves by the reverse; the travel and the two durations are theme tokens read at animation start (ADR-0050), and
 * reduced motion paints the first frame at its final position (`markMotionStart`).
 */
export interface AcknowledgementsProps {
  readonly store: AcknowledgementStore;
  /** The bell's panel is open: the stack stands beside it instead of over it. */
  readonly beside?: boolean | undefined;
  readonly onAction?: ((action: NoticeAction) => void) | undefined;
  readonly onOpenProject?: ((noticeId: number) => void) | undefined;
  /** The user closed the acknowledgement of this notice. */
  readonly onCloseNotice?: ((noticeId: number) => void) | undefined;
}

export function Acknowledgements({ store, beside = false, onAction, onOpenProject, onCloseNotice }: AcknowledgementsProps) {
  const items = useStore(store, (s) => s.items);
  if (items.length === 0) return null;
  return (
    <div
      className="ack-stack"
      data-count={items.length}
      data-beside={beside ? '1' : '0'}
      data-testid="acknowledgements"
      // The stack reports itself politely; it never steals focus and never interrupts (REQ-NOTIFY-015).
      role="status"
      aria-live="polite"
    >
      {[...items].reverse().map((a) => (
        <AcknowledgementRow key={a.id} item={a} count={items.length} onAction={onAction}
          onClose={() => store.getState().close(a.id)}
          onDismiss={() => { store.getState().close(a.id); if (a.notice !== undefined) onCloseNotice?.(a.notice.id); }}
          onOpenProject={(noticeId) => { store.getState().close(a.id); onOpenProject?.(noticeId); }} />
      ))}
    </div>
  );
}

interface AcknowledgementRowProps extends Pick<AcknowledgementsProps, 'onAction' | 'onOpenProject'> {
  readonly item: Acknowledgement;
  readonly count: number;
  /** Its time ran out. */
  readonly onClose: () => void;
  /** The user closed it. */
  readonly onDismiss: () => void;
}

/** The one action it draws: its own offer, the announced notice's, or the way to the project no window holds. */
function actionOf(item: Acknowledgement, { onAction, onOpenProject }: Pick<AcknowledgementsProps, 'onAction' | 'onOpenProject'>): { readonly label: string; readonly kind: string; readonly run: () => void } | null {
  const { action, notice } = item;
  if (action?.kind === 'start-session') return { label: action.label, kind: action.kind, run: () => { startNewSessionFromOffer(); } };
  if (notice?.elsewhere === true) return { label: t('ui.acknowledgements.openProject'), kind: 'open-project', run: () => { onOpenProject?.(notice.id); } };
  const announced = notice?.action;
  return announced === undefined || announced.disabled !== undefined ? null : { label: announced.label, kind: announced.action.kind, run: () => { onAction?.(announced.action); } };
}

function AcknowledgementRow({ item, count, onClose, onDismiss, onAction, onOpenProject }: AcknowledgementRowProps) {
  const closed = useRef(false);
  const once = (leave: () => void) => { if (closed.current) return; closed.current = true; leave(); };
  useEffect(() => {
    // REQ-NOTIFY-020: zero or less stays until something removes it.
    if (item.timeoutMs <= 0) return;
    const timer = setTimeout(() => once(onClose), item.timeoutMs);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the identifier and its timeout are the whole dependency; leaving is stable per row.
  }, [item.id, item.timeoutMs]);
  const severity = ACKNOWLEDGEMENT_SEVERITY[item.kind];
  const word = ACKNOWLEDGEMENT_KIND_WORDS[item.kind];
  const action = actionOf(item, { onAction, onOpenProject });
  return (
    <div
      ref={(element) => { if (element) markMotionStart(element); }}
      className={`ack ack--${item.kind}${count > 1 ? ' ack--stacked' : ''}`}
      data-kind={item.kind}
      data-severity={severity}
      data-ack-id={item.id}
      data-notice-id={item.notice?.id}
      data-testid="acknowledgement"
      {...(item.kind === 'fail' ? { role: 'alert' } : {})}
      // REQ-NOTIFY-019: the kind word and the title are announced as distinct phrases, the body as the description.
      aria-label={`${word}. ${item.title}`}
      {...(item.body === '' ? {} : { 'aria-description': item.body })}
    >
      <span className="ack__glyph" aria-hidden="true">{SEVERITY_GLYPHS[severity]}</span>
      <div className="ack__text">
        <span className="ack__title" data-testid="acknowledgement-title">{item.title}{item.notice !== undefined && item.notice.count > 1 && <NoticeCount count={item.notice.count} />}</span>
        {item.body !== '' && <span className="ack__body text-secondary">{item.body}</span>}
        {/*
          * Stage C — `PD-WORKSPACE-001`'s one action, which `REQ-NOTIFY-013` permits by being extended rather
          * than by a second surface standing beside it. Taking it does NOT close the acknowledgement: the
          * lifetime is the surface's (REQ-NOTIFY-011) and REQ-NOTIFY-020 leaves the close control as the only
          * thing that interacts with it, so the offer withdraws on its own timer whether it was taken or not —
          * which is also the directive's own wording for the three ways it can end.
          *
          * It is focusable but never focused: REQ-NOTIFY-015 forbids the surface taking focus from what the
          * user was doing, and nothing here autofocuses.
          */}
        {action !== null && (
          <DesignButton type="button" className="ack__action" data-testid="acknowledgement-action" data-action={action.kind} onClick={action.run}>
            {action.label}
          </DesignButton>
        )}
      </div>
      <DesignButton type="button" className="ack__close" aria-label={t('ui.acknowledgements.closeThe', { word: word.toLowerCase(), title: item.title })} onClick={() => once(onDismiss)}>×</DesignButton>
    </div>
  );
}
