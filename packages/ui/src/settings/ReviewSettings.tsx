import { t } from '@rotaris/i18n';
import { VERIFIER_CONFIG_DEFAULT, type ConfigSnapshot, type VerifierCheckView, type VerifierView } from '@rotaris/contracts';
import { Table as DesignTable } from '../design-system/index.js';
import { Hint, SettingsTitle } from './page.js';
import { Fatal, ImprovementRows, type ConfigSettingsProps } from './ConfigSettings.js';

/**
 * PD-CONFIG-018 (R-155): Settings › Review is the ONE view that holds the verification suite and what a run is
 * kept to once it ends — the checks, the judgments and gates that decide against them, and the improvement loop.
 *
 * **What it reads, and what it writes.** The checks and the five judgments are a READOUT of the `verifier:`
 * section: the section is edited in the configuration file, and this page writes none of it. The section's dedicated
 * writer is the gate application of REQ-LIBRARY-063 (`writeVerifierSection`); `configure set`'s scoped per-field write
 * and the desktop's `config.setField` patch write reach it too, and this page
 * duplicates none of them. The only controls here are the improvement loop's, which were already the page's
 * (PD-CONFIG-012 clause 1) and which write through the runtime save.
 *
 * **What it deliberately does not draw.** Calibrating the gate is NOT BUILT — there is no probe runner, no writer of
 * the gate's state and no event for it — so the page draws no calibration action, no
 * header of coverage figures, no gap count in the navigation and no "not covered" status: every one of those would
 * be a claim nothing in the build writes. What a calibration would be is named in words instead, beside the value
 * it would set.
 */
export function verifierOf(snapshot: ConfigSnapshot): VerifierView {
  return snapshot.verifier ?? VERIFIER_CONFIG_DEFAULT;
}

/** The words the checks table gives one check's declared role; unset is REQ-CONFIG-145's "deliberately unstated". */
export const CHECK_ROLE_WORDS: Readonly<Record<string, string>> = { get test() { return t('settings.reviewSettings.test'); }, get typecheck() { return t('settings.reviewSettings.typecheck'); }, get lint() { return t('settings.reviewSettings.lint'); }, get other() { return t('settings.reviewSettings.other'); } };
export function checkRoleWords(role: string | null): string {
  if (role === null) return t('settings.reviewSettings.unstated');
  return CHECK_ROLE_WORDS[role] ?? role;
}
/** REQ-CONFIG-145: an advisory result is reported and withholds nothing; a blocking one gates (REQ-CONFIG-140). */
export function checkEffectWords(severity: string): string {
  return severity === 'advisory' ? t('settings.reviewSettings.advisory') : t('settings.reviewSettings.blocking');
}
export function checkLimitWords(timeout: number): string {
  return `${timeout} s`;
}
/** REQ-CONFIG-141: null is no suite budget at all, not a zero one. */
export function suiteBudgetWords(suiteTimeout: number | null): string {
  return suiteTimeout === null ? t('settings.reviewSettings.noSuiteBudget') : `${suiteTimeout} s`;
}
/**
 * One check's working directory and failure pattern, as the row's own explanation (PD-CONFIG-012 clause 4).
 *
 * The failure-pattern sentence hangs on the row it is true of. A declared pattern is honoured for a check of role
 * `test` and for no other role, so a row of any other role — or of none — says what is true of that row instead
 * of repeating a rule about `test`: a sentence that needs a parenthesis to take itself back is drawn where it holds
 * and nowhere else.
 */
export function checkNote(check: VerifierCheckView): string {
  const where = check.cwd === null ? t('settings.reviewSettings.runsFromTheWorkspaceRoot') : t('settings.reviewSettings.runsInRelativeToTheWorkspace', { cwd: check.cwd });
  if (check.failurePattern === null) return t('settings.reviewSettings.recordedOnItsExitStatusAlone', { where });
  const failure = check.role === 'test'
    ? t('settings.reviewSettings.alsoRecordedFailedWhereMatchesWhatever', { failurePattern: check.failurePattern })
    : t('settings.reviewSettings.declaresTheFailurePatternWhichA', { failurePattern: check.failurePattern });
  return `${where} ${failure}`;
}

