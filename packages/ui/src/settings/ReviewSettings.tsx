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
 * and the desktop's `config.setField` patch write reach it as they reach every configuration key, and this page
 * duplicates none of them. The only controls here are the improvement loop's, which were already the page's
 * (PD-CONFIG-012 clause 1) and which write through the runtime save.
 *
 * **What it deliberately does not draw.** Calibrating the gate is NOT BUILT — there is no probe runner
 * (REQ-TOOLS-159), no writer of the gate's state and no event for it — so the page draws no calibration action, no
 * header of coverage figures, no gap count in the navigation and no "not covered" status: every one of those would
 * be a claim nothing in the build writes. What a calibration would be is named in words instead, beside the value
 * it would set.
 */
export function verifierOf(snapshot: ConfigSnapshot): VerifierView {
  return snapshot.verifier ?? VERIFIER_CONFIG_DEFAULT;
}

/** The words the checks table gives one check's declared role; unset is REQ-CONFIG-145's "deliberately unstated". */
export const CHECK_ROLE_WORDS: Readonly<Record<string, string>> = { test: 'Test', typecheck: 'Typecheck', lint: 'Lint', other: 'Other' };
export function checkRoleWords(role: string | null): string {
  if (role === null) return 'Unstated';
  return CHECK_ROLE_WORDS[role] ?? role;
}
/** REQ-CONFIG-145: an advisory result is reported and withholds nothing; a blocking one gates (REQ-CONFIG-140). */
export function checkEffectWords(severity: string): string {
  return severity === 'advisory' ? 'Advisory' : 'Blocking';
}
export function checkLimitWords(timeout: number): string {
  return `${timeout} s`;
}
/** REQ-CONFIG-141: null is no suite budget at all, not a zero one. */
export function suiteBudgetWords(suiteTimeout: number | null): string {
  return suiteTimeout === null ? 'No suite budget' : `${suiteTimeout} s`;
}
/**
 * One check's working directory and failure pattern, as the row's own explanation (PD-CONFIG-012 clause 4).
 *
 * The failure-pattern sentence hangs on the row it is true of. REQ-ORCH-123 honours a declared pattern for a check of
 * role `test` and for no other role, so a row of any other role — or of none — says what is true of that row instead
 * of repeating a rule about `test`: a sentence that needs a parenthesis to take itself back is drawn where it holds
 * and nowhere else.
 */
export function checkNote(check: VerifierCheckView): string {
  const where = check.cwd === null ? 'Runs from the workspace root.' : `Runs in ${check.cwd}, relative to the workspace root.`;
  if (check.failurePattern === null) return `${where} Recorded on its exit status alone.`;
  const failure = check.role === 'test'
    ? `Also recorded failed where ${check.failurePattern} matches, whatever the exit status was.`
    : `Declares the failure pattern ${check.failurePattern}, which a run honours for a check of role test and for no other role; this row is recorded on its exit status alone.`;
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
      id: 'gate-completion', label: 'Completion gate', value: view.gateCompletion ? 'On' : 'Off',
      hint: 'While on, an iteration that changed at least one file cannot be reported complete while a check of severity blocking is failing; every result is still reported. With it off the suite still runs and no result withholds completion, and an iteration that changed no file is never gated either way.',
    },
    {
      id: 'suite-timeout', label: 'Suite budget', value: suiteBudgetWords(view.suiteTimeout),
      // REQ-CONFIG-141 reads a skipped check as never blocking completion; REQ-ORCH-116 and REQ-ORCH-124 have a
      // blocking check skipped for an exhausted budget leave the gate unsatisfied. Both are live and no ruling
      // settles them, so the row names the disagreement it is rather than repeating the weaker side as fact. The
      // pair is raised as OQ-558 (docs/architecture/open-questions/71-spikes-and-later-questions-38.md), which asks
      // which of the two governs; nothing in this build runs a suite, so no reading is built into behaviour here.
      hint: 'Caps one full suite execution. A check runs under whichever is lower, its own limit or what remains of this budget, and a check the budget never let start is recorded skipped. Where a skipped check leaves the completion gate is not settled between two rules that both stand: the requirement that fixes the gate decision has a blocking check skipped for an exhausted budget leave the gate unsatisfied, since it never answered its question, while the checks requirement reads a skipped check as withholding completion from nothing. Neither reading is drawn here as the fact, so this row is the budget and no promise about the gate. No budget at all leaves the per-check limits alone.',
    },
    {
      id: 'author-gate', label: 'Suite authored in this file', value: view.authorGate ? 'On' : 'Off',
      hint: 'On: a designated role authors the suite once the technology stack settles and writes it into this section. Off: that write is a proposal that waits for approval. It stops mattering the moment the file states checks, because a suite that is already declared is not authored a second time.',
    },
    {
      id: 'probe-timeout', label: 'Probe budget', value: `${view.probeTimeout} s`,
      hint: 'Budgets one calibration probe, in whole seconds, deliberately independent of the suite budget. Nothing runs a probe yet, so the figure bounds an act this build cannot start.',
    },
    {
      id: 'max-repair-attempts', label: 'Repair passes', value: String(view.maxRepairAttempts),
      hint: 'How many extra passes a gated task is granted to fix what the suite reported; each one is handed the failing output and re-runs the suite afterwards. Zero reports without retrying. It applies only while the completion gate is on.',
    },
  ];
}

