import { spawn } from 'node:child_process';
import { millis, type Millis, type MonotonicClock, type Timers } from '@rotaris/kernel';

/**
 * ADR-0038: the environment variables git must not inherit from the product. Fixed here, beside the helper that deletes them (moved from the package's `index.ts`, whose
 * barrel re-exports this module, so the helper no longer imports its own barrel: an import cycle, R-091).
 *
 * REQ-GIT-031 names fourteen: `GIT_INDEX_FILE`, `GIT_DIR`, `GIT_WORK_TREE`, `GIT_OBJECT_DIRECTORY`,
 * `GIT_ALTERNATE_OBJECT_DIRECTORIES`, `GIT_CONFIG`, `GIT_CONFIG_GLOBAL`, `GIT_CONFIG_SYSTEM` and the six identity and
 * date variables. Found on ADR-0039's first execution: the list held fourteen names but NOT those fourteen — the six
 * identity variables were absent (an inherited `GIT_AUTHOR_NAME` would have reached `commit-tree` had the checkpoint
 * layer not set its own, REQ-GIT-032) and six the requirement does not name were present. The six are now here; the
 * extra six stay, since each can also redirect an invocation and REQ-GIT-031 says "every other … that could".
 */
export const GIT_ENV_DENYLIST = [
  'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_CONFIG', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_SYSTEM',
  'GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_AUTHOR_DATE', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'GIT_COMMITTER_DATE',
  'GIT_NAMESPACE', 'GIT_CEILING_DIRECTORIES', 'GIT_DISCOVERY_ACROSS_FILESYSTEM', 'GIT_COMMON_DIR', 'GIT_CONFIG_NOSYSTEM', 'GIT_EXTERNAL_DIFF',
] as const;

/** REQ-GIT-001: the network subcommands the helper rejects at its one chokepoint. */
export const GIT_NETWORK_SUBCOMMANDS = ['fetch', 'pull', 'push', 'clone', 'ls-remote', 'remote', 'submodule'] as const;

/**
 * ADR-0038: the ONE place the product spawns Git. An argument vector in; the named variables deleted from a copy of
 * the environment and everything else passed through (REQ-GIT-031); the repository and the working tree named
 * explicitly on every invocation; no console window (REQ-GIT-102); stdout and stderr captured as bytes and decoded
 * UTF-8 with replacement (REQ-GIT-013); the caller's timeout applied from the clock port, never a bare timer; the
 * raw texts and the exit status returned WITHOUT interpretation. A network subcommand is refused here (REQ-GIT-001)
 * before anything is spawned, and the rendered command of REQ-GIT-033 is computed from the same vector, so the
 * rendered and the executed command cannot disagree.
 *
 * ADR-0039's first execution added two seams the checkpoint layer needs and no read did: `stdin` (the NUL-separated
 * path list `update-index --stdin` consumes) and `setEnv`, applied AFTER the scrub — "neutralise, then set our own"
 * (ADR-0039 §1): the private `GIT_INDEX_FILE` and REQ-GIT-032's fixed identity.
 */
export interface GitInvocation {
  readonly args: readonly string[];
  readonly workspaceRoot: string;
  readonly timeoutMs: Millis;
  readonly timers: Timers;
  readonly clock: MonotonicClock;
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Set after REQ-GIT-031's scrub, so a denied name can still be given OUR value for this one invocation (ADR-0039 §1). */
  readonly setEnv?: Readonly<Record<string, string>>;
  /** Bytes written to the child's standard input, then closed; absent means no standard input at all. */
  readonly stdin?: string | Buffer;
  /**
   * Standard output one character per BYTE (latin1) rather than UTF-8 with replacement: for path listings handed back to
   * Git or to the file system, where a name that is not valid UTF-8 must arrive as the bytes it is (PD-GIT-007 clause 3:
   * no edit is dropped because of its file's name). Messages stay UTF-8 (REQ-GIT-013).
   */
  readonly byteOutput?: boolean;
  /** The executable; `git` on the search path by default (ADR-0038 consequence 1). */
  readonly executable?: string;
}

export type GitResult =
  | { readonly outcome: 'exited'; readonly status: number; readonly stdout: string; readonly stderr: string; readonly elapsedMs: number }
  | { readonly outcome: 'timed-out'; readonly stdout: string; readonly stderr: string; readonly elapsedMs: number }
  | { readonly outcome: 'cannot-start'; readonly reason: string; readonly elapsedMs: number }
  | { readonly outcome: 'refused'; readonly reason: string; readonly elapsedMs: number };

/** Git's global options that take the NEXT argument as their value when not written with `=`. */
const GLOBAL_OPTIONS_WITH_VALUE = new Set(['-c', '-C', '--git-dir', '--work-tree', '--namespace', '--config-env', '--super-prefix']);

