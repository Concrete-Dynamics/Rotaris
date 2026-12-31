import { t } from '@rotaris/i18n';
import { Msg } from '../i18n.js';
import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { PERMISSION_PRESETS, TOOL_ALIASES, type Decision, type PermissionPreset, type RoleView } from '@rotaris/contracts';
import { radioStep } from '../auth-recovery.js';
import { Button as DesignButton, Table as DesignTable, layoutContractAttributes, type UiLayoutContract } from '../design-system/index.js';
import { ORIGIN_WORDS } from '../design-system/origin.js';
import { Confirm } from './Confirm.js';
import { Fatal, RUNTIME_CONFIRMATIONS, type ConfigSettingsProps, type ModeComparisonRead } from './ConfigSettings.js';
import { SecurityPolicy } from './SecurityPolicy.js';
import type { PendingChange, PendingRolePermissions, RolePermissionField } from './config-state.js';
import { UnsavedCue } from './UnsavedCue.js';
import { Hint, Origin, SettingsTitle, type ValueOrigin } from './page.js';
import { roleDescription, roleDisplayName } from './persona-names.js';
import { exampleWord } from '../state-words.js';

/**
 * PD-CONFIG-015 revision 2: Settings › Permissions answers first. The run default permission mode heads a table of six
 * typical calls whose cells are the gate's own verdicts (`permissions.modes`, computed by the run host); the roles and
 * their permissions follow with one inline editor; then the run defaults and the security policy.
 */

const PERMISSIONS_MODES_LAYOUT: UiLayoutContract = { id: 'permissions-modes', relations: [{ kind: 'containment' }] };
/** The roles table is no wider than its pane: `text-fit` on x reads the section's scroll width, which a wider table raises. */
const PERMISSIONS_MATRIX_LAYOUT: UiLayoutContract = { id: 'permissions-matrix', relations: [{ kind: 'containment' }, { kind: 'text-fit', axis: 'x' }] };

export type PermissionsMatrixFilter = 'all' | 'own' | 'overridden' | 'gaps';

const PRESET_LABEL: Readonly<Record<PermissionPreset, string>> = { get restricted() { return t('settings.permissionsSettings.restricted2'); }, get ask() { return t('settings.permissionsSettings.ask'); }, get autonomous() { return t('settings.permissionsSettings.autonomous'); } };
const VERDICT_WORD: Readonly<Record<Decision, string>> = { get allow() { return t('settings.permissionsSettings.allowed'); }, get ask() { return t('settings.permissionsSettings.asksYou'); }, get deny() { return t('settings.permissionsSettings.refused'); } };

/**
 * PD-CONFIG-015 revision 2 §1: per row, what bounds the call beyond the mode and how far an approval for the session
 * reaches — the path fence and the starter rules of `agent-tools/src/policy.ts`, and its session approvals: a path-scoped
 * one for the public `write_file` and `haet_edit` (PD-TOOLS-004), else the exact call (REQ-TOOLS-024).
 */
const COMMAND_REACH = () => t('settings.permissionsSettings.anApprovalForTheSessionCovers');
const ROW_EXPLANATION: Readonly<Record<string, string>> = {
  get 'read-file'() { return t('settings.permissionsSettings.insideTheWorkspaceOutsideItRestricted'); },
  get 'edit-file'() { return t('settings.permissionsSettings.insideTheWorkspaceTheModeAlone'); },
  get 'run-command'() { return t('settings.permissionsSettings.theModeAloneDecides', { commandReach: COMMAND_REACH() }); },
  get 'install-package'() { return t('settings.permissionsSettings.aStarterRuleAsksFirstAutonomous', { commandReach: COMMAND_REACH() }); },
  get 'reach-network'() { return t('settings.permissionsSettings.restrictedRefusesANetworkCommandAsk', { commandReach: COMMAND_REACH() }); },
  get 'force-push'() { return t('settings.permissionsSettings.aStarterRuleRefusesItIn'); },
};

/** The four channels the Tools column names. `artifact_write` publishes; it is no channel of its own. */
const CHANNELS = (): readonly (readonly [string, ReadonlySet<string>])[] => [
  [t('settings.permissionsSettings.read'), new Set(['read_file', 'haet_read', 'grep', 'glob', 'git_read', 'artifact_read', 'artifact_list'])],
  [t('settings.permissionsSettings.write'), new Set(['write_file', 'haet_edit', 'configure'])],
  [t('settings.permissionsSettings.terminal'), new Set(['terminal'])],
  [t('settings.permissionsSettings.delegate'), new Set(['delegate', 'todo', 'ask_questions', 'advisor'])],
];

export interface ToolChannels {
  readonly active: readonly string[];
  readonly withheld: readonly string[];
  readonly declared: number;
}

/**
 * PD-CONFIG-015 revision 2 §2: the channels a role's declared tools fall in, and under read-only those whose every tool
 * lies outside the gate's read-only class (`readOnlyTools`, the run host's `READ_ONLY_CLASS`), which the registry
 * withholds. Until that class is known, a read-only role names no channel rather than guess one.
 */
export function toolChannelsOf(declaredTools: readonly string[], readOnly: boolean, readOnlyTools: readonly string[] | null): ToolChannels {
  if (readOnly && readOnlyTools === null) return { active: [], withheld: [], declared: declaredTools.length };
  const tools = declaredTools.map((t) => TOOL_ALIASES[t] ?? t);
  const kept = (tool: string): boolean => !readOnly || (readOnlyTools ?? []).includes(tool);
  const active: string[] = [];
  const withheld: string[] = [];
  for (const [label, members] of CHANNELS()) {
    const has = tools.filter((t) => members.has(t));
    if (has.length > 0) (has.some(kept) ? active : withheld).push(label);
  }
  return { active, withheld, declared: declaredTools.length };
}

