#!/usr/bin/env node
// @ts-check
// Path → area map for the local verification planner. An area is one of the planner's own groups
// of the proof suite (finer than the proof registry's, `docs/proofs/README.md`): a match takes the
// **complete** suite, not the one script named after the file. An unmapped path is not "no proofs" —
// the planner requires explicit review (AGENTS.md, "run the whole suite a part touches").
//
// This file holds paths, titles and architecture views. WHICH proofs form an area's suite, and which
// proofs are never scheduled, is the proof registry's (`tools/proof-registry/registry.mjs`:
// `PLAN_GROUPS`, `MANUAL_ONLY`), so no proof id is written here.
//
// Longest matching `paths` entry wins. A proof-script filename still adds that
// one proof on top. `live-run` and `slice-proof` carry a `manual` field in the registry, and the
// planner never schedules them automatically.
import { MANUAL_ONLY, PLAN_GROUPS } from '../proof-registry/registry.mjs';

/**
 * @typedef {{
 *   title: string,
 *   proofs: readonly string[],
 *   views: string[],
 *   neighbors?: string[],
 * }} Area
 */

/**
 * @typedef {{
 *   paths: string[],
 *   areas?: string[],
 *   proofs?: string[],
 *   views?: string[],
 *   review?: string,
 *   notes?: string[],
 * }} Rule
 */

/** @type {Readonly<Record<string, Area>>} */
export const AREAS = Object.freeze({
  run: {
    title: 'The run',
    proofs: PLAN_GROUPS.run,
    views: [
      'docs/architecture/views/03-runtime-view.md',
      'docs/architecture/views/05-state-ownership.md',
    ],
  },
  tools: {
    title: 'Tools',
    proofs: PLAN_GROUPS.tools,
    views: [
      'docs/architecture/views/04-seams.md',
      'docs/architecture/views/02-process-view.md',
    ],
  },
  configStartup: {
    title: 'Configuration and startup',
    proofs: PLAN_GROUPS.configStartup,
    views: [
      'docs/architecture/views/06-sequences.md',
      'docs/architecture/views/04-seams.md',
    ],
  },
  transcript: {
    title: 'Transcript',
    proofs: PLAN_GROUPS.transcript,
    views: ['docs/architecture/views/04-seams.md'],
  },
  composer: {
    title: 'Composer',
    proofs: PLAN_GROUPS.composer,
    views: ['docs/architecture/views/04-seams.md'],
  },
  palette: {
    title: 'Command palette',
    proofs: PLAN_GROUPS.palette,
    views: ['docs/architecture/views/04-seams.md'],
  },
  notice: {
    title: 'Notices',
    proofs: PLAN_GROUPS.notice,
    views: ['docs/architecture/views/04-seams.md'],
  },
  library: {
    title: 'Library',
    proofs: PLAN_GROUPS.library,
    views: ['docs/architecture/views/04-seams.md'],
  },
  // PD-MONITOR-009: the area keeps its name, the proof's; what it measures stands on the Overview since PD-SHELL-015.
  mission: {
    title: 'Delegation graph and agent table (the Overview\'s cards, the Mission view\'s until PD-SHELL-015)',
    proofs: PLAN_GROUPS.mission,
    views: ['docs/architecture/views/04-seams.md'],
  },
  git: {
    title: 'Git view',
    proofs: PLAN_GROUPS.git,
    views: ['docs/architecture/views/04-seams.md'],
  },
  terminal: {
    title: 'Terminal',
    proofs: PLAN_GROUPS.terminal,
    views: ['docs/architecture/views/04-seams.md'],
  },
  themeLayout: {
    title: 'Theme and layout',
    proofs: PLAN_GROUPS.themeLayout,
    views: [
      'docs/architecture/views/04-seams.md',
      'docs/design/README.md',
    ],
  },
  overview: {
    title: 'Overview',
    proofs: PLAN_GROUPS.overview,
    views: ['docs/architecture/views/04-seams.md'],
  },
  requirements: {
    title: 'Requirements',
    proofs: PLAN_GROUPS.requirements,
    views: ['docs/architecture/views/06-sequences.md'],
  },
  record: {
    title: 'The record itself',
    proofs: PLAN_GROUPS.record,
    views: [],
  },
  driver: {
    title: 'Driver seam',
    proofs: PLAN_GROUPS.driver,
    views: [],
  },
  acp: {
    title: 'The ACP surface (PD-MCP-006, ADR-0069)',
    proofs: PLAN_GROUPS.acp,
    views: ['docs/architecture/views/02-process-view.md', 'docs/architecture/views/05-state-ownership.md'],
  },
  // The verification path itself: a change to it is measured by the very path that changed, end to end.
  tooling: {
    title: 'Proof tooling (the planner, the registry, the runner and CI\'s workflow)',
    proofs: PLAN_GROUPS.tooling,
    views: ['docs/architecture/views/01-component-view.md'],
  },
  known: {
    title: 'Known, no proof suite',
    proofs: PLAN_GROUPS.known,
    views: [],
  },
});