export function ReviewSettings(props: ConfigSettingsProps) {
  const { snapshot, pending } = props;
  if (!snapshot || !pending) return <p className="text-secondary">{props.loading ? 'Reading the configuration…' : props.error ?? 'No configuration service.'}</p>;
  if (!snapshot.loadOk) return <Fatal snapshot={snapshot} />;
  const view = verifierOf(snapshot);

  return (
    <div className="settings__section">
      <SettingsTitle>Review</SettingsTitle>
      {/* The suite runner is not built: nothing in this build executes a check or puts a gate to a run, so this notice
          stands over the checks table and the five rows below alike — each states the rule a run would be held to and
          not a result a suite produced. Said in words rather than left to the reader, because a hint in the present
          tense otherwise reads as a suite that has already run. */}
      <p className="text-secondary review__no-runner" data-testid="review-no-runner">
        No suite runs yet: nothing in this build executes a check or puts a gate to a run. Every row on this page —
        the checks table and the five judgments and gates below — states the rule a run would be held to once one does,
        read from the file as it stands and not from a result a suite produced.
      </p>
      <h2 className="settings__heading">Checks</h2>
      {view.checks.length === 0 ? (
        <p className="text-secondary review__empty" data-testid="review-checks-empty">
          {view.suiteDeclared
            ? 'This configuration declares an empty suite. An empty list is not an unstated one: it says the gate has nothing to run against, so a run reports completion on its own evidence alone.'
            : 'No checks are declared. They stand in the verifier section of the workspace configuration; this page reads that section and writes none of it.'}
        </p>
      ) : (
        <DesignTable className="review__checks" data-testid="review-checks">
          <thead>
            <tr><th scope="col">Check</th><th scope="col">Command</th><th scope="col">Role</th><th scope="col">Effect</th><th scope="col">Limit</th><th scope="col"><span className="visually-hidden">Explanation</span></th></tr>
          </thead>
          <tbody>
            {view.checks.map((check) => (
              <tr key={check.name} data-testid="review-check">
                <th scope="row" className="review__check-name">{check.name}</th>
                <td className="review__command mono">{check.command}</td>
                <td>{checkRoleWords(check.role)}</td>
                <td>{checkEffectWords(check.severity)}</td>
                <td className="mono">{checkLimitWords(check.timeout)}</td>
                <td><Hint about={`check ${check.name}`}>{checkNote(check)}</Hint></td>
              </tr>
            ))}
          </tbody>
        </DesignTable>
      )}
      <h2 className="settings__heading">Judgments and gates</h2>
      {gateRows(view).map((row) => (
        <div className="settings__action" key={row.id} data-testid={`review-${row.id}`}>
          <span>{row.label}</span>
          <span className="text-secondary review__value">{row.value}</span>
          <Hint about={row.label}>{row.hint}</Hint>
        </div>
      ))}
      <div className="settings__action" data-testid="review-calibration">
        <span>Calibrate the gate</span>
        <span className="text-secondary review__value">Not built</span>
        <Hint about="Calibrate the gate">
          A calibration asks the environment whether a candidate verification command can answer at all — one probe per
          candidate, before a suite ever runs against it — and the state it produces is written by the tool and by no
          edit of yours. Nothing here runs a probe, writes that state or records its event yet, so this page starts no
          calibration and reports no coverage.
        </Hint>
      </div>
      <h2 className="settings__heading">Improvement</h2>
      <ImprovementRows {...props} />
    </div>
  );
}
