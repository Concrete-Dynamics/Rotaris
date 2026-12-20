import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { SettingsPageContext, SettingsTitle } from './settings/page.js';
import { findSettings, SETTINGS_INDEX, SETTINGS_PAGE_GROUPS, SETTINGS_PAGES, SETTINGS_SETUP_PAGE, settingsPageFor, type SettingMatch, type SettingsPageId } from './settings/pages.js';
import { changedFromDefaults, setupAttention, SetupPage, workspaceCounts } from './settings/Setup.js';
import { isBusy, type PlaybookCatalogue, type SessionRecord, type StoreStatus } from '@rotaris/contracts';
import { HooksSettings, type HooksSettingsProps } from './HooksSettings.js';
import { ModelsSettings, PersonasSettings, RuntimeSettings, SaveBar, type ConfigSettingsProps } from './settings/ConfigSettings.js';
import { ReviewSettings } from './settings/ReviewSettings.js'; // PD-CONFIG-018
import { PermissionsSettings } from './settings/PermissionsSettings.js';
import { type DisplayRowsProps } from './settings/DisplaySettings.js';
import { AppearanceSettings, type AppearanceSettingsProps } from './settings/AppearanceSettings.js';
import { ToolsBoard } from './settings/ToolsBoard.js'; // PD-CONFIG-019
import { InstructionsFlow, type InstructionsFlowProps } from './settings/InstructionsFlow.js'; // PD-CONFIG-017
import { AboutSettings, type AboutSettingsProps } from './settings/About.js';
import { McpSettings, type McpSettingsProps } from './settings/McpSettings.js';
import { SkillsSettings, type SkillsSettingsProps } from './settings/SkillsSettings.js'; // ADR-0063
import { ProjectInitSettings, TraceabilitySettings, type ProjectInitSettingsProps, type TraceabilitySettingsProps } from './settings/ProjectSettings.js'; // Part AJ2, Part AS
import { SessionStoreSettings, type SessionStoreDiscoverySummary } from './settings/SessionStoreSettings.js'; // PD-SESSION-006
import { useShellState } from './shell-state.js';
import { RUNTIME_CATEGORY_LABEL } from './settings/config-state.js';
import { Button as DesignButton, Input as DesignInput, SectionLabel as DesignSectionLabel, layoutContractAttributes, type UiLayoutContract } from './design-system/index.js';

/**
 * R-097 (docs/design/briefs/settings.md, §8): the category body gives way on one axis only. Its rows stand on a label
 * column and its captions take a whole line each, so the body scrolls down and never sideways, at 1400x900 and at the
 * minimum window alike; `pnpm ui-audit` reads the relation from the built view.
 */
const SETTINGS_BODY_LAYOUT: UiLayoutContract = { id: 'settings-body', relations: [{ kind: 'containment', target: 'shell-primary-view' }, { kind: 'viewport-scroll', axis: 'x', expected: false }] };
const SETTINGS_CONTENT_LAYOUT: UiLayoutContract = { id: 'settings-content', relations: [{ kind: 'containment', target: 'settings-body' }, { kind: 'viewport-scroll', axis: 'x', expected: false }] };

/**
 * The Settings view: the thirteen categories in REQ-CONFIG-268's order with
 * REQ-CONFIG-269's identifiers, under PD-CONFIG-008's four headings, as a
 * vertical navigation list (REQ-SHELL-153:
 * the selected entry marked by a rule down its left edge and described so in
 * words), and the Project category hosting REQ-SESSION-201's two actions —
 * back up the session store, restore one. Structure from docs/spec; language
 * from docs/design/system. A disabled action names the condition that
 * disables it (REQ-NOTIFY-008).
 *
 * REQ-CONFIG-270: Save, Discard and the save-status indicator are rendered
 * **once, above the category body**, so no category's own content can push
 * them out of view and every category shows them. Part AG moved them here
 * from inside Models, Personas and Runtime.
 *
 * Part AG draws Display (REQ-CONFIG-403/472), Instructions and Tools
 * (REQ-CONFIG-276/277) and About (REQ-CONFIG-398, REQ-SHELL-138..143);
 * ADR-0063 draws **Skills** (REQ-WORKSPACE-067, 068, 069, 151).
 *
 * **Plugins** is the one category still the placeholder, and it waits on a
 * mechanism rather than on drawing: REQ-TOOLS-161's loader (ADR-0025), without
 * which REQ-TOOLS-165's rule that the tab list exactly what the loader accepts
 * can never be kept. Listing the folder without the loader would advertise
 * files the loader might reject, which that requirement forbids in as many
 * words.
 */
