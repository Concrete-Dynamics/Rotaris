import { t } from '@rotaris/i18n';
import { Msg } from '../i18n.js';
import { useState, type KeyboardEvent } from 'react';
import { DIAGNOSTICS_LEVELS, type DiagnosticsCardState, type DiagnosticsLevel } from '@rotaris/contracts';
import { Button as DesignButton, Input as DesignInput, SegmentedControl } from '../design-system/index.js';
import { Hint } from './page.js';

/**
 * REQ-SHELL-163 (narrowed by PD-SHELL-020, extended by PD-STARTUP-011): Settings › About's diagnostics region, the one
 * place diagnostics capture is reached (REQ-STARTUP-129).
 *
 * Controls, each keyboard-reachable and named:
 *  - Capture level ("Diagnostics capture"): a segmented control offering exactly `off`, `light` and `deep`, showing `off`
 *    where nothing is stored;
 *  - Output folder ("Diagnostics output folder"): the folder currently in force as selectable text which, activated, opens
 *    the platform folder chooser main shows, paired with an explicit `Choose folder` secondary button;
 *  - `Capture diagnostics` (PD-SHELL-020): writes a bounded, content-free point-in-time snapshot immediately (into this
 *    window's active run directory, or a fresh exclusive run directory under the effective base when inactive/off);
 *  - `Open run directory`: opens this window's run directory in the OS file manager, enabled while either an active
 *    continuous capture or an on-demand capture exists for this window.
 *
 * The region says in words that a change to level or folder reaches windows opened afterwards and leaves this window's
 * capture as it is (REQ-SHELL-163), what a run directory's log holds (PD-STARTUP-011), and — where the per-user folder was
 * taken in place of the workspace's own — why (PD-STARTUP-011 revision 2).
 */

type Outcome = { ok: true } | { ok: false; reason: string };

export interface DiagnosticsCardProps {
  /** The card's state for this window, or null until main has answered. */
  readonly state: DiagnosticsCardState | null;
  readonly onLevel: (level: DiagnosticsLevel) => Promise<Outcome>;
  readonly onChooseFolder: () => Promise<Outcome>;
  /** PD-SHELL-020: write a point-in-time diagnostics snapshot immediately for this window. */
  readonly onCapture?: (() => Promise<Outcome>) | undefined;
  readonly onOpenRunDirectory: () => Promise<Outcome>;
}

/** The words for each level, the value stored being the level itself. */
export const DIAGNOSTICS_LEVEL_LABELS: Readonly<Record<DiagnosticsLevel, string>> = { get off() { return t('common.off'); }, get light() { return t('settings.diagnosticsCard.light'); }, get deep() { return t('settings.diagnosticsCard.deep'); } };

/** REQ-SHELL-163: "the card SHALL say so in words". */
export const DIAGNOSTICS_TAKES_EFFECT = () => t('settings.diagnosticsCard.aChangeToEitherChoiceApplies');

/**
 * PD-STARTUP-011's three sentences on what a run directory holds, said in words on the card: whose log, what it includes,
 * and what it never holds (REQ-STARTUP-134).
 */
export const DIAGNOSTICS_LOG_SCOPE = () => t('settings.diagnosticsCard.aRunDirectoryHoldsThisApplications');
export const DIAGNOSTICS_LOG_INCLUDES = () => t('settings.diagnosticsCard.theLogIncludesFolderPathsAnd');
export const DIAGNOSTICS_LOG_EXCLUDES = () => t('settings.diagnosticsCard.itHoldsNoConversationModelOutput');

/**
 * PD-STARTUP-011 revision 2: where this window took the per-user folder in place of its workspace's own, the sentence saying
 * so in words with the cause; empty otherwise. Where the per-user folder could not be created either, the capture is
 * inactive and nothing goes there, so the sentence says the per-user folder was tried, and the capture's sentence carries
 * that base's own cause.
 */
export function fallbackSentence(state: DiagnosticsCardState | null): string {
  if (state?.fallback === undefined) return '';
  const where = state.capture.state === 'active' ? t('settings.diagnosticsCard.thisWindowsDiagnosticsGoToThe') : 'this window tried the per-user folder';
  return t('settings.diagnosticsCard.thisWorkspacesOwnFolderCouldNot', { cause: state.fallback.cause, where, from: state.fallback.from });
}

/** What this window's own capture is doing, in one sentence. */
export function captureSentence(state: DiagnosticsCardState | null): string {
  if (state === null) return '';
  const { capture, lastCapture } = state;
  if (capture.state === 'active') return t('settings.diagnosticsCard.thisWindowCapturesAtInto', { diagnosticsLevelLabels: DIAGNOSTICS_LEVEL_LABELS[capture.level].toLowerCase(), runDirectory: capture.runDirectory });
  if (capture.state === 'inactive') return t('settings.diagnosticsCard.thisWindowsDiagnosticsAreInactive', { reason: capture.reason });
  if (lastCapture !== undefined) return t('settings.diagnosticsCard.capturedADiagnosticsSnapshotInto', { runDirectory: lastCapture.runDirectory });
  return t('settings.diagnosticsCard.thisWindowIsNotCapturingDiagnostics');
}