/** The five judgments and gates of REQ-CONFIG-140..144, each with the value the files resolve and what it does. */
export interface GateRow {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly hint: string;
}
export function gateRows(view: VerifierView): readonly GateRow[] {
  return [
    {
      id: 'gate-completion', label: t('settings.reviewSettings.completionGate'), value: view.gateCompletion ? t('settings.reviewSettings.on') : t('common.off'),
      hint: t('settings.reviewSettings.whileOnAnIterationThatChanged'),
    },
    {
      id: 'suite-timeout', label: t('settings.reviewSettings.suiteBudget'), value: suiteBudgetWords(view.suiteTimeout),
      // REQ-CONFIG-141 reads a skipped check as never blocking completion; under REQ-ORCH-124 a blocking check skipped
      // for an exhausted budget leaves the gate unsatisfied. Both are live and no ruling
      // settles them, so the row names the disagreement it is rather than repeating the weaker side as fact. The
      // pair is raised as OQ-558 (docs/architecture/open-questions/71-spikes-and-later-questions-38.md), which asks
      // which of the two governs; nothing in this build runs a suite, so no reading is built into behaviour here.
      hint: t('settings.reviewSettings.capsOneFullSuiteExecutionA'),
    },
    {
      id: 'author-gate', label: t('settings.reviewSettings.suiteAuthoring'), value: view.authorGate ? t('settings.reviewSettings.on') : t('common.off'),
      hint: t('settings.reviewSettings.onADesignatedRoleAuthorsThe'),
    },
    {
      id: 'probe-timeout', label: t('settings.reviewSettings.probeBudget'), value: `${view.probeTimeout} s`,
      hint: t('settings.reviewSettings.budgetsOneCalibrationProbeInWhole'),
    },
    {
      id: 'max-repair-attempts', label: t('settings.reviewSettings.repairPasses'), value: String(view.maxRepairAttempts),
      hint: t('settings.reviewSettings.howManyExtraPassesAGated'),
    },
  ];
}

export function ReviewSettings(props: ConfigSettingsProps) {
  const { snapshot, pending } = props;
  if (!snapshot || !pending) return <p className="text-secondary">{props.loading ? t('common.readingTheConfiguration') : props.error ?? t('common.noConfigurationService')}</p>;
  if (!snapshot.loadOk) return <Fatal snapshot={snapshot} />;
  const view = verifierOf(snapshot);

  return (
    <div className="settings__section">
      <SettingsTitle>{t('common.review')}</SettingsTitle>
      {/* The suite runner is not built: nothing in this build executes a check or puts a gate to a run, so this notice
          stands over the checks table and the five judgments and gates alike — each states the rule a run would be held to and
          not a result a suite produced. Said in words rather than left to the reader, because a hint in the present
          tense otherwise reads as a suite that has already run. */}
      <p className="text-secondary review__no-runner" data-testid="review-no-runner">
        {t('settings.reviewSettings.noSuiteRunsYetNothingIn')}
      </p>
      <h2 className="settings__heading">{t('settings.reviewSettings.checks')}</h2>
      {view.checks.length === 0 ? (
        <p className="text-secondary review__empty" data-testid="review-checks-empty">
          {view.suiteDeclared
            ? t('settings.reviewSettings.thisConfigurationDeclaresAnEmptySuite')
            : t('settings.reviewSettings.noChecksAreDeclaredTheyStand')}
        </p>
      ) : (
        <DesignTable className="review__checks" data-testid="review-checks">
          <thead>
            <tr><th scope="col">{t('settings.reviewSettings.check')}</th><th scope="col">{t('settings.reviewSettings.command')}</th><th scope="col">{t('settings.reviewSettings.role')}</th><th scope="col">{t('settings.reviewSettings.effect')}</th><th scope="col">{t('settings.reviewSettings.limit')}</th><th scope="col"><span className="visually-hidden">{t('settings.reviewSettings.explanation')}</span></th></tr>
          </thead>
          <tbody>
            {view.checks.map((check) => (
              <tr key={check.name} data-testid="review-check">
                <th scope="row" className="review__check-name">{check.name}</th>
                <td className="review__command mono">{check.command}</td>
                <td>{checkRoleWords(check.role)}</td>
                <td>{checkEffectWords(check.severity)}</td>
                <td className="mono">{checkLimitWords(check.timeout)}</td>
                <td><Hint about={t('settings.reviewSettings.check2', { name: check.name })}>{checkNote(check)}</Hint></td>
              </tr>
            ))}
          </tbody>
        </DesignTable>
      )}
      <h2 className="settings__heading">{t('settings.reviewSettings.judgmentsAndGates')}</h2>
      {gateRows(view).map((row) => (
        <div className="settings__action" key={row.id} id={`review-${row.id}`} data-testid={`review-${row.id}`}>
          <span>{row.label}</span>
          <span className="text-secondary review__value">{row.value}</span>
          <Hint about={row.label}>{row.hint}</Hint>
        </div>
      ))}
      <div className="settings__action" id="review-calibration" data-testid="review-calibration">
        <span>{t('settings.reviewSettings.calibrateTheGate')}</span>
        <span className="text-secondary review__value">{t('settings.reviewSettings.notBuilt')}</span>
        <Hint about={t('settings.reviewSettings.calibrateTheGate')}>
          {t('settings.reviewSettings.aCalibrationAsksTheEnvironmentWhether')}
        </Hint>
      </div>
      <h2 className="settings__heading">{t('settings.reviewSettings.improvement')}</h2>
      <ImprovementRows {...props} />
    </div>
  );
}