/**
 * PD-CONFIG-008 (extending REQ-CONFIG-268): the thirteen categories stand under four headings, in REQ-CONFIG-268's own
 * order, which no heading moves. Every category keeps that requirement's label and REQ-CONFIG-269's identifier. A group's
 * heading is text: no control, no focus, and its group is named by it for assistive technology.
 */
export const SETTINGS_CATEGORY_GROUPS = [
  { id: 'agents', label: 'Agents', categories: [
    { id: 'models', label: 'Models' },
    { id: 'personas', label: 'Personas' },
    { id: 'runtime', label: RUNTIME_CATEGORY_LABEL },
  ] },
  { id: 'application', label: 'Application', categories: [
    { id: 'interface', label: 'Interface' },
    { id: 'display', label: 'Display' },
  ] },
  { id: 'extensions', label: 'Extensions', categories: [
    { id: 'skills', label: 'Skills' },
    { id: 'instructions', label: 'Instructions' },
    { id: 'hooks', label: 'Hooks' },
    { id: 'mcp', label: 'MCP Servers' },
    { id: 'plugins', label: 'Plugins' },
    { id: 'tools', label: 'Tools' },
  ] },
  { id: 'project', label: 'Project and about', categories: [
    { id: 'project', label: 'Project' },
    { id: 'about', label: 'About' },
  ] },
] as const;
export type SettingsCategoryId = (typeof SETTINGS_CATEGORY_GROUPS)[number]['categories'][number]['id'];
/** The thirteen categories in REQ-CONFIG-268's order, the groups flattened. */
export const SETTINGS_CATEGORIES: readonly { readonly id: SettingsCategoryId; readonly label: string }[] = SETTINGS_CATEGORY_GROUPS.flatMap((group) => [...group.categories]);

/**
 * REQ-SHELL-153 on the category list: Arrow Up, Arrow Down, Home and End move focus and leave the selection alone, stopping
 * at either end. The entry focus moves to, by its place among the categories — a heading is no entry, so the move passes
 * from the last category of one group to the first of the next as though none stood between them (PD-CONFIG-008). `null`:
 * the key is not one of the four, or focus is already at that end.
 */
export function categoryFocusMove(key: string, current: number, count: number): number | null {
  const target = key === 'ArrowDown' ? current + 1 : key === 'ArrowUp' ? current - 1 : key === 'Home' ? 0 : key === 'End' ? count - 1 : null;
  if (target === null || target < 0 || target >= count || target === current) return null;
  return target;
}

