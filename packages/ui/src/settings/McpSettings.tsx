import { t } from '@rotaris/i18n';
import { Msg } from '../i18n.js';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { SettingsPageContext, SettingsTitle } from './page.js';
import type { AcpSurfaceState, ConfigSnapshot, InboundExposure, McpHealth, McpListing, McpProvisioning, McpSecretsView, McpServerRow, McpSetupStatus, McpSetupStep } from '@rotaris/contracts';
import { Button as DesignButton, Card as DesignCard, Input as DesignInput, Select as DesignSelect, Table as DesignTable } from '../design-system/index.js';
import { Confirm } from './Confirm.js';
import { Fatal } from './ConfigSettings.js';
import { setUpActionLabel, stepElapsed } from './mcp-setup.js';
import {
  deletedKeySentence, webSearchFileLine, webSearchHost, webSearchKeyApplies, webSearchOtherTransport, webSearchPreset, webSearchProbeBasis,
  webSearchProbeSentence, webSearchPressFailure, webSearchProviderOf, webSearchRowSetupVisible, webSearchSituation, webSearchStanza, webSearchStatus,
  webSearchStoredKey, webSearchUnresolvedNote,
  WEB_SEARCH_ABOUT, WEB_SEARCH_ABOUT_CONTROL, WEB_SEARCH_CONTROLS, WEB_SEARCH_EDIT_YOURSELF, WEB_SEARCH_IN_FLIGHT, WEB_SEARCH_KEY_VARIABLE, WEB_SEARCH_NO_ENTRY, WEB_SEARCH_OFF, WEB_SEARCH_OTHER_PROVIDER,
  WEB_SEARCH_OTHER_PROVIDER_LEDE, WEB_SEARCH_PRESETS, WEB_SEARCH_REFRESH_FAILED, WEB_SEARCH_SCOPE_LABELS, WEB_SEARCH_SERVER, WEB_SEARCH_SETUP_ROW_ACTION,
  WEB_SEARCH_SETUP_ROW_DESCRIPTION, WEB_SEARCH_SETUP_ROW_LABEL,
  type WebSearchInFlight, type WebSearchPreset, type WebSearchSaveReply, type WebSearchScope, type WebSearchSetupHandlers,
} from './web-search-setup.js';
import { SETUP_STEP_WORDS, setupOutcomeText } from '../state-words.js';

/**
 * REQ-MCP-091/092/108/109/115, REQ-CONFIG-350..353/437: the "MCP Servers" category. Structure from docs/spec; craft from
 * docs/design (tokens by name — the status dot, the toggle, the settings grid and the card are the adopted components).
 * The "Configured servers" card lists EVERY configured server, disabled ones included, with the four-state health as
 * text beside the indicator, the `{name} · {type}` label, the masked muted line, the origin word and the toggle; the
 * header's "Check status" probes sequentially through the run host; the secrets card is the READ side, and since
 * 2026-11-09 the WRITE side of REQ-MCP-110/111 is built — the `Web search` panel below (R-119) stores,
 * replaces and deletes the built-in server's key through `mcp.setSecret`/`mcp.unsetSecret` (B1).
 *
 * ADR-0035 (Part T): the "Code intelligence" card carries REQ-MCP-112's action for THIS workspace — "Set up code
 * intelligence for this workspace" — with REQ-MCP-099's three steps as text (which is in progress, which finished and
 * how), cancellable, one final outcome of three, re-runnable, a second concurrent run refused by the run host. The
 * machine-setup half of REQ-MCP-112 (developer tooling, package caches) and the warm steps of REQ-MCP-095/096 belong
 * with the onboarding domain's task registry (REQ-MCP-045/098), which does not exist; the bundle makes them moot for
 * `code_intelligence`, and the card says so as text (REQ-SHELL-149).
 *
 * ESC-32 / IC-7 (2026-09-06): the card also carries REQ-MCP-118's language-server disclosure — the runtime is installed,
 * its language servers are not: each is downloaded at the first use of a symbol tool for that language, into the
 * runtime's store under the per-user data directory; the declared packages (name, version, licence, source) come from
 * the run host's status, which reads the binding manifest (REQ-MCP-116). Text only; present whenever the card is.
 */
export interface McpSettingsProps {
  readonly listing: McpListing | null;
  readonly loading: boolean;
  readonly error: string | null;
  /** Health per server name; absent means `unknown` (never persisted, REQ-MCP-092). */
  readonly health: Readonly<Record<string, McpHealth>>;
  readonly probing: boolean;
  readonly onRefresh: () => void;
  readonly onProbeAll: () => Promise<void>;
  readonly onToggle: (name: string, enabled: boolean) => Promise<{ ok: boolean; message: string }>;
  readonly secrets: McpSecretsView | null;
  /**
   * The web search panel's OWN secrets view (Minor 2, 2026-11-09): read with `server: 'web_search'` and never the
   * chooser's, so the category's stored-secrets filter (which may name another server) cannot blank the card's
   * stored-key state or take away its delete action. The parent row's view stays `secrets`.
   */
  readonly webSearchSecrets: McpSecretsView | null;
  readonly onSecretsServer: (server: string | null) => void;
  /** REQ-MCP-099/112: the project setup's status as the run host holds it; null before the first read. */
  readonly setup: McpSetupStatus | null;
  readonly onSetupStart: () => Promise<{ ok: boolean; message: string }>;
  readonly onSetupCancel: () => Promise<void>;
  /**
   * OQ-279 / REQ-CONFIG-478: the configuration snapshot when it did not load — the web search panel draws its empty state and
   * disables its controls, as Skills, Models, Personas and Runtime do (REQ-CONFIG-424 for the no-service half).
   */
  readonly fatal?: ConfigSnapshot | undefined;
  /**
   * The web search panel's presses (REQ-MCP-110/111/092, REQ-CHAT-076, REQ-CONFIG-437): `bindWebSearchSetup`
   * over `bridge.command` — the card itself holds no bridge, and a press's command kinds are pinned in
   * `web-search-press.test.ts`.
   */
  readonly webSearchSetup: WebSearchSetupHandlers;
  /**
   * ADR-0067 / REQ-MCP-120: the inbound surface's control — the one switch that exposes the product to external agents
   * for THIS session. Off by default, never persisted; the card shows the port and the token while it is on. It sits in
   * the register of the per-server enable toggle and adds no configuration key (REQ-MCP-120).
   */
  readonly inbound?: InboundSurfaceProps | undefined;
  /** PD-MCP-006 clause 2: the ACP surface's switch, beside the inbound surface's; persisted until switched off. */
  readonly acp?: AcpSurfaceProps | undefined;
  /**
   * The row control's focus route: the panel REGISTERS a function that focuses its key field, and unregisters it when
   * it unmounts (`null`) — so the category's row can land the user there without knowing the panel's layout, and
   * neither side reaches into the other's props (a ref passed through props may not be written by the receiver).
   */
  readonly onSetupFocusRoute?: ((focus: (() => void) | null) => void) | undefined;
}

