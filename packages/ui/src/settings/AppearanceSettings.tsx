import { SYSTEM_LANGUAGE, t, type Language } from '@rotaris/i18n';
import { useState, type ReactNode } from 'react';
import type { Theme, ThemeName } from '@rotaris/contracts';
import { Button as DesignButton, Select as DesignSelect } from '../design-system/index.js';
import { Hint } from './page.js';
import { AgentPopOutToggle, Toggle, type ConfigSettingsProps } from './ConfigSettings.js';
import { TOOL_ROWS, TRANSCRIPT_ROWS, ToolRows, TranscriptRows, type DisplayRowsProps } from './DisplaySettings.js';
import { CONTRAST_AXIS_MAX, contrastAxisPercent, contrastFigures, planeLadder } from './appearance-figures.js';

/**
 * PD-SHELL-021 (R-150): the Appearance page, drawn as the approved fourth direction of
 * `docs/design/mockup/appearance/04-entwurf.png` — a band of theme plates, then four bands of reach: every window,
 * this window, transcript rows, tool call rows. One row is a label, its control and its explanation behind the
 * row's own ⓘ: PD-CONFIG-012 clause 4 governs the third column the mockup draws — a sentence that explains is
 * closed until asked for, so the mockup's visible effect text is the row's `Hint` and not a third column.
 *
 * **The theme plates** are REQ-SHELL-133's theme control, narrowed to a `radiogroup` of one plate per registered
 * theme: the accessible name is "Theme", every registered theme is listed by its display label, the running theme
 * is the checked plate, choosing one applies it at once, and each plate states its theme's own description as its
 * accessible description. What the plates add to the dropdown is what the theme IS — the dark/light word, the four
 * planes it stacks and the three contrast pairs it holds — and every figure is read from the theme's tokens
 * (`appearance-figures.ts`) rather than transcribed from the mockup, so a plate cannot outlive the theme it states.
 * A plate is ONE control, as the first-launch setup's theme rows are; the mockup's second Theme row beside the same
 * preference is not drawn, one control for one preference.
 *
 * **The reach bands** group REQ-CONFIG-400's Interface controls with REQ-CONFIG-403/472's display controls by what
 * they govern, and each band's head states how many settings it holds. That figure is always the length of the list
 * the band draws and never a number written beside it: the themes' band counts the registry, the two bands the Display
 * rows make count `DisplaySettings`' own `TRANSCRIPT_ROWS` and `TOOL_ROWS`, and this page's two count their own arrays.
 * A row added to any of them moves its band's figure with it and needs no edit here.
 *
 * REQ-SHELL-070's "Reset panel sizes" is the fourth row of "this window" and is a real reset: the renderer writes
 * every registered view's declared default layout and the page shows that requirement's own sentence.
 */
export interface AppearanceSettingsProps {
  /** REQ-SHELL-133: every registered theme, in registry order. */
  readonly themes: readonly Theme[];
  readonly activeTheme: ThemeName;
  readonly onTheme: (name: ThemeName) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** REQ-CONFIG-400: default inherited from the operating system's own setting until chosen here. */
  readonly reducedMotion: boolean;
  readonly onReducedMotion: (value: boolean) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** PD-SHELL-024: the languages this build offers, the stored choice (a tag, or `system`) and its writer. */
  readonly language: { readonly offered: readonly Language[]; readonly stored: string; readonly onChange: (stored: string) => Promise<{ ok: true } | { ok: false; reason: string }> };
  /** PD-NOTIFY-004 clause 4 (`notifications/desktop`), default on; `supported` is whether this system shows any (clause 5). */
  readonly desktopNotifications: { readonly on: boolean; readonly supported: boolean; readonly onChange: (value: boolean) => Promise<{ ok: true } | { ok: false; reason: string }> };
  /** REQ-SHELL-073 / REQ-MONITOR-072 (`interface/agentPopout`), default off. */
  readonly agentPopout: boolean;
  readonly onAgentPopout: (value: boolean) => void;
  /** REQ-SHELL-109 (`interface/terminalPopout`), default off. */
  readonly terminalPopout: boolean;
  readonly onTerminalPopout: (value: boolean) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** REQ-CONFIG-405 / REQ-GIT-153 (`interface/worktreeCleanupPrompt`), default **on**; the prompt itself is owed. */
  readonly worktreeCleanupPrompt: boolean;
  readonly onWorktreeCleanupPrompt: (value: boolean) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** REQ-SHELL-070: restores every registered divider to its declared default size, at once, asking nothing. */
  readonly onResetPanels: () => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** REQ-CONFIG-403/472 (PD-SHELL-021): the transcript rows and tool call rows, supplied by the renderer root. */
  readonly display?: DisplayRowsProps | undefined;
  /** ADR-0037 destination 1, which the tool call rows read and write. */
  readonly config?: ConfigSettingsProps | undefined;
}