/** A role with a mode of its own, a fallback included: it does not follow the run default (finding 40). */
export function roleHasOwnMode(state: PendingRolePermissions): boolean {
  return state.permissionMode !== null || state.permissionModeFallback !== null;
}

/** Whether a role carries an unresolved unrecognised permission_mode fallback gap. */
export function roleHasGap(state: PendingRolePermissions): boolean {
  return state.permissionModeFallback !== null;
}

/** Overridden: any field a file states — a stated `ask` or `false` included — or one this screen changed (finding 40). */
export function roleHasOverride(role: RoleView, state: PendingRolePermissions): boolean {
  const removed = state.removed ?? [];
  const stated = (field: RolePermissionField, origin: string, edited: boolean): boolean => edited || (origin !== 'default' && !removed.includes(field));
  return stated('permissionMode', state.permissionModeOrigin, state.permissionMode !== role.permissionMode || state.permissionModeFallback !== role.permissionModeFallback)
    || stated('readOnly', state.readOnlyOrigin, state.readOnly !== role.readOnly)
    || stated('canPublishArtifacts', state.canPublishArtifactsOrigin, state.canPublishArtifacts !== role.canPublishArtifacts)
    || role.toolRestrictionsOrigin !== 'default';
}

function matchesFilter(role: RoleView, state: PendingRolePermissions | undefined, filter: PermissionsMatrixFilter): boolean {
  if (filter === 'all') return true;
  if (state === undefined) return false;
  return filter === 'own' ? roleHasOwnMode(state) : filter === 'gaps' ? roleHasGap(state) : roleHasOverride(role, state);
}

/** The matrix's rows under a filter. The role whose editor is open stays until it closes, whatever an edit did to it (r2 #2). */
export function filterPermissionRoles(
  roles: readonly RoleView[],
  rolePermissions: Readonly<Record<string, PendingRolePermissions>>,
  filter: PermissionsMatrixFilter,
  open: string | null = null,
): readonly RoleView[] {
  return roles.filter((role) => role.role === open || matchesFilter(role, rolePermissions[role.role], filter));
}

export interface MatrixView {
  readonly filter: PermissionsMatrixFilter;
  readonly open: string | null;
}

/** A filter chosen: the open editor stays where its row stays, and closes where the filter leaves it out. */
export function chooseFilter(view: MatrixView, filter: PermissionsMatrixFilter, roles: readonly RoleView[], rolePermissions: Readonly<Record<string, PendingRolePermissions>>): MatrixView {
  const open = roles.find((role) => role.role === view.open);
  return { filter, open: open !== undefined && matchesFilter(open, rolePermissions[open.role], filter) ? open.role : null };
}

function asPreset(value: string): PermissionPreset {
  return (PERMISSION_PRESETS as readonly string[]).includes(value) ? (value as PermissionPreset) : 'restricted';
}

/** WAI-ARIA's radio group: the arrows and Home and End move to a radio and choose it, wrapping. */
function moveRadio(event: KeyboardEvent<HTMLDivElement>): void {
  const radios = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  const at = radios.indexOf(event.target as HTMLButtonElement);
  if (at < 0) return;
  const next = radioStep(radios.map((_, i) => String(i)), String(at), event.key);
  if (next === null) return;
  event.preventDefault();
  const to = radios[Number(next)];
  to?.focus();
  to?.click();
}

/** A fallback's pressed reset button and the radio its reset chooses, both found while they stand. */
interface ResetFocus { readonly button: HTMLElement; readonly radio: HTMLElement | null }

function resetFrom(button: HTMLElement, scope: string, mode: string): ResetFocus {
  return { button, radio: button.closest(scope)?.querySelector<HTMLElement>(`[role="radio"][data-mode="${mode}"]`) ?? null };
}

/**
 * A reset takes its banner off the page, and the button that held the focus with it: the focus goes to the radio the reset
 * chose, never to the document (review built-permissions-1, finding 4). Focus the person moved elsewhere stays where it is.
 */
function focusAfterReset(pressed: { current: ResetFocus | null }): void {
  const at = pressed.current;
  if (at === null || at.button.isConnected) return;
  pressed.current = null;
  const doc = at.button.ownerDocument;
  if (doc.activeElement === null || doc.activeElement === doc.body) at.radio?.focus();
}

const ORIGIN_LINE: Readonly<Partial<Record<string, string>>> = { get workspace() { return t('settings.permissionsSettings.workspaceOverride'); }, get global() { return t('settings.permissionsSettings.globalOverride'); } };

/** Where a value comes from, in words beside its glyph (PD-CONFIG-012 clause 5); nothing for a default. */
function OriginWords({ of }: { readonly of: string }) {
  const words = ORIGIN_LINE[of];
  if (words === undefined) return null;
  return <span className="perm-origin" data-origin={of}><i className={`ph ${ORIGIN_WORDS[of as 'workspace' | 'global'].glyph}`} aria-hidden="true" />{words}</span>;
}

const dash = () => <><span className="perm-quiet-dash" aria-hidden="true" /><span className="visually-hidden">{t('settings.permissionsSettings.no')}</span></>;

type ConfirmState =
  | null
  | { readonly kind: 'outside' }
  | { readonly kind: 'autonomous' }
  | { readonly kind: 'role-autonomous'; readonly role: string };