export interface SettingsViewProps {
  readonly session: SessionRecord | null;
  readonly workspace: string | null;
  readonly onBackup: () => Promise<{ ok: true } | { ok: false; reason: string }>;
  readonly onRestore: () => Promise<{ ok: true } | { ok: false; reason: string }>;
  /**
   * The store refusal this window's open holds, which Settings › Project › Session store resolves; `null` when none.
   * OQ-281 (ruled 2026-10-14 under R-072), REQ-SESSION-202: `missing` — the place for the store exists and the store is not in
   * it; the restore stays offered (and is admitted by main), and the deliberate "Start a new session store…" appears beside it.
   * OQ-477 (ruled 2026-11-04 under R-072): `corrupt` — the store failed its integrity check; the restore stays offered, and
   * "Set the damaged store aside and start a new one…" (ADR-0058 part 11's step 4) appears beside it. Each only while held.
   */
  readonly storeHeld?: 'missing' | 'corrupt' | null | undefined;
  readonly onEstablishStore?: (() => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  /** PD-SESSION-006 (R-149): observed session-store metrics for Settings › Session store. */
  readonly storeStatus?: StoreStatus | null | undefined;
  /** PD-SESSION-006 (R-149): provider and slot discovery summary for Settings › Session store. */
  readonly discoverySummary?: SessionStoreDiscoverySummary | null | undefined;
  /** ADR-0015: the Hooks category's data and actions, owned by the renderer root. */
  readonly hooks?: HooksSettingsProps | undefined;
  /** REQ-ORCH-026: the built-in playbook catalogue — every slot, every variant, the text — listed under Personas. */
  readonly playbooks?: PlaybookCatalogue | null | undefined;
  /**
   * PD-SHELL-021 (R-150): the Appearance page's own preferences — the theme registry, the motion setting, the two
   * Interface toggles and REQ-SHELL-070's panel reset — supplied by the renderer root, which owns each of them. The
   * page delegates to `AppearanceSettings`, which draws the bands; this view holds none of it.
   */
  readonly appearance?: Omit<AppearanceSettingsProps, 'display' | 'config'> | undefined;
  /** A page, or one of REQ-CONFIG-269's category identifiers, which opens the page that holds it (PD-CONFIG-012). */
  readonly initialCategory?: SettingsCategoryId | SettingsPageId | undefined;
  readonly onCategory?: ((id: SettingsPageId) => void) | undefined;
  /** Whether a model provider is signed in, for Setup; `null` while it is not known. */
  readonly providerSignedIn?: boolean | null | undefined;
  /** ADR-0037: destination 1 — the configuration the Models, Personas and Runtime categories edit. */
  readonly config?: ConfigSettingsProps | undefined;
  /** ADR-0034 (Part S): the MCP Servers category, answered by the run host. */
  readonly mcp?: McpSettingsProps | undefined;
  /** REQ-CONFIG-403/472 (PD-SHELL-021): the transcript rows and the tool call rows of Settings › Appearance. */
  readonly display?: Omit<DisplayRowsProps, 'config'> | undefined;
  /** REQ-SHELL-138..143 (Part AG): the About page's local data and its two openers. */
  readonly about?: AboutSettingsProps | undefined;
  /** Part AJ2: the Project category's traceability card (REQ-TRACE-508..511), its two commands supplied by the renderer root. */
  readonly traceability?: TraceabilitySettingsProps | undefined;
  /** ADR-0063: the Skills category — the catalog the run host answered and the four things the tab can do. */
  readonly skills?: Omit<SkillsSettingsProps, 'workspace'> | undefined;
  /**
   * PD-WORKSPACE-002 / PD-CONFIG-017: the Instructions page — the pending per-file switches, their setter, and the
   * role prompt edits the flow's stage 1 writes. The Skills part is supplied here (drawing it at its stage).
   */
  readonly instructions?: Omit<InstructionsFlowProps, 'snapshot' | 'workspace' | 'skills'> | undefined;
  /** Part AS: the Project category's initialization card (REQ-WORKSPACE-114/115). */
  readonly projectInit?: ProjectInitSettingsProps | undefined;
}

export function SettingsView({ session, workspace, onBackup, onRestore, storeHeld = null, onEstablishStore, storeStatus = null, discoverySummary = null, hooks, playbooks, appearance, initialCategory = 'setup', onCategory, providerSignedIn = null, config, mcp, display, about, traceability /* Part AJ2 */, skills /* ADR-0063 */, instructions /* PD-WORKSPACE-002 */, projectInit /* Part AS */ }: SettingsViewProps) {
  const [chosen, setChosen] = useState<SettingsPageId>(settingsPageFor(initialCategory) ?? 'setup');
  // A category a notice action asked for (REQ-NOTIFY-223) selects the page that holds it until the user picks another; no effect, no cascade.
  const wanted = useShellState((s) => s.settingsCategory);
  const take = useShellState((s) => s.takeSettingsCategory);
  const pageId: SettingsPageId = (wanted === null ? null : settingsPageFor(wanted)) ?? chosen;
  const selected = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [jump, setJump] = useState<SettingMatch | null>(null);
  const [explain, setExplain] = useState(false);
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLUListElement>(null);
  const searching = query.trim() !== '';

  const setPage = (id: SettingsPageId, match?: SettingMatch) => {
    take();
    setChosen(id);
    setJump(match ?? null);
    setQuery('');
    onCategory?.(id);
  };

  // PD-CONFIG-012 §6: Find reveals the row, never presses a control. A filtered or unavailable row falls back to its page.
  useLayoutEffect(() => {
    if (searching) return;
    selected.current?.scrollIntoView({ block: 'nearest' });
    const pane = content.current;
    if (!pane || !jump || jump.page !== pageId || wanted !== null) return;
    const match = jump.target ? pane.querySelector<HTMLElement>(jump.target) : null;
    const row = match?.closest<HTMLElement>('.settings__action, tr') ?? match;
    if (!row || !row.getClientRects().length) {
      pane.scrollTop = 0;
      selected.current?.focus();
      return;
    }
    row.scrollIntoView({ block: row.offsetHeight < pane.clientHeight ? 'center' : 'start', inline: 'nearest' });
    const needsTabIndex = !row.hasAttribute('tabindex') && row.tabIndex < 0;
    if (needsTabIndex) row.tabIndex = -1;
    row.classList.add('settings__match');
    row.focus({ preventScroll: true });
    return () => {
      row.classList.remove('settings__match');
      if (needsTabIndex) row.removeAttribute('tabindex');
    };
  }, [pageId, jump, searching, wanted]);
  const [busyAction, setBusyAction] = useState<'backup' | 'restore' | 'establish' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const runActive = session !== null && isBusy(session.executionStatus);

  const act = async (which: 'backup' | 'restore' | 'establish') => {
    setBusyAction(which);
    setMessage(null);
    const r = await (which === 'backup' ? onBackup() : which === 'restore' ? onRestore() : (onEstablishStore?.() ?? Promise.resolve({ ok: true as const })));
    setBusyAction(null);
    if (!r.ok) setMessage(r.reason);
  };


  // REQ-SHELL-153: the four keys move focus among the entries the list holds; selecting stays Space or Enter, the button's own.
  const moveCategoryFocus = (event: KeyboardEvent<HTMLUListElement>) => {
    const entries = [...event.currentTarget.querySelectorAll<HTMLElement>('.nav-list__item')];
    const target = categoryFocusMove(event.key, entries.indexOf(event.target as HTMLElement), entries.length);
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) event.preventDefault();
    if (target !== null) entries[target]?.focus();
  };