/** REQ-SHELL-070's own words for the outcome, shown on the page and not in a transient notice. */
export const PANELS_RESET_NOTICE = () => t('settings.appearanceSettings.panelSizesResetToDefaults');

const countWord = (n: number): string => `${n} ${t('settings.appearanceSettings.nPluralOneOther', { n })}`;

/**
 * One theme plate. It is ONE control — the design system's `Button` with `role="radio"` inside the band's
 * `radiogroup`, as the first-launch setup's theme rows are — and the ladder and the figures are its content, so a
 * keyboard user reaches each registered theme once. Its accessible name is the theme's label and its accessible
 * description is the theme's own description (REQ-SHELL-133's non-empty description) with the dark/light word the
 * plate draws.
 */
function ThemePlate({ theme, active, onPick }: { readonly theme: Theme; readonly active: boolean; readonly onPick: (name: ThemeName) => void }) {
  const planes = planeLadder(theme);
  const figures = contrastFigures(theme);
  return (
    <DesignButton
      type="button"
      role="radio"
      aria-checked={active}
      aria-label={theme.label}
      aria-description={t('settings.appearanceSettings.isADarkSelectTrueOther', { label: theme.label, dark: String(theme.dark), description: theme.description })}
      className={`appearance__plate${active ? ' is-active' : ''}`}
      data-theme-option={theme.name}
      data-theme-active={active ? 'true' : 'false'}
      onClick={() => onPick(theme.name)}
    >
      <span className="appearance__plate-head">
        <span className="appearance__plate-name">{theme.label}</span>
        <span className="appearance__plate-mode mono">{theme.dark ? t('settings.appearanceSettings.dark') : t('settings.appearanceSettings.light')}</span>
        {active && <i className="ph ph-check appearance__plate-tick" aria-hidden="true" />}
      </span>
      <span className="appearance__ladder">
        {planes.map((plane) => (
          <span key={plane.token} className="appearance__ladder-row" title={t('settings.appearanceSettings.at', { token: plane.token, lightness: plane.lightness ?? '?' })}>
            <span className="appearance__plane-name">{plane.label}</span>
            <span className="appearance__bar"><i style={{ width: `${plane.lightness ?? 0}%` }} /></span>
            <span className="appearance__figure mono">{plane.lightness === null ? '—' : `${plane.lightness}%`}</span>
          </span>
        ))}
      </span>
      <span className="appearance__figures">
        {figures.map((figure) => (
          <span key={figure.label} className="appearance__figure-row" title={t('settings.appearanceSettings.on1', { foreground: figure.foreground, background: figure.background, ratio: figure.ratio ?? '?' })}>
            <span className="appearance__figure-name">{figure.label}</span>
            <span className="appearance__bar appearance__bar--figure"><i style={{ width: `${figure.ratio === null ? 0 : contrastAxisPercent(figure.ratio)}%` }} /></span>
            <span className="appearance__figure mono">{figure.ratio === null ? '—' : figure.ratio.toFixed(2)}</span>
          </span>
        ))}
      </span>
    </DesignButton>
  );
}

/**
 * A band of reach: a heading naming what the rows below it govern, the count of those rows, and the band's
 * introduction behind the band's own ⓘ (PD-CONFIG-012 clause 4 — an explanation is closed until asked for; the
 * page's header control opens every one of them at once).
 */
