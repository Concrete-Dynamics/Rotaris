import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BUILT_IN_ROLE_TOOLS, STORE_CONFIG_DEFAULT } from '@rotaris/contracts';
import type { Timers } from '@rotaris/kernel';
import { commitDesktopSave, instructionFiles, INSTRUCTION_FILE_NAMES, readSnapshot } from './snapshot.js';
import { loadConfiguration } from './load.js';
// The machine-wide base follows the skills ladder's own predicate (REQ-WORKSPACE-051), imported from there.
import { hasEtcHierarchy } from './skills/roots.js';

const made: string[] = [];
const dir = (prefix: string): string => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  made.push(d);
  return d;
};
afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }); });

/**
 * An isolated discovery env: a scratch global dir, a scratch home and a scratch machine-wide base, all holding no
 * files. The machine-wide base is named too, because on a Linux host the default is the real `/etc/codex`.
 */
const isolated = () => ({ globalDir: dir('rotaris-instructions-global-'), home: dir('rotaris-instructions-home-'), machineDir: dir('rotaris-instructions-machine-'), platform: 'linux' as const });

describe('PD-WORKSPACE-002 — the Instructions inventory', () => {
  it('lists nothing without a workspace, and nothing in a workspace that has no file', () => {
    const env = isolated();
    expect(instructionFiles('', env)).toEqual([]);
    expect(instructionFiles('   ', env)).toEqual([]);
    expect(instructionFiles(dir('rotaris-instructions-'), env)).toEqual([]);
  });

  it('lists the workspace files where they exist, in discovery order, by absolute path', () => {
    const env = isolated();
    const root = dir('rotaris-instructions-');
    writeFileSync(join(root, 'AGENTS.override.md'), 'override\n');
    expect(instructionFiles(root, env)).toEqual([
      { id: 'workspace:AGENTS.override.md', name: 'AGENTS.override.md', path: join(root, 'AGENTS.override.md'), source: 'workspace' },
    ]);
    writeFileSync(join(root, 'AGENTS.md'), 'standing\n');
    writeFileSync(join(root, 'CLAUDE.md'), 'claude\n');
    writeFileSync(join(root, 'CLAUDE.override.md'), 'claude override\n');
    expect(instructionFiles(root, env)).toEqual([
      { id: 'workspace:AGENTS.md', name: 'AGENTS.md', path: join(root, 'AGENTS.md'), source: 'workspace' },
      { id: 'workspace:AGENTS.override.md', name: 'AGENTS.override.md', path: join(root, 'AGENTS.override.md'), source: 'workspace' },
      { id: 'workspace:CLAUDE.md', name: 'CLAUDE.md', path: join(root, 'CLAUDE.md'), source: 'workspace' },
      { id: 'workspace:CLAUDE.override.md', name: 'CLAUDE.override.md', path: join(root, 'CLAUDE.override.md'), source: 'workspace' },
    ]);
    expect([...INSTRUCTION_FILE_NAMES]).toEqual(['AGENTS.md', 'AGENTS.override.md', 'CLAUDE.md', 'CLAUDE.override.md']);
  });

  it('a directory carrying one of the names is not an instruction file', () => {
    const env = isolated();
    const root = dir('rotaris-instructions-');
    mkdirSync(join(root, 'AGENTS.md'));
    expect(instructionFiles(root, env)).toEqual([]);
  });

  it('lists the global pair after the workspace files', () => {
    const home = dir('rotaris-instructions-home-');
    const globalDir = dir('rotaris-instructions-global-');
    const env = { globalDir, home, machineDir: dir('rotaris-instructions-machine-'), platform: 'linux' as const };
    const root = dir('rotaris-instructions-');
    writeFileSync(join(root, 'AGENTS.md'), 'standing\n');
    writeFileSync(join(globalDir, 'AGENTS.md'), 'global standing\n');
    writeFileSync(join(globalDir, 'CLAUDE.md'), 'global claude\n');
    expect(instructionFiles(root, env)).toEqual([
      { id: 'workspace:AGENTS.md', name: 'AGENTS.md', path: join(root, 'AGENTS.md'), source: 'workspace' },
      { id: 'global:AGENTS.md', name: 'AGENTS.md', path: join(globalDir, 'AGENTS.md'), source: 'global' },
      { id: 'global:CLAUDE.md', name: 'CLAUDE.md', path: join(globalDir, 'CLAUDE.md'), source: 'global' },
    ]);
  });

  it('lists the home-relative bases in order, and the machine base off Windows only', () => {
    const home = dir('rotaris-instructions-home-');
    const globalDir = dir('rotaris-instructions-global-');
    const root = dir('rotaris-instructions-');
    mkdirSync(join(home, '.agents'), { recursive: true });
    mkdirSync(join(home, '.config', 'opencode'), { recursive: true });
    writeFileSync(join(home, '.agents', 'CLAUDE.md'), 'user agents claude\n');
    writeFileSync(join(home, '.config', 'opencode', 'AGENTS.md'), 'user opencode agents\n');
    const env = { globalDir, home, machineDir: dir('rotaris-instructions-machine-'), platform: 'linux' as const };
    const listed = instructionFiles(root, env);
    expect(listed.map((f) => f.id)).toEqual(['user-agents:CLAUDE.md', 'user-opencode:AGENTS.md']);
    expect(listed[0]).toMatchObject({ name: 'CLAUDE.md', source: 'user (~/.agents)' });
    expect(listed[1]).toMatchObject({ name: 'AGENTS.md', source: 'user (~/.config/opencode)' });
    // The machine-wide base follows the skill platform rule: read where an `/etc` hierarchy exists, nowhere else.
    expect(hasEtcHierarchy('linux')).toBe(true);
    expect(hasEtcHierarchy('darwin')).toBe(true);
    expect(hasEtcHierarchy('win32')).toBe(false);
  });

  it('reads the machine-wide base from the directory it is given, keeping its identity and label, and never on Windows', () => {
    const env = isolated();
    const root = dir('rotaris-instructions-');
    writeFileSync(join(env.machineDir, 'AGENTS.md'), 'machine agents\n');
    writeFileSync(join(env.machineDir, 'CLAUDE.md'), 'machine claude\n');
    // The directory moves; the base does not — the same stable identity and the same label the inventory shows.
    expect(instructionFiles(root, env)).toEqual([
      { id: 'machine-codex:AGENTS.md', name: 'AGENTS.md', path: join(env.machineDir, 'AGENTS.md'), source: 'machine (/etc/codex)' },
      { id: 'machine-codex:CLAUDE.md', name: 'CLAUDE.md', path: join(env.machineDir, 'CLAUDE.md'), source: 'machine (/etc/codex)' },
    ]);
    // The platform rule stands above the directory: a platform with no `/etc` hierarchy reads no machine-wide file.
    expect(instructionFiles(root, { ...env, platform: 'win32' })).toEqual([]);
  });
});

