/**
 * PD-CONFIG-012 (R-105): the Settings view's pages. Setup stands first and alone; fifteen pages follow under four
 * headings, in the order a run meets what they hold — what an agent is given before it starts, what it may do while it
 * runs, what is kept and checked once it has ended — and then what belongs to this application and not to the workspace.
 *
 * REQ-CONFIG-269's thirteen category identifiers stay the vocabulary a notice, a command or a stored preference
 * addresses Settings by: each names the page that holds what the category held (`CATEGORY_PAGE`).
 */
export const SETTINGS_SETUP_PAGE = { id: 'setup', label: 'Setup' } as const;
export const SETTINGS_PAGE_GROUPS = [
  { id: 'before', label: 'Before a run', pages: [
    { id: 'models', label: 'Models' },
    { id: 'personas', label: 'Personas' },
    { id: 'instructions', label: 'Instructions' },
    { id: 'initialization', label: 'Initialization' },
  ] },
  { id: 'during', label: 'While it runs', pages: [
    { id: 'runs', label: 'Runs' },
    { id: 'delegation', label: 'Delegation' },
    { id: 'permissions', label: 'Permissions' },
    { id: 'tools', label: 'Tools' },
    { id: 'mcp', label: 'MCP servers' },
    { id: 'hooks', label: 'Hooks' },
  ] },
  { id: 'after', label: 'After it ends', pages: [
    { id: 'review', label: 'Review' },
    { id: 'store', label: 'Session store' },
    { id: 'traceability', label: 'Traceability' },
  ] },
  { id: 'application', label: 'This application', pages: [
    { id: 'appearance', label: 'Appearance' },
    { id: 'about', label: 'About' },
  ] },
] as const;
export type SettingsPageId = typeof SETTINGS_SETUP_PAGE.id | (typeof SETTINGS_PAGE_GROUPS)[number]['pages'][number]['id'];
/** Setup, then the fifteen pages in their order, the groups flattened. */
export const SETTINGS_PAGES: readonly { readonly id: SettingsPageId; readonly label: string }[] = [SETTINGS_SETUP_PAGE, ...SETTINGS_PAGE_GROUPS.flatMap((group) => [...group.pages])];

/** The page that holds what each of REQ-CONFIG-269's categories held. */
export const CATEGORY_PAGE = {
  models: 'models', personas: 'personas', runtime: 'delegation', interface: 'appearance', display: 'appearance',
  skills: 'instructions', instructions: 'instructions', hooks: 'hooks', mcp: 'mcp', plugins: 'tools', tools: 'tools',
  project: 'store', about: 'about',
} as const satisfies Readonly<Record<string, SettingsPageId>>;

/** A page identifier or a category identifier, as the page it opens; `null` for anything else. */
export function settingsPageFor(address: string | null | undefined): SettingsPageId | null {
  if (address == null) return null;
  if (SETTINGS_PAGES.some((p) => p.id === address)) return address as SettingsPageId;
  return (CATEGORY_PAGE as Readonly<Record<string, SettingsPageId>>)[address] ?? null;
}

/** PD-CONFIG-012 §6. Targets are scoped to the page. A conditional row can be absent. */
export interface SettingMatch {
  readonly label: string;
  readonly page: SettingsPageId;
  readonly target?: string;
}

