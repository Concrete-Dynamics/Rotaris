import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { VERIFIER_CONFIG_DEFAULT, VerifierSectionSchema } from '@rotaris/contracts';
import type { Problem, ProblemSink } from './field.js';
import { readVerifierSection } from './verifier.js';
import { readSnapshot } from '../snapshot.js';

/**
 * PD-CONFIG-018 (R-155): the `verifier:` section is READ (REQ-CONFIG-139..147). Until this directive nothing read
 * it: `SECTION_KEYS` declared it and `writeVerifierSection` wrote it (REQ-LIBRARY-063's gate application), so a
 * proposal could be applied and no load path, screen or run host would ever see the result. These hold the reader and
 * the projection the Settings › Review page draws.
 */
const sink = (): ProblemSink => ({ errors: [], warnings: [] });
const paths = (problems: readonly Problem[]): readonly string[] => problems.map((p) => p.path);

const made: string[] = [];
const dir = (prefix: string): string => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  made.push(d);
  return d;
};
afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }); });
const workspace = (agents: string): string => {
  const root = dir('rotaris-verifier-');
  mkdirSync(join(root, '.rotaris'), { recursive: true });
  writeFileSync(join(root, '.rotaris', 'agents.yaml'), agents);
  return root;
};

describe('PD-CONFIG-018 — the verifier section is read (REQ-CONFIG-139..147)', () => {
  it('a configuration stating nothing gives REQ-CONFIG-140..144\'s defaults and an unstated suite', () => {
    const s = sink();
    expect(readVerifierSection(undefined, s)).toEqual(VERIFIER_CONFIG_DEFAULT);
    expect(s.errors).toEqual([]);
    expect(s.warnings).toEqual([]);
    // REQ-CONFIG-139: an unstated suite and an explicitly empty one are two different states.
    expect(readVerifierSection({}, sink()).suiteDeclared).toBe(false);
    expect(readVerifierSection({ checks: [] }, sink())).toMatchObject({ checks: [], suiteDeclared: true });
  });

  it('resolves a check entry to REQ-CONFIG-145\'s defaults: 600 s, blocking, the three unset fields as null', () => {
    const view = readVerifierSection({ checks: [{ name: 'unit tests', command: 'pnpm vitest run' }] }, sink());
    expect(view.checks).toEqual([{ name: 'unit tests', command: 'pnpm vitest run', role: null, severity: 'blocking', timeout: 600, cwd: null, failurePattern: null }]);
    const stated = readVerifierSection({ checks: [{ name: 'lint', command: 'npm run lint', role: 'lint', severity: 'advisory', timeout: 90, cwd: 'packages/ui', failure_pattern: 'warning' }] }, sink());
    expect(stated.checks).toEqual([{ name: 'lint', command: 'npm run lint', role: 'lint', severity: 'advisory', timeout: 90, cwd: 'packages/ui', failurePattern: 'warning' }]);
  });

  it('names the offending entry for every REQ-CONFIG-146 fault and the duplicate of REQ-CONFIG-147', () => {
    const s = sink();
    readVerifierSection({ checks: [
      { name: 'suite', command: 'pnpm test' },
      { name: 'suite', command: 'pnpm test' },
      { name: 'blank', command: '   ' },
      { name: 'escape', command: 'pnpm test', cwd: '../outside' },
      { name: 'absolute', command: 'pnpm test', cwd: '/etc' },
      { name: 'pattern', command: 'pnpm test', failure_pattern: '[' },
      'not a mapping',
    ] }, s);
    expect(paths(s.errors)).toEqual([
      'verifier.checks[1].name', 'verifier.checks[2].command', 'verifier.checks[3].cwd', 'verifier.checks[4].cwd', 'verifier.checks[5].failure_pattern', 'verifier.checks[6]',
    ]);
    expect(s.errors[0]!.message).toContain('duplicate check name: suite');
  });

  it('warns for a key this build does not recognise inside the section and inside an entry, and refuses neither file (REQ-CONFIG-233)', () => {
    const s = sink();
    const view = readVerifierSection({ checks: [{ name: 'suite', command: 'pnpm test', retries: 2 }], gate_completions: true }, s);
    expect(view.checks).toEqual([{ name: 'suite', command: 'pnpm test', role: null, severity: 'blocking', timeout: 600, cwd: null, failurePattern: null }]);
    expect(paths(s.warnings)).toEqual(['verifier.gate_completions', 'verifier.checks[0].retries']);
    expect(s.errors).toEqual([]);
    // And the five judgments read at their own bounds: a whole number of seconds, never a ceiling for the suite.
    const bounds = sink();
    readVerifierSection({ gate_completion: false, suite_timeout: null, author_gate: false, probe_timeout: 0, max_repair_attempts: -1 }, bounds);
    expect(paths(bounds.errors)).toEqual(['verifier.probe_timeout', 'verifier.max_repair_attempts']);
  });

  it('holds a whole number to the safe range the snapshot schema already enforces (PD-CONFIG-018)', () => {
    const s = sink();
    readVerifierSection({ suite_timeout: 9007199254740992, probe_timeout: 9007199254740992, max_repair_attempts: 9007199254740992 }, s);
    expect(paths(s.errors)).toEqual(['verifier.suite_timeout', 'verifier.probe_timeout', 'verifier.max_repair_attempts']);
    expect(s.errors[0]!.message).toBe('must be an integer within the safe range, got 9007199254740992');
    // The last value both predicates accept still reads: the boundary is `Number.isSafeInteger`, the set `z.number().int()` takes.
    const boundary = readVerifierSection({ suite_timeout: Number.MAX_SAFE_INTEGER, probe_timeout: Number.MAX_SAFE_INTEGER, max_repair_attempts: Number.MAX_SAFE_INTEGER }, sink());
    expect([boundary.suiteTimeout, boundary.probeTimeout, boundary.maxRepairAttempts]).toEqual([Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER]);
  });

  it('refuses `null` for the four fields VerifierSectionSchema refuses it for, so the two read paths agree (PD-CONFIG-018; REQ-CONFIG-229)', () => {
    const s = sink();
    const view = readVerifierSection({ gate_completion: null, author_gate: null, probe_timeout: null, max_repair_attempts: null, suite_timeout: null }, s);
    expect(paths(s.errors)).toEqual(['verifier.gate_completion', 'verifier.author_gate', 'verifier.probe_timeout', 'verifier.max_repair_attempts']);
    expect(s.errors.map((e) => e.message)).toEqual(['must be a boolean, got null', 'must be a boolean, got null', 'must be an integer, got null', 'must be an integer, got null']);
    // REQ-CONFIG-141: the one judgment whose stated space includes null keeps it.
    expect(view.suiteTimeout).toBeNull();
    // The one gate schema (REQ-LIBRARY-009 (c)) refuses the same block and admits `suite_timeout: null`, as the reader now does.
    expect(VerifierSectionSchema.safeParse({ gate_completion: null, author_gate: null, probe_timeout: null, max_repair_attempts: null }).success).toBe(false);
    expect(VerifierSectionSchema.safeParse({ suite_timeout: null }).success).toBe(true);
  });

  it("a blank cwd carries REQ-CONFIG-146's guidance: omit the key for the workspace root", () => {
    const s = sink();
    readVerifierSection({ checks: [{ name: 'suite', command: 'pnpm test', cwd: '   ' }] }, s);
    expect(paths(s.errors)).toEqual(['verifier.checks[0].cwd']);
    expect(s.errors[0]!.message).toBe('cwd must not be blank; omit the key to use the workspace root');
  });
});