export function PermissionsSettings(props: ConfigSettingsProps) {
  const { snapshot, pending, onChange } = props;
  // The gap's row stands open when the page first draws the configuration, whether it was opened before the configuration
  // was read or reached after (review built-permissions-1, minor 3); from then on the open row is the page's own.
  const [chosen, setView] = useState<MatrixView | null>(null);
  const view: MatrixView = chosen ?? { filter: 'all', open: snapshot?.roles.find((r) => r.permissionModeFallback !== null)?.role ?? null };
  if (chosen === null && snapshot) setView(view);
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  const ownFilter = useRef<HTMLButtonElement>(null);
  const focusOwn = useRef(false);
  const reset = useRef<ResetFocus | null>(null);
  useEffect(() => { focusAfterReset(reset); });
  // PD-CONFIG-015 revision 2 §1: opening the page asks for the comparison where this window holds none yet.
  const readModes = props.onReadPermissionModes;
  useEffect(() => { readModes?.(); }, [readModes]);
  useEffect(() => {
    if (!focusOwn.current) return;
    focusOwn.current = false;
    ownFilter.current?.focus();
  });

  if (!snapshot || !pending) {
    return <p className="text-secondary">{props.loading ? t('common.readingTheConfiguration') : props.error ?? t('common.noConfigurationService')}</p>;
  }
  if (!snapshot.loadOk) return <Fatal snapshot={snapshot} />;

  const rt = pending.runtime;
  const runMode = asPreset(rt.permission_mode);
  const fallback = pending.runtimePermissionModeFallback;
  const from = (key: string): ValueOrigin =>
    snapshot.rawRuntime.workspace !== null && key in snapshot.rawRuntime.workspace
      ? 'workspace'
      : snapshot.rawRuntime.global !== null && key in snapshot.rawRuntime.global
        ? 'global'
        : 'default';
  const modes: ModeComparisonRead = props.permissionModes ?? { state: 'reading' };
  const readOnlyTools = modes.state === 'read' ? modes.comparison.readOnlyTools : null;
  const modePending = rt.permission_mode !== snapshot.runtime.permission_mode || fallback !== (snapshot.runtime.permissionModeFallback ?? null);

  const roles = snapshot.roles;
  const stateOf = (role: RoleView): PendingRolePermissions => pending.rolePermissions[role.role] ?? {
    permissionMode: role.permissionMode, permissionModeFallback: role.permissionModeFallback, permissionModeOrigin: role.permissionModeOrigin,
    readOnly: role.readOnly, readOnlyOrigin: role.readOnlyOrigin, canPublishArtifacts: role.canPublishArtifacts, canPublishArtifactsOrigin: role.canPublishArtifactsOrigin,
  };
  const count = (filter: PermissionsMatrixFilter): number => filterPermissionRoles(roles, pending.rolePermissions, filter).length;
  const own = count('own');
  const visibleRoles = filterPermissionRoles(roles, pending.rolePermissions, view.filter, view.open);
  const publishColumn = roles.some((role) => { const s = stateOf(role); return s.canPublishArtifacts || s.canPublishArtifactsOrigin !== 'default'; });
  const columns = publishColumn ? 6 : 5;

  const chooseRunMode = (mode: PermissionPreset) => {
    if (mode === runMode && fallback === null) return;
    if (mode === 'autonomous') setConfirm({ kind: 'autonomous' });
    else onChange({ kind: 'runtime', key: 'permission_mode', value: mode });
  };
  const filterButton = (filter: PermissionsMatrixFilter, label: string) => {
    const n = count(filter);
    return (
      <DesignButton
        type="button"
        ref={filter === 'own' ? ownFilter : undefined}
        className={`btn btn-ghost btn-compact perm-filter${view.filter === filter ? ' is-active' : ''}${filter === 'gaps' && n > 0 ? ' has-gaps' : ''}`}
        aria-pressed={view.filter === filter}
        onClick={() => setView(chooseFilter(view, filter, roles, pending.rolePermissions))}
      >
        {label}{filter === 'all' || n > 0 ? ` ${n}` : ''}
      </DesignButton>
    );
  };

  return (
    <div className="settings__section perm-page" data-testid="permissions-posture-page">
      <SettingsTitle>{t('settings.permissionsSettings.permissions')}</SettingsTitle>

      <section className="perm-modes" aria-labelledby="perm-modes-heading" {...layoutContractAttributes(PERMISSIONS_MODES_LAYOUT)}>
        <div className="perm-modes__head">
          <h2 className="perm-modes__title" id="perm-modes-heading">{t('common.permissionMode')}</h2>
          <UnsavedCue setting="permission_mode" value={rt.permission_mode} saved={snapshot.runtime.permission_mode} changed={modePending} />
          <OriginWords of={from('permission_mode')} />
          <Hint about={t('common.permissionMode')}>
            <Msg id="settings.permissionsSettings.appliesToEveryRoleWithoutA" values={{ code: <code className="mono">{'runtime.permission_mode'}</code> }} />
          </Hint>
        </div>

        {fallback !== null ? (
          <div className="perm-banner" role="status" data-testid="runtime-fallback-banner">
            <span>
              <Msg id="settings.permissionsSettings.theFromSelectTrueGlobalConfiguration" values={{ from: String(from('permission_mode') === 'global'), code: <code className="mono">{fallback}</code> }} />
            </span>
            <DesignButton
              type="button"
              className="btn btn-ghost btn-compact"
              onClick={(event) => { reset.current = resetFrom(event.currentTarget, '.perm-modes', 'ask'); onChange({ kind: 'runtime', key: 'permission_mode', value: 'ask' }); }}
            >
              {t('settings.permissionsSettings.resetToAsk')}
            </DesignButton>
          </div>
        ) : null}

        <div className={`perm-cmp${fallback !== null ? ' is-fallback' : ''}`}>
          <div className="perm-cmp__corner">{t('settings.permissionsSettings.operation')}</div>
          <div className="perm-cmp__heads" data-permission-modes role="radiogroup" aria-label={t('settings.permissionsSettings.permissionModeStrictestFirst')} onKeyDown={moveRadio}>
            {PERMISSION_PRESETS.map((mode) => (
              <div key={mode} className={`perm-cmp__h${mode === runMode ? ' is-chosen' : ''}`}>
                <DesignButton
                  type="button"
                  className="seg-opt perm-mode"
                  role="radio"
                  aria-checked={mode === runMode}
                  data-mode={mode}
                  tabIndex={mode === runMode ? 0 : -1}
                  onClick={() => chooseRunMode(mode)}
                >
                  <i className={`ph ${mode === runMode ? 'ph-radio-button' : 'ph-circle'}`} aria-hidden="true" />
                  {PRESET_LABEL[mode]}
                </DesignButton>
              </div>
            ))}
          </div>
          {modes.state === 'read' ? modes.comparison.rows.map((row) => (
            <div key={row.id} className="perm-cmp__row">
              <div className="perm-cmp__ex">
                <span className="perm-cmp__what">{exampleWord(row)}</span>
                <code className="mono perm-cmp__call" title={row.call}>{row.call}</code>
                {ROW_EXPLANATION[row.id] !== undefined ? <Hint about={exampleWord(row)}>{ROW_EXPLANATION[row.id]}</Hint> : null}
              </div>
              {PERMISSION_PRESETS.map((mode) => (
                <div key={mode} className={`perm-cmp__v${mode === runMode ? ' is-chosen' : ''}`} data-row={row.id} data-mode={mode}>
                  <span className={`perm-state perm-verdict perm-verdict--${row.verdicts[mode]}`}>
                    <span className="perm-dot" aria-hidden="true" />
                    <span className="visually-hidden">{PRESET_LABEL[mode]}: </span>
                    {VERDICT_WORD[row.verdicts[mode]]}
                  </span>
                </div>
              ))}
            </div>
          )) : (
            <p className="perm-cmp__wait" role="status">
              {modes.state === 'reading' ? t('common.reading') : t('settings.permissionsSettings.theComparisonCouldNotBeRead', { reason: modes.reason.replace(/\.$/, '') })}
            </p>
          )}
        </div>

        <p className="perm-modes__foot">
          <span>{t('settings.permissionsSettings.forAFreshAttendedSessionAnd')}</span>
          <span>
            {t('settings.permissionsSettings.ofRolesFollowIt', { n: roles.length - own, n2: roles.length })}
            {own > 0 ? (
              <DesignButton
                type="button"
                className="btn btn-link perm-link"
                aria-controls="perm-roles"
                onClick={() => { focusOwn.current = true; setView(chooseFilter(view, 'own', roles, pending.rolePermissions)); }}
              >
                {t('settings.permissionsSettings.showTheOther', { own })}
              </DesignButton>
            ) : null}
          </span>
        </p>
      </section>

      <section className="perm-section" id="perm-roles" aria-label={t('settings.permissionsSettings.rolesAndTheirPermissions')} {...layoutContractAttributes(PERMISSIONS_MATRIX_LAYOUT)}>
        <div className="perm-section__head">
          <h2 className="perm-section__heading">{t('settings.permissionsSettings.rolesAndTheirPermissions')}</h2>
          <Hint about={t('settings.permissionsSettings.rolesAndTheirPermissions')}>
            {t('settings.permissionsSettings.oneRowPerRoleItsMode')}
          </Hint>
          <div className="perm-filters" role="group" aria-label={t('settings.permissionsSettings.filterRoles')}>
            {filterButton('all', t('settings.permissionsSettings.all'))}
            {filterButton('own', t('settings.permissionsSettings.ownMode'))}
            {filterButton('overridden', t('settings.permissionsSettings.overridden'))}
            {filterButton('gaps', t('settings.permissionsSettings.gaps'))}
          </div>
        </div>

        <DesignTable className="perm-matrix" aria-label={t('settings.permissionsSettings.rolesAndTheirPermissions')}>
          <thead>
            <tr>
              <th scope="col">{t('settings.permissionsSettings.role')}</th>
              <th scope="col">{t('settings.permissionsSettings.mode')}</th>
              <th scope="col">{t('settings.permissionsSettings.readOnly')}</th>
              <th scope="col">{t('common.tools')}</th>
              {publishColumn ? <th scope="col">{t('settings.permissionsSettings.publish')}</th> : null}
              <th scope="col">{t('settings.permissionsSettings.outsideAccess')}</th>
            </tr>
          </thead>
          <tbody>
            {visibleRoles.map((role) => {
              const state = stateOf(role);
              const open = view.open === role.role;
              return (
                <RoleRows
                  key={role.role}
                  role={role}
                  state={state}
                  open={open}
                  columns={columns}
                  publishColumn={publishColumn}
                  runMode={runMode}
                  allowOutside={rt.allow_outside_workspace}
                  readOnlyTools={readOnlyTools}
                  onToggle={() => setView({ ...view, open: open ? null : role.role })}
                  onChange={onChange}
                  onPinAutonomous={() => setConfirm({ kind: 'role-autonomous', role: role.role })}
                  onOutside={(next) => {
                    if (next) setConfirm({ kind: 'outside' });
                    else onChange({ kind: 'runtime', key: 'allow_outside_workspace', value: false });
                  }}
                />
              );
            })}
          </tbody>
        </DesignTable>

        {visibleRoles.length === 0 ? (
          <p className="perm-empty-line text-tertiary" role="status">
            {view.filter === 'gaps'
              ? t('settings.permissionsSettings.noRolesHaveAnUnresolvedFallback')
              : view.filter === 'own'
                ? t('settings.permissionsSettings.everyRoleFollowsTheRunDefault')
                : view.filter === 'overridden'
                  ? t('settings.permissionsSettings.noRoleIsSetDifferentlyIn')
                  : t('settings.permissionsSettings.noRolesConfigured')}
          </p>
        ) : null}
      </section>

      {/* Run defaults and Security policy — REQ-CONFIG-323/326 and REQ-SANDBOX-113..130 */}
      <h2 className="settings__heading">{t('settings.permissionsSettings.runDefaults')}</h2>
      <div className="settings__action">
        <span id="outside-label">{t('common.allowOutsideWorkspace')}</span>
        <DesignButton
          type="button"
          className={`toggle${rt.allow_outside_workspace ? ' is-on' : ''}`}
          role="switch"
          aria-labelledby="outside-label"
          aria-description={t('settings.permissionsSettings.allowOutsideWorkspaceIsAllowOutside', { allow_outside_workspace: String(rt.allow_outside_workspace) })}
          aria-checked={rt.allow_outside_workspace}
          onClick={() => {
            if (!rt.allow_outside_workspace) setConfirm({ kind: 'outside' });
            else onChange({ kind: 'runtime', key: 'allow_outside_workspace', value: false });
          }}
        />
        <UnsavedCue setting="allow_outside_workspace" value={rt.allow_outside_workspace} saved={snapshot.runtime.allow_outside_workspace} />
        <Origin of={from('allow_outside_workspace')} />
        <Hint about={t('common.allowOutsideWorkspace')}>{t('settings.permissionsSettings.letsAgentsReadAndChangeFiles')}</Hint>
      </div>

      <div className="settings__action" data-testid="redaction-row">
        <span>{t('settings.permissionsSettings.secretRedaction')}</span>
        <span className="text-secondary">{t('settings.permissionsSettings.alwaysOn')}</span>
        <Origin of="fixed" />
        <Hint about={t('settings.permissionsSettings.secretRedaction')}>{t('settings.permissionsSettings.secretRedactionIsAlwaysActiveThere')}</Hint>
      </div>

      <h2 className="settings__heading">{t('settings.permissionsSettings.securityPolicy')}</h2>
      <SecurityPolicy
        runtime={pending.runtime}
        onChange={onChange}
        confinement={props.confinement ?? null}
        onRecheck={props.onRecheckConfinement}
        dirty={props.dirty}
      />

      {confirm?.kind === 'outside' ? (
        <Confirm
          title={RUNTIME_CONFIRMATIONS.outside.title}
          body={RUNTIME_CONFIRMATIONS.outside.body}
          onCancel={() => setConfirm(null)}
          onYes={() => {
            setConfirm(null);
            onChange({ kind: 'runtime', key: 'allow_outside_workspace', value: true });
          }}
        />
      ) : null}
      {confirm?.kind === 'autonomous' ? (
        <Confirm
          title={RUNTIME_CONFIRMATIONS.autonomous.title}
          body={RUNTIME_CONFIRMATIONS.autonomous.body}
          onCancel={() => setConfirm(null)}
          onYes={() => {
            setConfirm(null);
            onChange({ kind: 'runtime', key: 'permission_mode', value: 'autonomous' });
          }}
        />
      ) : null}
      {confirm?.kind === 'role-autonomous' ? (
        <Confirm
          title={t('settings.permissionsSettings.pinToAutonomousMode', { roleDisplayName: roleDisplayName(confirm.role) })}
          body={RUNTIME_CONFIRMATIONS.autonomous.body}
          onCancel={() => setConfirm(null)}
          onYes={() => {
            const targetRole = confirm.role;
            setConfirm(null);
            onChange({ kind: 'rolePermission', role: targetRole, permissionMode: 'autonomous' });
          }}
        />
      ) : null}
    </div>
  );
}