export const SETTINGS_INDEX: readonly SettingMatch[] = [
  { label: 'Run profiles', page: 'models', target: '.settings__profiles' }, // PD-CONFIG-021
  { label: 'Providers', page: 'models', target: '[data-providers]' },
  { label: 'Add endpoint', page: 'models', target: '[data-action="add-endpoint"]' },
  { label: 'Model slots', page: 'models', target: '.settings__slots' },
  { label: 'Reasoning strength', page: 'models', target: '.settings__slots' },
  { label: 'Dictation', page: 'models', target: '[aria-label="Dictation"]' },
  // PD-CONFIG-020 clause 1: each slot by its name.
  { label: 'Large tier', page: 'models', target: '[data-slot="large_model"]' },
  { label: 'Medium tier', page: 'models', target: '[data-slot="medium_model"]' },
  { label: 'Small tier', page: 'models', target: '[data-slot="small_model"]' },
  { label: 'Fallback model', page: 'models', target: '[data-slot="fallback_model"]' },
  { label: 'Summary model', page: 'models', target: '[data-slot="default_summary_model"]' },
  { label: 'Improvement analysis model', page: 'models', target: '[data-slot="improvement_collector_model"]' },
  { label: 'Retrospective model', page: 'models', target: '[data-slot="retrospective_model"]' },
  { label: 'Advisor model', page: 'models', target: '[data-slot="advisor_model"]' },
  { label: 'Personas', page: 'personas' },
  { label: 'Edit scope', page: 'personas', target: '#persona-scope' },
  { label: 'Playbook catalogue', page: 'instructions', target: '#playbooks' }, // PD-CONFIG-011 revision 2 §3
  { label: 'Instructions', page: 'instructions' },
  { label: 'Portable skills', page: 'instructions', target: '[data-stage="skills"]' },
  { label: 'Enable skills', page: 'instructions', target: '[data-stage="skills"]' },
  { label: 'Project initialization', page: 'initialization' },
  // PD-WORKSPACE-013 revision 2: the setup's restart lives on MCP servers alone.
  { label: 'Set up again', page: 'mcp', target: '[data-mcp-setup]' },
  { label: 'Delegation strategy', page: 'delegation', target: '#strategy' },
  { label: 'Who may delegate', page: 'delegation', target: '[data-delegation-roster]' },
  { label: 'Money slider', page: 'runs', target: '#money-default' },
  { label: 'Run-start mode', page: 'runs', target: '#run-start-mode' },
  { label: 'Depth cap', page: 'delegation', target: '#max-depth' },
  { label: 'Fan-out limit', page: 'delegation', target: '#max-active' },
  { label: 'Per-agent timeout', page: 'delegation', target: '#child-timeout' },
  { label: 'Iteration cap', page: 'runs', target: '#iterations' },
  { label: 'Context size', page: 'runs', target: '#context-size' },
  { label: 'Compression threshold', page: 'runs', target: '#threshold' },
  { label: 'Circuit breaker', page: 'runs', target: '#cb-label' },
  { label: 'Progress review', page: 'runs', target: '#cb-review-mode' },
  { label: 'Review model', page: 'runs', target: '#cb-review-model' },
  { label: 'Redirect limit', page: 'runs', target: '#cb-redirects' },
  { label: 'After the redirect limit', page: 'runs', target: '#cb-escalation' },
  { label: 'Advisor', page: 'runs', target: '#advisor-label' },
  { label: 'Keep going', page: 'runs', target: '#keep-going-label' },
  { label: 'Memory diagnostics', page: 'runs', target: '#diagnostics-label' },
  { label: 'Roles and their permissions', page: 'permissions' },
  { label: 'Permission mode', page: 'permissions', target: '[aria-label^="Permission mode,"]' },
  { label: 'Allow outside workspace', page: 'permissions', target: '#outside-label' },
  { label: 'Sandbox mode', page: 'permissions', target: '#sandbox-mode' },
  { label: 'Writable roots', page: 'permissions', target: '#sandbox-writable-roots-entry' },
  { label: 'Allow network in sandbox', page: 'permissions', target: '#sandbox-network-label' },
  { label: 'Egress policy', page: 'permissions', target: '#egress-policy' },
  { label: 'Allowed hosts', page: 'permissions', target: '#network-allowed-hosts-entry' },
  { label: 'Denied hosts', page: 'permissions', target: '#network-denied-hosts-entry' },
  { label: 'MCP Servers', page: 'mcp', target: '[data-mcp-servers]' },
  { label: 'Web search', page: 'mcp', target: '[data-mcp-websearch-setup]' },
  { label: 'Code intelligence', page: 'mcp', target: '[data-mcp-setup]' },
  { label: 'External agents', page: 'mcp', target: '[data-mcp-inbound]' },
  { label: 'Agent Client Protocol (ACP)', page: 'mcp', target: '[data-mcp-acp]' },
  { label: 'Stored secrets', page: 'mcp', target: '[data-mcp-secrets]' },
  { label: 'Hooks', page: 'hooks' },
  { label: 'Tools', page: 'tools' },
  { label: 'Plugins', page: 'tools', target: '#plugins' },
  // PD-CONFIG-018: checks, judgments and gates.
  { label: 'Checks', page: 'review' },
  { label: 'Completion gate', page: 'review', target: '#review-gate-completion' },
  { label: 'Suite budget', page: 'review', target: '#review-suite-timeout' },
  { label: 'Suite authoring', page: 'review', target: '#review-author-gate' },
  { label: 'Probe budget', page: 'review', target: '#review-probe-timeout' },
  { label: 'Repair passes', page: 'review', target: '#review-max-repair-attempts' },
  { label: 'Calibrate the gate', page: 'review', target: '#review-calibration' },
  { label: 'Improvement loop', page: 'review', target: '#improvement-label' },
  { label: 'Improvement analysis timeout', page: 'review', target: '#improvement-timeout' },
  { label: 'Automatic checkpoints', page: 'store', target: '[data-store-rule="checkpoints.enabled"]' },
  { label: 'Checkpoints per session', page: 'store', target: '#store-max-checkpoints' },
  { label: 'Include untracked files', page: 'store', target: '[data-store-rule="checkpoints.include_untracked"]' },
  { label: 'Worktree storage folder', page: 'store', target: '#store-worktree-subpath' },
  { label: 'Events per session', page: 'store', target: '#store-event-retention' },
  { label: 'Session log verbosity', page: 'store', target: '#store-log-level' },
  { label: 'Back up session store', page: 'store', target: '[data-store-action="backup"]' },
  { label: 'Restore session store', page: 'store', target: '[data-store-action="restore"]' },
  { label: 'Store recovery', page: 'store', target: '[data-store-binding="recovery"]' },
  { label: 'Workspace identity', page: 'store', target: '[data-store-binding="identity"]' },
  { label: 'Discovery snapshot', page: 'store', target: '[data-store-binding="discovery"]' },
  { label: 'Requirement traceability', page: 'traceability' },
  // PD-SHELL-021: appearance bands.
  { label: 'Theme', page: 'appearance', target: '[data-band="themes"]' },
  { label: 'Reduce motion', page: 'appearance', target: '#reduce-motion-label' },
  { label: 'Agent pop-out', page: 'appearance', target: '#agent-pop-out-label' },
  { label: 'Reset panel sizes', page: 'appearance', target: '#reset-panel-sizes' },
  { label: 'Auto-collapse older tool outputs', page: 'appearance', target: '#auto-collapse-tools-label' },
  { label: 'Group consecutive tool calls', page: 'appearance', target: '#group-tools-label' },
  { label: 'Show reasoning bodies', page: 'appearance', target: '#show-reasoning-label' },
  { label: 'Show tool results', page: 'appearance', target: '#show-tool-results-label' },
  { label: 'Result lines', page: 'appearance', target: '#tool-result-lines' },
  { label: 'Show tool inputs', page: 'appearance', target: '#show-tool-inputs-label' },
  { label: 'Input lines', page: 'appearance', target: '#tool-input-lines' },
  { label: 'Open the terminal window when a command starts', page: 'appearance', target: '#terminal-popout-label' },
  { label: 'Prompt to delete worktrees after merge', page: 'appearance', target: '#worktree-cleanup-prompt-label' },
  { label: 'Version', page: 'about', target: '#about-product-heading' },
  { label: 'Updates', page: 'about', target: '#about-updates-heading' },
  { label: 'Legal documents', page: 'about', target: '#about-legal-heading' },
  { label: 'Licensing', page: 'about', target: '#about-licensing-heading' },
  { label: 'Diagnostics', page: 'about', target: '#about-diagnostics-heading' },
  { label: 'Capture level', page: 'about', target: '#diagnostics-level-label' },
  { label: 'Capture diagnostics', page: 'about', target: '#about-diagnostics-heading' },
  { label: 'Network activity', page: 'about', target: '#about-network-heading' },
];

/** Prefer an exact name, then a prefix, then words anywhere in the name. */
export function findSettings(query: string): readonly SettingMatch[] {
  const term = query.trim().toLowerCase();
  if (!term) return [];
  const words = term.split(/\s+/);
  const rank = ({ label }: SettingMatch) => label.toLowerCase() === term ? 0 : label.toLowerCase().startsWith(term) ? 1 : 2;
  return SETTINGS_INDEX.filter(({ label }) => words.every((word) => label.toLowerCase().includes(word)))
    .sort((a, b) => rank(a) - rank(b)).slice(0, 8);
}
