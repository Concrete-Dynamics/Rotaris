import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PERMISSION_PRESETS, type ConfinementVerdict, type PermissionPreset, type RoleView } from '@rotaris/contracts';
import { Button as DesignButton, Table as DesignTable, layoutContractAttributes, panelPlacement, PANEL_GAP, type PanelBox, type UiLayoutContract } from '../design-system/index.js';
import { Confirm } from './Confirm.js';
import { Fatal, RUNTIME_CONFIRMATIONS, type ConfigSettingsProps } from './ConfigSettings.js';
import { SecurityPolicy } from './SecurityPolicy.js';
import type { PendingRolePermissions } from './config-state.js';
import { Hint, Origin, SettingsTitle, type ValueOrigin } from './page.js';

/**
 * PD-CONFIG-015 (R-148): Settings › Permissions — the owner-approved Posture Matrix (`01-posture-matrix`).
 *
 * Structure:
 * 1. Run posture strip (run default, confinement, overrides & gaps) with `(i)` explanation popovers.
 * 2. Roles × permissions matrix (filterable: All / Overridden / Gaps; 6 columns: Role, Mode, Read-only,
 *    Publish, Tools 4-channel capability bar, Outside access) with at most one expanded row holding inline
 *    editors for `personas.<role>.permission_mode`, `read_only`, `can_publish_artifacts`, fallback reset,
 *    `tool_restrictions` readout, and workspace-wide outside access.
 * 3. Run defaults (`runtime.permission_mode`, `runtime.allow_outside_workspace`, fixed secret redaction) and
 *    Security policy (`SecurityPolicy.tsx`), preserving REQ-CONFIG-320/327 and REQ-SANDBOX-113..130 controls.
 */

const PERMISSIONS_POSTURE_LAYOUT: UiLayoutContract = {
  id: 'permissions-posture-strip',
  relations: [{ kind: 'containment' }],
};

const PERMISSIONS_MATRIX_LAYOUT: UiLayoutContract = {
  id: 'permissions-matrix',
  relations: [{ kind: 'containment' }],
};

export type PermissionsMatrixFilter = 'all' | 'overridden' | 'gaps';

export interface RoleChannelState {
  readonly id: 'read' | 'write' | 'shell' | 'delegate';
  readonly label: string;
  readonly declared: boolean;
  readonly stripped: boolean;
  readonly active: boolean;
}

export interface RoleCapabilities {
  readonly channels: readonly RoleChannelState[];
  readonly activeCount: number;
  readonly declaredToolCount: number;
  readonly implicitReadOnly: boolean;
  readonly summary: string;
}

const READ_TOOLS: ReadonlySet<string> = new Set([
  'read_file', 'haet_read', 'grep', 'glob', 'git_read', 'artifact_read', 'artifact_list',
]);
const WRITE_TOOLS: ReadonlySet<string> = new Set([
  'write_file', 'haet_edit', 'haet', 'artifact_write', 'configure',
]);
const SHELL_TOOLS: ReadonlySet<string> = new Set(['terminal']);
const DELEGATE_TOOLS: ReadonlySet<string> = new Set(['delegate', 'todo', 'ask_questions', 'advisor']);

const PRESET_LABEL: Readonly<Record<PermissionPreset, string>> = {
  restricted: 'Restricted',
  ask: 'Ask',
  autonomous: 'Autonomous',
};

const PRESET_STEP: Readonly<Record<PermissionPreset, number>> = {
  restricted: 1,
  ask: 2,
  autonomous: 3,
};

const ROLE_LABELS: Readonly<Record<string, string>> = {
  orchestrator: 'Orchestrator',
  'requirements-engineer': 'Requirements Engineer',
  'codebase-analyst': 'Codebase Analyst',
  librarian: 'Librarian',
  architect: 'Architect',
  planner: 'Planner',
  'coding-agent': 'Coding Agent',
  tester: 'Tester',
  'docs-writer': 'Docs Writer',
  refactorer: 'Refactorer',
  verifier: 'Verifier',
  'ui-verifier': 'UI Verifier',
  gatekeeper: 'Gatekeeper',
};

const ROLE_DESCRIPTIONS: Readonly<Record<string, string>> = {
  orchestrator: 'Entry role that leads the run, delegates to specialists, and can update workspace configuration.',
  'requirements-engineer': 'Reads and clarifies specifications and open questions without editing workspace files.',
  'codebase-analyst': 'Explores and analyses the codebase using read-only tools.',
  librarian: 'Searches documentation, history, and artifacts without editing files.',
  architect: 'Designs system structure and interfaces using read-only tools.',
  planner: 'Produces implementation plans without modifying the workspace.',
  'coding-agent': 'Implements changes with file editing, terminal, and task tracking.',
  tester: 'Writes and runs tests using file editing and terminal access.',
  'docs-writer': 'Authors and updates documentation files.',
  refactorer: 'Restructures existing code using file editing and terminal access.',
  verifier: 'Verifies changes by reading code and running checks in the terminal.',
  'ui-verifier': 'Inspects and verifies user-interface surfaces using read tools and terminal.',
  gatekeeper: 'Reviews and authors verification gates using read-only tools.',
};