  const page = (title: 'solo' | 'section', body: ReactNode) => <SettingsPageContext.Provider value={{ title, explain }}>{body}</SettingsPageContext.Provider>;
  const current = SETTINGS_PAGES.find((p) => p.id === pageId)!;
  const attention = setupAttention({ config, mcp, projectInit, storeHeld, providerSignedIn });
  const attentionOn = (id: SettingsPageId) => id === 'setup' ? attention : attention.filter((a) => a.page === id);
  const entry = (p: { readonly id: SettingsPageId; readonly label: string }) => {
    const active = p.id === pageId;
    const waiting = attentionOn(p.id);
    return (
      <li key={p.id} role="presentation">
        <DesignButton
          type="button"
          role="option"
          ref={active ? selected : undefined}
          aria-selected={active}
          aria-description={`${active ? 'Selected, marked with a rule down its left edge.' : 'Not selected.'}${waiting.length === 0 ? '' : ` Needs attention: ${waiting.map((w) => w.title).join('; ')}.`}`}
          className={`nav-list__item${active ? ' is-selected' : ''}`}
          data-settings-page={p.id}
          onClick={() => setPage(p.id)}
        >
          {p.label}
          {waiting.length === 0 ? null : <i className="ph ph-warning settings__attention" aria-hidden="true" title={waiting.map((w) => w.title).join('; ')} />}
        </DesignButton>
      </li>
    );
  };
  const matches = findSettings(query);
  const clearFind = () => { setQuery(''); search.current?.focus(); };
  const openMatch = (match: SettingMatch) => setPage(match.page, match);
  const openSetupItem = (id: SettingsPageId, label?: string) => {
    setPage(id, SETTINGS_INDEX.find((entry) => entry.page === id && entry.label === label));
  };

