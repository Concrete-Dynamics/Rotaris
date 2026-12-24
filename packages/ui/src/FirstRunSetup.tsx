import { t } from '@rotaris/i18n';
import { Msg } from './i18n.js';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { PERMISSION_PRESETS, type ModelSlotName, type OnboardingOutcome, type OnboardingView, type PermissionPreset, type ProviderChoice, type ProviderSignInPrompt, type ProviderSignInResult, type Theme, type ThemeName, providerText } from '@rotaris/contracts';
import { SignInPromptView, signInKindOf, useSignInPrompt } from './sign-in-prompt.js';
import { Button as DesignButton, Input as DesignInput, SearchableSelect, SegmentedControl, SendPill, StatusDot, TextArea as DesignTextArea } from './design-system/index.js';
import { NO_PROJECT_HINT, NO_PROJECT_LABEL } from './workspace-label.js';
import { layoutContractAttributes, type UiLayoutContract } from './design-system/layout-contract.js';
import { markMotionStart } from './motion.js';
import { WindowControls, type WindowControlsProps } from './WindowControls.js';
import './first-run.css';

/**
 * PD-WORKSPACE-010 — the first-launch setup: a full-window surface of three steps (project, model, first prompt) that
 * stands over the shell until it is carried through or skipped. The left column asks; the right column is a miniature of
 * the window being set up, whose project, model and composer fill in as each step lands, and which becomes the window
 * when the setup ends.
 *
 * It owns no fact. The step is derived from `view` (`stepFor`), every act is a callback the window's root sends, and
 * the setup adds no second path to anything: the project is REQ-WORKSPACE-009's chooser, the provider REQ-WORKSPACE-135's
 * sign-in, the slots and the mode the configuration's own writes, the prompt the composer's `session.start`, the theme
 * (clause 7, revision 3) the window's own theme setter that Settings › Appearance uses.
 */

export const FIRST_RUN_STEPS = ['project', 'model', 'prompt'] as const;
export type FirstRunStep = (typeof FIRST_RUN_STEPS)[number];
export const STEP_LABELS: Readonly<Record<FirstRunStep, string>> = { get project() { return t('ui.firstRunSetup.project'); }, get model() { return t('ui.firstRunSetup.model'); }, get prompt() { return t('ui.firstRunSetup.firstPrompt'); } };

/** The slots the setup offers, the three tiers a run's roles resolve to (REQ-PROVIDER-088); the other slots stay in Settings › Models. */
export const FIRST_RUN_SLOTS = ['large_model', 'medium_model', 'small_model'] as const satisfies readonly ModelSlotName[];
export const SLOT_LABELS: Readonly<Record<(typeof FIRST_RUN_SLOTS)[number], string>> = { get large_model() { return t('ui.firstRunSetup.large'); }, get medium_model() { return t('common.medium'); }, get small_model() { return t('ui.firstRunSetup.small'); } };

/** PD-WORKSPACE-010 clause 5: the mode the setup proposes to everyone, and the sentence that says what it means. */
export const FIRST_RUN_MODE: PermissionPreset = 'autonomous';
/**
 * PD-WORKSPACE-011 clause 5: with no project the work is on the computer itself, where nothing is a checkout that can be
 * thrown away, so the setup proposes `ask` there. The three modes may still be chosen.
 */
export const FIRST_RUN_MODE_NO_PROJECT: PermissionPreset = 'ask';
export function firstRunMode(general: boolean): PermissionPreset { return general ? FIRST_RUN_MODE_NO_PROJECT : FIRST_RUN_MODE; }
export const MODE_LABELS: Readonly<Record<PermissionPreset, string>> = { get restricted() { return t('ui.firstRunSetup.restricted'); }, get ask() { return t('ui.firstRunSetup.ask'); }, get autonomous() { return t('ui.firstRunSetup.autonomous'); } };
export const MODE_HINTS: Readonly<Record<PermissionPreset, string>> = {
  get autonomous() { return t('ui.firstRunSetup.agentsEditFilesAndRunCommands'); },
  get ask() { return t('ui.firstRunSetup.agentsAskBeforeEachCommandAnd'); },
  get restricted() { return t('ui.firstRunSetup.agentsReadAndPlanEveryChange'); },
};

export const STARTER_PROMPTS = () => [
  t('ui.firstRunSetup.explainHowThisRepositoryIsOrganised'),
  t('ui.firstRunSetup.runTheTestsThenFindAnd'),
  t('ui.firstRunSetup.reviewTheMostRecentCommitAnd'),
] as const;

/**
 * PD-WORKSPACE-010 clause 7: the theme an arrow key moves the project step's theme group to, as a radio group moves —
 * forward with Down or Right, back with Up or Left, round at either end; Home and End go to the first and the last. Null
 * for any other key, or with no theme registered.
 */
export function themeAfterKey(themes: readonly Theme[], current: ThemeName, key: string): ThemeName | null {
  if (themes.length === 0) return null;
  const at = Math.max(0, themes.findIndex((t) => t.name === current));
  const to = key === 'ArrowDown' || key === 'ArrowRight' ? (at + 1) % themes.length
    : key === 'ArrowUp' || key === 'ArrowLeft' ? (at + themes.length - 1) % themes.length
      : key === 'Home' ? 0 : key === 'End' ? themes.length - 1 : null;
  return to === null ? null : themes[to]?.name ?? null;
}

/**
 * The row an arrow key moves from: the one that holds focus, which is where the person is, rather than the running theme,
 * which follows a choice only once main has applied it — so a second press before the first is applied still moves on.
 * The running theme where focus is on no registered row.
 */
export function themeKeyOrigin(themes: readonly Theme[], focused: string | undefined, active: ThemeName): ThemeName {
  return themes.find((t) => t.name === focused)?.name ?? active;
}

/**
 * One explicit choice, applied and stored by the window's theme setter: the reason it failed, or null. A rejected promise
 * is a failure like a refusal, so the step says so rather than leaving it unhandled.
 */
