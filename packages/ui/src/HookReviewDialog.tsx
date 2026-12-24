import { t } from '@rotaris/i18n';
import { Msg } from './i18n.js';
import { useEffect, useRef, useState } from 'react';
import type { HooksSummary } from '@rotaris/contracts';
import { Button as DesignButton } from './design-system/index.js';

/**
 * REQ-HOOKS-106/107 — the review dialog, painted inside its own modal window: the workspace path, how
 * many hooks it declares in `.rotaris/agents.yaml`, that they are shell commands supplied by the
 * repository's authors that will run on this machine under the user's account, and each hook read-only
 * in a fixed-width block with its command EXACTLY as written — plain text, never markup. Two buttons:
 * "Do not run these hooks" (reject; the default; initial focus; Enter) and "Allow these hooks" (styled
 * as risk; an explicit click). Escape and the close control resolve as not approved; the decision is
 * reported once. A failed write shows as an error label. This is the only surface that shows a command.
 */
export interface HookReviewDialogProps {
  readonly workspace: string;
  readonly entries: HooksSummary['review'];
  readonly onDecide: (trusted: boolean) => Promise<{ ok: true } | { ok: false; reason: string }>;
}

export function HookReviewDialog({ workspace, entries, onDecide }: HookReviewDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reject = useRef<HTMLButtonElement>(null);
  const n = entries.length;
  useEffect(() => { reject.current?.focus(); }, []);
  const decide = async (trusted: boolean) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await onDecide(trusted);
    if (!r.ok) { setError(r.reason); setBusy(false); }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); void decide(false); }
      if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); void decide(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the listener calls `decide`, re-created each render: it reads `busy`, named here, and `onDecide`, which `renderer/windows.tsx` renders once for the window's life.
  }, [busy]);
  return (
    <div className="approval hook-review" role="dialog" aria-modal="true" aria-labelledby="hook-review-title" aria-describedby="hook-review-body">
      <div className="dialog hook-review__dialog">
        <h1 id="hook-review-title" className="dialog-title">{t('ui.hookReviewDialog.reviewThisWorkspacesHooks')}</h1>
        <p id="hook-review-body" className="dialog-body">
          <Msg id="ui.hookReviewDialog.declaresHooksInTheyAreShell" values={{ span: <span className="mono">{workspace}</span>, n, span2: <span className="mono">{t('ui.hookReviewDialog.rotarisAgentsYaml')}</span> }} />
        </p>
        <div className="hook-review__list" tabIndex={0} aria-label={t('ui.hookReviewDialog.theDeclaredHooksReadOnly')}>
          {entries.map((h, i) => (
            <pre key={i} className="hook-review__entry mono" aria-label={t('ui.hookReviewDialog.hook', { i: i + 1 })}>{[
              t('ui.hookReviewDialog.name', { name: h.name }),
              t('ui.hookReviewDialog.event', { event: h.event }),
              t('ui.hookReviewDialog.matchesEveryToolCall', { matcher: String(h.matcher === ''), matcher2: h.matcher }),
              t('ui.hookReviewDialog.timeoutSBlocksTheToolCall', { timeoutSeconds: h.timeoutSeconds, required: String(h.required) }),
              h.enabled ? '' : t('ui.hookReviewDialog.declaredWithEnabledFalseCurrentlyInert'),
              t('ui.hookReviewDialog.command', { command: h.command }),
            ].filter((l) => l !== '').join('\n')}</pre>
          ))}
        </div>
        {error && <p className="approval__status" role="alert">{t('ui.hookReviewDialog.theDecisionCouldNotBeSaved', { error })}</p>}
        <div className="dialog-actions approval__actions">
          <DesignButton ref={reject} type="button" className="btn btn-secondary" disabled={busy} onClick={() => { void decide(false); }} aria-description={t('ui.hookReviewDialog.recordsARefusalTheseHooksStay')}>{t('ui.hookReviewDialog.doNotRunTheseHooks')}</DesignButton>
          <DesignButton type="button" className="btn btn-danger" disabled={busy} onClick={() => { void decide(true); }} aria-description={t('ui.hookReviewDialog.allowsExactlyTheseCommandsToRun')}>{t('ui.hookReviewDialog.allowTheseHooks')}</DesignButton>
        </div>
      </div>
    </div>
  );
}