  return (
    <div className="settings">
      <nav className="settings__categories" aria-label="Settings categories">
        {/* PD-CONFIG-012 clause 6: the name of a setting finds the page that holds it. */}
        <div className="settings__find">
          <i className="ph ph-magnifying-glass" aria-hidden="true" />
          <DesignInput ref={search} className="input settings__find-input" type="search" aria-label="Find a setting" placeholder="Find a setting" value={query}
            onChange={(event) => { setJump(null); setQuery(event.currentTarget.value); }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Enter' && matches[0]) openMatch(matches[0]);
              if (event.key === 'Escape') clearFind();
              if (event.key === 'ArrowDown' && matches.length) {
                event.preventDefault();
                results.current?.querySelector('button')?.focus();
              }
            }} />
          {query && (
            <DesignButton type="button" className="btn btn-ghost btn-icon settings__clear-find" aria-label="Clear search" title="Clear search" onClick={clearFind}>
              <i className="ph ph-x" aria-hidden="true" />
            </DesignButton>
          )}
          <span className="visually-hidden" role="status">{matches.length > 0 ? `${matches.length} ${matches.length === 1 ? 'result' : 'results'}. Down arrow to browse.` : ''}</span>
        </div>
        {searching && (
          <ul ref={results} className="nav-list settings__found" aria-label="Settings found" data-testid="settings-found"
            onKeyDown={(event) => {
              if (event.key === 'Escape') clearFind();
              else if (event.key === 'ArrowUp' && event.target === event.currentTarget.querySelector('button')) {
                event.preventDefault();
                search.current?.focus();
              } else moveCategoryFocus(event);
            }}>
            {matches.length === 0
              ? <li className="text-secondary settings__found-none" role="status">No matching settings.</li>
              : matches.map((m) => (
                <li key={`${m.page}:${m.label}`}>
                  <DesignButton type="button" className="nav-list__item settings__found-item" onClick={() => openMatch(m)}>
                    {m.label}<span className="text-tertiary settings__found-page">{SETTINGS_PAGES.find((p) => p.id === m.page)!.label}</span>
                  </DesignButton>
                </li>
              ))}
          </ul>
        )}
        {/* PD-CONFIG-012: Setup, then four groups in run order, each named by its heading; a heading is not an option and takes no focus. */}
        <ul hidden={searching} className="nav-list nav-list--grouped" role="listbox" aria-label="Categories" onKeyDown={moveCategoryFocus}>
          {entry(SETTINGS_SETUP_PAGE)}
          {SETTINGS_PAGE_GROUPS.map((group) => (
            <li key={group.id} className="nav-list__group" role="group" aria-labelledby={`settings-group-${group.id}`} data-testid={`settings-group-${group.id}`}>
              <DesignSectionLabel id={`settings-group-${group.id}`} className="nav-list__heading">{group.label}</DesignSectionLabel>
              <ul className="nav-list" role="presentation">{group.pages.map(entry)}</ul>
            </li>
          ))}
        </ul>
      </nav>
      <section className="settings__body" aria-label={current.label} data-settings-page={pageId} {...(explain ? { 'data-explain': '' } : {})} {...layoutContractAttributes(SETTINGS_BODY_LAYOUT)}>
        <header className="settings__head">
          <h1 className="display">{current.label}</h1>
          {pageId === 'setup' ? null : (
            <DesignButton type="button" className="btn btn-ghost btn-icon settings__explain" aria-label="Show every explanation on this page" title="Show every explanation on this page" aria-pressed={explain} onClick={() => setExplain((v) => !v)}>
              <i className="ph ph-info" aria-hidden="true" />
            </DesignButton>
          )}
          {/* REQ-CONFIG-270: one bar, on every page, acting on the whole set of pending changes. */}
          {config && <SaveBar dirty={config.dirty} serviceAvailable={config.serviceAvailable} onSave={config.onSave} onDiscard={config.onDiscard} />}
        </header>
        <div className="settings__content" key={pageId} ref={content} {...layoutContractAttributes(SETTINGS_CONTENT_LAYOUT)}>
        {pageId === 'setup' ? (
          <SetupPage attention={attention} changed={changedFromDefaults(config?.snapshot ?? null)} counts={workspaceCounts({ config, mcp, skills, hooks })} onOpen={openSetupItem} />
        ) : pageId === 'models' && config ? page('solo', <ModelsSettings {...config} />)
        : pageId === 'personas' ? page('solo', (
          <div className="settings__section">
            {config ? <PersonasSettings {...config} /> : null}
            <h2 className="settings__heading" id="playbooks">Playbook catalogue</h2>
            <p className="text-secondary settings__lede">
              Every role's instructions carry a playbook of eight slots chosen by role, classified intent and model tier. This is the built-in catalogue —
              what an override in <code className="mono">playbooks/</code> (your global configuration directory or this workspace's <code className="mono">.rotaris/</code>) may re-word: a slot, a variant identifier, its text. An override may not add a slot or a variant.
            </p>
            {playbooks ? Object.entries(playbooks).map(([slot, variants]) => (
              // PD-CONFIG-011 (R-105): reference text, closed until asked for. Open, the eight slots stood 1 300 px under the
              // role table at 1400x900, each headed in the mono face at 24 px, larger than the view's own title.
              <details key={slot} className="playbooks__slot" aria-label={`Slot ${slot}`}>
                <summary><span className="mono">{slot}</span><span className="text-tertiary">{Object.keys(variants).length === 1 ? '1 variant' : `${Object.keys(variants).length} variants`}</span></summary>
                {Object.entries(variants).map(([variant, text]) => (
                  <div key={variant} className="playbooks__variant"><span className="mono text-secondary">{variant}</span><span>{text}</span></div>
                ))}
              </details>
            )) : <p className="text-secondary">Reading the catalogue…</p>}
          </div>
        ))
        : pageId === 'instructions' ? page('section',
          <InstructionsFlow
            snapshot={config?.snapshot ?? null}
            workspace={workspace}
            {...instructions}
            skills={skills ? <SkillsSettings {...skills} workspace={workspace} /> : null}
          />
        )
        : pageId === 'initialization' ? page('solo', <div className="settings__section">{projectInit ? <ProjectInitSettings {...projectInit} /> : <p className="text-secondary">Open a workspace first.</p>}</div>)
        : pageId === 'delegation' && config ? page('solo', <RuntimeSettings {...config} part="delegation" />)
        : pageId === 'permissions' && config ? page('solo', <PermissionsSettings {...config} />)
        : pageId === 'tools' ? page('section', <>
          {/* PD-CONFIG-019 (R-157): the board opens the page — the chosen persona's tool list over the shelf of public
              names, the one add/remove act through the pending store, and the run's policy read at every card. The
              page's own surfaces stand beneath it, unmoved. */}
          {config ? <ToolsBoard snapshot={config.snapshot} pending={config.pending} onChange={config.onChange} serverNames={mcp ? (mcp.listing?.rows.map((row) => row.name) ?? null) : null} /> : null}
          {mcp ? <McpSettings {...mcp} /> : null}
          {hooks ? <HooksSettings {...hooks} /> : null}
          <div className="settings__section" id="plugins">
            <SettingsTitle>Plugins</SettingsTitle>
            {/* Plugins says what it is waiting for, because it is not waiting to be drawn. */}
            <p className="text-secondary settings__lede">This build loads no tool plugins yet. The inventory lists what the host process would load, so it appears with the plugin loader — a list of files nothing can load would say less than nothing.</p>
          </div>
        </>)
        : pageId === 'review' && config ? page('solo', <ReviewSettings {...config} />)
        : pageId === 'store' ? page('solo', (
          <SessionStoreSettings
            workspace={workspace}
            config={config}
            storeStatus={storeStatus}
            discoverySummary={discoverySummary}
            storeHeld={storeHeld}
            runActive={runActive}
            busyAction={busyAction}
            message={message}
            onBackup={() => { void act('backup'); }}
            onRestore={() => { void act('restore'); }}
            onEstablishStore={onEstablishStore ? () => { void act('establish'); } : undefined}
          />
        ))
        : pageId === 'traceability' ? page('solo', <div className="settings__section">{traceability ? <TraceabilitySettings {...traceability} /> : <p className="text-secondary">Open a workspace first.</p>}</div>)
        : pageId === 'appearance' ? page('section', appearance
          // PD-SHELL-021 (R-150): the page delegates — the bands, the theme plates and the panel reset are
          // `AppearanceSettings`'s, and this view holds none of them. A window with no appearance data (a harness that
          // mounts the view alone) says so rather than drawing controls that could not act (REQ-CONFIG-424).
          ? <AppearanceSettings {...appearance} display={display} config={config} />
          : <div className="settings__section"><p className="text-secondary">The appearance preferences belong to this window's host and were not handed to it.</p></div>)
        : pageId === 'about' && about ? page('solo', <AboutSettings {...about} />)
        : <p className="text-secondary">{config?.loading ? 'Reading the configuration…' : config?.error ?? 'No configuration service.'}</p>}
        </div>
      </section>
    </div>
  );
}

export { CATEGORY_PAGE, findSettings, SETTINGS_INDEX, SETTINGS_PAGE_GROUPS, SETTINGS_PAGES, SETTINGS_SETUP_PAGE, settingsPageFor, type SettingsPageId } from './settings/pages.js';
