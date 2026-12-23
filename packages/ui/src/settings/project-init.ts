import { classificationSentence, type InitializationView } from '@rotaris/contracts';

/**
 * ADR-0064 — what the two initialization surfaces state, as pure functions (REQ-WORKSPACE-113,
 * REQ-WORKSPACE-114).
 *
 * Both readings are taken from REQ-WORKSPACE-105's nine values and nothing else, so a proof can
 * assert every sentence without a window, and the card and the sidebar can never disagree about what
 * the same state means.
 */

/** REQ-WORKSPACE-114: the six, and the fixed order the first holding condition is chosen in. */
export const PROJECT_INIT_STATES = ['running', 'failed', 'pending', 'deferred', 'completed', 'empty'] as const;
export type ProjectInitState = (typeof PROJECT_INIT_STATES)[number];
/** REQ-NOTIFY-008: why the main control is held while a run or a code-intelligence setup is under way. */
export const INIT_SETUP_UNDER_WAY = 'A setup run is already under way.';

export interface ProjectInitCard {
  readonly state: ProjectInitState;
  readonly headline: string;
  readonly lines: readonly string[];
  readonly button: string;
  readonly buttonDisabled: boolean;
  /** REQ-NOTIFY-008: a disabled action names its condition; empty when the action is available. */
  readonly buttonReason: string;
  /** REQ-WORKSPACE-114: the *running* state alone carries an indeterminate indicator. */
  readonly busy: boolean;
  /**
   * PD-WORKSPACE-013 revision 2: what Setup and the navigation's warning say about this state, null where nothing waits on
   * the user. One field, so the verdict, the glyph and its description cannot disagree.
   */
  readonly attention: string | null;
}

export function labelsOf(ids: readonly string[], labels: Readonly<Record<string, string>>): string {
  return ids.map((id) => labels[id] ?? id).join(', ');
}

/** REQ-WORKSPACE-114: the date part of the recorded `last_run`, which is already ISO-8601 UTC. */
export function dateOf(lastRun: string | null): string {
  return lastRun === null ? '' : lastRun.slice(0, 10);
}

/**
 * REQ-WORKSPACE-114. The order is stated in the requirement and is the whole of why the card never
 * has to choose between two conditions arbitrarily: what is in flight outranks what has already
 * happened, an unresolved failure outranks work still merely owed, and work still owed outranks work
 * the user deferred.
 */
export function projectInitCard(view: InitializationView, labels: Readonly<Record<string, string>>): ProjectInitCard {
  const runnable = [...view.pending, ...view.skipped];
  const completedLabels = labelsOf(view.completed, labels);
  const date = dateOf(view.lastRun);
  // REQ-WORKSPACE-114: a record that names no last run gives no date, so the sentence leaves it out rather than say "on .".
  const on = date === '' ? '' : ` on ${date}`;

  if (view.running) {
    return { state: 'running', headline: 'Initializing project…', lines: [], button: 'Initializing…', buttonDisabled: true, buttonReason: INIT_SETUP_UNDER_WAY, busy: true, attention: null };
  }
  if (view.lastError !== null && view.lastError !== '') {
    return {
      state: 'failed',
      headline: 'Initialization failed',
      // PD-WORKSPACE-013 revision 2: the error, then what can be run again, as two lines.
      lines: [view.lastError, `Nothing was recorded, so ${labelsOf(runnable, labels)} can be run again.`],
      button: 'Retry initialization', buttonDisabled: false, buttonReason: '', busy: false,
      attention: 'Project initialization did not finish',
    };
  }
  if (view.pending.length > 0) {
    return { state: 'pending', headline: 'Initialization pending', lines: [`Not run yet: ${labelsOf(view.pending, labels)}.`], button: 'Initialize project', buttonDisabled: false, buttonReason: '', busy: false, attention: 'Project initialization has not run' };
  }
  if (view.skipped.length > 0) {
    const lines = view.completed.length > 0 ? [`Completed: ${completedLabels}${on}.`] : [];
    return {
      state: 'deferred',
      headline: 'Initialization deferred',
      lines: [...lines, `You skipped ${labelsOf(view.skipped, labels)}. Run them whenever you want.`],
      button: 'Initialize project', buttonDisabled: false, buttonReason: '', busy: false, attention: null,
    };
  }
  if (view.completed.length > 0) {
    // The wording of the completed sentence is left to the implementation; what it must convey is
    // fixed — that every initialization task applying to this workspace has been completed, and when.
    const sentence = `Every initialization task for this workspace has been completed${date === '' ? '' : `,${on}`}.`;
    const classification = classificationSentence(view.classification);
    return {
      state: 'completed',
      headline: 'Project initialized',
      lines: classification === '' ? [sentence] : [sentence, classification],
      button: 'Initialize project', buttonDisabled: true,
      buttonReason: 'Every initialization task for this workspace is already resolved.',
      busy: false, attention: null,
    };
  }
  return {
    state: 'empty',
    headline: 'Nothing to initialize yet',
    lines: ['No initialization task applies to this workspace. A task appears here once the tool it depends on is configured — add it under MCP Servers and reload the workspace.'],
    button: 'Initialize project', buttonDisabled: true,
    buttonReason: 'No initialization task applies to this workspace.',
    busy: false, attention: null,
  };
}