/**
 * Live-run finding K1 (R-067): a built-in role whose files state no `tools:` had an empty role view, so the inspector's
 * stand-in for an agent with no resolved set (REQ-MONITOR-060) was empty and it drew "No tools resolved.". The role view
 * now names the DECLARED tools by the run host's own rule (`declaredToolsOf`); `tools` stays what the files state.
 */
describe('REQ-MONITOR-060 / REQ-TOOLS-002: the role view names the tools each role declares', () => {
  it('a built-in role stating none declares the built-in list; a stated list wins; `tools` stays as written', () => {
    const root = dir('rotaris-roles-');
    mkdirSync(join(root, '.rotaris'), { recursive: true });
    writeFileSync(join(root, '.rotaris', 'agents.yaml'), 'personas:\n  verifier:\n    tools: [read_file, grep]\n');
    const snapshot = readSnapshot(dir('rotaris-roles-global-'), root, undefined, isolated());
    const orchestrator = snapshot.roles.find((r) => r.role === 'orchestrator')!;
    expect(orchestrator.tools).toEqual([]);
    expect(orchestrator.declaredTools).toEqual([...BUILT_IN_ROLE_TOOLS.orchestrator]);
    expect(orchestrator.declaredTools).toContain('delegate');
    const verifier = snapshot.roles.find((r) => r.role === 'verifier')!;
    expect(verifier.tools).toEqual(['read_file', 'grep']);
    expect(verifier.declaredTools).toEqual(['read_file', 'grep']);
  });
});