export async function applyThemeChoice(onTheme: (name: ThemeName) => Promise<Result>, name: ThemeName): Promise<string | null> {
  try {
    const r = await onTheme(name);
    return r.ok ? null : r.reason;
  } catch (e) {
    return e instanceof Error && e.message !== '' ? e.message : t('ui.firstRunSetup.theThemeCouldNotBeApplied');
  }
}

/** The step the facts stand at: the first one the setup still owes. */
export function stepFor(view: OnboardingView): FirstRunStep {
  if (!view.project.chosen) return 'project';
  if (view.providers.authenticated.length === 0) return 'model';
  return 'prompt';
}

/** A step's state as the progress list words it: what is behind, what is being asked, what waits. */
export function stepState(step: FirstRunStep, current: FirstRunStep): 'done' | 'now' | 'waiting' {
  const at = FIRST_RUN_STEPS.indexOf(step);
  const now = FIRST_RUN_STEPS.indexOf(current);
  return at < now ? 'done' : at === now ? 'now' : 'waiting';
}
const STATE_WORDS = { get done() { return t('ui.firstRunSetup.done'); }, get now() { return t('ui.firstRunSetup.now'); }, get waiting() { return t('ui.firstRunSetup.waiting'); } } as const;

/** A path without the separators it ends on. A scan from the end, linear in the path: no expression backtracks over it. */
function withoutTrailingSeparators(path: string): string {
  let end = path.length;
  while (end > 0 && (path[end - 1] === '/' || path[end - 1] === '\\')) end -= 1;
  return path.slice(0, end);
}
/** A folder's last segment, the name the title bar's chip shows; the whole path where it has none. */
/** The project step's three answers: the chooser, the folder the application was started in, no project. */
export type ProjectTake = 'folder' | 'started-in' | 'general';
export function projectName(path: string | null): string {
  if (path === null) return '';
  const trimmed = withoutTrailingSeparators(path);
  const name = trimmed.slice(Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\')) + 1);
  return name === '' ? path : name;
}
/** A model as a chip names it: the identifier without the provider it is served by. */
export function modelName(id: string): string {
  const at = id.lastIndexOf('/');
  return at === -1 || at === id.length - 1 ? id : id.slice(at + 1);
}
/** REQ-WORKSPACE-149 rule 1, for the one line the setup shows a path on: the home directory reads as `~`. */
export function homeRelative(path: string, home: string | undefined): string {
  if (home === undefined || home === '') return path;
  const base = withoutTrailingSeparators(home);
  return path === base ? '~' : path.startsWith(`${base}/`) || path.startsWith(`${base}\\`) ? `~${path.slice(base.length)}` : path;
}

type Result = { readonly ok: true } | { readonly ok: false; readonly reason: string };
export interface FirstRunConfig {
  /** The model each offered slot resolves to now, or null where none is assigned. */
  readonly slots: Readonly<Partial<Record<ModelSlotName, string | null>>>;
  /** Every model the authenticated providers serve. */
  readonly models: readonly string[];
}
export interface FirstRunSetupProps {
  readonly version: string;
  readonly home: string | undefined;
  readonly view: OnboardingView;
  /** The window's configuration once its workspace has one; null until then. */
  readonly config: FirstRunConfig | null;
  readonly windowControls?: WindowControlsProps | undefined;
  /** Opens the folder chooser, takes the folder the application started in, or takes the general workspace (PD-WORKSPACE-011). A different folder replaces the window. */
  readonly onChooseProject: (take: ProjectTake) => Promise<Result | { readonly ok: true; readonly cancelled: true }>;
  readonly onSignIn: (req: { providerId: string; label: string; baseUrl: string; apiKey: string; replace: boolean; allowEmpty: boolean }) => Promise<ProviderSignInResult | { outcome: 'error'; message: string }>;
  /**
   * REQ-PROVIDER-096 in place (PD-WORKSPACE-010 clause 3): a provider that signs in by its own flow — a code entered at
   * the provider, a browser page — or through the tool installed on this machine. It answers when the flow has its
   * outcome; meanwhile the step shows the prompt `onSignInPrompt` reads, and `onCancelSignIn` ends the wait.
   */
  readonly onAuthenticate?: ((req: { providerId: string; allowEmpty: boolean }) => Promise<ProviderSignInResult | { outcome: 'error'; message: string }>) | undefined;
  readonly onSignInPrompt?: (() => Promise<ProviderSignInPrompt | null>) | undefined;
  readonly onCancelSignIn?: (() => void) | undefined;
  readonly onOpenLink?: ((url: string) => void) | undefined;
  readonly onAssignSlot: (slot: ModelSlotName, model: string) => Promise<Result>;
  readonly onSetMode: (mode: PermissionPreset) => Promise<Result>;
  /** Starts the first run with this prompt, on the composer's own path. */
  readonly onSubmit: (text: string) => Promise<Result>;
  /** The setup has left the screen: the root unmounts it and tells main how it ended. */
  readonly onFinish: (outcome: OnboardingOutcome) => void;
  /** Clause 7: every registered theme, in registry order (REQ-SHELL-128, REQ-SHELL-133). */
  readonly themes: readonly Theme[];
  /** The theme the window is wearing: the stored choice, or the default where none is stored. */
  readonly activeTheme: ThemeName;
  /** Applies a theme to every window and stores it (REQ-SHELL-130, REQ-SHELL-131): Settings › Appearance's own setter. */
  readonly onTheme: (name: ThemeName) => Promise<Result>;
}

const FIRST_RUN_LAYOUT: UiLayoutContract = { id: 'first-run', relations: [{ kind: 'viewport-scroll', axis: 'x', expected: false }, { kind: 'viewport-scroll', axis: 'y', expected: false }] };
const FIRST_RUN_ASK_LAYOUT: UiLayoutContract = { id: 'first-run.ask', relations: [{ kind: 'containment', target: 'first-run' }] };
const FIRST_RUN_STAGE_LAYOUT: UiLayoutContract = { id: 'first-run.stage', relations: [{ kind: 'containment', target: 'first-run' }] };

export function FirstRunSetup({ version, home, view, config, windowControls, onChooseProject, onSignIn, onAuthenticate, onSignInPrompt, onCancelSignIn, onOpenLink, onAssignSlot, onSetMode, onSubmit, onFinish, themes, activeTheme, onTheme }: FirstRunSetupProps) {
  const [step, setStep] = useState<FirstRunStep>(() => stepFor(view));
  const [leaving, setLeaving] = useState<OnboardingOutcome | null>(null);
  // The proposal follows the project until the user picks a mode: taking no project keeps this window, so the view changes under it.
  const [pickedMode, setMode] = useState<PermissionPreset | null>(null);
  const mode = pickedMode ?? firstRunMode(view.project.general);
  const [connecting, setConnecting] = useState(false);
  const [draft, setDraft] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const miniature = useRef<HTMLDivElement>(null);
  const titleId = useId();

  // The shell under the setup takes no focus and no pointer while it stands; chords are held back by `aria-modal`
  // (`modalSurfaceOpen`).
  useEffect(() => {
    const shell = document.querySelector('.app-shell');
    shell?.setAttribute('inert', '');
    return () => shell?.removeAttribute('inert');
  }, []);
  // A step's heading takes focus as it arrives, so the step is announced and the next Tab lands in it.
  const shownStep = useRef(step);
  useEffect(() => {
    if (root.current) markMotionStart(root.current);
    if (shownStep.current === step) return;
    shownStep.current = step;
    // The last step's composer takes focus itself (`PromptStep`): arriving there, the person types.
    if (step !== 'prompt') heading.current?.focus();
  }, [step]);

  const facts = stepFor(view);
  // A fact that lands moves the setup on: the project step ends when a folder is remembered, the model step when a
  // provider is authenticated. Going back is the person's own act and is never undone by a re-read.
  const lastFacts = useRef(facts);
  useEffect(() => {
    const was = lastFacts.current;
    lastFacts.current = facts;
    if (FIRST_RUN_STEPS.indexOf(facts) > FIRST_RUN_STEPS.indexOf(was) && step === was && was === 'project') setStep('model');
  }, [facts, step]);

  /**
   * The end. The left column leaves, the miniature grows to the window's own bounds and the surface clears over the shell
   * it was drawn from. Under reduced motion (REQ-SHELL-135, read here, at the animation's start) nothing travels and the
   * setup is simply gone.
   */
  const leave = useCallback((outcome: OnboardingOutcome) => {
    const node = root.current;
    if (!node || markMotionStart(node)) { onFinish(outcome); return; }
    const frame = miniature.current?.getBoundingClientRect();
    if (frame && frame.width > 0 && frame.height > 0) {
      node.style.setProperty('--first-run-grow-x', String(window.innerWidth / frame.width));
      node.style.setProperty('--first-run-grow-y', String(window.innerHeight / frame.height));
      node.style.setProperty('--first-run-move-x', `${-frame.left}px`);
      node.style.setProperty('--first-run-move-y', `${-frame.top}px`);
    }
    setLeaving(outcome);
  }, [onFinish]);
  const onLeft = useCallback((e: { target: EventTarget; currentTarget: EventTarget }) => {
    if (leaving !== null && e.target === e.currentTarget) onFinish(leaving);
  }, [leaving, onFinish]);

  const project = view.project.chosen ? (view.project.general ? NO_PROJECT_LABEL() : projectName(view.project.path)) : null;
  const provider = view.providers.authenticated[0] ?? null;
  const largeModel = config?.slots.large_model ?? config?.slots.medium_model ?? null;
  const ready = facts === 'prompt';
  const drafted = ready && step === 'prompt' && draft.trim() !== '';

  return (
    <div ref={root} className="first-run" role="dialog" aria-modal="true" aria-labelledby={titleId} data-step={step} data-leaving={leaving ?? undefined}
      onAnimationEnd={onLeft} {...layoutContractAttributes(FIRST_RUN_LAYOUT)}>
      <header className="title-bar first-run__bar">
        <span className="brand-mark" aria-hidden="true" />
        <span className="title-bar__name">{t('ui.firstRunSetup.rotaris')}</span>
        <span className="title-bar__version mono">{version}</span>
        <span className="first-run__bar-space" />
        <DesignButton variant="ghost" size="compact" className="first-run__skip" data-action="skip-setup" disabled={leaving !== null} onClick={() => leave('skipped')}>{t('ui.firstRunSetup.skipSetup')}</DesignButton>
        {windowControls && <WindowControls {...windowControls} />}
      </header>
      <div className="first-run__body">
        <section className="first-run__ask" aria-label={t('ui.firstRunSetup.setup')} {...layoutContractAttributes(FIRST_RUN_ASK_LAYOUT)}>
          <ol className="first-run__steps" aria-label={t('ui.firstRunSetup.setupSteps')}>
            {FIRST_RUN_STEPS.map((s, i) => {
              const state = stepState(s, step);
              const reachable = FIRST_RUN_STEPS.indexOf(s) <= FIRST_RUN_STEPS.indexOf(facts) && s !== step;
              return (
                <li key={s} className="first-run__step" data-state={state} aria-current={state === 'now' ? 'step' : undefined}>
                  <DesignButton className="first-run__step-button" disabled={!reachable || leaving !== null} onClick={() => setStep(s)} aria-label={t('ui.firstRunSetup.step', { i: i + 1, stepLabels: STEP_LABELS[s], stateWords: STATE_WORDS[state] })}>
                    <span className="first-run__step-bar" aria-hidden="true" />
                    <span className="first-run__step-name"><span className="first-run__step-number mono">{i + 1}</span>{STEP_LABELS[s]}</span>
                    <span className="first-run__step-state">{STATE_WORDS[state]}</span>
                  </DesignButton>
                </li>
              );
            })}
          </ol>
          <div className="first-run__pane" key={step} data-pane={step}>
            {step === 'project' && <ProjectStep titleId={titleId} heading={heading} view={view} home={home} onChoose={onChooseProject} onContinue={() => setStep('model')}
              theme={<ThemeChoice themes={themes} active={activeTheme} onTheme={onTheme} />} />}
            {step === 'model' && <ModelStep titleId={titleId} heading={heading} view={view} config={config} onSignIn={onSignIn} onAuthenticate={onAuthenticate} onSignInPrompt={onSignInPrompt} onCancelSignIn={onCancelSignIn} onOpenLink={onOpenLink} onAssignSlot={onAssignSlot} onBusy={setConnecting} onContinue={() => setStep('prompt')} onBack={() => setStep('project')} />}
            {step === 'prompt' && <PromptStep titleId={titleId} heading={heading} project={project} mode={mode} onMode={setMode} text={draft} onText={setDraft} leaving={leaving !== null} onBack={() => setStep('model')}
              onOpen={async () => {
                const written = await onSetMode(mode);
                if (written.ok) leave('completed');
                return written;
              }}
              onSend={async (text) => {
                const written = await onSetMode(mode);
                if (!written.ok) return written;
                const started = await onSubmit(text);
                if (started.ok) leave('completed');
                return started;
              }} />}
          </div>
        </section>
        <aside className="first-run__stage" aria-hidden="true" {...layoutContractAttributes(FIRST_RUN_STAGE_LAYOUT)}>
          <div className="first-run__stage-caption"><span>{t('ui.firstRunSetup.yourWorkspace')}</span></div>
          <div ref={miniature} className="first-run__window">
            <div className="first-run__window-bar">
              <span className="brand-mark" />
              <MiniChip state={project !== null ? 'done' : step === 'project' ? 'now' : 'waiting'} text={project ?? t('ui.firstRunSetup.noProject')} mono={project !== null} />
              <MiniChip state={provider !== null ? 'done' : step === 'model' ? 'now' : 'waiting'} pulse={connecting} text={provider !== null ? (largeModel === null ? provider.displayName : modelName(largeModel)) : connecting ? t('ui.firstRunSetup.connecting') : t('ui.firstRunSetup.noModel')} mono={provider !== null} />
              <MiniChip state="done" text={MODE_LABELS[mode]} />
            </div>
            <div className="first-run__window-body">
              <div className="first-run__window-nav">
                <span data-on="1" data-filled={project !== null ? '1' : undefined}>{project !== null && <span className="mono">{project}</span>}</span>
                {[1, 2, 3, 4].map((i) => <span key={i} />)}
              </div>
              <div className="first-run__window-view">
                {drafted
                  ? <div className="first-run__window-entry"><span className="first-run__window-entry-who">{t('ui.firstRunSetup.you')}</span><span className="first-run__window-entry-text">{draft}</span></div>
                  : <><span className="first-run__ghost" data-w="2" /><span className="first-run__ghost" data-w="4" /><span className="first-run__ghost" data-w="3" /></>}
                <span className="first-run__ghost first-run__ghost--gap" data-w="1" /><span className="first-run__ghost" data-w="3" />
                <div className="first-run__window-composer" data-state={ready ? 'now' : 'waiting'}>
                  <span>{ready ? (drafted ? t('ui.firstRunSetup.enterSendsIt') : t('ui.firstRunSetup.readyForYourFirstPrompt')) : project === null ? t('ui.firstRunSetup.theComposerWakesWhenAProject') : t('ui.firstRunSetup.theComposerWakesWhenAModel')}</span>
                </div>
              </div>
            </div>
            <div className="first-run__window-strip">
              <span className="mono">{view.project.chosen && view.project.path !== null && !view.project.general ? homeRelative(view.project.path, home) : t('ui.firstRunSetup.noProject2')}</span>
              <span className="mono">{provider !== null && largeModel !== null ? modelName(largeModel) : t('common.noModel')}</span>
              <span>{t('ui.firstRunSetup.runs', { modeLabels: MODE_LABELS[mode].toLowerCase() })}</span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

function MiniChip({ state, text, mono = false, pulse = false }: { state: 'done' | 'now' | 'waiting'; text: string; mono?: boolean; pulse?: boolean }) {
  return (
    <span className="first-run__chip" data-state={state}>
      <StatusDot state={state === 'done' ? 'done' : state === 'now' ? 'run' : 'wait'} pulse={pulse} />
      <span className={mono ? 'mono' : undefined}>{text}</span>
    </span>
  );
}

interface StepProps { readonly titleId: string; readonly heading: React.RefObject<HTMLHeadingElement | null> }

function StepHead({ titleId, heading, title, children }: StepProps & { title: string; children: ReactNode }) {
  return (<>
    <h1 id={titleId} ref={heading} tabIndex={-1} className="first-run__title">{title}</h1>
    <p className="first-run__lede">{children}</p>
  </>);
}

function ProjectStep({ titleId, heading, view, home, onChoose, onContinue, theme }: StepProps & { view: OnboardingView; home: string | undefined; onChoose: FirstRunSetupProps['onChooseProject']; onContinue: () => void; theme: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const choose = async (take: ProjectTake) => {
    setBusy(true);
    setError(null);
    const r = await onChoose(take);
    setBusy(false);
    if (!r.ok) setError(r.reason);
  };
  const { chosen, path, general, startedIn } = view.project;
  const offered = chosen ? null : startedIn;
  const shown = chosen ? path : offered;
  return (<>
    <StepHead titleId={titleId} heading={heading} title={t('ui.firstRunSetup.chooseYourProject')}>{t('ui.firstRunSetup.agentsReadAndChangeFilesIn')}</StepHead>
    {shown !== null && (
      <div className="first-run__fact" data-state={chosen ? 'done' : 'offered'}>
        <i className={chosen && general ? 'ph ph-desktop' : 'ph ph-folder'} aria-hidden="true" />
        <div className="first-run__fact-text">
          <strong>{chosen && general ? NO_PROJECT_LABEL() : projectName(shown)}</strong>
          <span className={chosen && general ? undefined : 'mono'}>{chosen && general ? NO_PROJECT_HINT() : homeRelative(shown, home)}</span>
        </div>
        <span className="first-run__fact-state">{chosen ? t('ui.firstRunSetup.chosen') : t('ui.firstRunSetup.rotarisWasStartedHere')}</span>
      </div>
    )}
    {error && <p className="composer__error" role="alert">{error}</p>}
    <div className="first-run__actions">
      {chosen
        ? <DesignButton variant="primary" data-action="continue" onClick={onContinue}>{t('ui.firstRunSetup.continue')}</DesignButton>
        : offered !== null
          ? <DesignButton variant="primary" disabled={busy} data-action="use-current" onClick={() => { void choose('started-in'); }}>{t('ui.firstRunSetup.useThisFolder')}</DesignButton>
          : <DesignButton variant="primary" disabled={busy} data-action="choose-folder" icon="ph-folder-open" onClick={() => { void choose('folder'); }}>{t('ui.firstRunSetup.chooseAFolder')}</DesignButton>}
      {(chosen || offered !== null) && <DesignButton variant="secondary" disabled={busy} data-action="choose-folder" onClick={() => { void choose('folder'); }}>{chosen ? t('ui.firstRunSetup.chooseAnother') : t('ui.firstRunSetup.chooseAnotherFolder')}</DesignButton>}
      {!chosen && <DesignButton variant="secondary" disabled={busy} data-action="no-project" onClick={() => { void choose('general'); }}>{t('ui.firstRunSetup.continueWithoutAProject')}</DesignButton>}
    </div>
    <p className="first-run__note">{chosen && general
      ? <>{t('ui.firstRunSetup.withoutAProjectAgentsWorkIn')}</>
      : <><Msg id="ui.firstRunSetup.rotarisKeepsItsSettingsForThis" values={{ code: <code className="mono">{t('ui.firstRunSetup.rotaris2')}</code> }} /></>}</p>
    {theme}
  </>);
}

/**
 * PD-WORKSPACE-010 clause 7 (revision 3): the theme, chosen in the project step — the first screen of the setup — below
 * the step's own act, which asks for no theme. One radio group of ruled rows, as the model step's providers are: the
 * running theme is checked, and a press (a click, Enter or Space) or an arrow key is an explicit choice, applied to every
 * window at once and stored — the checked row too, so a choice of the default over a stored name the registry no longer
 * holds is written. Nothing is written without one, so a theme already stored stands. The group is entered by Tab at the
 * checked row; the arrows move from the row that holds focus.
 */
function ThemeChoice({ themes, active, onTheme }: { themes: readonly Theme[]; active: ThemeName; onTheme: FirstRunSetupProps['onTheme'] }) {
  const headId = useId();
  const [error, setError] = useState<string | null>(null);
  // Only the latest choice's outcome is shown: an earlier one that fails after a later one succeeded says nothing.
  const latest = useRef(0);
  const choose = async (name: ThemeName) => {
    const mine = ++latest.current;
    setError(null);
    const reason = await applyThemeChoice(onTheme, name);
    if (mine === latest.current) setError(reason);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const from = themeKeyOrigin(themes, (e.target as HTMLElement).closest<HTMLElement>('[data-theme-option]')?.dataset.themeOption, active);
    const next = themeAfterKey(themes, from, e.key);
    if (next === null) return;
    e.preventDefault();
    e.currentTarget.querySelector<HTMLElement>(`[data-theme-option="${next}"]`)?.focus();
    void choose(next);
  };
  return (
    <section className="first-run__theme" aria-labelledby={headId}>
      <h2 id={headId} className="first-run__theme-head">{t('ui.firstRunSetup.theme')}</h2>
      <p className="first-run__theme-note">{t('ui.firstRunSetup.theWindowChangesAsYouChoose')}</p>
      <div className="first-run__choices" role="radiogroup" aria-labelledby={headId} onKeyDown={onKey}>
        {themes.map((theme) => {
          const checked = theme.name === active;
          return (
            <DesignButton key={theme.name} className="first-run__choice first-run__choice--theme" role="radio" aria-checked={checked} tabIndex={checked ? 0 : -1}
              aria-label={theme.label} aria-description={t('ui.firstRunSetup.isADarkSelectTrueOther', { label: theme.label, dark: String(theme.dark), description: theme.description })}
              data-theme-option={theme.name} onClick={() => { void choose(theme.name); }}>
              <span className="first-run__radio" aria-hidden="true" />
              <span className="first-run__choice-name">{theme.label}<span className="first-run__choice-mode mono">{theme.dark ? t('ui.firstRunSetup.dark') : t('ui.firstRunSetup.light')}</span></span>
              <span className="first-run__choice-how">{theme.description}</span>
            </DesignButton>
          );
        })}
      </div>
      {error && <p className="composer__error" role="alert">{error}</p>}
    </section>
  );
}

function ModelStep({ titleId, heading, view, config, onSignIn, onAuthenticate, onSignInPrompt, onCancelSignIn, onOpenLink, onAssignSlot, onBusy, onContinue, onBack }: StepProps & { view: OnboardingView; config: FirstRunConfig | null; onSignIn: FirstRunSetupProps['onSignIn']; onAuthenticate: FirstRunSetupProps['onAuthenticate']; onSignInPrompt: FirstRunSetupProps['onSignInPrompt']; onCancelSignIn: FirstRunSetupProps['onCancelSignIn']; onOpenLink: FirstRunSetupProps['onOpenLink']; onAssignSlot: FirstRunSetupProps['onAssignSlot']; onBusy: (busy: boolean) => void; onContinue: () => void; onBack: () => void }) {
  const authenticated = view.providers.authenticated;
  // The form is shown while nothing is connected, and again when another provider is asked for.
  const [another, setAnother] = useState(false);
  const adding = authenticated.length === 0 || another;
  const choices = view.providers.choices;
  const [choice, setChoice] = useState<ProviderChoice | null>(() => choices.find((c) => c.custom) ?? choices.find((c) => c.available) ?? null);
  const [label, setLabel] = useState('');
  const [baseUrl, setBaseUrl] = useState(choice?.defaultBaseUrl ?? '');
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ label?: string; baseUrl?: string; apiKey?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ kind: 'replace' | 'no-models'; message: string } | null>(null);
  const [slotsOpen, setSlotsOpen] = useState(false);
  const [slotError, setSlotError] = useState<string | null>(null);
  const groupId = useId();

  const pick = (c: ProviderChoice) => { setChoice(c); setBaseUrl(c.defaultBaseUrl ?? ''); setFieldErrors({}); setError(null); setAsk(null); };
  /** A choice is open when it is available and this surface can carry its sign-in: a key always, a flow where the root wired one. */
  const offered = (c: ProviderChoice): boolean => c.available && (signInKindOf(c) === 'key' || onAuthenticate !== undefined);
  const kind = choice === null ? 'key' : signInKindOf(choice);
  const usable = choice !== null && offered(choice);
  // REQ-PROVIDER-116: while the provider's own flow waits for the person, the prompt main holds is read back and shown.
  const [waiting, setWaiting] = useState(false);
  const prompt = useSignInPrompt(waiting, onSignInPrompt);
  // A flow left pending when the step goes away is ended, so its wait does not outlive the surface that asked.
  const waitingRef = useRef(false);
  useEffect(() => { waitingRef.current = waiting; }, [waiting]);
  useEffect(() => () => { if (waitingRef.current) onCancelSignIn?.(); }, [onCancelSignIn]);
  const submit = async (opts: { replace?: boolean; allowEmpty?: boolean } = {}) => {
    if (!choice || !usable || busy) return;
    if (kind !== 'key') {
      if (!onAuthenticate) return;
      setBusy(true); onBusy(true); setWaiting(true); setError(null); setAsk(null);
      const r = await onAuthenticate({ providerId: choice.id, allowEmpty: opts.allowEmpty ?? false });
      setBusy(false); onBusy(false); setWaiting(false);
      if (r.outcome === 'signed-in') { setAnother(false); return; }
      if (r.outcome === 'no-models') { setAsk({ kind: 'no-models', message: t('ui.firstRunSetup.theProviderAnsweredAndListedNo') }); return; }
      if (r.outcome === 'cancelled') return;
      setError(r.message);
      return;
    }
    const errs: { label?: string; baseUrl?: string; apiKey?: string } = {};
    if (choice.custom && label.trim() === '') errs.label = t('ui.firstRunSetup.aNameIsRequired');
    if (choice.custom && baseUrl.trim() === '') errs.baseUrl = t('ui.firstRunSetup.anEndpointURLIsRequired');
    if (apiKey.trim() === '') errs.apiKey = t('ui.firstRunSetup.anAPIKeyIsRequired');
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setBusy(true); onBusy(true); setError(null); setAsk(null);
    const r = await onSignIn({ providerId: choice.id, label: label.trim(), baseUrl: baseUrl.trim(), apiKey, replace: opts.replace ?? false, allowEmpty: opts.allowEmpty ?? false });
    setBusy(false); onBusy(false);
    if (r.outcome === 'signed-in') { setApiKey(''); setAnother(false); return; }
    if (r.outcome === 'needs-confirmation') { setAsk({ kind: 'replace', message: r.message }); return; }
    if (r.outcome === 'no-models') { setAsk({ kind: 'no-models', message: t('ui.firstRunSetup.theProviderAnsweredAndListedNo') }); return; }
    if (r.outcome === 'cancelled') return;
    setError(r.message);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') { e.preventDefault(); void submit(); } };
  const onRadioKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(e.key) || choice === null) return;
    const open = choices.filter(offered);
    const at = open.findIndex((c) => c.id === choice.id);
    const next = open[(at + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : open.length - 1)) % open.length];
    if (!next) return;
    e.preventDefault();
    pick(next);
    e.currentTarget.querySelector<HTMLElement>(`[data-choice="${next.id}"]`)?.focus();
  };

  if (!adding) {
    const total = authenticated.reduce((n, p) => n + p.modelCount, 0);
    return (<>
      <StepHead titleId={titleId} heading={heading} title={t('ui.firstRunSetup.yourModelIsConnected')}>{t('ui.firstRunSetup.rotarisAssignedTheModelsItFound')}</StepHead>
      {authenticated.map((p) => (
        <div key={p.id} className="first-run__fact" data-state="done">
          <i className="ph ph-plugs-connected" aria-hidden="true" />
          <div className="first-run__fact-text"><strong>{p.displayName}</strong><span>{p.modelCount === 1 ? t('ui.firstRunSetup.m1Model') : t('ui.firstRunSetup.models', { modelCount: p.modelCount })}</span></div>
          <span className="first-run__fact-state">{t('ui.firstRunSetup.connected')}</span>
        </div>
      ))}
      <div className="first-run__slots" data-open={slotsOpen ? '1' : undefined}>
        {FIRST_RUN_SLOTS.map((slot) => {
          const value = config?.slots[slot] ?? null;
          const options = (config?.models ?? []).map((m) => ({ value: m, label: m }));
          return (
            <div key={slot} className="first-run__slot">
              <span className="first-run__slot-name">{SLOT_LABELS[slot]}</span>
              {slotsOpen && config !== null
                ? <SearchableSelect className="first-run__slot-pick" value={value ?? ''} options={value !== null && !config.models.includes(value) ? [{ value, label: value }, ...options] : options} ariaLabel={t('ui.firstRunSetup.modelForTheSlot', { slotLabels: SLOT_LABELS[slot].toLowerCase() })}
                  onChange={(model) => { setSlotError(null); void onAssignSlot(slot, model).then((r) => { if (!r.ok) setSlotError(r.reason); }); }} />
                : <span className="first-run__slot-value mono">{value ?? (config === null ? t('common.reading') : total === 0 ? t('ui.firstRunSetup.noneFound') : t('ui.firstRunSetup.notAssigned'))}</span>}
            </div>
          );
        })}
      </div>
      {slotError && <p className="composer__error" role="alert">{slotError}</p>}
      <p className="first-run__note">
        <DesignButton variant="link" data-action="toggle-slots" aria-expanded={slotsOpen} disabled={config === null || config.models.length === 0} onClick={() => setSlotsOpen((o) => !o)}>{slotsOpen ? t('ui.firstRunSetup.doneChoosing') : t('ui.firstRunSetup.chooseAModelForEachSlot')}</DesignButton>
        {' '}{t('ui.firstRunSetup.theOtherSlotsAndTheReasoning')}
      </p>
      <div className="first-run__actions">
        <DesignButton variant="primary" data-action="continue" onClick={onContinue}>{t('ui.firstRunSetup.continue')}</DesignButton>
        <DesignButton variant="secondary" data-action="add-provider" disabled={choices.every((c) => !c.available)} onClick={() => setAnother(true)}>{t('ui.firstRunSetup.connectAnotherProvider')}</DesignButton>
        <DesignButton variant="ghost" data-action="back" onClick={onBack}>{t('ui.firstRunSetup.back')}</DesignButton>
      </div>
    </>);
  }

  return (<>
    <StepHead titleId={titleId} heading={heading} title={t('ui.firstRunSetup.connectAModel')}>{t('ui.firstRunSetup.aRunNeedsOneProviderRotaris')}</StepHead>
    <div className="first-run__choices" role="radiogroup" aria-labelledby={groupId} onKeyDown={onRadioKey}>
      <span id={groupId} className="visually-hidden">{t('common.provider')}</span>
      {choices.map((c) => {
        const open = offered(c);
        const how = signInKindOf(c);
        const selected = choice?.id === c.id;
        return (
          <DesignButton key={c.id} className="first-run__choice" role="radio" aria-checked={selected} data-choice={c.id} tabIndex={selected ? 0 : -1} disabled={!open || busy} onClick={() => pick(c)}>
            <span className="first-run__radio" aria-hidden="true" />
            <span className="first-run__choice-name" title={c.custom ? undefined : c.displayName}>{c.custom ? t('ui.firstRunSetup.openAICompatibleEndpoint') : c.displayName}</span>
            <span className="first-run__choice-how">{open ? (c.custom ? t('ui.firstRunSetup.anyServerThatSpeaksTheOpenAI') : how === 'local' ? t('ui.firstRunSetup.yourSubscriptionThroughClaudeCodeOn') : how === 'flow' ? (c.method === 'device-code' ? t('ui.firstRunSetup.signInWithACodeAt') : t('ui.firstRunSetup.signInOnABrowserPage')) : t('common.aPIKey')) : c.available ? t('ui.firstRunSetup.signInIsNotAvailableHere') : c.unavailabilityReason ?? t('ui.firstRunSetup.notAvailableYet')}</span>
          </DesignButton>
        );
      })}
    </div>
    {choice && usable && kind !== 'key' && (
      <div className="first-run__flow" data-sign-in={kind}>
        {prompt
          ? <SignInPromptView prompt={prompt} onOpenLink={onOpenLink} />
          : <p className="first-run__field-note">{kind === 'local' ? providerText(choice.localInstruction ?? '') : t('ui.firstRunSetup.connectOpensTheProvidersOwnSign', { hint: providerText(choice.hint) })}</p>}
      </div>
    )}
    {choice && usable && kind === 'key' && (
      <div className="first-run__fields">
        {choice.custom && (<>
          <div className="first-run__field">
            <label htmlFor="first-run-label">{t('ui.firstRunSetup.name')}</label>
            <DesignInput id="first-run-label" value={label} disabled={busy} onChange={(e) => setLabel(e.currentTarget.value)} onKeyDown={onKey} aria-invalid={fieldErrors.label ? true : undefined} placeholder={t('ui.firstRunSetup.myEndpoint')} aria-describedby={fieldErrors.label ? 'first-run-label-error' : undefined} />
            {fieldErrors.label && <span id="first-run-label-error" className="composer__error" role="alert">{fieldErrors.label}</span>}
          </div>
          <div className="first-run__field">
            <label htmlFor="first-run-url">{t('ui.firstRunSetup.endpointURL')}</label>
            <DesignInput id="first-run-url" className="input mono" value={baseUrl} disabled={busy} onChange={(e) => setBaseUrl(e.currentTarget.value)} onKeyDown={onKey} aria-invalid={fieldErrors.baseUrl ? true : undefined} placeholder="https://…/v1" aria-describedby={fieldErrors.baseUrl ? 'first-run-url-error' : undefined} />
            {fieldErrors.baseUrl && <span id="first-run-url-error" className="composer__error" role="alert">{fieldErrors.baseUrl}</span>}
          </div>
        </>)}
        <div className="first-run__field first-run__field--wide">
          <label htmlFor="first-run-key">{t('common.aPIKey')}</label>
          <DesignInput id="first-run-key" className="input mono" type="password" autoComplete="off" value={apiKey} disabled={busy} onChange={(e) => setApiKey(e.currentTarget.value)} onKeyDown={onKey} aria-invalid={fieldErrors.apiKey ? true : undefined} aria-describedby={fieldErrors.apiKey ? 'first-run-key-error first-run-key-note' : 'first-run-key-note'} />
          {fieldErrors.apiKey && <span id="first-run-key-error" className="composer__error" role="alert">{fieldErrors.apiKey}</span>}
          <span id="first-run-key-note" className="first-run__field-note">{t('ui.firstRunSetup.theKeyIsCheckedAgainstThe', { value: choice.custom ? t('ui.firstRunSetup.requestsGoToTheEndpointURL') : providerText(choice.hint) })}</span>
        </div>
      </div>
    )}
    {ask && (
      <div className="first-run__ask-row" role="group" aria-label={ask.kind === 'replace' ? t('ui.firstRunSetup.confirmReplacement') : t('ui.firstRunSetup.noModelsListed')}>
        <p role="alert">{ask.message}</p>
        <div className="first-run__actions">
          {ask.kind === 'replace'
            ? <><DesignButton variant="secondary" autoFocus onClick={() => setAsk(null)}>{t('ui.firstRunSetup.keepTheExistingOne')}</DesignButton><DesignButton variant="danger" onClick={() => { void submit({ replace: true }); }}>{t('ui.firstRunSetup.replaceIt')}</DesignButton></>
            : <><DesignButton variant="secondary" autoFocus onClick={() => { void submit({ replace: true }); }}>{t('ui.firstRunSetup.tryAgain')}</DesignButton><DesignButton variant="secondary" onClick={() => { void submit({ replace: true, allowEmpty: true }); }}>{t('ui.firstRunSetup.continueWithoutModels')}</DesignButton></>}
        </div>
      </div>
    )}
    {error && <p className="composer__error" role="alert" data-outcome="failed">{error}</p>}
    <div className="first-run__actions">
      <DesignButton variant="primary" data-action="connect" disabled={busy || !usable} onClick={() => { void submit(); }}>{busy ? (waiting ? t('ui.firstRunSetup.waitingForSignIn') : t('ui.firstRunSetup.connecting2')) : t('ui.firstRunSetup.connect')}</DesignButton>
      {waiting && <DesignButton variant="secondary" data-action="cancel-sign-in" onClick={() => onCancelSignIn?.()}>{t('ui.firstRunSetup.cancelSignIn')}</DesignButton>}
      {authenticated.length > 0
        ? <DesignButton variant="ghost" data-action="cancel-add" disabled={busy} onClick={() => setAnother(false)}>{t('common.cancel')}</DesignButton>
        : <DesignButton variant="ghost" data-action="back" disabled={busy} onClick={onBack}>{t('ui.firstRunSetup.back')}</DesignButton>}
      {busy && <span className="first-run__busy" role="status"><StatusDot state="run" pulse />{waiting ? (kind === 'local' ? t('ui.firstRunSetup.askingClaudeCodeWhetherItIs') : t('ui.firstRunSetup.waitingForYouToFinishAt')) : t('ui.firstRunSetup.checkingTheKeyAndReadingThe')}</span>}
    </div>
  </>);
}

function PromptStep({ titleId, heading, project, mode, onMode, text, onText: setText, leaving, onSend, onOpen, onBack }: StepProps & { project: string | null; mode: PermissionPreset; onMode: (mode: PermissionPreset) => void; text: string; onText: (text: string) => void; leaving: boolean; onSend: (text: string) => Promise<Result>; onOpen: () => Promise<Result>; onBack: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modeOpen, setModeOpen] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const startersId = useId();
  useLayoutEffect(() => { input.current?.focus(); }, []);
  const send = async () => {
    if (text.trim() === '' || busy || leaving) return;
    setBusy(true);
    setError(null);
    const r = await onSend(text);
    setBusy(false);
    if (!r.ok) setError(r.reason);
  };
  return (<>
    <StepHead titleId={titleId} heading={heading} title={t('ui.firstRunSetup.startYourFirstRun')}>{t('ui.firstRunSetup.describeTheWork')}{project === null ? '' : <>{' '}<Msg id="ui.firstRunSetup.for" values={{ strong: <strong>{project}</strong> }} /></>}{t('ui.firstRunSetup.agentsPlanItDoItAnd')}</StepHead>
    <form className="first-run__composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <DesignTextArea ref={input} className="first-run__prompt" rows={3} value={text} disabled={busy || leaving} aria-label={t('ui.firstRunSetup.yourFirstPrompt')} placeholder={t('ui.firstRunSetup.whatShouldTheAgentsDo')}
        onChange={(e) => setText(e.currentTarget.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
      <div className="first-run__composer-foot">
        <span className="first-run__composer-hint">{t('ui.firstRunSetup.enterSendsShiftEnterStartsA')}</span>
        <SendPill shortLabel={busy ? t('ui.firstRunSetup.starting') : t('common.send')} sendName={t('ui.firstRunSetup.sendTheFirstPrompt')} disabled={text.trim() === '' || busy || leaving} data-action="send-first-prompt" />
      </div>
    </form>
    {error && <p className="composer__error" role="alert">{error}</p>}
    <div className="first-run__starters" role="group" aria-labelledby={startersId}>
      <span id={startersId} className="first-run__starters-label">{t('ui.firstRunSetup.orStartFromOneOfThese')}</span>
      {STARTER_PROMPTS().map((p) => <DesignButton key={p} variant="ghost" size="compact" icon="ph-arrow-up-left" className="first-run__starter" disabled={busy || leaving} onClick={() => { setText(p); input.current?.focus(); }}>{p}</DesignButton>)}
    </div>
    <div className="first-run__mode">
      <div className="first-run__mode-line">
        <p><strong>{t('ui.firstRunSetup.runsAre', { modeLabels: MODE_LABELS[mode].toLowerCase() })}</strong> {MODE_HINTS[mode]}</p>
        <DesignButton variant="link" data-action="toggle-mode" aria-expanded={modeOpen} onClick={() => setModeOpen((o) => !o)}>{modeOpen ? t('ui.firstRunSetup.done') : t('ui.firstRunSetup.change')}</DesignButton>
      </div>
      {modeOpen && <SegmentedControl className="first-run__mode-pick" label={t('common.permissionMode')} value={mode} onChange={(v) => onMode(v as PermissionPreset)} options={PERMISSION_PRESETS.map((p) => ({ value: p, label: MODE_LABELS[p] }))} />}
    </div>
    <div className="first-run__actions">
      <DesignButton variant="ghost" data-action="open-without-prompt" disabled={busy || leaving} onClick={() => { setError(null); void onOpen().then((r) => { if (!r.ok) setError(r.reason); }); }}>{t('ui.firstRunSetup.openRotarisWithoutAPrompt')}</DesignButton>
      <DesignButton variant="ghost" data-action="back" disabled={busy || leaving} onClick={onBack}>{t('ui.firstRunSetup.back')}</DesignButton>
    </div>
  </>);
}