/**
 * ADR-0067 / REQ-MCP-120: the inbound surface's control, as the MCP category draws it. `exposure` is what main holds
 * (off until the user turns it on, per session); `onToggle` presses the switch and answers the fresh exposure, whose
 * `token` is present on the enabling press alone (REQ-MCP-121: shown once).
 */
export interface InboundSurfaceProps {
  readonly exposure: InboundExposure | null;
  /**
   * REQ-MCP-120/121: presses the switch and answers the FRESH exposure — the enabling press's answer carries the token
   * (shown once). BLOCKER (Main, 2026-11-25): the card previously read `inbound.exposure` again after the await, which is
   * the OLD render's prop, so the token was never shown on the first switch-on. The card reads the value THIS call
   * answers instead.
   */
  readonly onToggle: (enabled: boolean) => Promise<{ ok: boolean; message: string; exposure?: InboundExposure | undefined }>;
}

/**
 * PD-MCP-006 clause 2 (ADR-0069 point 4): the ACP surface's control. `state` is what main holds; `onToggle` presses the
 * switch, which main writes as a preference that lasts until it is switched off, and answers the fresh state.
 */
export interface AcpSurfaceProps {
  readonly state: AcpSurfaceState | null;
  readonly onToggle: (enabled: boolean) => Promise<{ ok: boolean; message: string; state?: AcpSurfaceState | undefined }>;
}

/**
 * PD-MCP-006 / ADR-0069: the ACP surface's card, in the register of the inbound surface's card above it — one switch, what
 * it opens and what it does not, and while it is on, how many hosts are connected and how many of the four sessions are
 * active. Unlike the inbound surface it persists: an agent host spawns `rotaris --acp` whenever it needs it.
 */
export function AcpSurfaceCard({ acp }: { acp: AcpSurfaceProps }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [fresh, setFresh] = useState<AcpSurfaceState | null>(null);
  const state = fresh ?? acp.state;
  const on = state?.enabled ?? false;
  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await acp.onToggle(!on);
      if (!r.ok) { setMessage(r.message); return; }
      setMessage(null);
      setFresh(r.state ?? null);
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  const problem = message ?? state?.problem ?? null;
  return (
    <DesignCard className="card settings__card" data-mcp-acp>
      <div className="providers-card__head">
        <div className="card-kicker">{t('settings.mcpSettings.agentClientProtocolACP')}</div>
        <div className="providers-card__actions">
          <DesignButton type="button" className={`toggle${on ? ' is-on' : ''}`} role="switch" aria-checked={on} aria-label={on ? t('settings.mcpSettings.turnTheACPServerOff') : t('settings.mcpSettings.turnTheACPServerOn')} disabled={busy} onClick={() => { void toggle(); }} data-acp-toggle />
        </div>
      </div>
      <p className="text-secondary settings__lede"><Msg id="settings.mcpSettings.letsAnAgentHostOnThis" values={{ code: <code className="mono">{'rotaris --acp'}</code> }} /></p>
      {on && state?.listening === true ? (
        <p className="text-secondary" data-acp-state><Msg id="settings.mcpSettings.connectionsPluralOneOtherConnectedOf" values={{ span: <span className="card-kicker">{t('settings.mcpSettings.listening')}</span>, connections: state.connections, active: state.active, max: state.max }} /></p>
      ) : null}
      {problem ? <p className="composer__error" role="alert">{problem}</p> : null}
    </DesignCard>
  );
}

const HEALTH_TEXT: Record<McpHealth['state'], string> = { get unknown() { return t('settings.mcpSettings.unknown'); }, get checking() { return t('settings.mcpSettings.checking'); }, get healthy() { return t('settings.mcpSettings.healthy'); }, get unreachable() { return t('settings.mcpSettings.unreachable'); } };

/**
 * ADR-0067 / REQ-MCP-120: the inbound surface's card. One switch, in the register of the per-server enable toggle —
 * off by default, per session, never persisted — describing what the surface is and how to reach it (REQ-MCP-119: a
 * loopback address and the ephemeral port the OS chose), with the bearer token shown ONCE when it is switched on
 * (REQ-MCP-121). It adds no configuration key: the card says so rather than letting the user take it for a toggle that
 * did not stick.
 */
function InboundSurfaceCard({ inbound }: { inbound: InboundSurfaceProps }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const on = inbound.exposure?.enabled ?? false;
  const port = inbound.exposure?.port ?? null;
  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    // REQ-MCP-120 (Minor, 2026-11-25): the reset runs in a `finally` and a REJECTION is caught. A toggle whose IPC call
    // itself rejects (a thrown handler, dispatched as `command.failed`) would otherwise never reach `setBusy(false)` —
    // the switch would hang disabled — and the rejection would go unhandled. `onToggle` answers a refusal as a value;
    // this covers the rejection beside it.
    try {
      const r = await inbound.onToggle(!on);
      if (!r.ok) { setMessage(r.message); return; }
      setMessage(null);
      // REQ-MCP-121: the token is shown once — the enabling press's OWN answer carries it (never the closed-over prop,
      // which is the previous render's exposure and does not yet carry the fresh token).
      setToken(r.exposure?.token ?? null);
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <DesignCard className="card settings__card" data-mcp-inbound>
      <div className="providers-card__head">
        <div className="card-kicker">{t('settings.mcpSettings.externalAgents')}</div>
        <div className="providers-card__actions">
          <DesignButton type="button" className={`toggle${on ? ' is-on' : ''}`} role="switch" aria-checked={on} aria-label={on ? t('settings.mcpSettings.turnTheExternalAgentsSurfaceOff') : t('settings.mcpSettings.turnTheExternalAgentsSurfaceOn')} disabled={busy} onClick={() => { void toggle(); }} data-inbound-toggle />
        </div>
      </div>
      <p className="text-secondary settings__lede"><Msg id="settings.mcpSettings.servesThisRunningInstanceToExternal" values={{ code: <code className="mono">127.0.0.1</code>, code2: <code className="mono">::1</code> }} /></p>
      {on ? (
        <div data-inbound-exposure>
          <p className="text-secondary"><span className="card-kicker">{t('settings.mcpSettings.address')}</span> <code className="mono" data-inbound-address>{port === null ? t('settings.mcpSettings.binding') : `http://127.0.0.1:${port}/mcp`}</code></p>
          {token !== null ? (
            <p className="text-secondary" data-inbound-token><Msg id="settings.mcpSettings.shownOnceGiveItToThe" values={{ span: <span className="card-kicker">{t('settings.mcpSettings.bearerToken')}</span>, code: <code className="mono">{token}</code> }} /></p>
          ) : (
            <p className="text-secondary" data-inbound-token-hidden>{t('settings.mcpSettings.theBearerTokenIsShownOnce')}</p>
          )}
        </div>
      ) : null}
      {message ? <p className="composer__error" role="alert">{message}</p> : null}
    </DesignCard>
  );
}const STEP_TEXT: Record<McpSetupStep['status'], string> = { get pending() { return t('settings.mcpSettings.notStarted'); }, get running() { return t('settings.mcpSettings.inProgress'); }, get succeeded() { return t('settings.mcpSettings.succeeded'); }, get failed() { return t('settings.mcpSettings.failed'); }, get 'skipped-no-code'() { return t('settings.mcpSettings.skippedNoCode'); }, get 'not-attempted'() { return t('settings.mcpSettings.notAttempted'); } };
const OUTCOME_TEXT: Record<NonNullable<McpSetupStatus['outcome']>, string> = { get completed() { return t('settings.mcpSettings.completed'); }, get failed() { return t('settings.mcpSettings.onlyPartlySetUp'); }, get cancelled() { return t('settings.mcpSettings.cancelled'); }, get unavailable() { return t('settings.mcpSettings.notAvailable'); } };

