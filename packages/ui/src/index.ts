export { Msg, useLanguage, useWorded } from './i18n.js';
export * from './SideChat.js';
export * from './AppShell.js';
export * from './WindowControls.js';
export * from './WorkspaceChip.js';
export * from './workspace-host.js';
export * from './display-host.js';
export * from './workspace-label.js';
export * from './Notice.js';
export * from './NotificationBell.js';
export * from './Acknowledgements.js';
export * from './NavRail.js';
export * from './commands/index.js';
export * from './composer.js';
export * from './WorkspaceView.js';
export * from './panel-widths.js';
export * from './model-options.js';
export * from './TodoPane.js';
export * from './attachments.js';
export * from './shell-state.js';
export * from './SettingsView.js';
export * from './ApprovalDialog.js';
export * from './QuestionStepper.js';
export * from './AgentTree.js';
export * from './HooksSettings.js';
export * from './HookReviewDialog.js';
export * from './theme.js';
export * from './motion.js';
export * from './SessionBrowser.js';
export * from './PauseDialog.js';
export * from './AuthRecoveryDialog.js'; // REQ-NOTIFY-072..080
export * from './auth-recovery.js';
export * from './PlanGate.js';
export * from './settings/config-state.js';
export * from './settings/ConfigSettings.js';
export * from './settings/PermissionsSettings.js';
export * from './settings/DictationSettings.js';
export * from './settings/Providers.js';
export * from './settings/McpSettings.js';
export * from './settings/web-search-setup.js';
export * from './ProviderDialog.js';
export * from './OverviewView.js';
export * from './ProjectChat.js'; // PD-ORCH-024
export * from './GitView.js';
export * from './ConfirmDialog.js';
export * from './AgentCancelConfirm.js';
export * from './WorktreeDialog.js';
// PD-SHELL-019: the new session's choices, held by `/new worktree`; the launch dialog that held them is gone.
export type { NewSessionOptions } from './slash/types.js';
export * from './CheckpointDialogs.js';
export * from './transcript/Row.js';
export * from './TranscriptSurface.js';
export * from './RowProof.js';
export * from './agents.js';
export * from './cancel-overlay.js';
export * from './ContextRing.js';
export * from './Inspector.js';
export * from './DiffBlock.js';
export * from './agent-changes.js';
export * from './AgentTable.js';
export * from './DelegationCards.js';
export * from './PersonaWindow.js';
export * from './markdown/index.js';
export * from './library/index.js'; export * from './transcript/index.js';
export * from './settings/DisplaySettings.js';
export * from './settings/AppearanceSettings.js';
export * from './pane-defaults.js';
export * from './settings/appearance-figures.js';
export * from './settings/Inventories.js';
export * from './settings/About.js';
export * from './settings/SessionStoreSettings.js';
// Part AM
export * from './terminal/index.js';
// Part AK2
export * from './requirements/index.js';
export * from './requirements/panes/index.js'; // Part AP
// Part AO
export * from './slash/prompts.js';
// ADR-0063 — the skill commands' reader and registrar, and the Settings Skills tab.
export * from './slash/skills.js';
export * from './settings/SkillsSettings.js';
// Part AS (ADR-0064) — the setup dialog and the two pure surface readings.
export * from './ProjectSetupDialog.js';
export * from './FirstRunSetup.js';
export * from './ReauthPrompt.js'; // REQ-NOTIFY-071/078
export { InPlaceSignIn, IN_PLACE_SIGN_IN_CANCEL, inPlaceSignInLabel, type InPlaceSignInHost } from './sign-in-prompt.js'; // REQ-NOTIFY-076
export * from './settings/project-init.js';
export * from './settings/InitGrid.js';
export * from './settings/ProjectSettings.js';
// REQ-SHELL-128..160: shared adopted-language primitives use explicit aliases
// where the behavior-rich Shell component already owns the inventory name.
export {
  Button as DesignButton,
  Input as DesignInput,
  TextArea as DesignTextArea,
  Select as DesignSelect,
  Table as DesignTable,
  Card as DesignCard,
  StatusDot as DesignStatusDot,
  Tag as DesignTag,
  ToggleSwitch,
  SegmentedControl,
  Sparkline,
  MeterBar,
  Dialog as DesignDialog,
  Tooltip,
  Acknowledgement as DesignAcknowledgement,
  Spinner,
  Tabs as DesignTabs,
  PageHeader as DesignPageHeader,
  TableCard as DesignTableCard,
  EmptyState as DesignEmptyState,
  LogPanel as DesignLogPanel,
  RenderFailureBoundary,
  RenderFailureFallback,
  RENDER_FAILURE_WORDS,
} from './design-system/index.js';
export type { UiLayoutContract, UiLayoutRelation } from './design-system/index.js';
export { dictationSaveProblem, storeSaveProblem } from './settings/config-state.js';
export { DictationControl, type DictationCapture, type DictationHost } from './DictationControl.js';
export { captureRefusal, captureUnavailable, insertTranscript } from './dictation.js';
export { underProfile, type TargetView } from './settings/profile-view.js'; // PD-CONFIG-021