/** PD-CONFIG-020 clause 4 and PD-CONFIG-002 revision 2: Settings › Models reads each model's sign-in provider from the snapshot. */
describe('PD-CONFIG-020: the snapshot names the sign-in provider of each configured model', () => {
  it('modelProviders has the keys of models; an api_key_env model maps to null', () => {
    const root = dir('rotaris-providers-');
    mkdirSync(join(root, '.rotaris'), { recursive: true });
    writeFileSync(join(root, '.rotaris', 'agents.yaml'), 'models:\n  mine:\n    provider: openai-compatible\n    model_id: tiny\n    base_url: https://mine.example/v1\n    auth_provider: openai-compatible--mine\nlarge_model: mine\nlarge_model_thinking: high\n');
    const snapshot = readSnapshot(dir('rotaris-providers-global-'), root, undefined, isolated());
    expect(Object.keys(snapshot.modelProviders).sort()).toEqual([...snapshot.models].sort());
    expect(snapshot.modelProviders['mine']).toBe('openai-compatible--mine');
    expect(snapshot.modelProviders['gpt-4o']).toBeNull();
  });
  it('a fatal snapshot carries {}', () => {
    const root = dir('rotaris-providers-fatal-');
    mkdirSync(join(root, '.rotaris'), { recursive: true });
    writeFileSync(join(root, '.rotaris', 'agents.yaml'), 'runtime: [not, a, mapping\n');
    const snapshot = readSnapshot(dir('rotaris-providers-global-'), root, undefined, isolated());
    expect(snapshot.loadOk).toBe(false);
    expect(snapshot.modelProviders).toEqual({});
    expect(snapshot.signInReferences).toEqual({});
  });
});

/** PD-CONFIG-020 clause 5: Settings › Models answers a sign-in reference at the provider, and never shows the loader's copies. */
describe('PD-CONFIG-020: the snapshot says which reference only names a provider not signed in', () => {
  it('signInReferences names each such reference\'s provider; a synthetic copy\'s reference is left out where its original\'s stands', () => {
    const globalDir = dir('rotaris-references-global-');
    const root = dir('rotaris-references-');
    mkdirSync(join(root, '.rotaris'), { recursive: true });
    writeFileSync(join(root, '.rotaris', 'agents.yaml'), [
      'models:', '  mine:', '    provider: openai-compatible', '    model_id: tiny', '    base_url: https://mine.example/v1', '    auth_provider: openai-compatible--mine',
      'large_model: mine', 'large_model_thinking: high',
      'personas:', '  verifier: { model: mine, thinking: low }', '  tester: { model: nowhere }', '',
    ].join('\n'));
    const loaded = loadConfiguration({ globalDir, workspaceRoot: root });
    if (!loaded.ok) throw new Error('the configuration did not load');
    // The loader's list holds the original's reference and one for each copy it registered (REQ-CONFIG-076, REQ-CONFIG-081).
    const copies = loaded.value.referential.filter((m) => m.startsWith('models.__'));
    expect(copies).toHaveLength(2);
    const snapshot = readSnapshot(globalDir, root, undefined, isolated());
    const original = loaded.value.referential.find((m) => m.startsWith('models.mine:'))!;
    expect(snapshot.signInReferences).toEqual({ [original]: 'openai-compatible--mine' });
    // Every other reference keeps its place and its words.
    expect(snapshot.referential).toEqual(loaded.value.referential.filter((m) => !copies.includes(m)));
    expect(snapshot.referential).toContain("persona tester: model 'nowhere' names no configured model");
  });
});

/** PD-CONFIG-003 / REQ-MONITOR-286: the snapshot carries the per-agent timeout the Runtime category's third control reads. */
describe('PD-CONFIG-003: the per-agent timeout reaches the snapshot', () => {
  it('a value a file states reaches the view in seconds; with none stated it is REQ-CONFIG-113\'s 1200', () => {
    const stated = dir('rotaris-timeout-');
    mkdirSync(join(stated, '.rotaris'), { recursive: true });
    writeFileSync(join(stated, '.rotaris', 'agents.yaml'), 'runtime:\n  child_timeout: 1250\n');
    expect(readSnapshot(dir('rotaris-timeout-global-'), stated, undefined, isolated()).runtime.child_timeout).toBe(1250);
    const bare = dir('rotaris-timeout-bare-');
    expect(readSnapshot(dir('rotaris-timeout-global-'), bare, undefined, isolated()).runtime.child_timeout).toBe(1200);
  });
});