function Band({ id, title, reach, hint, children }: { readonly id: string; readonly title: string; readonly reach: string; readonly hint: string; readonly children: ReactNode }) {
  return (
    <section className="settings__band" data-band={id} data-testid={`appearance-band-${id}`}>
      <h2 className="settings__sect-head appearance__band-head">
        <span className="appearance__band-title">{title}</span>
        <Hint about={title}>{hint}</Hint>
        <span className="settings__sect-count mono" data-testid={`appearance-reach-${id}`}>{reach}</span>
      </h2>
      {children}
    </section>
  );
}

export function AppearanceSettings({ themes, activeTheme, onTheme, language, reducedMotion, onReducedMotion, desktopNotifications, agentPopout, onAgentPopout, terminalPopout, onTerminalPopout, worktreeCleanupPrompt, onWorktreeCleanupPrompt, onResetPanels, display, config }: AppearanceSettingsProps) {
  const [notice, setNotice] = useState<{ readonly kind: 'ok' | 'error'; readonly text: string } | null>(null);
  const active = themes.find((theme) => theme.name === activeTheme) ?? themes[0];
  const settle = (r: { ok: true } | { ok: false; reason: string }, done?: string) => {
    setNotice(r.ok ? (done === undefined ? null : { kind: 'ok', text: done }) : { kind: 'error', text: r.reason });
  };
  const chooseTheme = (name: ThemeName) => { setNotice(null); void onTheme(name).then((r) => settle(r)); };
  const reset = async () => { setNotice(null); settle(await onResetPanels(), PANELS_RESET_NOTICE()); };
  // PD-SHELL-021 clause 1: each band's head states how many settings it holds, and each of these two bands is a list
  // this page builds and counts (`everyWindow.length`, `thisWindow.length`) — the figure cannot be left behind by a row
  // that moves, and the sentence that follows each heading names no count of its own.
  const everyWindow: readonly ReactNode[] = [
    <div key="language" className="settings__action">
      <label id="interface-language-label" htmlFor="interface-language">{t('settings.appearanceSettings.language')}</label>
      <DesignSelect
        id="interface-language"
        data-testid="interface-language"
        className="input select settings__select"
        value={language.offered.some((l) => l.tag === language.stored) ? language.stored : SYSTEM_LANGUAGE}
        onChange={(e) => { setNotice(null); void language.onChange(e.currentTarget.value).then((r) => settle(r)); }}
      >
        <option value={SYSTEM_LANGUAGE}>{t('settings.appearanceSettings.languageOfTheSystem')}</option>
        {language.offered.map((l) => <option key={l.tag} value={l.tag} lang={l.tag}>{l.label}</option>)}
      </DesignSelect>
      <Hint about={t('settings.appearanceSettings.language')}>{t('settings.appearanceSettings.languageHint')}</Hint>
    </div>,
    <div key="reduce-motion" className="settings__action" data-testid="reduce-motion">
      <span id="reduce-motion-label">{t('settings.appearanceSettings.reduceMotion')}</span>
      <DesignButton type="button" className={`toggle${reducedMotion ? ' is-on' : ''}`} role="switch" aria-labelledby="reduce-motion-label" aria-description={t('settings.appearanceSettings.reduceMotionIsReducedMotionSelectTrue', { reducedMotion: String(reducedMotion) })} aria-checked={reducedMotion} data-testid="reduce-motion-toggle" onClick={() => { void onReducedMotion(!reducedMotion).then((r) => settle(r)); }} />
      <Hint about={t('settings.appearanceSettings.reduceMotion')}>{t('settings.appearanceSettings.everyAnimationCollapsesToItsEnd')}</Hint>
    </div>,
    <Toggle
      key="desktop-notifications"
      id="desktop-notifications"
      testId="desktop-notifications"
      label={t('settings.appearanceSettings.desktopNotifications')}
      hint={t('settings.appearanceSettings.whenNoRotarisWindowHasFocus')}
      on={desktopNotifications.on}
      onChange={(v) => { void desktopNotifications.onChange(v).then((r) => settle(r)); }}
    />,
  ];
  const thisWindow: readonly ReactNode[] = [
    <AgentPopOutToggle key="agent-popout" on={agentPopout} onChange={onAgentPopout} />,
    <Toggle
      key="terminal-popout"
      id="terminal-popout"
      testId="terminal-popout"
      label={t('settings.appearanceSettings.openTheTerminalWindowWhenA')}
      hint={t('settings.appearanceSettings.offACommandsOutputStaysIn')}
      on={terminalPopout}
      onChange={(v) => { void onTerminalPopout(v).then((r) => settle(r)); }}
    />,
    // REQ-GIT-135's id stays here and out of the sentence below: the explanation is drawn text (behind the row's ⓘ,
    // PD-CONFIG-012 clause 4) and the page speaks in the product's voice, which names no requirement id. PD-SHELL-021
    // clause 5 governs what that sentence must say — it records what the prompt will do, and promises no effect.
    <Toggle
      key="worktree-cleanup-prompt"
      id="worktree-cleanup-prompt"
      testId="worktree-cleanup-prompt"
      label={t('settings.appearanceSettings.promptToDeleteWorktreesAfterMerge')}
      hint={t('settings.appearanceSettings.whetherThePromptAfterAMerge')}
      on={worktreeCleanupPrompt}
      onChange={(v) => { void onWorktreeCleanupPrompt(v).then((r) => settle(r)); }}
    />,
    <div key="reset-panel-sizes" className="settings__action" id="reset-panel-sizes" data-testid="reset-panel-sizes">
      <DesignButton type="button" className="btn btn-secondary" data-testid="reset-panel-sizes-button" onClick={() => { void reset(); }}>{t('settings.appearanceSettings.resetPanelSizes')}</DesignButton>
      <Hint about={t('settings.appearanceSettings.resetPanelSizes')}>{t('settings.appearanceSettings.everyResizablePaneInEveryView')}</Hint>
    </div>,
  ];
  const themeHint = active === undefined
    ? t('settings.appearanceSettings.everyRegisteredThemeDrawnAsThe')
    : t('settings.appearanceSettings.everyRegisteredThemeDrawnAsThe2', { label: active.label, description: active.description });
  return (
    <div className="settings__section settings__appearance">
      <Band id="themes" title={t('settings.appearanceSettings.themes')} reach={t('settings.appearanceSettings.registeredContrastAxis01', { n: themes.length, contrastAxisMax: CONTRAST_AXIS_MAX })} hint={themeHint}>
        <div className="appearance__plates" role="radiogroup" aria-label={t('settings.appearanceSettings.theme')} aria-description={t('settings.appearanceSettings.theRegisteredColourThemesEachPlate')} data-testid="appearance-themes">
          {themes.map((theme) => <ThemePlate key={theme.name} theme={theme} active={theme.name === activeTheme} onPick={chooseTheme} />)}
        </div>
      </Band>

      <Band id="every-window" title={t('settings.appearanceSettings.everyWindow')} reach={countWord(everyWindow.length)} hint={t('settings.appearanceSettings.keptWithYourDesktopPreferencesThese')}>
        {everyWindow}
        {!desktopNotifications.supported && <p className="text-secondary settings__hint" data-testid="desktop-notifications-unsupported">{t('settings.appearanceSettings.thisSystemShowsNoDesktopNotifications')}</p>}
      </Band>

      <Band id="this-window" title={t('settings.appearanceSettings.thisWindow')} reach={countWord(thisWindow.length)} hint={t('settings.appearanceSettings.whatThisWindowAndTheSurfaces')}>
        {thisWindow}
      </Band>

      <Band id="transcript-rows" title={t('settings.appearanceSettings.transcriptRows')} reach={countWord(TRANSCRIPT_ROWS.length)} hint={t('settings.appearanceSettings.theseAreYoursNotThisWorkspaces')}>
        {display ? <TranscriptRows {...display} /> : null}
      </Band>

      <Band id="tool-call-rows" title={t('settings.appearanceSettings.toolCallRows')} reach={countWord(TOOL_ROWS.length)} hint={t('settings.appearanceSettings.theseAreThisWorkspacesConfigurationAnd')}>
        <ToolRows config={config} />
      </Band>

      {notice && <div className={notice.kind === 'ok' ? 'text-secondary settings__hint' : 'composer__error'} role={notice.kind === 'ok' ? 'status' : 'alert'} data-testid="appearance-notice">{notice.text}</div>}
    </div>
  );
}