/** Which of the card's two requests is in flight: Initialize's `initialization.start` or Check again's `initialization.resolve`. */
export type InitFlight = 'start' | 'check' | null;
const FLIGHT_REASON: Readonly<Record<Exclude<InitFlight, null>, string>> = {
  start: 'The initialization is starting.',
  check: 'Checking the project setup again.',
};

export interface ProjectInitControls {
  readonly runDisabled: boolean;
  /** REQ-NOTIFY-008: the held control's condition; empty while it can be pressed. */
  readonly runReason: string;
  readonly checkDisabled: boolean;
  readonly checkReason: string;
}

/**
 * PD-WORKSPACE-013 revision 2 (narrowing REQ-CONFIG-391): the main control is held, with its reason, while a
 * code-intelligence setup is under way — the run host takes one setup at a time and would record a second as this
 * workspace's failure — and Initialize and Check again are each held while either request is in flight.
 */
export function projectInitControls(card: ProjectInitCard, at: { readonly setupRunning: boolean; readonly flight: InitFlight }): ProjectInitControls {
  const flight = at.flight === null ? '' : FLIGHT_REASON[at.flight];
  const runReason = card.buttonDisabled ? card.buttonReason : at.setupRunning ? INIT_SETUP_UNDER_WAY : flight;
  return { runDisabled: card.buttonDisabled || at.setupRunning || at.flight !== null, runReason, checkDisabled: at.flight !== null, checkReason: flight };
}

export interface ProjectSidebarSection {
  readonly hidden: boolean;
  readonly label: string;
  readonly disabled: boolean;
  readonly hint: string;
  /** The hint's own first part, what is pending or running, without the failure. */
  readonly status: string;
  /** REQ-WORKSPACE-113's "Last run failed: {message}", the hint's closing sentence, or null where no failure is recorded: drawn as a failure (REQ-SHELL-116), not as running text. */
  readonly failure: string | null;
}

/**
 * REQ-WORKSPACE-113: the Workspace sidebar's Project section. Hidden when everything is resolved or
 * nothing applies — a section offering nothing is worse than no section — and never triggering
 * itself: it opens the same dialog Settings does, listing every runnable task, skipped ones included.
 */
export function projectSidebarSection(view: InitializationView, labels: Readonly<Record<string, string>>): ProjectSidebarSection {
  const runnable = [...view.pending, ...view.skipped];
  const failure = view.lastError !== null && view.lastError !== '' ? `Last run failed: ${view.lastError}` : null;
  // The hint is the requirement's whole sentence; `status` and `failure` are its two parts, so the surface can say the second as a failure.
  const section = (label: string, disabled: boolean, status: string): ProjectSidebarSection => ({ hidden: false, label, disabled, status, failure, hint: failure === null ? status : `${status} ${failure}` });
  if (view.running) return section('Initializing…', true, 'Running the pending setup tasks.');
  if (runnable.length === 0) return { hidden: true, label: '', disabled: true, hint: '', status: '', failure: null };
  return section('Initialize Project…', false, `Not run yet: ${labelsOf(runnable, labels)}.`);
}
