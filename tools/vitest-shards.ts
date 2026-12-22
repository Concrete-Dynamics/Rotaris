// How CI spreads the test files over its Windows runners (`tools/vitest.shard.ts`): by what each file costs there, not by
// Vitest's own hash of its name, which put the two slowest real-process files on one runner and left another idle for
// half of its time (Actions run 50879462158: 124, 168, 168 and 284 s). Only the scheduling reads these figures; a file
// with no figure is given its project's typical cost and runs like any other.

/** One test file as the split sees it. */
export interface ShardFile {
  /** Repository-relative, `/`-separated. */
  readonly path: string;
  readonly project: string;
}

/**
 * Seconds a file takes on a hosted Windows runner, for the files well above their project's typical cost.
 * From Actions run 50879462158 (2026-12-21); a file split since then carries its share.
 */
const SECONDS: ReadonlyMap<string, number> = new Map(Object.entries({
  'tools/worktree/land.test.ts': 35,
  'tools/worktree/land-pr.test.ts': 35,
  'tools/worktree/overlaps.test.ts': 6,
  'packages/agent-tools/src/terminal/terminal.pty-01.test.ts': 24,
  'packages/agent-tools/src/terminal/terminal.pty-02.test.ts': 21,
  'packages/agent-tools/src/terminal/terminal.pty-04.test.ts': 18,
  'packages/agent-tools/src/terminal/terminal.pty-05.test.ts': 19,
  'packages/agent-tools/src/terminal/terminal.pty-06.test.ts': 30,
  'packages/agent-tools/src/terminal/terminal.pty-08.test.ts': 31,
  'packages/agent-tools/src/terminal/terminal.pty-11.test.ts': 13,
  'packages/agent-tools/src/terminal/terminal.pty-14.test.ts': 14,
  'packages/agent-tools/src/terminal/terminal.pty-15.test.ts': 50,
  'packages/workspace/src/git/checkpoints.test.ts': 15,
  'apps/desktop/scripts/lib/terminal-shapes.test.ts': 11,
  'packages/mcp/src/mcp.test.ts': 7,
  'tools/eslint-rules/rules.test.ts': 38,
  'packages/engine/src/children/children.e2e-03.test.ts': 24,
  'tools/dev-time/dev-time.test.ts': 24,
  'packages/engine/src/run/ladder.test.ts': 20,
  'packages/engine/src/children/children.e2e-01.test.ts': 17,
  'packages/store/src/store.test.ts': 15,
  'tools/check-timeline-vocabulary.test.ts': 15,
  'packages/engine/src/children/children.e2e-04.test.ts': 15,
  'tools/check-plural-markers.test.ts': 14,
  'tools/orchestrated-build-skill.test.ts': 12,
  'packages/hooks/src/runner.test.ts': 11,
  'packages/ui/src/transcript/projector.test.ts': 11,
  'packages/mcp/src/setup.test.ts': 9,
  'tools/verify-plan/seam-guard.test.ts': 9,
  'packages/engine/src/run/crash.test.ts': 9,
}));
const TYPICAL: Readonly<Record<string, number>> = { 'real-process': 3, parallel: 1, shared: 0.5 };
/** The runner's cores: the files outside the real-process project share them, and a real-process file has them alone. */
const CORES = 4;

/** What a file adds to its runner's time. */
export const cost = ({ path, project }: ShardFile): number => {
  const seconds = SECONDS.get(path) ?? TYPICAL[project] ?? 1;
  return project === 'real-process' ? seconds : seconds / CORES;
};

/** The files with a figure of their own, for the test that holds each to a file on disk. */
export const measured = (): string[] => [...SECONDS.keys()];

/**
 * The files of shard `index` (from 1) of `count`: longest first, always onto the runner with the least to do. Every
 * runner computes the whole split from the same files, so it does not depend on the order they were collected in.
 */
export function shardOf<T extends ShardFile>(files: readonly T[], index: number, count: number): T[] {
  if (!Number.isInteger(index) || !Number.isInteger(count) || index < 1 || index > count) throw new Error(`no shard ${index}/${count}`);
  const key = (f: ShardFile): string => `${f.project}\0${f.path}`;
  const sorted = [...files].sort((a, b) => cost(b) - cost(a) || (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  const bins = Array.from({ length: count }, () => ({ files: [] as T[], load: 0 }));
  for (const file of sorted) {
    const bin = bins.reduce((least, b) => (b.load < least.load ? b : least));
    bin.files.push(file);
    bin.load += cost(file);
  }
  return bins[index - 1]!.files;
}