export function roleDisplayName(role: string): string {
  return ROLE_LABELS[role] ?? role;
}

export function roleDescription(role: RoleView): string {
  return role.purpose ?? ROLE_DESCRIPTIONS[role.role] ?? `Configured role ${role.role}.`;
}

function asPreset(value: string): PermissionPreset {
  return (PERMISSION_PRESETS as readonly string[]).includes(value) ? (value as PermissionPreset) : 'restricted';
}

/** Derive the four orthogonal tool channels (Read, Write, Shell, Delegate) for one role row. */
export function roleCapabilitiesOf(
  role: Pick<RoleView, 'declaredTools' | 'toolRestrictions'>,
  readOnly: boolean,
): RoleCapabilities {
  const declared = role.declaredTools;
  const restrictedKeys = role.toolRestrictions !== null ? Object.keys(role.toolRestrictions) : [];
  const restrictedAll = (tools: readonly string[]): boolean =>
    tools.length > 0 && tools.every((name) => restrictedKeys.includes(name) && (role.toolRestrictions?.[name]?.length ?? 0) === 0);

  const readDeclared = declared.filter((t) => READ_TOOLS.has(t));
  const writeDeclared = declared.filter((t) => WRITE_TOOLS.has(t));
  const shellDeclared = declared.filter((t) => SHELL_TOOLS.has(t));
  const delegateDeclared = declared.filter((t) => DELEGATE_TOOLS.has(t));

  const channels: readonly RoleChannelState[] = [
    {
      id: 'read',
      label: 'Read',
      declared: readDeclared.length > 0,
      stripped: false,
      active: readDeclared.length > 0,
    },
    {
      id: 'write',
      label: 'Write',
      declared: writeDeclared.length > 0,
      stripped: writeDeclared.length > 0 && (readOnly || restrictedAll(writeDeclared)),
      active: writeDeclared.length > 0 && !readOnly && !restrictedAll(writeDeclared),
    },
    {
      id: 'shell',
      label: 'Shell',
      declared: shellDeclared.length > 0,
      stripped: shellDeclared.length > 0 && (readOnly || restrictedAll(shellDeclared)),
      active: shellDeclared.length > 0 && !readOnly && !restrictedAll(shellDeclared),
    },
    {
      id: 'delegate',
      label: 'Delegate',
      declared: delegateDeclared.length > 0,
      stripped: delegateDeclared.length > 0 && restrictedAll(delegateDeclared),
      active: delegateDeclared.length > 0 && !restrictedAll(delegateDeclared),
    },
  ];

  const activeLabels = channels.filter((c) => c.active).map((c) => c.label);
  const strippedLabels = channels.filter((c) => c.stripped).map((c) => c.label);
  const implicitReadOnly = !readOnly && declared.length > 0 && declared.every((t) => READ_TOOLS.has(t));
  const parts: string[] = [];
  if (activeLabels.length > 0) parts.push(`Active: ${activeLabels.join(', ')}`);
  else parts.push('No active tool groups');
  if (strippedLabels.length > 0) parts.push(`Withheld by read-only or restrictions: ${strippedLabels.join(', ')}`);
  parts.push(`${declared.length} declared ${declared.length === 1 ? 'tool' : 'tools'}`);
  if (restrictedKeys.length > 0) parts.push(`Restrictions on: ${restrictedKeys.join(', ')}`);

  return {
    channels,
    activeCount: activeLabels.length,
    declaredToolCount: declared.length,
    implicitReadOnly,
    summary: parts.join(' · '),
  };
}

/** Whether a role carries a non-default permission override (excluding a pure unrecognised-mode fallback). */
export function roleHasOverride(role: RoleView, state: PendingRolePermissions): boolean {
  const hasExplicitMode = state.permissionMode !== null && state.permissionModeFallback === null;
  const hasRestrictions = role.toolRestrictions !== null && Object.keys(role.toolRestrictions).length > 0;
  return hasExplicitMode || state.readOnly || state.canPublishArtifacts || hasRestrictions;
}

/** Whether a role carries an unresolved unrecognised permission_mode fallback gap. */
export function roleHasGap(state: PendingRolePermissions): boolean {
  return state.permissionModeFallback !== null;
}

/** Partition roles for the matrix filter bar (`All`, `Overridden`, `Gaps`). */
export function filterPermissionRoles(
  roles: readonly RoleView[],
  rolePermissions: Readonly<Record<string, PendingRolePermissions>>,
  filter: PermissionsMatrixFilter,
): readonly RoleView[] {
  if (filter === 'all') return roles;
  return roles.filter((role) => {
    const state = rolePermissions[role.role];
    if (state === undefined) return false;
    return filter === 'gaps' ? roleHasGap(state) : roleHasOverride(role, state);
  });
}

export interface PostureSummary {
  readonly modeLabel: string;
  readonly modeStep: number;
  readonly runtimeFallback: string | null;
  readonly confinementLabel: string;
  readonly confinementTone: 'ok' | 'warn' | 'muted';
  readonly confinementMeta: string;
  readonly confinementFill: number;
  readonly fallbackCount: number;
  readonly overrideCount: number;
  readonly roleCount: number;
}