interface RoleRowsProps extends RoleEditorProps {
  readonly open: boolean;
  readonly columns: number;
  readonly publishColumn: boolean;
  readonly onToggle: () => void;
}

/** A cell's value, and under it on a line of its own what qualifies it, so the column is as wide as the longer of the two. */
function cellOf(value: ReactNode, sub: ReactNode | null, pending = false): ReactNode {
  return <>{value}{sub === null ? null : <span className={`${pending ? 'perm-pending' : 'perm-k'} perm-cell__sub`}>{typeof sub === 'string' ? ` ${sub}` : <>{' '}{sub}</>}</span>}</>;
}

/** "On" or "Off" with its origin where a layer states it or this screen changed it; "Removed on Save" for a removal. */
function flagCell(on: boolean, origin: string, removed: boolean, edited: boolean): ReactNode | null {
  if (!removed && !edited && origin === 'default' && !on) return null;
  const word = ORIGIN_LINE[origin];
  return cellOf(<span className="perm-cell__value">{on ? t('settings.permissionsSettings.on') : t('settings.permissionsSettings.off')}</span>, removed ? t('settings.permissionsSettings.removedOnSave') : word !== undefined && !edited ? word : null, removed);
}

/**
 * The Tools words as parts that break only between channels; the declared count last, a part a narrow pane leaves out
 * beside a channel. With no channel to name — a read-only role before the gate's class is read, or tools no channel holds —
 * the count is the cell, and stays (review built-permissions-1, minor 2).
 */