/** The projection: what Settings › Review draws is the resolved section, and the writer's own output is what it reads. */
describe('PD-CONFIG-018 — the section reaches the snapshot the Settings screen reads', () => {
  it('a workspace file stating a suite reaches the projection, entry by entry', () => {
    const root = workspace(['verifier:', '  checks:', '    - name: unit tests', '      command: pnpm vitest run', '      role: test', '      timeout: 420', '    - name: typecheck', '      command: pnpm typecheck', '  gate_completion: false', '  suite_timeout: null', '  probe_timeout: 45', '  max_repair_attempts: 0', ''].join('\n'));
    const snap = readSnapshot(dir('rotaris-verifier-global-'), root, undefined, { globalDir: dir('rotaris-verifier-g-'), home: dir('rotaris-verifier-h-'), machineDir: dir('rotaris-verifier-m-'), platform: 'linux' });
    expect(snap.loadOk).toBe(true);
    expect(snap.verifier).toEqual({
      suiteDeclared: true,
      gateCompletion: false,
      suiteTimeout: null,
      authorGate: true,
      probeTimeout: 45,
      maxRepairAttempts: 0,
      checks: [
        { name: 'unit tests', command: 'pnpm vitest run', role: 'test', severity: 'blocking', timeout: 420, cwd: null, failurePattern: null },
        { name: 'typecheck', command: 'pnpm typecheck', role: null, severity: 'blocking', timeout: 600, cwd: null, failurePattern: null },
      ],
    });
  });

  it('a workspace with no verifier key projects the defaults, and a faulty entry makes the load fatal (REQ-CONFIG-146)', () => {
    const bare = dir('rotaris-verifier-bare-');
    const snap = readSnapshot(dir('rotaris-verifier-global-'), bare, undefined, { globalDir: dir('rotaris-verifier-g-'), home: dir('rotaris-verifier-h-'), machineDir: dir('rotaris-verifier-m-'), platform: 'linux' });
    expect(snap.verifier).toEqual(VERIFIER_CONFIG_DEFAULT);
    // REQ-CONFIG-146: a fault is raised AT LOAD and names the offending check, so a typo fails loudly rather than
    // sitting in a file nothing reads.
    const faulty = readSnapshot(dir('rotaris-verifier-global-'), workspace('verifier:\n  checks:\n    - name: escape\n      command: pnpm test\n      cwd: ../outside\n'), undefined, { globalDir: dir('rotaris-verifier-g-'), home: dir('rotaris-verifier-h-'), machineDir: dir('rotaris-verifier-m-'), platform: 'linux' });
    expect(faulty.loadOk).toBe(false);
    expect(faulty.fatal).toContain('verifier.checks[0].cwd');
  });
});