/** Derive the three top-band posture readings from the current pending settings and confinement verdict. */
export function postureSummaryOf(
  runtime: { readonly permission_mode: string; readonly sandbox_mode: string; readonly sandbox_writable_roots: readonly string[]; readonly network_egress_policy: string },
  runtimeFallback: string | null,
  roles: readonly RoleView[],
  rolePermissions: Readonly<Record<string, PendingRolePermissions>>,
  confinement: ConfinementVerdict | null,
): PostureSummary {
  const mode = asPreset(runtime.permission_mode);
  const modeLabel = PRESET_LABEL[mode];
  const modeStep = PRESET_STEP[mode];

  const unavailable = confinement !== null && !confinement.available && runtime.sandbox_mode !== 'off';
  let confinementLabel = 'Off';
  let confinementTone: 'ok' | 'warn' | 'muted' = 'muted';
  let confinementFill = 0;
  if (runtime.sandbox_mode === 'read-only') {
    confinementLabel = 'Read-only';
    confinementTone = unavailable ? 'warn' : 'ok';
    confinementFill = 100;
  } else if (runtime.sandbox_mode === 'workspace-write') {
    confinementLabel = 'Workspace write';
    confinementTone = unavailable ? 'warn' : 'ok';
    confinementFill = 72;
  }

  let confinementMeta: string;
  if (unavailable) {
    confinementMeta = 'unavailable';
  } else if (runtime.sandbox_mode === 'off') {
    confinementMeta = `egress: ${runtime.network_egress_policy}`;
  } else if (runtime.sandbox_writable_roots.length > 0) {
    const n = runtime.sandbox_writable_roots.length;
    confinementMeta = `${n} ${n === 1 ? 'root' : 'roots'}`;
  } else {
    confinementMeta = 'workspace only';
  }

  let roleFallbacks = 0;
  let overrideCount = 0;
  for (const role of roles) {
    const state = rolePermissions[role.role];
    if (state === undefined) continue;
    if (roleHasGap(state)) roleFallbacks += 1;
    if (roleHasOverride(role, state)) overrideCount += 1;
  }

  return {
    modeLabel,
    modeStep,
    runtimeFallback,
    confinementLabel,
    confinementTone,
    confinementMeta,
    confinementFill,
    fallbackCount: roleFallbacks + (runtimeFallback !== null ? 1 : 0),
    overrideCount,
    roleCount: roles.length,
  };
}

/** Body-portaled `(i)` explanation popover anchored via the shared `panelPlacement` geometry. */
function InfoPopover({
  label,
  description,
  configKey,
  meta,
}: {
  readonly label: string;
  readonly description: string;
  readonly configKey: string;
  readonly meta?: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<PanelBox | null>(null);
  const popoverId = useId();

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) trigger?.focus();
  }, [trigger]);

  useLayoutEffect(() => {
    if (!open || trigger === null) return;
    const measure = () => {
      const r = trigger.getBoundingClientRect();
      const up = r.top > window.innerHeight - r.bottom;
      setBox(panelPlacement(
        { left: r.left, bottom: up ? r.top - PANEL_GAP : r.bottom, width: r.width },
        { width: window.innerWidth, height: window.innerHeight },
        panelRef.current?.offsetWidth ?? 320,
      ));
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, trigger]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!(e.target instanceof Node)) return;
      if (panelRef.current?.contains(e.target) || trigger?.contains(e.target)) return;
      close(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(true);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, close, trigger]);

  const panel = open ? (
    <div
      ref={panelRef}
      id={popoverId}
      className="perm-popover"
      role="dialog"
      aria-label={`Explanation: ${label}`}
      style={box ? { left: box.left, ...(box.top !== undefined ? { top: box.top } : { bottom: box.bottom }), maxHeight: box.maxHeight } : undefined}
    >
      <p className="perm-popover__desc">{description}</p>
      <div className="perm-popover__meta">
        <code className="mono perm-popover__key">{configKey}</code>
        {meta ? <span className="perm-popover__note">{meta}</span> : null}
      </div>
    </div>
  ) : null;

  return (
    <>
      <DesignButton
        ref={setTrigger}
        type="button"
        className="btn btn-ghost btn-icon perm-info-btn"
        aria-label={`Explanation: ${label}`}
        title={`Explanation: ${label}`}
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <i className="ph ph-info" aria-hidden="true" />
      </DesignButton>
      {panel !== null && (typeof document !== 'undefined' ? createPortal(panel, document.body) : panel)}
    </>
  );
}

type ConfirmState =
  | null
  | { readonly kind: 'outside' }
  | { readonly kind: 'autonomous' }
  | { readonly kind: 'role-autonomous'; readonly role: string };