/** PD-ORCH-018 clause 9: the snapshot carries the loop supervisor's review settings the Delegation page edits. */
describe('PD-ORCH-018: the review settings reach the snapshot', () => {
  it('stated values reach the view; with none stated they are the defaults, and the model is the alias the file means, not the slot\'s model', () => {
    const stated = dir('rotaris-review-');
    mkdirSync(join(stated, '.rotaris'), { recursive: true });
    writeFileSync(join(stated, '.rotaris', 'agents.yaml'), 'small_model: gpt-4o-mini\ncircuit_breaker:\n  review_mode: periodic\n  review_interval_tool_calls: 5\n  max_redirects: 8\n  escalation: abort\n');
    expect(readSnapshot(dir('rotaris-review-global-'), stated, undefined, isolated()).circuitBreakerReview).toEqual({ review_mode: 'periodic', review_interval_tool_calls: 5, review_interval_messages: 20, max_redirects: 8, escalation: 'abort', model: 'small_model' });
    const named = dir('rotaris-review-named-');
    mkdirSync(join(named, '.rotaris'), { recursive: true });
    writeFileSync(join(named, '.rotaris', 'agents.yaml'), 'circuit_breaker:\n  model: gpt-4o\n');
    expect(readSnapshot(dir('rotaris-review-global-'), named, undefined, isolated()).circuitBreakerReview).toEqual({ review_mode: 'on_signal', review_interval_tool_calls: 20, review_interval_messages: 20, max_redirects: 5, escalation: 'warn', model: 'gpt-4o' });
  });
});