function Row({ row, health, probing, onToggle, onOpenWebSearchSetup, showWebSearchSetup }: { row: McpServerRow; health: McpHealth; probing: boolean; onToggle: McpSettingsProps['onToggle']; onOpenWebSearchSetup?: (() => void) | undefined; showWebSearchSetup?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const on = row.enabled && !row.overridden && row.available;
  const stateText = health.state === 'healthy' ? t('settings.mcpSettings.toolToolCount2SelectTrueOther', { healthy: HEALTH_TEXT.healthy, toolCount: health.toolCount ?? 0, toolCount2: String(health.toolCount === 1) }) : HEALTH_TEXT[health.state];
  const tooltip = health.state === 'unreachable' ? health.detail ?? '' : undefined;
  // PD-CONFIG-006: an available row whose configured value is `false` is the one case the press is DURABLE — it writes
  // `mcp_servers.<name>.enabled: true` through the scoped per-field write path, so its switch, its accessible name and
  // its hint say so rather than promising a session toggle (REQ-MCP-115: the category says plainly which control is in
  // force and names `enabled` and the file as the way to make it persistent).
  // REQ-MCP-115: which of the two controls is in force, as text. REQ-MCP-091/092 fix the tooltip sentence for the case
  // those requirements were written for — a stdio entry whose command was not found on the executable search path — and
  // it is kept verbatim for every stdio row. REQ-CONFIG-371 gives the general rule the sentence is an instance of ("the
  // detail a row shows for an unavailable thing names the missing prerequisite"), and for a REMOTE entry the missing
  // prerequisite is its url: REQ-CONFIG-225 marks an entry whose url still carries an unresolved placeholder unavailable.
  // So a remote row reads the host's own detail. Until 2026-11-08 every unavailable row read the PATH sentence, which on
  // a remote row named a command the entry does not have.
  const unavailableText = row.type !== 'stdio' && row.availabilityDetail !== '' ? row.availabilityDetail : t('settings.mcpSettings.theCommandWasNotFoundOn');
  const enablement = !row.enabled ? t('settings.mcpSettings.configuredOffEnabledFalseInThe') : row.overridden ? t('settings.mcpSettings.overriddenForThisSessionNotPersistent') : row.available ? t('settings.mcpSettings.on') : t('settings.mcpSettings.off', { unavailableText });
  const durablePress = !row.enabled && row.available;
  const accessibleName = durablePress ? t('settings.mcpSettings.enable', { name: row.name }) : t('settings.mcpSettings.enableForThisSession', { name: row.name });
  const accessibleDescription = durablePress
    ? t('settings.mcpSettings.configuredOffEnabledFalseInThe2')
    : enablement;
  const title = !row.available ? unavailableText : durablePress ? t('settings.mcpSettings.switchingThisOnWritesEnabledTrue') : undefined;
  const toggle = async () => {
    if (busy || !row.available) return;
    setBusy(true);
    const r = await onToggle(row.name, !on);
    setBusy(false);
    setMessage(r.ok ? null : r.message);
  };
  return (
    <tr data-mcp-server={row.name} data-health={health.state} data-enabled={on ? 'yes' : 'no'} data-overridden={row.overridden ? 'yes' : 'no'} data-available={row.available ? 'yes' : 'no'}>
      <td>
        <span className={`mcp__dot${health.state === 'checking' && !probing ? '' : ''}`} data-state={health.state} aria-hidden="true" />
        <span data-health-text title={tooltip}>{stateText}</span>
        {health.state === 'unreachable' && health.detail ? <div className="text-tertiary settings__hint" data-health-detail>{health.detail}</div> : null}
      </td>
      <td>
        <div><span className="mono">{row.name}</span> · {row.type}</div>
        <div className="mono text-tertiary settings__origin" data-line>{row.line}</div>
        {row.unresolved.length > 0 ? <div className="text-tertiary settings__hint">{t('settings.mcpSettings.presentButUnavailableUnresolved', { unresolved: row.unresolved.map((v) => `\${${v}}`).join(', ') })}</div> : null}
      </td>
      <td data-origin>{row.origin === 'default' ? <span className="settings__lede">{row.origin}</span> : row.origin}</td>
      <td>
        <DesignButton type="button" className={`toggle${on ? ' is-on' : ''}`} role="switch" aria-checked={on} aria-label={accessibleName} aria-description={accessibleDescription} disabled={!row.available || busy} title={title} onClick={() => { void toggle(); }} />
        {/*
          The way INTO the web search panel, beside the switch: it stands while the row waits on its key and none is
          stored (`webSearchRowSetupVisible`), and its press lands on the panel's key field.
        */}
        {showWebSearchSetup ? (
          <DesignButton type="button" className="btn btn-link btn-compact" data-websearch-row-setup
            aria-label={WEB_SEARCH_SETUP_ROW_LABEL()} aria-description={WEB_SEARCH_SETUP_ROW_DESCRIPTION()}
            onClick={() => onOpenWebSearchSetup?.()}>{WEB_SEARCH_SETUP_ROW_ACTION()}</DesignButton>
        ) : null}
        <div className={`text-tertiary settings__hint${row.overridden || (row.enabled && !row.available) ? '' : ' settings__lede'}`} data-enablement>{enablement}</div>
        {message ? <div className="composer__error" role="alert">{message}</div> : null}
      </td>
    </tr>
  );
}

/** REQ-MCP-118: the language-server disclosure — text, never colour; readable before any fetch it describes. */
function LanguageServers({ provisioning }: { provisioning: McpProvisioning }) {
  return (
    <details data-language-servers>
      <summary>{t('settings.mcpSettings.languageServers')}</summary>
      <p className="text-secondary settings__lede">
        <Msg id="settings.mcpSettings.theBundledRuntimeIsInstalledWith" values={{ span: <span className="mono" data-language-server-store>{provisioning.store}</span> }} />
      </p>
      <ul className="settings__hint" aria-label={t('settings.mcpSettings.declaredLanguageServers')}>
        {provisioning.servers.map((s) => s.packages.map((p) => (
          <li key={`${s.language}/${p.name}`} data-language-server={p.name} data-language={s.language} data-version={p.version}>
            <Msg id="settings.mcpSettings.licenceViaFrom" values={{ span: <span className="mono">{p.name} {p.version}</span>, language: s.language, license: p.license, provisioner: s.provisioner, span2: <span className="mono">{p.source}</span> }} />
          </li>
        )))}
      </ul>
      <p className="text-tertiary settings__hint">{t('settings.mcpSettings.aFurtherLanguageTheRuntimeSupports')}</p>
    </details>
  );
}

/** REQ-MCP-112: progress per step as text, one final outcome, cancel while running, re-run when finished. */
function SetupCard({ setup, onStart, onCancel }: { setup: McpSetupStatus | null; onStart: McpSettingsProps['onSetupStart']; onCancel: McpSettingsProps['onSetupCancel'] }) {
  const [message, setMessage] = useState<string | null>(null);
  const running = setup?.state === 'running';
  const start = async () => { setMessage(null); const r = await onStart(); if (!r.ok) setMessage(r.message); };
  return (
    <DesignCard className="card settings__card" data-mcp-setup data-setup-state={setup?.state ?? 'unknown'} data-setup-outcome={setup?.outcome ?? ''}>
      <div className="providers-card__head">
        <div className="card-kicker">{t('settings.mcpSettings.codeIntelligence')}</div>
        <div className="providers-card__actions">
          {running
            ? <DesignButton type="button" className="btn btn-secondary btn-compact" onClick={() => { void onCancel(); }} data-action="setup-cancel">{t('common.cancel')}</DesignButton>
            : <DesignButton type="button" className="btn btn-secondary btn-compact" disabled={setup === null} onClick={() => { void start(); }} data-action="setup-start">{setUpActionLabel(setup)}</DesignButton>}
        </div>
      </div>
      <p className="text-secondary settings__lede">{t('settings.mcpSettings.createsTheBundledRuntimesProjectFor')}</p>
      {setup ? <LanguageServers provisioning={setup.provisioning} /> : null}
      {message ? <p className="composer__error" role="alert" data-setup-refused>{message}</p> : null}
      {setup === null ? <p className="text-secondary">{t('common.reading')}</p> : (
        <>
          <ol className="settings__steps" aria-label={t('settings.mcpSettings.setupSteps')} data-setup-steps>
            {setup.steps.map((s) => (
              <li key={s.id} data-setup-step={s.id} data-step-status={s.status}>
                <span className="mcp__dot" data-state={s.status === 'running' ? 'checking' : s.status === 'succeeded' ? 'healthy' : s.status === 'failed' ? 'unreachable' : 'unknown'} aria-hidden="true" />
                <span>{SETUP_STEP_WORDS[s.id]}: </span><span data-step-text>{STEP_TEXT[s.status]}{stepElapsed(s) === '' ? '' : ` (${stepElapsed(s)})`}</span>
                {s.detail ? <div className="text-tertiary settings__hint mono" data-step-detail>{s.detail}</div> : null}
              </li>
            ))}
          </ol>
          {setup.state === 'finished' && setup.outcome ? <p role="status" data-setup-message><strong>{OUTCOME_TEXT[setup.outcome]}.</strong> {setupOutcomeText(setup)}</p> : null}
          {setup.state === 'running' ? <p role="status" className="text-secondary" data-setup-message>{t('settings.mcpSettings.runningTheWorkspaceContainsNoCode', { containsCode: String(setup.containsCode === false) })}</p> : null}
          {setup.invocation ? <details><summary>{t('settings.mcpSettings.command')}</summary><p className="text-tertiary settings__hint mono" data-setup-invocation>{t('settings.mcpSettings.runs', { invocation: setup.invocation })}</p></details> : null}
        </>
      )}
    </DesignCard>
  );
}

/**
 * THE WEB SEARCH PANEL (R-119, 2026-11-21) — REQ-MCP-111's dedicated key control with REQ-MCP-110's add, replace and
 * delete and its scope choice, REQ-MCP-092's single-server probe with REQ-CONFIG-353's vocabulary as TEXT beside the
 * indicator (REQ-SHELL-149), and PD-CONFIG-006 revision 2's one-press enable. It replaced a four-step card: what a user
 * of the shipped default does is paste a key and press one button, so the panel is three ledger rows — the provider the
 * entry points at, the key, the status — and another provider waits behind "Use a different provider", where one press
 * writes its url (PD-CONFIG-013) and the stanza stays offered for an edit by hand. The logic is `web-search-setup.ts`'s.
 */
function WebSearchPanel(props: McpSettingsProps) {
  const row = (props.listing?.rows ?? []).find((r) => r.name === WEB_SEARCH_SERVER) ?? null;
  const storedKey = webSearchStoredKey(props.webSearchSecrets);
  const health: McpHealth = props.health[WEB_SEARCH_SERVER] ?? { state: 'unknown' };
  const fatalLoad = props.fatal !== undefined && !props.fatal.loadOk;
  // REQ-CONFIG-424/478: with no configuration service (the listing read's refusal) or a fatal load, the panel draws its
  // empty state and nothing is pressable; the words are the layer's that determined the condition.
  const unavailable = fatalLoad
    ? t('settings.mcpSettings.theConfigurationCouldNotBeLoaded')
    : props.error;
  const { explain } = useContext(SettingsPageContext);
  const provider = webSearchProviderOf(row);
  const host = row === null ? null : webSearchHost(row.line);
  const [keyDraft, setKeyDraft] = useState('');
  const [scope, setScope] = useState<WebSearchScope>('workspace');
  const [lines, setLines] = useState<readonly string[]>([]);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [refreshNote, setRefreshNote] = useState<string | null>(null);
  const [inFlight, setInFlight] = useState<WebSearchInFlight | null>(null);
  /**
   * The panel's own probe result and the evidence it was taken under — the BASIS (`webSearchProbeBasis`) and the
   * identity of the two views it was read against. A result is read only while all three still hold; a stale one is
   * DISCARDED during render (React's documented adjustment), so an older Healthy never stands over a changed entry, a
   * replaced key (whose mask is byte-identical) or a newer category probe. The parent row's health is never written.
   */
  const [probe, setProbe] = useState<{ readonly basis: string; readonly health: McpHealth; readonly read: McpSecretsView | null; readonly listed: McpListing | null } | null>(null);
  /**
   * A probe a save or enable press made is about the state those presses LEFT, which the props reach once the press's
   * own re-read has landed. It is held until the press settles, then kept under the views of that render like a Test
   * press's result.
   */
  const [pendingProbe, setPendingProbe] = useState<McpHealth | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [otherOpen, setOtherOpen] = useState(false);
  const [presetId, setPresetId] = useState<string | null>(null);
  const [ownUrl, setOwnUrl] = useState('');
  const [copyNote, setCopyNote] = useState<string | null>(null);
  const [openFailure, setOpenFailure] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const keyField = useRef<HTMLInputElement | null>(null);
  const radios = useRef(new Map<string, HTMLButtonElement>());

  const situationInputs = webSearchProbeBasis({ unavailable, row, storedKey, health });
  const probeStale = probe !== null && (probe.basis !== situationInputs || probe.read !== props.webSearchSecrets || probe.listed !== props.listing);
  // The report under the status describes the result being dropped, so it goes with it.
  if (probeStale) { setProbe(null); setLines([]); }
  const shownHealth = probe !== null && !probeStale ? probe.health : health;
  const situation = webSearchSituation({ unavailable, row, storedKey, health: inFlight === 'probe' ? { state: 'checking' } : shownHealth });
  const status = webSearchStatus(situation, inFlight === 'probe' ? { state: 'checking' } : shownHealth);
  const keyApplies = webSearchKeyApplies(row, storedKey);
  const busy = inFlight !== null;
  const canEnable = situation === 'off' && row !== null && !row.overridden;
  const canTest = situation === 'untested' || situation === 'failing' || situation === 'ready';
  // §1.7: one filled control in every state — the act the panel waits on. Typing a key makes saving it that act.
  const fill: 'save' | 'enable' | 'test' = keyApplies && (storedKey === null || keyDraft !== '') ? 'save' : canEnable ? 'enable' : 'test';
  const chosen = webSearchPreset(presetId) ?? provider ?? WEB_SEARCH_PRESETS[0]!;
  /** PD-CONFIG-013: a hosted provider the entry already reaches has nothing to write. */
  const inUse = chosen.host !== null && provider?.id === chosen.id;
  const stanza = webSearchStanza(chosen);

  /** The row's "Add a key" lands on the key field (REQ-MCP-108's one venue: the way in stays in this category). */
  const registerSetupFocus = props.onSetupFocusRoute;
  useEffect(() => {
    if (registerSetupFocus === undefined) return undefined;
    registerSetupFocus(() => { keyField.current?.focus(); });
    return () => { registerSetupFocus(null); };
  }, [registerSetupFocus]);

  /** Every press shares one frame: clear the last report, hold the in-flight state, and always release it. */
  const run = async (kind: WebSearchInFlight, act: () => Promise<void>) => {
    if (busy) return;
    setRefusal(null); setRefreshNote(null); setLines([]); setInFlight(kind);
    try { await act(); } catch (cause) { setRefusal(webSearchPressFailure(cause)); } finally { setInFlight(null); }
  };
  const report = (r: WebSearchSaveReply) => {
    setLines(r.lines);
    if (!r.ok) { setRefusal(r.message); return; }
    if (r.refreshFailure !== null) setRefreshNote(WEB_SEARCH_REFRESH_FAILED(r.refreshFailure));
  };
  const save = () => run('save', async () => {
    const r = await props.webSearchSetup.onSaveAndTest(keyDraft, scope);
    if (r.ok || r.lines.length > 0) setKeyDraft('');
    report(r);
    setProbe(null);
    if (r.ok && r.health !== null) setPendingProbe(r.health);
  });
  const enable = () => run('enable', async () => {
    const r = await props.webSearchSetup.onEnableAndTest();
    report(r);
    setProbe(null);
    if (r.ok && r.health !== null) setPendingProbe(r.health);
  });
  const test = () => run('probe', async () => {
    const result = await props.webSearchSetup.onProbe();
    setProbe({ basis: situationInputs, health: result, read: props.webSearchSecrets, listed: props.listing });
    setLines([webSearchProbeSentence(result, keyApplies && (provider === null || provider.needsKey))]);
  });
  const remove = () => run('remove', async () => {
    try {
      const r = await props.webSearchSetup.onDeleteKey(storedKey?.scope === 'Global' ? 'global' : 'workspace');
      if (!r.ok) { setRefusal(r.message); return; }
      setLines([deletedKeySentence(r.outcome)]);
      setProbe(null);
      if (r.refreshFailure !== null) setRefreshNote(WEB_SEARCH_REFRESH_FAILED(r.refreshFailure));
    } finally {
      setConfirmingDelete(false);
      keyField.current?.focus();
    }
  });
  const chooseProvider = () => run('provider', async () => {
    const r = await props.webSearchSetup.onUseProvider(chosen, ownUrl, scope);
    report(r);
    if (r.ok) { setOwnUrl(''); setProbe(null); }
  });
  const openFile = () => run('open', async () => {
    setOpenFailure(null);
    const r = await props.webSearchSetup.onOpenFile();
    if (!r.ok) setOpenFailure(r.message);
  });
  const getKey = async (p: WebSearchPreset) => {
    setOpenFailure(null);
    try {
      const r = await props.webSearchSetup.onGetKey(p);
      if (!r.ok) setOpenFailure(r.message);
    } catch (cause) { setOpenFailure(webSearchPressFailure(cause)); }
  };
  if (pendingProbe !== null && !busy) {
    setProbe({ basis: situationInputs, health: pendingProbe, read: props.webSearchSecrets, listed: props.listing });
    setPendingProbe(null);
  }
  const copy = () => {
    setCopyNote(null);
    // The stanza carries the placeholder, never a key: no value of a secret reaches the clipboard.
    void navigator.clipboard?.writeText(stanza.text).then(() => setCopyNote(t('settings.mcpSettings.copied'))).catch(() => setCopyNote(t('settings.mcpSettings.theClipboardRefusedTheCopy')));
  };
  const onRadioKey = (event: { key: string; preventDefault: () => void }) => {
    const next = presetAfter(chosen.id, event.key);
    if (next === null || busy) return;
    event.preventDefault();
    setPresetId(next);
    radios.current.get(next)?.focus();
  };

  if (situation === 'no-entry' || situation === 'unavailable') {
    return (
      <DesignCard className="card settings__card" data-mcp-websearch-setup data-websearch-situation={situation}>
        <div className="card-kicker">{t('settings.mcpSettings.webSearch')}</div>
        <p className="text-secondary" data-websearch-empty>{situation === 'no-entry' ? WEB_SEARCH_NO_ENTRY() : unavailable}</p>
        {situation === 'unavailable' && fatalLoad && props.fatal !== undefined ? <Fatal snapshot={props.fatal} /> : null}
        {situation === 'no-entry' ? (
          <div className="settings__action">
            {/* The empty state's one filled control (§1.7): the remedy its sentence names (REQ-CONFIG-437). */}
            <DesignButton type="button" className="btn btn-primary btn-compact" data-websearch-open disabled={props.listing === null || busy} onClick={() => { void openFile(); }}>{t('settings.mcpSettings.openTheFile')}</DesignButton>
            {openFailure !== null ? <span className="composer__error" role="alert" data-websearch-open-failure>{openFailure}</span> : null}
          </div>
        ) : null}
        <p className="text-tertiary settings__hint" data-websearch-file>{webSearchFileLine(props.listing?.configFile ?? null)}</p>
      </DesignCard>
    );
  }

  return (
    <DesignCard className="card settings__card" data-mcp-websearch-setup data-websearch-situation={situation} data-websearch-fill={fill}>
      <div className="providers-card__head">
        <div className="card-kicker">{t('settings.mcpSettings.webSearch')}</div>
        {explain ? null : (
          <DesignButton type="button" className="btn btn-ghost btn-icon settings__info" aria-label={WEB_SEARCH_ABOUT_CONTROL()} title={WEB_SEARCH_ABOUT_CONTROL()}
            aria-expanded={aboutOpen} aria-controls="websearch-about" data-websearch-about-control onClick={() => setAboutOpen((v) => !v)}>
            <i className="ph ph-info" aria-hidden="true" />
          </DesignButton>
        )}
      </div>
      <div id="websearch-about" data-websearch-about hidden={!(explain || aboutOpen)}>
        {WEB_SEARCH_ABOUT().map((sentence) => <p key={sentence} className="text-secondary settings__hint">{sentence}</p>)}
      </div>

      <div className="settings__action" data-websearch-provider={provider?.id ?? 'other'}>
        <span>{t('common.provider')}</span>
        <span data-websearch-provider-name>{provider?.name ?? t('settings.mcpSettings.yourOwnServer')}</span>
        {host !== null && provider?.host !== host ? <span className="mono text-tertiary" data-websearch-host>{host}</span> : null}
        {provider !== null && provider.keyPage !== null && keyApplies ? (
          <DesignButton type="button" className="btn btn-link btn-compact" data-websearch-get-key aria-label={WEB_SEARCH_CONTROLS.key(provider.name)} disabled={busy} onClick={() => { void getKey(provider); }}>
            <Msg id="settings.mcpSettings.getAKey" values={{ i: <i className="ph ph-arrow-square-out" aria-hidden="true" /> }} />
          </DesignButton>
        ) : null}
      </div>

      {situation === 'other-transport' && row !== null ? <p className="text-secondary" data-websearch-other-transport>{webSearchOtherTransport(row.type)}</p> : null}

      {keyApplies ? (
        <div className="settings__action" data-websearch-key-row>
          <label htmlFor="websearch-key">{t('common.aPIKey')}</label>
          <div className="websearch__controls">
          <DesignInput ref={keyField} id="websearch-key" type="password" autoComplete="off" spellCheck={false} className="input mono settings__key-field" data-websearch-key-field
            placeholder={storedKey === null ? t('settings.mcpSettings.pasteYourKey') : t('settings.mcpSettings.pasteANewKey')}
            aria-description={t('settings.mcpSettings.neverShownAfterItIsStored')}
            value={keyDraft} disabled={busy}
            onChange={(e) => setKeyDraft(e.currentTarget.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && keyDraft !== '') { e.preventDefault(); void save(); } }} />
          <DesignSelect className="input select settings__select" aria-label={t('settings.mcpSettings.scopeTheKeyIsStoredIn')} data-websearch-scope value={scope} disabled={busy}
            onChange={(e) => setScope(e.currentTarget.value === 'global' ? 'global' : 'workspace')}>
            <option value="workspace">{WEB_SEARCH_SCOPE_LABELS.workspace}</option>
            <option value="global">{WEB_SEARCH_SCOPE_LABELS.global}</option>
          </DesignSelect>
          <DesignButton type="button" className={`btn ${fill === 'save' ? 'btn-primary' : 'btn-secondary'} btn-compact`} data-websearch-save aria-label={WEB_SEARCH_CONTROLS.save}
            disabled={busy}
            onClick={() => { void save(); }}>{inFlight === 'save' ? t('common.saving') : storedKey === null ? t('settings.mcpSettings.saveAndTest') : t('settings.mcpSettings.replaceAndTest')}</DesignButton>
          {storedKey !== null ? (
            <DesignButton type="button" className="btn btn-ghost btn-compact" data-websearch-delete aria-label={WEB_SEARCH_CONTROLS.delete} disabled={busy} onClick={() => setConfirmingDelete(true)}>{t('common.delete')}</DesignButton>
          ) : null}
          </div>
        </div>
      ) : null}
      {keyApplies && storedKey !== null ? (
        <div className="websearch__under">
          <p className="text-secondary settings__hint" data-websearch-stored><Msg id="settings.mcpSettings.storedInTheScopeValue" values={{ scope: storedKey.scope, span: <span className="mono" data-mask>{storedKey.masked}</span> }} /></p>
          {provider !== null && !provider.needsKey ? <p className="text-secondary settings__hint" data-websearch-key-unused>{t('settings.mcpSettings.searchesWithoutAKeySoThe', { name: provider.name })}</p> : null}
        </div>
      ) : null}

      {situation !== 'other-transport' ? (
        <div className="settings__action" data-websearch-status-row>
          <span>{t('common.status')}</span>
          <div className="websearch__controls">
          <span data-websearch-status>
            <span className="mcp__dot" data-state={status.dot} aria-hidden="true" />
            <span data-websearch-health data-health={shownHealth.state}>{status.text}</span>
          </span>
          {canEnable ? (
            <DesignButton type="button" className={`btn ${fill === 'enable' ? 'btn-primary' : 'btn-secondary'} btn-compact`} data-websearch-enable aria-label={WEB_SEARCH_CONTROLS.enable} disabled={busy} onClick={() => { void enable(); }}>
              {inFlight === 'enable' ? t('settings.mcpSettings.turningOn') : t('settings.mcpSettings.turnOnAndTest')}
            </DesignButton>
          ) : (
            <DesignButton type="button" className={`btn ${fill === 'test' ? 'btn-primary' : 'btn-secondary'} btn-compact`} data-websearch-check aria-label={WEB_SEARCH_CONTROLS.check}
              disabled={busy || !canTest} title={canTest ? undefined : t('settings.mcpSettings.nothingToTestUntilTheServer')} onClick={() => { void test(); }}>
              {inFlight === 'probe' ? t('settings.mcpSettings.testing') : t('settings.mcpSettings.test')}
            </DesignButton>
          )}
          </div>
        </div>
      ) : null}

      <div className="websearch__under websearch__report" data-websearch-report>
        {inFlight !== null ? <p role="status" className="text-secondary settings__hint" data-websearch-in-flight>{WEB_SEARCH_IN_FLIGHT[inFlight]}</p> : null}
        {lines.length > 0 ? <div role="status" data-websearch-result>{lines.map((l) => <p key={l} className="text-secondary settings__hint">{l}</p>)}</div> : null}
        {refusal !== null ? <p className="composer__error" role="alert" data-websearch-refusal>{refusal}</p> : null}
        {refreshNote !== null ? <p className="composer__error" role="alert" data-websearch-refresh-failure>{refreshNote}</p> : null}
        {situation === 'off' && row !== null && row.overridden ? <p className="text-secondary settings__hint" data-websearch-overridden>{t('settings.mcpSettings.theServerIsSwitchedOffFor')}</p> : null}
        {situation === 'off' && lines.length === 0 && !(row?.overridden ?? false) ? <p className="text-secondary settings__hint" data-websearch-off>{WEB_SEARCH_OFF()}</p> : null}
        {situation === 'unresolved' && row !== null ? <p className="text-secondary settings__hint" data-websearch-unresolved>{webSearchUnresolvedNote(row.unresolved)}</p> : null}
        {shownHealth.state === 'unreachable' && shownHealth.detail ? <p className="text-tertiary settings__hint mono" data-websearch-health-detail>{shownHealth.detail}</p> : null}
      </div>

      <DesignButton type="button" className="btn btn-link btn-compact websearch__more" aria-expanded={otherOpen} aria-controls="websearch-other" data-websearch-other-control onClick={() => setOtherOpen((v) => !v)}>
        <i className="ph ph-caret-right" aria-hidden="true" />{WEB_SEARCH_OTHER_PROVIDER()}
      </DesignButton>
      <div id="websearch-other" data-websearch-other hidden={!otherOpen}>
        <p className="text-secondary settings__hint">{WEB_SEARCH_OTHER_PROVIDER_LEDE()}</p>
        <div role="radiogroup" aria-label={t('settings.mcpSettings.searchProvider')} data-websearch-presets onKeyDown={onRadioKey}>
          {WEB_SEARCH_PRESETS.map((p) => (
            <div key={p.id} className="settings__action" data-websearch-preset={p.id} data-preset-selected={chosen.id === p.id ? 'yes' : 'no'}>
              <DesignButton
                ref={(el) => { if (el === null) radios.current.delete(p.id); else radios.current.set(p.id, el); }}
                type="button" role="radio" aria-checked={chosen.id === p.id} tabIndex={chosen.id === p.id ? 0 : -1} disabled={busy}
                className={`seg-opt${chosen.id === p.id ? ' is-active' : ''}`} aria-label={`${p.name} — ${p.description}`}
                onClick={() => setPresetId(p.id)}>{p.name}</DesignButton>
              <span className="text-secondary settings__hint">{p.description}</span>
            </div>
          ))}
        </div>
        {chosen.host === null ? (
          <DesignInput type="url" className="input mono websearch__url" data-websearch-own-url aria-label={t('settings.mcpSettings.yourSearchServersAddress')}
            placeholder={`https://your-server/mcp?key=\${${WEB_SEARCH_KEY_VARIABLE}}`} spellCheck={false} autoComplete="off"
            value={ownUrl} disabled={busy} onChange={(e) => setOwnUrl(e.currentTarget.value)} />
        ) : null}
        <div className="settings__action">
          <DesignButton type="button" className="btn btn-secondary btn-compact" data-websearch-use disabled={busy || inUse}
            aria-description={t('settings.mcpSettings.writesThisProvidersAddressToThe')}
            onClick={() => { void chooseProvider(); }}>{inFlight === 'provider' ? t('settings.mcpSettings.writing') : inUse ? t('settings.mcpSettings.isInUse', { name: chosen.name }) : chosen.host === null ? t('settings.mcpSettings.useThisServer') : t('settings.mcpSettings.use', { name: chosen.name })}</DesignButton>
        </div>
        <p className="text-secondary settings__hint">{WEB_SEARCH_EDIT_YOURSELF()}</p>
        <pre className="mono" data-websearch-stanza>{stanza.text}</pre>
        {stanza.note !== null ? <p className="text-tertiary settings__hint" data-websearch-example>{stanza.note}</p> : null}
        <div className="settings__action">
          <DesignButton type="button" className="btn btn-secondary btn-compact" data-websearch-copy disabled={busy} onClick={copy}>{t('settings.mcpSettings.copy')}</DesignButton>
          <DesignButton type="button" className="btn btn-secondary btn-compact" data-websearch-open disabled={busy || props.listing === null} onClick={() => { void openFile(); }}>{t('settings.mcpSettings.openTheFile')}</DesignButton>
          {copyNote !== null ? <span className="text-tertiary" role="status">{copyNote}</span> : null}
          {openFailure !== null ? <span className="composer__error" role="alert" data-websearch-open-failure>{openFailure}</span> : null}
        </div>
        <p className="text-tertiary settings__hint" data-websearch-file>{webSearchFileLine(props.listing?.configFile ?? null)}</p>
      </div>

      {confirmingDelete ? (
        <Confirm
          title={t('settings.mcpSettings.deleteTheStoredKey')}
          body={t('settings.mcpSettings.thisRemovesTheWebSearchKey', { scope: storedKey?.scope ?? t('common.workspace') })}
          busy={busy}
          onYes={() => { void remove(); }}
          onCancel={() => setConfirmingDelete(false)}
        />
      ) : null}
    </DesignCard>
  );
}