export function PermissionsSettings(props: ConfigSettingsProps) {
  const { snapshot, pending, onChange } = props;
  const [filter, setFilter] = useState<PermissionsMatrixFilter>('all');
  const [expandedRole, setExpandedRole] = useState<string | null>(() => snapshot?.roles.find((r) => r.permissionModeFallback !== null)?.role ?? null);
  const [confirm, setConfirm] = useState<ConfirmState>(null);

  if (!snapshot || !pending) {
    return <p className="text-secondary">{props.loading ? 'Reading the configuration…' : props.error ?? 'No configuration service.'}</p>;
  }
  if (!snapshot.loadOk) return <Fatal snapshot={snapshot} />;

  const rt = pending.runtime;
  const runMode = asPreset(rt.permission_mode);
  const from = (key: string): ValueOrigin =>
    snapshot.rawRuntime.workspace !== null && key in snapshot.rawRuntime.workspace
      ? 'workspace'
      : snapshot.rawRuntime.global !== null && key in snapshot.rawRuntime.global
        ? 'global'
        : 'default';

  const posture = postureSummaryOf(rt, pending.runtimePermissionModeFallback, snapshot.roles, pending.rolePermissions, props.confinement ?? null);
  const visibleRoles = filterPermissionRoles(snapshot.roles, pending.rolePermissions, filter);
  const roleFallbackCount = snapshot.roles.filter((r) => {
    const s = pending.rolePermissions[r.role];
    return s !== undefined && roleHasGap(s);
  }).length;
  const roleOverrideCount = snapshot.roles.filter((r) => {
    const s = pending.rolePermissions[r.role];
    return s !== undefined && roleHasOverride(r, s);
  }).length;

  const toggleRow = (roleName: string) => {
    setExpandedRole((current) => (current === roleName ? null : roleName));
  };

  const formatRestrictions = (restrictions: Readonly<Record<string, readonly string[]>> | null): string | null => {
    if (restrictions === null) return null;
    const entries = Object.entries(restrictions);
    if (entries.length === 0) return null;
    return entries.map(([target, list]) => (list.length === 0 ? `${target}: blocked` : `${target}: ${list.join(', ')}`)).join(' · ');
  };

  const remainingMeter = Math.max(0, posture.roleCount - posture.fallbackCount - posture.overrideCount);

  return (
    <div className="settings__section perm-page" data-testid="permissions-posture-page">
      <SettingsTitle>Permissions</SettingsTitle>

      {/* 1. Run posture strip */}
      <section className="perm-posture" aria-label="Run posture" {...layoutContractAttributes(PERMISSIONS_POSTURE_LAYOUT)}>
        <div className="perm-posture__item" data-testid="posture-run-default">
          <div className="perm-posture__head">
            <span className="perm-posture__label">Run default</span>
            <InfoPopover
              label="Run default"
              description="The permission mode a run starts in for every role that does not pin its own mode."
              configKey={`runtime.permission_mode = "${rt.permission_mode}"`}
              meta="Values: restricted, ask, autonomous · Default: ask · Strictest first"
            />
          </div>
          <div className="perm-posture__val">
            {posture.runtimeFallback !== null ? (
              <span className="perm-state perm-state--warn"><span className="perm-dot" aria-hidden="true" />{posture.modeLabel}</span>
            ) : (
              <span>{posture.modeLabel}</span>
            )}
            <span className="text-tertiary mono">{posture.modeStep} of 3</span>
          </div>
          <div className="perm-meter-segs" aria-hidden="true">
            {PERMISSION_PRESETS.map((preset, index) => {
              const active = index < posture.modeStep;
              const warn = active && posture.runtimeFallback !== null;
              return <span key={preset} className={`perm-meter-seg${active ? (warn ? ' is-warn' : ' is-active') : ''}`} />;
            })}
          </div>
        </div>

        <div className="perm-posture__item" data-testid="posture-confinement">
          <div className="perm-posture__head">
            <span className="perm-posture__label">Confinement</span>
            <InfoPopover
              label="Confinement"
              description="Operating-system file and network boundary applied while agents run shell commands. Denied hosts override allowed hosts."
              configKey={`runtime.sandbox_mode = "${rt.sandbox_mode}" · runtime.network_egress_policy = "${rt.network_egress_policy}"`}
              meta="Modes: off, workspace-write, read-only · Egress: allow, ask, deny"
            />
          </div>
          <div className="perm-posture__val">
            <span className={`perm-state perm-state--${posture.confinementTone}`}>
              <span className="perm-dot" aria-hidden="true" />
              {posture.confinementLabel}
            </span>
            <span className="text-tertiary mono">{posture.confinementMeta}</span>
          </div>
          <div className="perm-meter-bar" aria-hidden="true">
            {posture.confinementFill > 0 ? (
              <span
                className={`perm-meter-bar__fill perm-meter-bar__fill--${posture.confinementTone === 'warn' ? 'warn' : 'ok'}`}
                style={{ flexGrow: posture.confinementFill }}
              />
            ) : null}
            {posture.confinementFill < 100 ? (
              <span className="perm-meter-bar__rest" style={{ flexGrow: 100 - posture.confinementFill }} />
            ) : null}
          </div>
        </div>

        <div className="perm-posture__item" data-testid="posture-overrides-gaps">
          <div className="perm-posture__head">
            <span className="perm-posture__label">Overrides and gaps</span>
            <InfoPopover
              label="Overrides and gaps"
              description="Counts roles that override the run default (mode, read-only, artifact publishing, or tool restrictions) plus any unrecognised mode that fell back to restricted on load."
              configKey="personas.<role>.{permission_mode, read_only, can_publish_artifacts, tool_restrictions}"
              meta="An unrecognised mode falls back to restricted without failing configuration load"
            />
          </div>
          <div className="perm-posture__val">
            {posture.fallbackCount > 0 ? (
              <span className="perm-state perm-state--warn">
                <span className="perm-dot" aria-hidden="true" />
                {posture.fallbackCount} {posture.fallbackCount === 1 ? 'fallback' : 'fallbacks'}
                {posture.overrideCount > 0 ? ` · ${posture.overrideCount} ${posture.overrideCount === 1 ? 'override' : 'overrides'}` : ''}
              </span>
            ) : posture.overrideCount > 0 ? (
              <span className="perm-state perm-state--accent">
                <span className="perm-dot" aria-hidden="true" />
                {posture.overrideCount} {posture.overrideCount === 1 ? 'override' : 'overrides'}
              </span>
            ) : (
              <span className="perm-state perm-state--muted">All defaults</span>
            )}
            <span className="text-tertiary mono">{posture.roleCount} {posture.roleCount === 1 ? 'role' : 'roles'}</span>
          </div>
          <div className="perm-meter-bar" aria-hidden="true">
            {posture.fallbackCount > 0 ? <span className="perm-meter-bar__fill perm-meter-bar__fill--warn" style={{ flexGrow: posture.fallbackCount }} /> : null}
            {posture.overrideCount > 0 ? <span className="perm-meter-bar__fill perm-meter-bar__fill--accent" style={{ flexGrow: posture.overrideCount }} /> : null}
            {remainingMeter > 0 || (posture.fallbackCount === 0 && posture.overrideCount === 0) ? (
              <span className="perm-meter-bar__rest" style={{ flexGrow: Math.max(1, remainingMeter) }} />
            ) : null}
          </div>
        </div>
      </section>

      {pending.runtimePermissionModeFallback !== null ? (
        <div className="perm-banner" role="status" data-testid="runtime-fallback-banner">
          <span>
            Unrecognised run default <code className="mono">{pending.runtimePermissionModeFallback}</code> fell back to <code className="mono">restricted</code> on load.
          </span>
          <DesignButton
            type="button"
            className="btn btn-ghost btn-compact"
            onClick={() => onChange({ kind: 'runtime', key: 'permission_mode', value: 'ask' })}
          >
            Reset to ask
          </DesignButton>
        </div>
      ) : null}

      {/* 2. Roles × permissions matrix */}
      <section className="perm-section" aria-label="Roles and their permissions" {...layoutContractAttributes(PERMISSIONS_MATRIX_LAYOUT)}>
        <div className="perm-section__head">
          <h2 className="perm-section__heading">
            Roles and their permissions
            <InfoPopover
              label="Roles and their permissions"
              description="One row per role showing its effective permission mode, read-only posture, artifact publishing grant, tool capabilities, and outside-workspace access. Select a row to edit it inline."
              configKey="personas.<role>.{permission_mode, read_only, can_publish_artifacts, tool_restrictions}"
              meta="Changes save to this workspace's .rotaris/agents.yaml when you press Save"
            />
          </h2>
          <div className="perm-filters" role="group" aria-label="Filter roles">
            <DesignButton
              type="button"
              className={`btn btn-ghost btn-compact perm-filter${filter === 'all' ? ' is-active' : ''}`}
              aria-pressed={filter === 'all'}
              onClick={() => setFilter('all')}
            >
              All {snapshot.roles.length}
            </DesignButton>
            <DesignButton
              type="button"
              className={`btn btn-ghost btn-compact perm-filter${filter === 'overridden' ? ' is-active' : ''}`}
              aria-pressed={filter === 'overridden'}
              onClick={() => setFilter('overridden')}
            >
              Overridden{roleOverrideCount > 0 ? ` (${roleOverrideCount})` : ''}
            </DesignButton>
            <DesignButton
              type="button"
              className={`btn btn-ghost btn-compact perm-filter${filter === 'gaps' ? ' is-active' : ''}${roleFallbackCount > 0 ? ' has-gaps' : ''}`}
              aria-pressed={filter === 'gaps'}
              onClick={() => setFilter('gaps')}
            >
              Gaps{roleFallbackCount > 0 ? ` (${roleFallbackCount})` : ''}
            </DesignButton>
          </div>
        </div>

        <DesignTable className="perm-matrix" aria-label="Roles and their permissions">
          <thead>
            <tr>
              <th scope="col">Role</th>
              <th scope="col">Mode</th>
              <th scope="col">Read-only</th>
              <th scope="col">Publish</th>
              <th scope="col">Tools</th>
              <th scope="col">Outside access</th>
            </tr>
          </thead>
          <tbody>
            {visibleRoles.map((role) => {
              const state: PendingRolePermissions = pending.rolePermissions[role.role] ?? {
                permissionMode: role.permissionMode,
                permissionModeFallback: role.permissionModeFallback,
                permissionModeOrigin: role.permissionModeOrigin,
                readOnly: role.readOnly,
                readOnlyOrigin: role.readOnlyOrigin,
                canPublishArtifacts: role.canPublishArtifacts,
                canPublishArtifactsOrigin: role.canPublishArtifactsOrigin,
              };
              const isExpanded = expandedRole === role.role;
              const isGap = roleHasGap(state);
              const isOverridden = roleHasOverride(role, state);
              const caps = roleCapabilitiesOf(role, state.readOnly);
              const detailId = `perm-detail-${role.role}`;
              const restrictionsText = formatRestrictions(role.toolRestrictions);

              return (
                <RoleMatrixRows
                  key={role.role}
                  role={role}
                  state={state}
                  runMode={runMode}
                  allowOutside={rt.allow_outside_workspace}
                  caps={caps}
                  isExpanded={isExpanded}
                  isGap={isGap}
                  isOverridden={isOverridden}
                  detailId={detailId}
                  restrictionsText={restrictionsText}
                  onToggle={() => toggleRow(role.role)}
                  onChangeMode={(mode) => {
                    if (mode === 'autonomous') setConfirm({ kind: 'role-autonomous', role: role.role });
                    else onChange({ kind: 'rolePermission', role: role.role, permissionMode: mode });
                  }}
                  onResetFallback={() => onChange({ kind: 'rolePermission', role: role.role, clearFallback: true })}
                  onToggleReadOnly={(next) => onChange({ kind: 'rolePermission', role: role.role, readOnly: next })}
                  onTogglePublish={(next) => onChange({ kind: 'rolePermission', role: role.role, canPublishArtifacts: next })}
                  onToggleOutside={(next) => {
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
            {filter === 'gaps'
              ? 'No roles have an unresolved fallback gap.'
              : filter === 'overridden'
                ? 'No roles override the run default.'
                : 'No roles configured.'}
          </p>
        ) : null}
      </section>

      {/* 3. Run defaults & Security policy — preserves REQ-CONFIG-320/327 and REQ-SANDBOX-113..130 */}
      <h2 className="settings__heading">Run defaults</h2>
      <div className="settings__action">
        <span>Permission mode</span>
        <div className="seg" role="radiogroup" aria-label="Permission mode, strictest first">
          {PERMISSION_PRESETS.map((m) => (
            <DesignButton
              key={m}
              type="button"
              role="radio"
              aria-checked={rt.permission_mode === m}
              className={`seg-opt${rt.permission_mode === m ? ' is-active' : ''}`}
              onClick={() => {
                if (m === 'autonomous') setConfirm({ kind: 'autonomous' });
                else onChange({ kind: 'runtime', key: 'permission_mode', value: m });
              }}
            >
              {m}
            </DesignButton>
          ))}
        </div>
        <Origin of={from('permission_mode')} />
        <Hint about="Permission mode">The preset a run starts from. Deferred to Save; it never reaches a live run — the composer's control does that.</Hint>
      </div>

      <div className="settings__action">
        <span id="outside-label">Allow outside workspace</span>
        <DesignButton
          type="button"
          className={`toggle${rt.allow_outside_workspace ? ' is-on' : ''}`}
          role="switch"
          aria-labelledby="outside-label"
          aria-description={`Allow outside workspace is ${rt.allow_outside_workspace ? 'enabled' : 'disabled'}.`}
          aria-checked={rt.allow_outside_workspace}
          onClick={() => {
            if (!rt.allow_outside_workspace) setConfirm({ kind: 'outside' });
            else onChange({ kind: 'runtime', key: 'allow_outside_workspace', value: false });
          }}
        />
        <Origin of={from('allow_outside_workspace')} />
        <Hint about="Allow outside workspace">Lets agents read and change files outside the chosen workspace.</Hint>
      </div>

      <div className="settings__action" data-testid="redaction-row">
        <span>Secret redaction</span>
        <span className="text-secondary">Always on</span>
        <Origin of="fixed" />
        <Hint about="Secret redaction">Secret redaction is always active; there is no way to disable it from this screen.</Hint>
      </div>

      <h2 className="settings__heading">Security policy</h2>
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
          title={`Pin ${roleDisplayName(confirm.role)} to autonomous mode?`}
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

interface RoleMatrixRowsProps {
  readonly role: RoleView;
  readonly state: PendingRolePermissions;
  readonly runMode: PermissionPreset;
  readonly allowOutside: boolean;
  readonly caps: RoleCapabilities;
  readonly isExpanded: boolean;
  readonly isGap: boolean;
  readonly isOverridden: boolean;
  readonly detailId: string;
  readonly restrictionsText: string | null;
  readonly onToggle: () => void;
  readonly onChangeMode: (mode: PermissionPreset | null) => void;
  readonly onResetFallback: () => void;
  readonly onToggleReadOnly: (next: boolean) => void;
  readonly onTogglePublish: (next: boolean) => void;
  readonly onToggleOutside: (next: boolean) => void;
}

function RoleMatrixRows({
  role,
  state,
  runMode,
  allowOutside,
  caps,
  isExpanded,
  isGap,
  isOverridden,
  detailId,
  restrictionsText,
  onToggle,
  onChangeMode,
  onResetFallback,
  onToggleReadOnly,
  onTogglePublish,
  onToggleOutside,
}: RoleMatrixRowsProps) {
  const displayName = roleDisplayName(role.role);
  const canDeclareArtifactWrite = role.declaredTools.includes('artifact_write');

  return (
    <>
      <tr
        className={`perm-matrix__row${isExpanded ? ' is-expanded' : ''}${isGap ? ' has-gap' : ''}`}
        data-role={role.role}
        data-expanded={isExpanded ? 'true' : 'false'}
        onClick={onToggle}
      >
        <td>
          <span className="perm-matrix__persona">
            <DesignButton
              type="button"
              className="perm-matrix__trigger"
              aria-expanded={isExpanded}
              aria-controls={detailId}
              onClick={(e) => {
                e.stopPropagation();
                onToggle();
              }}
            >
              <i className={`ph ${isExpanded ? 'ph-caret-down' : 'ph-caret-right'} perm-matrix__caret`} aria-hidden="true" />
              <span className="perm-matrix__name">{displayName}</span>
            </DesignButton>
            {isExpanded ? (
              <span className="perm-matrix__note">open</span>
            ) : isOverridden ? (
              <span className="perm-matrix__note">pinned</span>
            ) : null}
            <InfoPopover
              label={displayName}
              description={roleDescription(role)}
              configKey={`personas.${role.role}`}
              meta={`${caps.declaredToolCount} declared ${caps.declaredToolCount === 1 ? 'tool' : 'tools'} · ${allowOutside ? 'outside workspace allowed' : 'workspace only'}`}
            />
          </span>
        </td>

        <td>
          {isGap ? (
            <span className="perm-matrix__mode-cell">
              <span className="perm-state perm-state--warn">
                <span className="perm-dot" aria-hidden="true" />
                Restricted
              </span>
              <InfoPopover
                label={`Mode for ${displayName}`}
                description="The configured value was unrecognised and fell back to the strictest preset (restricted) on load so configuration loading did not fail."
                configKey={`personas.${role.role}.permission_mode = "${state.permissionModeFallback}" → "restricted"`}
                meta="Allowed values: restricted, ask, autonomous"
              />
            </span>
          ) : state.permissionMode !== null ? (
            <span className="perm-state perm-state--accent">
              <span className="perm-dot" aria-hidden="true" />
              {PRESET_LABEL[state.permissionMode]}
            </span>
          ) : (
            <span className="perm-state perm-state--muted">
              <span className="perm-dot" aria-hidden="true" />
              inherits {PRESET_LABEL[runMode]}
            </span>
          )}
        </td>

        <td>
          {state.readOnly ? (
            <span className="perm-state perm-state--ok">
              <span className="perm-dot" aria-hidden="true" />
              yes
            </span>
          ) : caps.implicitReadOnly ? (
            <span className="perm-state perm-state--muted">read tools</span>
          ) : (
            <>
              <span className="perm-quiet-dash" aria-hidden="true" />
              <span className="visually-hidden">no</span>
            </>
          )}
        </td>

        <td>
          {state.canPublishArtifacts ? (
            <span className="perm-state perm-state--warn">
              <span className="perm-dot" aria-hidden="true" />
              allowed
            </span>
          ) : (
            <>
              <span className="perm-quiet-dash" aria-hidden="true" />
              <span className="visually-hidden">no</span>
            </>
          )}
        </td>

        <td>
          <span className="perm-cap-bar" title={caps.summary}>
            <span className="perm-cap-blocks" aria-hidden="true">
              {caps.channels.map((ch) => (
                <span
                  key={ch.id}
                  className={`perm-cap-block${ch.active ? ` is-${ch.id}` : ch.stripped ? ' is-stripped' : ''}`}
                />
              ))}
            </span>
            <span className="perm-cap-count mono">{caps.activeCount} of 4</span>
          </span>
        </td>

        <td>
          {allowOutside ? (
            <span className="perm-state perm-state--warn">
              <span className="perm-dot" aria-hidden="true" />
              outside allowed
            </span>
          ) : (
            <span className="perm-state perm-state--muted">workspace only</span>
          )}
        </td>
      </tr>

      {isExpanded ? (
        <tr id={detailId} className="perm-matrix__detail-row" data-role-detail={role.role}>
          <td colSpan={6}>
            <div className="perm-detail">
              {isGap ? (
                <div className="perm-banner" role="status" data-testid={`role-fallback-banner-${role.role}`}>
                  <span>
                    Unrecognised value <code className="mono">{state.permissionModeFallback}</code> fell back to <code className="mono">restricted</code> on load.
                  </span>
                  <DesignButton
                    type="button"
                    className="btn btn-ghost btn-compact"
                    data-testid={`reset-fallback-${role.role}`}
                    onClick={onResetFallback}
                  >
                    Reset value
                  </DesignButton>
                </div>
              ) : null}

              <div className="perm-detail__col">
                <div className="perm-detail__row">
                  <span className="perm-detail__label">
                    Role mode
                    <InfoPopover
                      label={`Role mode for ${displayName}`}
                      description="Pins the permission mode for this role, overriding the run default. Inherit follows runtime.permission_mode."
                      configKey={`personas.${role.role}.permission_mode`}
                      meta="Unset means inherit the run default"
                    />
                  </span>
                  <div className="seg perm-seg" role="radiogroup" aria-label={`Permission mode for ${role.role}`}>
                    <DesignButton
                      type="button"
                      role="radio"
                      aria-checked={state.permissionMode === null}
                      className={`seg-opt${state.permissionMode === null ? ' is-active' : ''}`}
                      onClick={() => onChangeMode(null)}
                    >
                      Inherit
                    </DesignButton>
                    {PERMISSION_PRESETS.map((preset) => {
                      const active = state.permissionMode === preset;
                      const warnActive = active && isGap && preset === 'restricted';
                      return (
                        <DesignButton
                          key={preset}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`seg-opt${active ? ' is-active' : ''}${warnActive ? ' is-warn' : ''}`}
                          onClick={() => onChangeMode(preset)}
                        >
                          {PRESET_LABEL[preset]}
                        </DesignButton>
                      );
                    })}
                  </div>
                </div>

                <div className="perm-detail__row">
                  <span className="perm-detail__label">
                    Read-only
                    <InfoPopover
                      label={`Read-only for ${displayName}`}
                      description="Restricts this role to read-only tools regardless of permission mode, withholding write and shell tools as well as mutating MCP tools."
                      configKey={`personas.${role.role}.read_only = ${String(state.readOnly)}`}
                    />
                  </span>
                  <DesignButton
                    type="button"
                    className={`toggle${state.readOnly ? ' is-on' : ''}`}
                    role="switch"
                    aria-label={`Read-only for ${role.role}`}
                    aria-description={`Read-only for ${displayName} is ${state.readOnly ? 'enabled' : 'disabled'}.`}
                    aria-checked={state.readOnly}
                    onClick={() => onToggleReadOnly(!state.readOnly)}
                  />
                </div>

                <div className="perm-detail__row">
                  <span className="perm-detail__label">
                    Publish artifacts
                    <InfoPopover
                      label={`Publish artifacts for ${displayName}`}
                      description="Permits this role to publish finished artifacts when artifact_write is declared. No built-in role carries this grant by default."
                      configKey={`personas.${role.role}.can_publish_artifacts = ${String(state.canPublishArtifacts)}`}
                    />
                  </span>
                  <DesignButton
                    type="button"
                    className={`toggle${state.canPublishArtifacts ? ' is-on' : ''}`}
                    role="switch"
                    aria-label={`Publish artifacts for ${role.role}`}
                    aria-description={`Publish artifacts for ${displayName} is ${state.canPublishArtifacts ? 'enabled' : 'disabled'}.`}
                    aria-checked={state.canPublishArtifacts}
                    onClick={() => onTogglePublish(!state.canPublishArtifacts)}
                  />
                </div>
                {state.canPublishArtifacts && !canDeclareArtifactWrite ? (
                  <p className="perm-detail__note text-tertiary">
                    This role does not declare <code className="mono">artifact_write</code> yet; declare it in configuration to publish artifacts.
                  </p>
                ) : null}
              </div>

              <div className="perm-detail__col">
                <div className="perm-detail__row">
                  <span className="perm-detail__label">
                    Tool restrictions
                    <InfoPopover
                      label={`Tool restrictions for ${displayName}`}
                      description="Narrows the tool set or restricts specific tools when this role runs or delegates."
                      configKey={`personas.${role.role}.tool_restrictions`}
                      meta="Empty means no restrictions"
                    />
                  </span>
                  {restrictionsText !== null ? (
                    <span className="mono perm-detail__value">{restrictionsText}</span>
                  ) : (
                    <span className="text-tertiary">none set</span>
                  )}
                </div>

                <div className="perm-detail__row perm-detail__row--tools">
                  <span className="perm-detail__label">Declared tools</span>
                  <span className="mono perm-detail__tools text-secondary">
                    {role.declaredTools.length > 0 ? role.declaredTools.join(', ') : 'none'}
                  </span>
                </div>

                <div className="perm-detail__workspace">
                  <div className="perm-detail__row">
                    <span className="perm-detail__label">
                      Access outside workspace
                      <span className="perm-detail__scope text-tertiary">all roles</span>
                      <InfoPopover
                        label="Access outside workspace"
                        description="Applies to the entire workspace rather than this role alone: lets agents read and write paths outside the workspace root."
                        configKey={`runtime.allow_outside_workspace = ${String(allowOutside)}`}
                        meta="Requires confirmation before enabling"
                      />
                    </span>
                    <DesignButton
                      type="button"
                      className={`toggle${allowOutside ? ' is-on' : ''}`}
                      role="switch"
                      aria-label="Access outside workspace (workspace-wide)"
                      aria-description={`Access outside workspace is ${allowOutside ? 'enabled' : 'disabled'}.`}
                      aria-checked={allowOutside}
                      onClick={() => onToggleOutside(!allowOutside)}
                    />
                  </div>
                </div>
              </div>
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}