export function DiagnosticsCard({ state, onLevel, onChooseFolder, onCapture, onOpenRunDirectory }: DiagnosticsCardProps) {
  const [error, setError] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const run = async (act: () => Promise<Outcome>) => {
    const r = await act();
    setError(r.ok ? null : r.reason);
  };
  const captureNow = async () => {
    if (!onCapture || capturing) return;
    setCapturing(true);
    try {
      const r = await onCapture();
      setError(r.ok ? null : r.reason);
    } finally {
      setCapturing(false);
    }
  };
  const activateFolder = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    void run(onChooseFolder);
  };
  const folder = state === null ? '' : state.folder;
  const canOpenRunDirectory = state?.capture.state === 'active' || state?.lastCapture !== undefined;
  return (
    <section className="about__sect about__sect--5" aria-labelledby="about-diagnostics-heading" data-testid="diagnostics-card">
      <h2 className="about__sect-h" id="about-diagnostics-heading">
        <Msg id="settings.diagnosticsCard.diagnostics" values={{ i: <i className="ph ph-stethoscope" aria-hidden="true" /> }} />
      </h2>

      <div className="about__seg-row">
        <span className="about__fact-k" id="diagnostics-level-label">{t('settings.diagnosticsCard.captureLevel')}</span>
        <SegmentedControl
          className="seg about__seg"
          label={t('settings.diagnosticsCard.diagnosticsCapture')}
          data-testid="diagnostics-level"
          value={state?.level ?? 'off'}
          onChange={(next) => { void run(() => onLevel(next as DiagnosticsLevel)); }}
          options={DIAGNOSTICS_LEVELS.map((level) => ({
            value: level,
            label: DIAGNOSTICS_LEVEL_LABELS[level],
            disabled: state === null,
          }))}
        />
        <Hint about={t('settings.diagnosticsCard.diagnosticsCapture')}>
          {DIAGNOSTICS_TAKES_EFFECT()} <code className="mono">{t('settings.diagnosticsCard.diagnosticsLevel')}</code>
        </Hint>
      </div>

      <div className="about__facts about__diag-facts">
        <div className="about__fact">
          <label className="about__fact-k" htmlFor="diagnostics-folder">
            {t('settings.diagnosticsCard.outputFolderTheDefault', { state: String(state !== null && !state.folderChosen) })}
          </label>
          <div className="about__fact-v">
            {/* REQ-SHELL-163: selectable text that opens the chooser when activated. */}
            <DesignInput
              id="diagnostics-folder"
              className="input about__folder-input"
              readOnly
              aria-label={t('settings.diagnosticsCard.diagnosticsOutputFolder')}
              aria-description={t('settings.diagnosticsCard.opensTheFolderChooserToChange')}
              data-testid="diagnostics-folder"
              title={folder || undefined}
              value={folder}
              disabled={state === null}
              onClick={() => { void run(onChooseFolder); }}
              onKeyDown={activateFolder}
            />
            <Hint about={t('settings.diagnosticsCard.diagnosticsOutputFolder')}>
              {t('settings.diagnosticsCard.customFolderSelectedForFutureWindows', { state: String(state !== null && state.folderChosen) })}{' '}
              <code className="mono">{t('settings.diagnosticsCard.diagnosticsOutputDir')}</code>
            </Hint>
          </div>
        </div>
      </div>

      <div className="about__act">
        {onCapture !== undefined && (
          <DesignButton
            type="button"
            variant="primary"
            data-testid="diagnostics-capture-now"
            aria-label={t('settings.diagnosticsCard.captureDiagnostics')}
            aria-description={t('settings.diagnosticsCard.writesAContentFreeDiagnosticsSnapshot')}
            disabled={state === null || capturing}
            onClick={() => { void captureNow(); }}
          >
            {capturing ? t('settings.diagnosticsCard.capturing') : t('settings.diagnosticsCard.captureDiagnostics')}
          </DesignButton>
        )}
        <DesignButton
          type="button"
          variant="secondary"
          data-testid="diagnostics-choose-folder"
          disabled={state === null}
          onClick={() => { void run(onChooseFolder); }}
        >
          {t('settings.diagnosticsCard.chooseFolder')}
        </DesignButton>
        <DesignButton
          type="button"
          variant="secondary"
          data-testid="diagnostics-open-run"
          aria-label={t('settings.diagnosticsCard.openThisWindowsDiagnosticsRunDirectory')}
          disabled={!canOpenRunDirectory}
          title={!canOpenRunDirectory ? t('settings.diagnosticsCard.thisWindowHasNoDiagnosticsRun') : undefined}
          onClick={() => { void run(onOpenRunDirectory); }}
        >
          {t('settings.diagnosticsCard.openRunDirectory')}
        </DesignButton>
      </div>

      {state?.fallback !== undefined && (
        <p className="about__note" data-testid="diagnostics-fallback">{fallbackSentence(state)}</p>
      )}
      <p className="about__value about__diag-status" data-testid="diagnostics-capture">{captureSentence(state)}</p>
      {state?.lastCapture !== undefined && state.capture.state === 'active' && (
        <p className="about__note" data-testid="diagnostics-last-snapshot">
          <Msg id="settings.diagnosticsCard.latestManualSnapshot" values={{ code: <code className="mono">{state.lastCapture.snapshotFile}</code> }} />
        </p>
      )}
      <p className="about__note" data-testid="diagnostics-takes-effect">{DIAGNOSTICS_TAKES_EFFECT()}</p>
      <p className="about__note" data-testid="diagnostics-log-contents">
        {DIAGNOSTICS_LOG_SCOPE()} {DIAGNOSTICS_LOG_INCLUDES()} {DIAGNOSTICS_LOG_EXCLUDES()}
      </p>
      {error && <p className="composer__error" role="alert" data-testid="diagnostics-error">{error}</p>}
    </section>
  );
}