/** PD-CONFIG-015: per-role permission posture read-back, unrecognised-mode fallback reporting, and desktop save round-trip. */
describe('PD-CONFIG-015: per-role permission posture in the snapshot and desktop save', () => {
  const immediateTimers = { after: (_ms: unknown, fn: () => void) => { fn(); return { cancel: () => {} }; } } as unknown as Timers;

  it('surfaces per-role permission values, origins, tool restrictions, and unrecognised-mode fallbacks (REQ-CONFIG-105, REQ-CONFIG-106, REQ-CONFIG-109)', () => {
    const globalDir = dir('rotaris-perm-global-');
    const root = dir('rotaris-perm-ws-');
    mkdirSync(join(root, '.rotaris'), { recursive: true });
    writeFileSync(join(globalDir, 'agents.yaml'), [
      'personas:',
      '  coding-agent:',
      '    permission_mode: autonomous',
      '  tester:',
      '    permission_mode: turbo',
      '',
    ].join('\n'));
    writeFileSync(join(root, '.rotaris', 'agents.yaml'), [
      'runtime:',
      '  permission_mode: yolo',
      'personas:',
      '  verifier:',
      '    purpose: Checks the diff before sign-off',
      '    read_only: true',
      '    can_publish_artifacts: true',
      '    tool_restrictions:',
      '      terminal: [rm]',
      '',
    ].join('\n'));

    const snapshot = readSnapshot(globalDir, root, undefined, isolated());
    expect(snapshot.loadOk).toBe(true);
    expect(snapshot.runtime.permission_mode).toBe('restricted');
    expect(snapshot.runtime.permissionModeFallback).toBe('yolo');

    const coder = snapshot.roles.find((r) => r.role === 'coding-agent')!;
    expect(coder.permissionMode).toBe('autonomous');
    expect(coder.permissionModeOrigin).toBe('global');
    expect(coder.permissionModeFallback).toBeNull();

    const tester = snapshot.roles.find((r) => r.role === 'tester')!;
    expect(tester.permissionMode).toBe('restricted');
    expect(tester.permissionModeOrigin).toBe('global');
    expect(tester.permissionModeFallback).toBe('turbo');

    const reviewer = snapshot.roles.find((r) => r.role === 'verifier')!;
    expect(reviewer.permissionMode).toBeNull();
    expect(reviewer.permissionModeOrigin).toBe('default');
    expect(reviewer.readOnly).toBe(true);
    expect(reviewer.readOnlyOrigin).toBe('workspace');
    expect(reviewer.canPublishArtifacts).toBe(true);
    expect(reviewer.canPublishArtifactsOrigin).toBe('workspace');
    expect(reviewer.toolRestrictions).toEqual({ terminal: ['rm'] });
    expect(reviewer.toolRestrictionsOrigin).toBe('workspace');
    expect(reviewer.purpose).toBe('Checks the diff before sign-off');
  });

  it('commits per-role permission edits to workspace agents.yaml preserving comments, unsets keys, and clears global fallbacks with explicit null (REQ-CONFIG-053, REQ-CONFIG-252)', async () => {
    const globalDir = dir('rotaris-perm-save-g-');
    const root = dir('rotaris-perm-save-ws-');
    mkdirSync(join(root, '.rotaris'), { recursive: true });
    writeFileSync(join(globalDir, 'agents.yaml'), 'personas:\n  tester:\n    permission_mode: bogus\n');
    const wsFile = join(root, '.rotaris', 'agents.yaml');
    writeFileSync(wsFile, '# keep this comment\npersonas:\n  coding-agent:\n    model: large_model\n');

    const saved = await commitDesktopSave(globalDir, root, {
      roles: {
        'coding-agent': { workspace: { permissionMode: 'restricted', readOnly: true, canPublishArtifacts: true } },
        tester: { workspace: { permissionMode: null } },
      },
    }, immediateTimers, isolated());
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;

    const yaml = readFileSync(wsFile, 'utf8');
    expect(yaml).toContain('# keep this comment');
    expect(yaml).toContain('model: large_model');
    expect(yaml).toContain('permission_mode: restricted');
    expect(yaml).toContain('read_only: true');
    expect(yaml).toContain('can_publish_artifacts: true');
    expect(yaml).toContain('permission_mode: null');

    const coder = saved.snapshot.roles.find((r) => r.role === 'coding-agent')!;
    expect(coder.permissionMode).toBe('restricted');
    expect(coder.permissionModeOrigin).toBe('workspace');
    expect(coder.readOnly).toBe(true);
    expect(coder.canPublishArtifacts).toBe(true);

    const tester = saved.snapshot.roles.find((r) => r.role === 'tester')!;
    expect(tester.permissionMode).toBeNull();
    expect(tester.permissionModeFallback).toBeNull();

    const cleared = await commitDesktopSave(globalDir, root, {
      roles: {
        'coding-agent': { workspace: { unsetPermissionMode: true, unsetReadOnly: true, unsetCanPublishArtifacts: true } },
      },
    }, immediateTimers, isolated());
    expect(cleared.ok).toBe(true);
    if (!cleared.ok) return;
    const afterUnset = readFileSync(wsFile, 'utf8');
    expect(afterUnset).not.toContain('permission_mode: restricted');
    expect(afterUnset).not.toContain('read_only');
    expect(afterUnset).not.toContain('can_publish_artifacts');
    const coderAfter = cleared.snapshot.roles.find((r) => r.role === 'coding-agent')!;
    expect(coderAfter.permissionMode).toBeNull();
    expect(coderAfter.permissionModeOrigin).toBe('default');
    expect(coderAfter.readOnly).toBe(false);
    expect(coderAfter.canPublishArtifacts).toBe(false);
  });
});
/** PD-SESSION-006: the snapshot carries resolved and per-scope raw values for the six Session store rules. */
describe('PD-SESSION-006: storeConfig reaches ConfigSnapshot per scope', () => {
  it('falls back to STORE_CONFIG_DEFAULT with empty scope objects when neither file states session-store keys', () => {
    const bare = dir('rotaris-store-cfg-bare-');
    const snap = readSnapshot(dir('rotaris-store-cfg-global-'), bare, undefined, isolated());
    expect(snap.storeConfig).toEqual({
      resolved: { ...STORE_CONFIG_DEFAULT },
      workspace: {},
      global: {},
    });
  });

  it('preserves raw global and workspace origins including explicit null checkpoints.enabled', () => {
    const globalDir = dir('rotaris-store-cfg-g-');
    const wsRoot = dir('rotaris-store-cfg-w-');
    mkdirSync(join(wsRoot, '.rotaris'), { recursive: true });
    writeFileSync(
      join(globalDir, 'agents.yaml'),
      [
        'checkpoints:',
        '  enabled: true',
        '  max_per_session: 48',
        'runtime:',
        '  session_log_level: DEBUG',
        '',
      ].join('\n'),
    );
    writeFileSync(
      join(wsRoot, '.rotaris', 'agents.yaml'),
      [
        'worktree_storage_subpath: trees',
        'checkpoints:',
        '  enabled: null',
        '  include_untracked: false',
        'runtime:',
        '  event_retention_per_session: 50000',
        '',
      ].join('\n'),
    );
    const snap = readSnapshot(globalDir, wsRoot, undefined, isolated());
    expect(snap.storeConfig).toEqual({
      resolved: {
        checkpointsEnabled: null,
        checkpointsMaxPerSession: 48,
        checkpointsIncludeUntracked: false,
        worktreeStorageSubpath: 'trees',
        eventRetentionPerSession: 50000,
        sessionLogLevel: 'DEBUG',
      },
      workspace: {
        checkpointsEnabled: null,
        checkpointsIncludeUntracked: false,
        worktreeStorageSubpath: 'trees',
        eventRetentionPerSession: 50000,
      },
      global: {
        checkpointsEnabled: true,
        checkpointsMaxPerSession: 48,
        sessionLogLevel: 'DEBUG',
      },
    });
  });
});