/** The provider radios' arrow keys (REQ-SHELL-145/146 with REQ-CONFIG-348's selection idiom): one tab station, the arrows move the selection and the focus. */
function presetAfter(current: string, key: string): string | null {
  const ids = WEB_SEARCH_PRESETS.map((p) => p.id);
  if (key === 'Home') return ids[0] ?? null;
  if (key === 'End') return ids[ids.length - 1] ?? null;
  if (key !== 'ArrowDown' && key !== 'ArrowRight' && key !== 'ArrowUp' && key !== 'ArrowLeft') return null;
  const step = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : -1;
  const at = Math.max(0, ids.indexOf(current));
  return ids[(at + step + ids.length) % ids.length] ?? null;
}

export function McpSettings(props: McpSettingsProps) {
  const rows = props.listing?.rows ?? [];
  const [probeMessage, setProbeMessage] = useState<string | null>(null);
  const probeAll = async () => { setProbeMessage(null); await props.onProbeAll(); setProbeMessage(t('settings.mcpSettings.probedEveryConfiguredServer')); };
  const chosen = props.secrets?.server ?? null;
  /**
   * The row's way into the web search panel: the cell holds the function the panel
   * registers (its key field), and the row's control stands only while it can still do something —
   * `webSearchRowSetupVisible` is read PER ROW at the call site below (never once for the table: one shared value
   * would hand every server this card's way in), against the SAME `web_search` row the card reads and the card's OWN
   * secrets view (Minor 2 of 2026-11-09: never the chooser's filtered one).
   */
  const setupFocus = useRef<(() => void) | null>(null);
  const registerSetupFocus = useCallback((focus: (() => void) | null) => { setupFocus.current = focus; }, []);
  return (
    <div className="settings__section" data-mcp-settings>
      <SettingsTitle>{t('settings.mcpSettings.mCPServers')}</SettingsTitle>
      <DesignCard className="card settings__card" data-mcp-servers>
        <div className="providers-card__head">
          <div className="card-kicker">{t('settings.mcpSettings.configuredServers')}</div>
          <div className="providers-card__actions">
            <DesignButton type="button" className="btn btn-secondary btn-compact settings__glyph ph ph-arrow-clockwise" title={t('settings.mcpSettings.reload')} onClick={props.onRefresh} disabled={props.loading}>{t('settings.mcpSettings.reload')}</DesignButton>
            {/* FND-3 of the Opus 5.5 review (2026-11-09): §1.7's one filled control is per screen/view, and this
                view carried THREE `.btn-primary` at once (this one, the web search panel's save, and the code
                intelligence card's action). The card-head action is the mockup's own secondary variant —
                `SETTINGS`' Providers card head draws `Check status` as `btn btn-secondary btn-compact` — so the
                fill belongs to the one control that writes something, the web search panel's `Save and test`. */}
            <DesignButton type="button" className="btn btn-secondary btn-compact settings__glyph ph ph-heartbeat" title={t('settings.mcpSettings.checkStatus')} aria-description={t('settings.mcpSettings.probeEveryConfiguredMCPServer')} disabled={props.probing || rows.length === 0} onClick={() => { void probeAll(); }} data-action="check-status">{props.probing ? t('common.checking') : t('settings.mcpSettings.checkStatus')}</DesignButton>
          </div>
        </div>
        <p className="text-secondary settings__lede"><Msg id="settings.mcpSettings.everyServerTheConfigurationDeclaresWhether" values={{ code: <code className="mono">{'enabled: true'}</code> }} /></p>
        {props.error ? <p className="composer__error" role="alert">{props.error}</p> : null}
        {probeMessage ? <p className="text-secondary" role="status">{probeMessage}</p> : null}
        {rows.length === 0 ? (
          <p className="text-secondary" data-mcp-empty>{props.loading ? t('common.readingTheConfiguration') : t('settings.mcpSettings.noToolServersAreConfiguredDeclare', { configFile: props.listing?.configFile ?? t('settings.mcpSettings.theWorkspaceConfigurationFile') })}</p>
        ) : (
          <DesignTable className="table settings__grid" aria-label={t('settings.mcpSettings.configuredMCPServers')}>
            <thead><tr><th>{t('settings.mcpSettings.health')}</th><th>{t('settings.mcpSettings.server')}</th><th>{t('settings.mcpSettings.origin')}</th><th>{t('settings.mcpSettings.enabled')}</th></tr></thead>
            <tbody>
              {rows.map((row) => <Row key={row.name} row={row} health={props.health[row.name] ?? { state: 'unknown' }} probing={props.probing} onToggle={props.onToggle} showWebSearchSetup={webSearchRowSetupVisible(row, webSearchStoredKey(props.webSearchSecrets))} onOpenWebSearchSetup={() => setupFocus.current?.()} />)}
            </tbody>
          </DesignTable>
        )}
      </DesignCard>
      <WebSearchPanel {...props} onSetupFocusRoute={registerSetupFocus} />
      <SetupCard setup={props.setup} onStart={props.onSetupStart} onCancel={props.onSetupCancel} />
      <DesignCard className="card settings__card" data-mcp-secrets>
        <div className="card-kicker">{t('settings.mcpSettings.storedSecrets')}</div>
        <p className="text-secondary settings__lede"><Msg id="settings.mcpSettings.whatTheTwoSecretsFilesHold" values={{ code: <code className="mono">{t('settings.mcpSettings.secretsYaml')}</code> }} /></p>
        <div className="settings__action">
          <label htmlFor="mcp-secrets-server">{t('settings.mcpSettings.view')}</label>
          <DesignSelect id="mcp-secrets-server" className="input select settings__select" aria-label={t('settings.mcpSettings.secretsFor')} value={chosen ?? ''} onChange={(e) => props.onSecretsServer(e.currentTarget.value === '' ? null : e.currentTarget.value)}>
            <option value="">{t('settings.mcpSettings.allServers')}</option>
            {(props.secrets?.servers ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
          </DesignSelect>
        </div>
        {props.secrets && props.secrets.servers.length === 0 ? (
          <p className="text-secondary" data-secrets-empty="no-servers">{t('settings.mcpSettings.noServerIsConfiguredSoThere')}</p>
        ) : props.secrets && props.secrets.rows.length === 0 ? (
          <p className="text-secondary" data-secrets-empty={chosen === null ? 'none-at-all' : 'none-for-server'}>{chosen === null ? t('settings.mcpSettings.noServerHoldsAStoredSecret') : t('settings.mcpSettings.holdsNoStoredSecret', { chosen })}</p>
        ) : props.secrets ? (
          <DesignTable className="table settings__grid" aria-label={t('settings.mcpSettings.storedSecrets')}>
            <thead><tr><th>{t('settings.mcpSettings.server')}</th><th>{t('settings.mcpSettings.key')}</th><th>{t('settings.mcpSettings.value')}</th><th>{t('settings.mcpSettings.scope')}</th></tr></thead>
            <tbody>
              {props.secrets.rows.map((r) => <tr key={`${r.server} ${r.key}`} data-secret-row={`${r.server}.${r.key}`}><td className="mono">{r.server}</td><td className="mono">{r.key}</td><td className="mono" data-mask>{r.masked}</td><td data-scope>{r.scope}</td></tr>)}
            </tbody>
          </DesignTable>
        ) : <p className="text-secondary">{t('common.reading')}</p>}
        {chosen !== null && props.secrets ? (
          <div className="settings__hint text-secondary" data-expected-keys>
            {props.secrets.expected.length === 0 ? t('settings.mcpSettings.declaresNoEnvKeys', { chosen }) : <>{t('settings.mcpSettings.expectedKeysOf', { chosen })}{' '}{props.secrets.expected.map((e) => <span key={e.key} className="mono" data-expected={e.key} data-satisfied={e.satisfied ? 'yes' : 'no'}>{t('settings.mcpSettings.satisfiedSelectTrueOther', { key: e.key, satisfied: String(e.satisfied) })}{' '}</span>)}</>}
          </div>
        ) : null}
      </DesignCard>
      {/* The other direction: these let programs outside drive Rotaris, so they stand apart from the servers it calls. */}
      {props.inbound || props.acp ? <h2 className="settings__subtitle">{t('settings.mcpSettings.letOtherProgramsUseRotaris')}</h2> : null}
      {/* ADR-0067 / REQ-MCP-120: the inbound surface's card — the one switch that exposes the product to external agents. */}
      {props.inbound ? <InboundSurfaceCard inbound={props.inbound} /> : null}
      {/* PD-MCP-006 / ADR-0069: the ACP surface's card, beside the inbound surface's. */}
      {props.acp ? <AcpSurfaceCard acp={props.acp} /> : null}
    </div>
  );
}