function toolsCell(channels: ToolChannels): ReactNode {
  if (channels.declared === 0) return <span className="perm-tools--none">{t('settings.permissionsSettings.noTools')}</span>;
  const words = [...channels.active, ...(channels.withheld.length > 0 ? [t('settings.permissionsSettings.withheld', { withheld: channels.withheld.join(', ') })] : [])];
  if (words.length === 0) return <span className="perm-k">{t('settings.permissionsSettings.declared', { declared: channels.declared })}</span>;
  return (
    <>
      {words.map((word, i) => (
        <Fragment key={word}>
          {i < channels.active.length
            ? <span className="perm-tools perm-chan">{`${word}${i < words.length - 1 ? ' ·' : ''}`}</span>
            : <span className="perm-withheld">{word}</span>}
          {' '}
        </Fragment>
      ))}
      <span className="perm-k perm-tools__count">{t('settings.permissionsSettings.declared2', { declared: channels.declared })}</span>
    </>
  );
}

function RoleRows({ role, state, open, columns, publishColumn, runMode, allowOutside, readOnlyTools, onToggle, onChange, onPinAutonomous, onOutside }: RoleRowsProps) {
  const name = roleDisplayName(role.role);
  const removed = state.removed ?? [];
  const detailId = `perm-detail-${role.role}`;
  const channels = toolChannelsOf(role.declaredTools, state.readOnly, readOnlyTools);
  const modeWord = ORIGIN_LINE[state.permissionModeOrigin];

  const modeCell = state.permissionModeFallback !== null
    ? cellOf(
      <span className="perm-state perm-state--warn perm-cell__value"><Msg id="settings.permissionsSettings.restricted" values={{ span: <span className="perm-dot" aria-hidden="true" /> }} /></span>,
      <><Msg id="settings.permissionsSettings.isNotAMode" values={{ code: <code className="mono">{state.permissionModeFallback}</code> }} /></>,
    )
    : cellOf(
      state.permissionMode !== null ? <span className="perm-cell__value">{PRESET_LABEL[state.permissionMode]}</span> : <span className="perm-inherit perm-cell__value">{t('settings.permissionsSettings.inherited', { presetLabel: PRESET_LABEL[runMode] })}</span>,
      removed.includes('permissionMode') ? t('settings.permissionsSettings.removedOnSave') : modeWord !== undefined && state.permissionMode === role.permissionMode ? modeWord : null,
      removed.includes('permissionMode'),
    );
  const readOnlyCell = flagCell(state.readOnly, state.readOnlyOrigin, removed.includes('readOnly'), state.readOnly !== role.readOnly)
    ?? (channels.declared === 0
      ? <span className="perm-tools--none">{t('settings.permissionsSettings.noTools')}</span>
      : readOnlyTools !== null && role.declaredTools.every((t) => readOnlyTools.includes(TOOL_ALIASES[t] ?? t))
        ? <span className="perm-state perm-state--muted">{t('settings.permissionsSettings.readTools')}</span>
        : dash());

  return (
    <>
      <tr className={`perm-matrix__row${open ? ' is-expanded' : ''}`} data-role={role.role} data-expanded={open ? 'true' : 'false'} onClick={onToggle}>
        <td>
          <DesignButton
            type="button"
            className="btn perm-matrix__trigger"
            aria-expanded={open}
            aria-controls={open ? detailId : undefined}
            onClick={(e) => { e.stopPropagation(); onToggle(); }}
          >
            <i className={`ph ${open ? 'ph-caret-down' : 'ph-caret-right'} perm-matrix__caret`} aria-hidden="true" />
            <span className="perm-matrix__role">
              <span className="perm-matrix__name">{name}</span>
              {name !== role.role ? <span className="mono perm-matrix__id">{role.role}</span> : null}
            </span>
          </DesignButton>
        </td>
        <td>{modeCell}</td>
        <td>{readOnlyCell}</td>
        <td>{toolsCell(channels)}</td>
        {publishColumn ? <td>{flagCell(state.canPublishArtifacts, state.canPublishArtifactsOrigin, removed.includes('canPublishArtifacts'), state.canPublishArtifacts !== role.canPublishArtifacts) ?? dash()}</td> : null}
        <td>
          {allowOutside ? <span className="perm-state perm-state--warn">{t('settings.permissionsSettings.outsideToo')}</span> : <span className="perm-state perm-state--muted">{t('settings.permissionsSettings.workspaceOnly')}</span>}
        </td>
      </tr>
      {open ? (
        <tr id={detailId} className="perm-matrix__detail-row" data-role-detail={role.role}>
          <td colSpan={columns}>
            <RoleEditor role={role} state={state} runMode={runMode} allowOutside={allowOutside} readOnlyTools={readOnlyTools} onChange={onChange} onPinAutonomous={onPinAutonomous} onOutside={onOutside} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

export interface RoleEditorProps {
  /** The role as saved. */
  readonly role: RoleView;
  /** Its pending permission fields. */
  readonly state: PendingRolePermissions;
  readonly runMode: PermissionPreset;
  readonly allowOutside: boolean;
  readonly readOnlyTools: readonly string[] | null;
  readonly onChange: (change: PendingChange) => void;
  /** Autonomous for one role is confirmed first (REQ-CONFIG-327). */
  readonly onPinAutonomous: () => void;
  /** The workspace-wide outside switch; switching it on is confirmed first. */
  readonly onOutside: (next: boolean) => void;
}

const FIELD_WORD: Readonly<Record<RolePermissionField, string>> = {
  get permissionMode() { return t('settings.permissionsSettings.modeWord'); },
  get readOnly() { return t('settings.permissionsSettings.readOnlyWord'); },
  get canPublishArtifacts() { return t('settings.permissionsSettings.publishing'); },
};

/**
 * PD-CONFIG-015 revision 2 §3: where a field's value comes from, and Remove override where the workspace states it and
 * nothing is pending there. A removal says "Removed on Save" with Undo; what applies after it shows once saved, since
 * the snapshot carries one resolved value per field and never the layer beneath.
 */
function FieldMeta({ role, field, origin, edited, removed, offer, onChange }: {
  readonly role: string; readonly field: RolePermissionField; readonly origin: string; readonly edited: boolean; readonly removed: boolean; readonly offer: boolean; readonly onChange: (change: PendingChange) => void;
}) {
  if (removed) {
    return (
      <span className="perm-field__meta">
        <span className="perm-pending">{t('settings.permissionsSettings.removedOnSave')}</span>
        <DesignButton type="button" className="btn btn-link perm-link" aria-label={t('settings.permissionsSettings.undoTheRemovalOfS', { role, fieldWord: FIELD_WORD[field] })} onClick={() => onChange({ kind: 'rolePermissionRemoval', role, field, removed: false })}>{t('common.undo')}</DesignButton>
      </span>
    );
  }
  if (edited) return <span className="perm-field__meta"><span className="perm-pending"><Msg id="settings.permissionsSettings.notSaved" values={{ span: <span className="perm-dot" aria-hidden="true" /> }} /></span></span>;
  return (
    <span className="perm-field__meta">
      <OriginWords of={origin} />
      {offer && origin === 'workspace' ? (
        <DesignButton type="button" className="btn btn-link perm-link" aria-label={t('settings.permissionsSettings.removeOverrideOf', { fieldWord: FIELD_WORD[field], role })} onClick={() => onChange({ kind: 'rolePermissionRemoval', role, field, removed: true })}>{t('settings.permissionsSettings.removeOverride')}</DesignButton>
      ) : null}
    </span>
  );
}

/** PD-CONFIG-015 §3 with revision 2: one role's editor, drawn beneath its row. */
export function RoleEditor({ role, state, runMode, allowOutside, onChange, onPinAutonomous, onOutside }: RoleEditorProps) {
  const name = roleDisplayName(role.role);
  const removed = state.removed ?? [];
  const gap = state.permissionModeFallback !== null;
  const modeValue = state.permissionMode ?? 'inherit';
  const modeEdited = state.permissionMode !== role.permissionMode || state.permissionModeFallback !== role.permissionModeFallback;
  const readOnlyEdited = state.readOnly !== role.readOnly;
  const publishEdited = state.canPublishArtifacts !== role.canPublishArtifacts;
  const limits = role.toolRestrictions === null ? [] : Object.entries(role.toolRestrictions);
  const reset = useRef<ResetFocus | null>(null);
  useEffect(() => { focusAfterReset(reset); });
  const chooseMode = (value: 'inherit' | PermissionPreset) => {
    if (value === modeValue && !gap) return;
    if (value === 'autonomous') onPinAutonomous();
    else onChange({ kind: 'rolePermission', role: role.role, permissionMode: value === 'inherit' ? null : value });
  };

  return (
    <div className="perm-ed" data-role-editor={role.role}>
      <p className="perm-ed__purpose">{roleDescription(role)}</p>
      {gap ? (
        <div className="perm-banner" role="status" data-testid={`role-fallback-banner-${role.role}`}>
          <span><Msg id="settings.permissionsSettings.isNotAModeSoThis" values={{ code: <code className="mono">{state.permissionModeFallback}</code> }} /></span>
          <DesignButton type="button" className="btn btn-ghost btn-compact" data-testid={`reset-fallback-${role.role}`} onClick={(event) => { reset.current = resetFrom(event.currentTarget, '[data-role-editor]', 'inherit'); onChange({ kind: 'rolePermission', role: role.role, clearFallback: true }); }}>
            {t('settings.permissionsSettings.resetValue')}
          </DesignButton>
        </div>
      ) : null}

      <div className="perm-field">
        <span className="perm-field__label">{t('settings.permissionsSettings.mode')}</span>
        <div className="perm-field__ctl">
          <div className="seg perm-seg" role="radiogroup" aria-label={t('settings.permissionsSettings.permissionModeFor', { role: role.role })} onKeyDown={moveRadio}>
            {(['inherit', ...PERMISSION_PRESETS] as const).map((value) => {
              const on = value === modeValue;
              return (
                <DesignButton
                  key={value}
                  type="button"
                  className={`seg-opt${on ? ' is-active' : ''}${on && gap ? ' is-warn' : ''}`}
                  role="radio"
                  aria-checked={on}
                  data-mode={value}
                  tabIndex={on ? 0 : -1}
                  onClick={() => chooseMode(value)}
                >
                  {value === 'inherit' ? t('settings.permissionsSettings.inherit', { presetLabel: PRESET_LABEL[runMode] }) : PRESET_LABEL[value]}
                </DesignButton>
              );
            })}
          </div>
        </div>
        <FieldMeta role={role.role} field="permissionMode" origin={state.permissionModeOrigin} edited={modeEdited} removed={removed.includes('permissionMode')} offer={!gap} onChange={onChange} />
        <Hint about={t('settings.permissionsSettings.modeFor', { name })}>{t('settings.permissionsSettings.pinsThePermissionModeForThis')}</Hint>
      </div>

      <div className="perm-field">
        <span className="perm-field__label">{t('settings.permissionsSettings.readOnly')}</span>
        <div className="perm-field__ctl">
          <DesignButton
            type="button"
            className={`toggle${state.readOnly ? ' is-on' : ''}`}
            role="switch"
            aria-label={t('settings.permissionsSettings.readOnlyFor', { role: role.role })}
            aria-description={t('settings.permissionsSettings.readOnlyForIsReadOnlySelect', { name, readOnly: String(state.readOnly) })}
            aria-checked={state.readOnly}
            onClick={() => onChange({ kind: 'rolePermission', role: role.role, readOnly: !state.readOnly })}
          />
        </div>
        <FieldMeta role={role.role} field="readOnly" origin={state.readOnlyOrigin} edited={readOnlyEdited} removed={removed.includes('readOnly')} offer onChange={onChange} />
        <Hint about={t('settings.permissionsSettings.readOnlyFor2', { name })}>{t('settings.permissionsSettings.keepsThisRoleToTheGates')}</Hint>
      </div>

      <div className="perm-field">
        <span className="perm-field__label">{t('settings.permissionsSettings.publishArtifacts')}</span>
        <div className="perm-field__ctl">
          <DesignButton
            type="button"
            className={`toggle${state.canPublishArtifacts ? ' is-on' : ''}`}
            role="switch"
            aria-label={t('settings.permissionsSettings.publishArtifactsFor', { role: role.role })}
            aria-description={t('settings.permissionsSettings.publishArtifactsForIsCanPublishArtifactsSele', { name, canPublishArtifacts: String(state.canPublishArtifacts) })}
            aria-checked={state.canPublishArtifacts}
            onClick={() => onChange({ kind: 'rolePermission', role: role.role, canPublishArtifacts: !state.canPublishArtifacts })}
          />
        </div>
        <FieldMeta role={role.role} field="canPublishArtifacts" origin={state.canPublishArtifactsOrigin} edited={publishEdited} removed={removed.includes('canPublishArtifacts')} offer onChange={onChange} />
        <Hint about={t('settings.permissionsSettings.publishArtifactsFor2', { name })}>{t('settings.permissionsSettings.permitsThisRoleToPublishFinished')}</Hint>
        {state.canPublishArtifacts && !role.declaredTools.includes('artifact_write') ? (
          <p className="perm-field__note"><Msg id="settings.permissionsSettings.publishingAlsoRequires" values={{ code: <code className="mono">{'artifact_write'}</code> }} /></p>
        ) : null}
      </div>

      <div className="perm-field">
        <span className="perm-field__label">{t('settings.permissionsSettings.toolLimits')}</span>
        <div className="perm-field__ctl">
          {limits.length === 0 ? <span className="perm-k">{t('settings.permissionsSettings.noneSet')}</span> : (
            <ul className="perm-limits">
              {limits.map(([child, tools]) => (
                <li key={child}>
                  {child === role.role ? t('settings.permissionsSettings.it') : <><Msg id="settings.permissionsSettings.startedByIt" values={{ code: <code className="mono">{child}</code> }} /></>}{' '}{t('settings.permissionsSettings.gets')}{' '}{tools.length === 0 ? t('settings.permissionsSettings.noTools2') : <><Msg id="settings.permissionsSettings.only" values={{ code: <code className="mono">{tools.join(', ')}</code> }} /></>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <span className="perm-field__meta">{limits.length > 0 ? <span className="perm-k">{t('settings.permissionsSettings.setInTheToolRestrictionsOriginSelectTrue', { toolRestrictionsOrigin: String(role.toolRestrictionsOrigin === 'global') })}</span> : null}</span>
        <Hint about={t('settings.permissionsSettings.toolLimitsOf', { name })}>{t('settings.permissionsSettings.eachEntryLimitsTheToolsOf')}</Hint>
      </div>

      <div className="perm-field">
        <span className="perm-field__label">{t('settings.permissionsSettings.declaredTools')}</span>
        <div className="perm-field__ctl"><code className="mono perm-field__tools">{role.declaredTools.length > 0 ? role.declaredTools.join(', ') : t('common.none')}</code></div>
      </div>

      <div className="perm-field">
        <span className="perm-field__label">{t('settings.permissionsSettings.outsideWorkspace')}</span>
        <div className="perm-field__ctl">
          <DesignButton
            type="button"
            className={`toggle${allowOutside ? ' is-on' : ''}`}
            role="switch"
            aria-label={t('settings.permissionsSettings.accessOutsideWorkspaceAllRoles')}
            aria-description={t('settings.permissionsSettings.accessOutsideWorkspaceIsAllowOutsideSelect', { allowOutside: String(allowOutside) })}
            aria-checked={allowOutside}
            onClick={() => onOutside(!allowOutside)}
          />
        </div>
        <span className="perm-field__meta"><span className="perm-k">{t('settings.permissionsSettings.allRoles')}</span></span>
        <Hint about={t('settings.permissionsSettings.accessOutsideWorkspace')}>{t('settings.permissionsSettings.appliesToTheEntireWorkspaceRather')}</Hint>
      </div>
    </div>
  );
}
