import { t } from '@rotaris/i18n';
import { useId } from 'react';
import type { AnalysisPass } from '@rotaris/contracts';
import { StatusDot, Tag } from './design-system/index.js';
import { markMotionStart } from './motion.js';

/**
 * REQ-LIBRARY-125/126 with PD-LIBRARY-002 — the two activity indicators, one component drawn in two places.
 *
 * What is contractual is exactly when each is present, its label, its accessible name and its accessible
 * description, that the activity is never conveyed by colour or animation alone (REQ-SHELL-149), and that the
 * pulse obeys the reduced-motion rule (REQ-SHELL-135). Everything else — the Tag, the dot, the cadence — is
 * presentation, and is the same Tag-with-a-status-dot the run header already uses for a run's own state.
 *
 * The labels differ per pass because the two passes are looking at different things: the sibling reviews the
 * run that just finished, and the retrospective reviews the workspace's own history. The directive requires
 * the second to be signalled by this pattern "with its own label", which is what this table is. The retrospective's
 * label and descriptions are `PD-LIBRARY-002` revision 2's clause (d) (OQ-236), which narrows REQ-LIBRARY-125 and
 * REQ-NOTIFY-250 for that pass; the post-run ones are REQ-LIBRARY-125's, unchanged.
 */
export const IMPROVEMENT_ACTIVITY_LABELS: Readonly<Record<AnalysisPass, string>> = Object.freeze({
  get post_run() { return t('ui.improvementActivity.reviewingRunForImprovements'); },
  get retrospective() { return t('ui.improvementActivity.reviewingWorkspaceHistoryForImprovements'); },
});

/** REQ-LIBRARY-125 fixes the post-run title-bar wording exactly; the retrospective's says what it is reading. */
const TITLE_DESCRIPTIONS: Readonly<Record<AnalysisPass, string>> = Object.freeze({
  get post_run() { return t('ui.improvementActivity.reviewingTheCompletedRunForImprovements'); },
  get retrospective() { return t('ui.improvementActivity.reviewingThisWorkspacesOwnHistoryFor'); },
});

/** The same three facts, in the run header's own wording (REQ-LIBRARY-125 leaves this one free). */
const HEADER_DESCRIPTIONS: Readonly<Record<AnalysisPass, string>> = Object.freeze({
  get post_run() { return t('ui.improvementActivity.aCompletedRunIsBeingReviewed'); },
  get retrospective() { return t('ui.improvementActivity.thisWorkspacesOwnHistoryIsBeing'); },
});

export interface ImprovementActivityProps {
  /** Present only while an analysis is active (REQ-LIBRARY-126: any pass, not one session's). */
  readonly active: boolean;
  readonly pass: AnalysisPass;
  readonly placement: 'title-bar' | 'run-header';
}

export function ImprovementActivity({ active, pass, placement }: ImprovementActivityProps) {
  const descriptionId = useId();
  if (!active) return null;
  const description = (placement === 'title-bar' ? TITLE_DESCRIPTIONS : HEADER_DESCRIPTIONS)[pass];
  /*
   * Live-run finding L10 (2026-09-29): the label is its OWN element. As a bare text node in the Tag's inline-flex box it
   * was an anonymous flex item that `text-overflow` never reaches, so at 1440 px the run header cut it mid-word
   * ("Reviewing run for improvem") with no ellipsis. `shell.css` now wraps it between words in the run header and
   * elides it with an ellipsis in the fixed-height title bar. A className used to REPLACE the design Tag's foundation
   * (`componentClass`), which had left the indicator an unstyled span, so the classes were spelled out here; since
   * acceptance A40 the Tag joins its class to `tag tag-<kind>`, and `run` is the tone the run header draws a live run
   * with (`RUN_STATE_TAGS`). The dot's `run` state is painted by `shell.css`, which the indicator's own rule overrides
   * with the tag's ink.
   */
  return (
    <Tag kind="run" className={`improvement-activity improvement-activity--${placement}`} role="status"
      aria-label={t('ui.improvementActivity.improvementAnalysisStatus')} aria-describedby={descriptionId} data-pass={pass}
      data-testid={`improvement-activity-${placement}`}>
      <StatusDot state="run" pulse ref={(element) => { if (element) markMotionStart(element); }} />
      <span className="improvement-activity__label">{IMPROVEMENT_ACTIVITY_LABELS[pass]}</span>
      <span className="visually-hidden" id={descriptionId}>{description}</span>
    </Tag>
  );
}