/** Never scheduled by the planner: the registry's `manual` entries. AGENTS.md: live-run is never automatic. */
export const NEVER_AUTOMATIC = MANUAL_ONLY;

/**
 * Longest `paths` match wins. `review` means the path is classified and still
 * needs a person (or agent) to name the proofs — it is not unknown, and it is
 * not a licence to skip.
 *
 * @type {readonly Rule[]}
 */
export const RULES = Object.freeze([
  // --- composition roots: run-host ---
  { paths: ['apps/desktop/src/run-host/dispatch'], areas: ['run', 'tools'],
    review: 'run-host dispatch is a shared seam — both The run and Tools suites, and name anything else the kind reaches' },
  { paths: ['apps/desktop/src/run-host/loop', 'apps/desktop/src/run-host/host', 'apps/desktop/src/run-host/launch',
    'apps/desktop/src/run-host/intent', 'apps/desktop/src/run-host/session-actions', 'apps/desktop/src/run-host/session-roots'],
    areas: ['run'] },
  { paths: ['apps/desktop/src/run-host/tools', 'apps/desktop/src/run-host/mcp', 'apps/desktop/src/run-host/code-intelligence-launch',
    'apps/desktop/src/run-host/skills', 'apps/desktop/src/run-host/throw-on-abort'], areas: ['tools'] },
  { paths: ['apps/desktop/src/run-host/terminal'], areas: ['terminal', 'tools'] },
  { paths: ['apps/desktop/src/run-host/hooks'], areas: ['notice', 'configStartup'] },
  { paths: ['apps/desktop/src/run-host/configuration'], areas: ['configStartup'] },
  { paths: ['apps/desktop/src/run-host/checkpoints'], areas: ['run'] },
  { paths: ['apps/desktop/src/run-host/improvement-capture'], areas: ['library'] },
  { paths: ['apps/desktop/src/run-host/scripted-client'],
    proofs: ['checkpoint-proof', 'artifacts-proof', 'continuation-proof', 'plan-gate-proof', 'resilience-proof', 'sessions-proof'],
    notes: ['`fresh:` and `lastUser` only: the resumed new-run script and the continuation payload after carried history.'] },
  { paths: ['apps/desktop/src/run-host/'], areas: ['run'] },

  // --- composition roots: main ---
  // PD-MCP-007: the inbound listener and its coordinator drive the same run and composer controls.
  { paths: ['apps/desktop/src/inbound-listener/', 'apps/desktop/src/main/inbound-'], areas: ['configStartup', 'composer', 'run', 'tools'] },
  { paths: ['apps/desktop/src/main/driver', 'apps/desktop/scripts/drive.mjs'], areas: ['driver'] },
  // PD-MCP-006 / ADR-0069: the ACP surface end to end — the bridge, the endpoint process, the coordinator, the wire, the
  // owner-private record and the bounded framing — is measured by one proof that drives the built app through a real client.
  { paths: ['apps/desktop/src/main/acp/', 'apps/desktop/src/main/acp-bridge', 'apps/desktop/src/main/acp-sessions', 'apps/desktop/src/main/acp-surface',
    'apps/desktop/src/main/commands/acp', 'apps/desktop/src/acp-endpoint/', 'packages/contracts/src/acp', 'packages/contracts/src/acp-link',
    'packages/platform/src/acp-endpoint', 'packages/kernel/src/line-framer', 'apps/desktop/scripts/acp-proof.mjs', 'apps/desktop/scripts/acp-host.sh'], areas: ['acp'] },
  { paths: ['apps/desktop/src/main/dictation/', 'apps/desktop/src/main/permissions', 'apps/desktop/src/renderer/dictation-capture.ts', 'packages/ui/src/dictation', 'packages/ui/src/DictationControl'], areas: ['composer'] },
  { paths: ['apps/desktop/src/main/updater/'], areas: ['configStartup'] },
  { paths: ['apps/desktop/src/main/initialization'], areas: ['configStartup'] },
  { paths: ['apps/desktop/src/main/store-resolution', 'apps/desktop/src/main/store-notice'], areas: ['run'] },
  { paths: ['apps/desktop/src/main/notices', 'apps/desktop/src/main/notice-recovery', 'apps/desktop/src/main/config-fatal-notice',
    'apps/desktop/src/main/hooks-review-notice', 'apps/desktop/src/main/run-notice', 'apps/desktop/src/main/run-failure-notice',
    'apps/desktop/src/main/improvement-notice'], areas: ['notice'] },
  { paths: ['apps/desktop/src/main/auth-recovery', 'apps/desktop/src/main/auth-fallback', 'apps/desktop/src/main/failure-class'],
    areas: ['run'] },
  { paths: ['apps/desktop/src/main/close-confirmation', 'apps/desktop/src/main/exit', 'apps/desktop/src/main/main-windows',
    'apps/desktop/src/main/windows'], areas: ['configStartup', 'run'] },
  { paths: ['apps/desktop/src/main/terminal'], areas: ['terminal'] },
  { paths: ['apps/desktop/src/main/library', 'apps/desktop/src/main/improvements', 'apps/desktop/src/main/improvement-export'],
    areas: ['library'] },
  { paths: ['apps/desktop/src/main/requirements'], areas: ['requirements'] },
  // PD-NOTIFY-002 clause 13, read over the Git, Library and checkpoint commands: which successes are no notice.
  { paths: ['apps/desktop/src/main/commands/routine-success.test.ts'], areas: ['git', 'library', 'notice', 'run'] },
  { paths: ['apps/desktop/src/main/commands/'],
    views: ['docs/architecture/views/04-seams.md'],
    review: 'a renderer command (04-seams §1) — name the proofs the kind belongs to' },
  { paths: ['apps/desktop/src/main/index.ts'],
    review: 'main\'s runCommand table is a shared seam — name the proofs the handler reaches' },
  { paths: ['apps/desktop/src/main/'], areas: ['configStartup'] },

  // --- composition roots: renderer / preload ---
  { paths: ['apps/desktop/src/preload/'],
    views: ['docs/architecture/views/04-seams.md', 'docs/architecture/views/02-process-view.md'],
    review: 'the frozen bridge — a channel (04-seams §2) needs the process view updated in the same commit' },
  { paths: ['apps/desktop/src/renderer/windows.tsx'],
    review: 'every non-main window role — name the surface suites the role draws' },
  { paths: ['apps/desktop/src/renderer/main.tsx'],
    views: ['docs/architecture/views/04-seams.md'],
    review: 'the main window composition root — name the surface suites this file draws' },
  { paths: ['apps/desktop/src/renderer/session-actions'], areas: ['run', 'composer'] },
  { paths: ['apps/desktop/src/renderer/session-view'], areas: ['transcript', 'mission'] },
  { paths: ['apps/desktop/src/renderer/shell'],
    views: ['docs/architecture/views/04-seams.md'],
    review: 'the window\'s replica, stacks, terminal registry and session gestures — name the surface suites this file reaches' },
  { paths: ['apps/desktop/src/renderer/display-prefs', 'apps/desktop/src/renderer/design.css'],
    areas: ['themeLayout'] },
  { paths: ['apps/desktop/src/renderer/notice-'], areas: ['notice'] },
  // PD-CONFIG-021: what the composer's chips, the Overview, a persona window and the status strip read the next run from.
  { paths: ['apps/desktop/src/renderer/next-run'], areas: ['composer', 'run', 'overview', 'mission', 'themeLayout'] },
  // PD-CONFIG-021: Settings' reading of a run profile, held to the loader's.
  { paths: ['apps/desktop/src/renderer/profile-view-parity'], areas: ['configStartup'] },
  { paths: ['apps/desktop/src/renderer/guard-question'], areas: ['configStartup'] },
  { paths: ['apps/desktop/src/renderer/'],
    review: 'renderer composition root — name the surface suites this file draws' },

  // --- composition roots: workspace-service ---
  { paths: ['apps/desktop/src/workspace-service/delivery', 'apps/desktop/src/workspace-service/traceability'],
    areas: ['requirements'] },
  { paths: ['apps/desktop/src/workspace-service/store-'], areas: ['run'] },
  { paths: ['apps/desktop/src/workspace-service/improvements', 'apps/desktop/src/workspace-service/prompts'],
    areas: ['library'] },
  { paths: ['apps/desktop/src/workspace-service/'], areas: ['configStartup'] },

  // --- engine ---
  { paths: ['packages/engine/src/artifacts/'], areas: ['library', 'tools'] },
  { paths: ['packages/engine/src/children/'], areas: ['run'] },
  { paths: ['packages/engine/src/improvements/'], areas: ['library'] },
  { paths: ['packages/engine/src/intent/'], areas: ['run'] },
  { paths: ['packages/engine/src/playbooks/'], areas: ['run'] },
  { paths: ['packages/engine/src/run/todo'], areas: ['run'], proofs: ['todo-proof'] },
  { paths: ['packages/engine/src/run/chat-controls'], areas: ['run'], proofs: ['chat-controls-proof'] },
  { paths: ['packages/engine/src/run/'], areas: ['run'] },
  { paths: ['packages/engine/src/attachments'], areas: ['tools'] },
  { paths: ['packages/engine/src/todo-view'], areas: ['tools'], proofs: ['todo-proof'] },
  { paths: ['packages/engine/src/sessions', 'packages/engine/src/session-', 'packages/engine/src/projection-'],
    areas: ['run'] },
  { paths: ['packages/engine/src/checkpoint-port'], areas: ['run'] },
  { paths: ['packages/engine/src/autopsy'], areas: ['known'],
    notes: ['autopsy is the live-run reader; a change here is not a product proof'] },
  { paths: ['packages/engine/'], areas: ['run'] },

  // --- tools / mcp / hooks / model ---
  { paths: ['packages/agent-tools/src/terminal/'], areas: ['terminal', 'tools'] },
  { paths: ['packages/agent-tools/src/confinement/'], areas: ['tools'] },
  { paths: ['packages/agent-tools/'], areas: ['tools'] },
  { paths: ['packages/mcp/'], areas: ['tools'] },
  { paths: ['packages/hooks/'], areas: ['notice', 'configStartup'] },
  { paths: ['packages/model/'], areas: ['run'] },

  // --- config / platform / shell / providers ---
  { paths: ['packages/config/src/skills/'], areas: ['tools'] },
  { paths: ['packages/config/src/init/'], areas: ['configStartup'] },
  { paths: ['packages/config/src/instructions'], areas: ['tools'] },
  { paths: ['packages/config/'], areas: ['configStartup'] },
  { paths: ['packages/platform/'], areas: ['configStartup'] },
  { paths: ['packages/shell/'], areas: ['configStartup'] },
  { paths: ['packages/providers/'], areas: ['run', 'configStartup'] },

  // --- store / workspace ---
  { paths: ['packages/store/src/schema.ts'], areas: ['run'],
    views: ['docs/architecture/views/04-seams.md'],
    review: 'a store table or column (04-seams §3) — update the view in the same commit' },
  { paths: ['packages/store/'], areas: ['run'] },
  { paths: ['packages/workspace/src/git/'], areas: ['git', 'run'] },
  { paths: ['packages/workspace/src/traceability/', 'packages/workspace/src/delivery/'], areas: ['requirements'] },
  { paths: ['packages/workspace/src/improvements/'], areas: ['library'] },
  { paths: ['packages/workspace/src/restore'], areas: ['run'] },
  { paths: ['packages/workspace/'], areas: ['configStartup'] },

  // --- contracts (shared seam; most files still name an area) ---
  { paths: ['packages/contracts/src/commands'],
    views: ['docs/architecture/views/04-seams.md'],
    review: 'a renderer command (04-seams §1) — name the proofs the kind belongs to' },
  { paths: ['packages/contracts/src/channels'],
    views: ['docs/architecture/views/04-seams.md', 'docs/architecture/views/02-process-view.md'],
    review: 'a main → renderer channel (04-seams §2)' },
  { paths: ['packages/contracts/src/process-protocol'],
    views: ['docs/architecture/views/02-process-view.md'],
    review: 'what crosses a process boundary' },
  { paths: ['packages/contracts/src/side-chat'], areas: ['composer', 'run', 'driver'] },
  { paths: ['packages/contracts/src/tools'], areas: ['tools'] },
  { paths: ['packages/contracts/src/notices'], areas: ['notice'] },
  { paths: ['packages/contracts/src/config'], areas: ['configStartup'] },
  { paths: ['packages/contracts/src/control', 'packages/contracts/src/children', 'packages/contracts/src/checkpoints',
    'packages/contracts/src/intent', 'packages/contracts/src/status'], areas: ['run'] },
  { paths: ['packages/contracts/src/git'], areas: ['git'] },
  { paths: ['packages/contracts/src/requirements'], areas: ['requirements'] },
  { paths: ['packages/contracts/src/library', 'packages/contracts/src/artifacts', 'packages/contracts/src/improvements'],
    areas: ['library'] },
  { paths: ['packages/contracts/src/mcp', 'packages/contracts/src/skills', 'packages/contracts/src/confinement'],
    areas: ['tools'] },
  { paths: ['packages/contracts/src/terminal'], areas: ['terminal'] },
  { paths: ['packages/contracts/src/hooks'], areas: ['notice'] },
  { paths: ['packages/contracts/src/providers', 'packages/contracts/src/auth-recovery', 'packages/contracts/src/reauth'],
    areas: ['run'] },
  { paths: ['packages/contracts/src/initialization'], areas: ['configStartup'] },
  // PD-CONFIG-015 revision 2: the comparison of the permission modes, from the gate's rules to the page that draws it; and
  // PD-CONFIG-017 revision 2: which instruction files count, the rule the page and a run's instruction loading share.
  { paths: ['packages/contracts/src/permissions', 'apps/desktop/src/main/commands/permissions', 'packages/contracts/src/instruction-files'],
    areas: ['configStartup', 'tools'] },
  // PD-ORCH-026: the slider feeds the run budget, settings and the composer's layout-proof preview.
  // PD-MONITOR-014: chosen in the composer and in Settings, obeyed by every run, measured by the Overview's and the agents' meters.
  { paths: ['packages/contracts/src/context-size', 'packages/ui/src/context-size'], areas: ['composer', 'configStartup', 'run', 'overview', 'mission'] },
  { paths: ['packages/contracts/src/money-slider', 'packages/ui/src/MoneySlider', 'packages/ui/src/money-slider'],
    areas: ['run', 'configStartup', 'composer', 'themeLayout'] },
  { paths: ['packages/contracts/src/slash'], areas: ['composer'] },
  // PD-CONFIG-021: a composer choice over a run profile, carried by a start and held by the run host for a resting session.
  { paths: ['packages/contracts/src/run-overrides', 'packages/ui/src/run-profile-chips.test.ts'], areas: ['composer', 'run'] },
  { paths: ['packages/contracts/src/theme/'], areas: ['themeLayout'] },
  // R-135: the inbound ledger test checks the exposed session start fields (PD-CONFIG-021).
  { paths: ['packages/contracts/src/inbound-ledger.test.ts'], areas: ['acp', 'tools', 'run'] },
  { paths: ['packages/contracts/src/index.ts'],
    review: 'the contracts barrel is a shared seam — name the proofs the exported type belongs to' },
  { paths: ['packages/contracts/'],
    review: 'contracts is a shared seam — name the proofs the types belong to' },

  // --- kernel ---
  { paths: ['packages/kernel/'], areas: ['known'] },
  // PD-SHELL-024: the words every surface draws, so a message changed here is read by every suite that drives a window.
  { paths: ['packages/i18n/', 'packages/ui/src/i18n', 'packages/ui/src/state-words', 'packages/contracts/src/host-text', 'tools/host-text.test.ts'],
    areas: ['composer', 'configStartup', 'driver', 'git', 'library', 'mission', 'notice', 'overview', 'palette', 'requirements', 'run', 'terminal', 'themeLayout', 'tools', 'transcript'] },

  // --- ui / ui-core ---
  { paths: ['packages/ui/src/design-system/'], areas: ['themeLayout'],
    review: 'shared visual language — name the surface proofs the tokens reach' },
  { paths: ['packages/ui/src/transcript/'], areas: ['transcript'] },
  { paths: ['packages/ui/src/RowProof', 'packages/ui/src/rows.test'], areas: ['transcript'] },
  { paths: ['packages/ui/src/composer', 'packages/ui/src/continue-action.test.ts', 'packages/ui/src/caret-lines', 'packages/ui/src/RunHeader'], areas: ['composer'] },
  { paths: ['packages/ui/src/slash/'], areas: ['composer'] },
  { paths: ['packages/ui/src/commands/'], areas: ['palette'] },
  { paths: ['packages/ui/src/Notice', 'packages/ui/src/Acknowledgements', 'packages/ui/src/acknowledgements',
    'packages/ui/src/NotificationBell', 'packages/ui/src/notification-bell'], areas: ['notice'] },
  // The updater's indicator in the title bar, beside the bell its notice is an entry of (PD-SHELL-018).
  { paths: ['packages/ui/src/UpdateIndicator', 'packages/ui/src/update-indicator'], areas: ['configStartup', 'notice'] },
  { paths: ['packages/ui/src/library/'], areas: ['library'] },
  { paths: ['packages/ui/src/ImprovementActivity', 'packages/ui/src/improvement-activity', 'packages/ui/src/ArtifactLinks'],
    areas: ['library'] },
  { paths: ['packages/ui/src/markdown/'], areas: ['library', 'transcript'] },
  { paths: ['packages/ui/src/DelegationCards', 'packages/ui/src/AgentTree', 'packages/ui/src/AgentTable',
    'packages/ui/src/Inspector', 'packages/ui/src/PersonaWindow', 'packages/ui/src/TimeoutLine',
    'packages/ui/src/agents', 'packages/ui/src/agent-', 'packages/ui/src/cancel-'], areas: ['mission'] },
  // REQ-MONITOR-194's selectors: the Run panel's and the composer's (Composer), the inspector's (the delegation suite), the recovery dialog's (The run).
  { paths: ['packages/ui/src/excluded-model-selectors'], areas: ['composer', 'mission', 'run'] },
  { paths: ['packages/ui/src/GitView', 'packages/ui/src/WorktreeDialog'], areas: ['git'] },
  // PD-GIT-005's flow model (`git-flow.ts`, pure) and its test: the Git view's suite, whose `flow` scenario holds the keyboard path.
  { paths: ['packages/ui/src/git-flow'], areas: ['git'],
    notes: ['the worktree flow (PD-GIT-005): git-proof\'s `flow` scenario is its built-app reading (`pnpm git-proof --only=flow` while iterating; the whole suite before landing)'] },
  { paths: ['packages/ui/src/StatusStripItem'], areas: ['git', 'themeLayout'] },
  { paths: ['packages/ui/src/terminal/'], areas: ['terminal'] },
  { paths: ['packages/ui/src/theme', 'packages/ui/src/fonts.css', 'packages/ui/src/shell.css', 'packages/ui/src/motion'],
    areas: ['themeLayout'] },
  { paths: ['packages/ui/src/SideChat'], areas: ['composer', 'themeLayout', 'driver'] },
  { paths: ['packages/ui/src/AppShell', 'packages/ui/src/NavRail', 'packages/ui/src/WorkspaceView',
    'packages/ui/src/layout-regression', 'packages/ui/src/label-measure'], areas: ['themeLayout'] },
  // PD-MONITOR-009: the Overview draws the delegation cards, so a change to it re-runs their proof too.
  { paths: ['packages/ui/src/OverviewView'], areas: ['overview', 'mission'] },
  { paths: ['packages/ui/src/SettingsView', 'packages/ui/src/settings/'], areas: ['configStartup'] },
  // PD-CONFIG-012: the Settings pages that suites outside the settings area press (`tools/proof-registry/registry.mjs`).
  // The longest matching path alone applies, so each part repeats `configStartup`.
  { paths: ['packages/ui/src/settings/ConfigSettings', 'packages/ui/src/settings/Providers'], areas: ['configStartup', 'themeLayout'] },
  { paths: ['packages/ui/src/settings/InstructionsFlow', 'packages/ui/src/settings/instructions-flow', 'packages/ui/src/settings/Inventories',
    'packages/ui/src/settings/SkillsSettings'], areas: ['configStartup', 'notice', 'themeLayout', 'tools'] },
  { paths: ['packages/ui/src/settings/ProjectSettings', 'packages/ui/src/settings/InitGrid', 'packages/ui/src/settings/project-init'],
    areas: ['configStartup', 'notice'] },
  { paths: ['packages/ui/src/settings/PermissionsSettings', 'packages/ui/src/settings/SecurityPolicy'],
    areas: ['composer', 'configStartup', 'themeLayout', 'tools'] },
  { paths: ['packages/ui/src/PlanGate', 'packages/ui/src/plan-gate'], areas: ['run'] },
  { paths: ['packages/ui/src/ApprovalDialog'], areas: ['tools'] },
  { paths: ['packages/ui/src/QuestionStepper', 'packages/ui/src/questions'], areas: ['tools'] },
  { paths: ['packages/ui/src/TodoPane', 'packages/ui/src/todo.test'], areas: ['tools'] },
  { paths: ['packages/ui/src/SessionBrowser'], areas: ['run'] },
  { paths: ['packages/ui/src/PauseDialog'], areas: ['run'] },
  { paths: ['packages/ui/src/CheckpointDialogs', 'packages/ui/src/checkpoint-dialogs-css'], areas: ['run'] },
  { paths: ['packages/ui/src/AuthRecoveryDialog', 'packages/ui/src/auth-recovery', 'packages/ui/src/ReauthPrompt',
    'packages/ui/src/reauth-prompt'], areas: ['run'] },
  { paths: ['packages/ui/src/ProjectSetupDialog', 'packages/ui/src/project-setup-', 'packages/ui/src/HookReviewDialog',
    'packages/ui/src/HooksSettings'], areas: ['configStartup', 'notice'] },
  { paths: ['packages/ui/src/ProviderDialog'], areas: ['configStartup'] },
  // PD-WORKSPACE-010: the first-launch setup and its theme group (clause 7), which onboarding-proof alone measures — every
  // other proof holds the setup off.
  { paths: ['packages/ui/src/FirstRunSetup', 'packages/ui/src/first-run', 'apps/desktop/src/renderer/first-run-theme-wiring'],
    areas: ['configStartup'] },
  { paths: ['packages/ui/src/attachments'], areas: ['tools'] },
  { paths: ['packages/ui/src/requirements/'], areas: ['requirements'] },
  { paths: ['packages/ui/src/TranscriptSurface'], areas: ['transcript'] },
  { paths: ['packages/ui/'],
    review: 'ui package file with no specific rule — name the surface suite this file draws' },
  { paths: ['packages/ui-core/src/replica'], areas: ['transcript'] },
  { paths: ['packages/ui-core/src/notice', 'packages/ui-core/src/acknowledgements'], areas: ['notice'] },
  { paths: ['packages/ui-core/src/requirements/'], areas: ['requirements'] },
  { paths: ['packages/ui-core/'], areas: ['transcript'] },

  // --- desktop scripts / resources ---
  { paths: ['apps/desktop/scripts/lib/scenario-select'], areas: ['git'] },
  // The readings below are imported by exactly these suites: the bell's list (PD-NOTIFY-002), the retrospective's answers, an
  // answered project setup, and the capture seam's evaluated expressions.
  { paths: ['apps/desktop/scripts/lib/notice-list'],
    proofs: ['chat-controls-proof', 'checkpoint-proof', 'exit-trace-proof', 'git-proof', 'library-proof', 'notice-proof', 'onboarding-proof', 'portable-proof', 'resilience-proof', 'retrospective-proof', 'slash-proof', 'store-resolution-proof'] },
  { paths: ['apps/desktop/scripts/lib/analysis-reading'], proofs: ['retrospective-proof'] },
  { paths: ['apps/desktop/scripts/lib/initialization-marker'], proofs: ['chat-controls-proof', 'code-intel-proof', 'init-proof', 'notice-proof', 'resilience-proof'] },
  { paths: ['apps/desktop/scripts/lib/capture-evals'], proofs: ['artifacts-proof', 'git-proof', 'notice-proof', 'plan-gate-proof', 'slash-proof'] },
  { paths: ['apps/desktop/scripts/lib/theme-answered.mjs', 'apps/desktop/scripts/lib/theme-answered.test.ts'],
    proofs: ['config-proof', 'exit-trace-proof', 'init-proof', 'settings-proof', 'updater-proof', 'workspace-proof'] },
  // RQ-20261215-F05A3Q: the AppImage launcher, the check that reads a packaged image, the renderer-sandbox reading and
  // the generator's patch reach the Linux package and its acceptance alone; since RQ-20261216-K5ETNZ so do the proof
  // itself, its launches and criteria, and its reading of the installed Debian package. Exact files, so any other file
  // beside them stays the review below; linux-acceptance-proof is the dispatch of CI's Linux package job.
  { paths: ['apps/desktop/scripts/lib/appimage-launcher.AppRun', 'apps/desktop/scripts/lib/appimage-launcher.mjs',
    'apps/desktop/scripts/lib/appimage-launcher.test.ts', 'apps/desktop/scripts/lib/renderer-sandbox.mjs',
    'apps/desktop/scripts/lib/renderer-sandbox.test.ts', 'apps/desktop/scripts/lib/installed-package.mjs',
    'apps/desktop/scripts/lib/installed-package.test.ts', 'apps/desktop/scripts/lib/linux-acceptance.mjs',
    'apps/desktop/scripts/lib/linux-acceptance.test.ts', 'apps/desktop/scripts/linux-acceptance-proof.mjs',
    'patches/app-builder-lib@26.18.0.patch'],
    proofs: ['linux-acceptance-proof'],
    notes: ['the AppImage launcher, its check, the renderer-sandbox reading, the generator patch, or the proof\'s reading of the installed Debian package: linux-acceptance-proof measures the package a dispatch of CI builds and installs'] },
  // The Settings number-field steps: the two suites that import them. live-run does too, and is never automatic.
  { paths: ['apps/desktop/scripts/lib/settings-runtime-field.mjs', 'apps/desktop/scripts/lib/settings-runtime-field.test.ts'],
    proofs: ['continuation-proof', 'retrospective-proof'] },
  { paths: ['apps/desktop/scripts/lib/'],
    review: 'shared proof harness — name the suites that import the helper' },
  { paths: ['apps/desktop/scripts/live-run.mjs'],
    areas: ['known'], notes: ['live-run is never automatic (AGENTS.md)'] },
  { paths: ['apps/desktop/scripts/fixtures/'], areas: ['known'],
    notes: ['live-run fixture; a change here is not a product proof of the app'] },
  { paths: ['apps/desktop/scripts/ui-audit.mjs', 'apps/desktop/scripts/ui-review.mjs'],
    areas: ['known'], notes: ['ui-audit / ui-review are report-only'] },
  { paths: ['apps/desktop/scripts/autopsy.mjs'], areas: ['known'] },
  { paths: ['apps/desktop/scripts/preflight.mjs'], areas: ['known'],
    notes: ['the platform preflight launches nothing — a red is the machine, not a proof result'] },
  { paths: ['apps/desktop/scripts/evidence.mjs'], areas: ['known'],
    notes: ['writes and re-hashes an evidence directory\'s manifest; launches nothing'] },
  { paths: ['apps/desktop/scripts/code-intelligence/'], areas: ['tools'] },
  { paths: ['apps/desktop/scripts/'], areas: ['known'] },
  { paths: ['apps/desktop/resources/'], areas: ['configStartup'] },
  { paths: ['apps/desktop/scripts/package.mjs'], areas: ['configStartup'] },
  { paths: ['apps/desktop/launcher/', 'apps/desktop/scripts/lib/portable.mjs', 'apps/desktop/scripts/lib/pe-icons.mjs'],
    areas: ['configStartup'], proofs: ['portable-proof'],
    notes: ['the Windows artifact is assembled and launched by `pnpm package` on the Windows runner (ADR-0054 P4); `cargo test --release` in apps/desktop/launcher is the stub\'s unit gate'] },
  { paths: ['apps/desktop/electron-builder.yml'], areas: ['configStartup'],
    notes: ['the installer and the packaged tree are measured by `pnpm package` on the Windows runner'] },
  { paths: ['apps/desktop/package.json'], areas: ['configStartup'],
    notes: ['the desktop manifest pins Electron and its packaging scripts; the Configuration and startup suite measures installation, update and startup — the packaged artifact is measured by `pnpm package` on the Windows runner'] },

  // --- tools / docs / repo meta ---
  { paths: ['tools/symbol-artifact/', 'tools/check-directive-register', 'tools/record-parts.mjs'], areas: ['record'] },
  { paths: ['tools/verify-plan/', 'tools/proof-run/', 'tools/proof-registry/', '.github/workflows/ci.yml'], areas: ['tooling'],
    notes: ['the planner, the registry, the proof runner or CI\'s workflow changed: the whole git-proof runs as their end-to-end smoke'] },
  { paths: ['tools/'], areas: ['known'] },
  { paths: ['docs/spec/', 'docs/product/directives.md', 'docs/product/directives/'], areas: ['record'] },
  { paths: ['docs/design/'], areas: ['themeLayout'] },
  { paths: ['docs/architecture/views/'], areas: ['known'],
    notes: ['architecture views: consult before, maintain after — no product proof'] },
  { paths: ['docs/'], areas: ['known'] },
  // The bundle of every process (its inputs and the code it inlines): a change reaches every process the entry builds.
  { paths: ['apps/desktop/electron.vite.config.ts'], areas: ['configStartup'],
    views: ['docs/architecture/views/02-process-view.md'],
    review: 'the build of every process — name the suites of the entries it changes' },
  { paths: ['eslint.config.js'],
    views: ['docs/architecture/views/01-component-view.md'],
    review: 'the allowed-edge matrix is this file verbatim' },
  // A diff the planner can read against its base passes `manifest-guard.mjs` first: the root's development scripts alone,
  // or the reviewed better-sqlite3 install policy and the reviewed generator patch alone, take the tooling suite (the
  // patch linux-acceptance-proof as well); every other change stays this review.
  { paths: ['package.json', 'pnpm-workspace.yaml'],
    views: ['docs/architecture/views/01-component-view.md'],
    review: 'workspace scripts or pins — name the proofs a new script belongs to' },
  { paths: ['.agents/', '.claude/', '.github/'], areas: ['known'] },
  { paths: ['AGENTS.md', 'CONTEXT-MAP.md', 'README.md', 'SECURITY.md', 'pnpm-lock.yaml',
    '.gitattributes', '.gitignore', 'tsconfig', 'vitest.config.ts'], areas: ['known'] },
]);