/**
 * The index of the subcommand in the vector: the first argument that is neither a global option nor the value of one.
 *
 * Found on ADR-0039's first execution: the chokepoint read "the first argument not starting with `-`" as the
 * subcommand, so `-c gc.auto=0 push …` — the form every checkpoint invocation takes (ADR-0039 §3) — named `gc.auto=0`
 * as the subcommand and a network subcommand behind a global option would have passed the refusal. The reason given
 * was that no caller passed global options; that stopped being true with this record's first write.
 */
export function subcommandIndex(args: readonly string[]): number {
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]!;
    if (GLOBAL_OPTIONS_WITH_VALUE.has(a)) { i += 1; continue; }
    if (a.startsWith('-')) continue;
    return i;
  }
  return -1;
}

/**
 * A command's limit inside an operation that has one of its own (`deadline`, on the monotonic clock): what is left of it,
 * and never under a second, so an operation past its deadline still ends in a timeout that says so.
 */
export function limitWithin(limitMs: number, clock: MonotonicClock, deadline: number | undefined): Millis {
  return millis(deadline === undefined ? limitMs : Math.min(limitMs, Math.max(1_000, Math.ceil(deadline - Number(clock.now())))));
}

/** REQ-GIT-033: the subcommand and its arguments in invocation order, single spaces, no quoting, eliding or truncation; the global options before it are not "arguments passed to the subcommand". */
export function renderGitCommand(args: readonly string[]): string {
  const at = subcommandIndex(args);
  return (at < 0 ? args : args.slice(at)).join(' ');
}

/** REQ-GIT-031: the named variables deleted from a COPY; everything else passes through unchanged. */
export function gitEnvironment(env: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const out: Record<string, string> = {};
  const denied = new Set<string>(GIT_ENV_DENYLIST);
  for (const [k, v] of Object.entries(env)) if (v !== undefined && !denied.has(k)) out[k] = v;
  return out;
}

/** REQ-GIT-001: the subcommand (past any global option) is looked up in the network set; a member is refused. */
export function isNetworkSubcommand(args: readonly string[]): boolean {
  const at = subcommandIndex(args);
  return at >= 0 && (GIT_NETWORK_SUBCOMMANDS as readonly string[]).includes(args[at]!);
}

export function invokeGit(inv: GitInvocation): Promise<GitResult> {
  const started = Number(inv.clock.now());
  const elapsed = () => Number(inv.clock.now()) - started;
  if (isNetworkSubcommand(inv.args)) return Promise.resolve({ outcome: 'refused', reason: `git ${renderGitCommand(inv.args)} opens a network connection and is refused (REQ-GIT-001)`, elapsedMs: elapsed() });
  return new Promise((resolve) => {
    const out: Buffer[] = [];
    const errs: Buffer[] = [];
    let settled = false;
    let timedOut = false;
    const decode = (b: Buffer[]) => Buffer.concat(b).toString('utf8');
    const decodeOut = () => Buffer.concat(out).toString(inv.byteOutput === true ? 'latin1' : 'utf8');
    let child: ReturnType<typeof spawn>;
    try {
      // `-C` names the working tree; `--git-dir` is derived by Git from it, and REQ-GIT-031's variables cannot redirect either.
      const env = { ...gitEnvironment(inv.env ?? process.env), ...(inv.setEnv ?? {}) };
      child = spawn(inv.executable ?? 'git', ['-C', inv.workspaceRoot, ...inv.args], { env, windowsHide: true, stdio: [inv.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    } catch (cause) {
      resolve({ outcome: 'cannot-start', reason: String(cause instanceof Error ? cause.message : cause), elapsedMs: elapsed() });
      return;
    }
    const timer = inv.timers.after(millis(Number(inv.timeoutMs)), () => { timedOut = true; try { child.kill(); } catch { /* already gone */ } });
    child.stdout?.on('data', (b: Buffer) => out.push(b));
    child.stderr?.on('data', (b: Buffer) => errs.push(b));
    if (inv.stdin !== undefined && child.stdin) {
      // A child that exits before reading (a refused ref, a bad argument) closes its end first; that is not our error.
      child.stdin.on('error', () => undefined);
      child.stdin.end(inv.stdin);
    }
    child.on('error', (e) => {
      if (settled) return;
      settled = true;
      timer.cancel();
      resolve({ outcome: 'cannot-start', reason: e.message, elapsedMs: elapsed() });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      timer.cancel();
      if (timedOut) resolve({ outcome: 'timed-out', stdout: decodeOut(), stderr: decode(errs), elapsedMs: elapsed() });
      else resolve({ outcome: 'exited', status: code ?? -1, stdout: decodeOut(), stderr: decode(errs), elapsedMs: elapsed() });
    });
  });
}
