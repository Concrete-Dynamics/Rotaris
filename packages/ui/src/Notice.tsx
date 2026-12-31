import { t } from '@rotaris/i18n';
import { SEVERITY_GLYPHS, type NoticeSeverity } from '@rotaris/contracts';
import { markMotionStart } from './motion.js';
import { Button as DesignButton } from './design-system/index.js';

/** REQ-NOTIFY-258 / REQ-SHELL-149: the severity's word, in the accessible name, so the state is never colour alone. */
export const SEVERITY_WORDS: Readonly<Record<NoticeSeverity, string>> = { get info() { return t('ui.notice.notice'); }, get success() { return t('ui.notice.success'); }, get warning() { return t('ui.notice.warning'); }, get error() { return t('ui.notice.error'); } };

export interface NoticeBannerProps {
  readonly severity: NoticeSeverity;
  readonly title: string;
  readonly message: string;
  readonly onDismiss: () => void;
}

/**
 * The composer's own "Command not run" message (REQ-CHAT-021), drawn in the composer's column until it is dismissed or the next
 * command replaces it. Published notices are the bell's (`NotificationBell.tsx`, PD-NOTIFY-002) and never drawn here.
 * REQ-NOTIFY-035 (design G1): severity is a border, a left rule and a glyph, never a filled background.
 */
export function NoticeBanner({ severity, title, message, onDismiss }: NoticeBannerProps) {
  const word = SEVERITY_WORDS[severity];
  return (
    <div
      ref={(element) => { if (element) markMotionStart(element); }}
      className={`notice notice--${severity}`}
      role={severity === 'error' ? 'alert' : 'status'}
      aria-label={`${word}: ${title}`}
      data-severity={severity}
      data-testid="notice"
    >
      <span className="notice__glyph" aria-hidden="true">{SEVERITY_GLYPHS[severity]}</span>
      <div className="notice__text">
        <span className="notice__headline" data-testid="notice-title">{title}</span>
        {message !== '' && <span className="notice__message text-secondary" data-testid="notice-message">{message}</span>}
      </div>
      <DesignButton type="button" className="btn btn-ghost notice__dismiss" aria-label={t('ui.notice.dismissThis', { word: word.toLowerCase() })} onClick={onDismiss}>{t('common.dismiss')}</DesignButton>
    </div>
  );
}
