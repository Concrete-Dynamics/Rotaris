import { execFile, spawn } from 'node:child_process';
import { findExecutable } from '@rotaris/platform';
import { LOCAL_TOOL_MODELS_REQUEST, localToolModelsOf, localToolStateOf, localToolWindowAnswer, localToolWindowRequest, windowKeyOf, windowsRead, withStatedWindow, withWindowRead, type WindowStep, type DiscoveredModel, type LocalToolState } from '@rotaris/providers';

/**
 * PD-PROVIDER-002 / PD-PROVIDER-003 — the Claude Code tool the user installed, as main asks about it. Whether it is
 * there is read off the search path without starting anything. What it says of its own sign-in is its `auth status`
 * answer, of which only three facts are kept (`localToolStateOf`); what it offers the account is its answer to one
 * control request that carries no prompt (`localToolModelsOf`), and, asked once per model, each model's context window its answer to two more
 * (`withStatedWindow`, PD-PROVIDER-006). The account either answer names is never logged,
 * stored or sent anywhere.
 *
 * Both command lines are FIXED: nothing of them is read from the environment, and the search path only decides whether
 * the Windows form — the command interpreter running the tool's shim — is needed.
 */
const STATUS_TIMEOUT_MS = 15_000;
const MODELS_TIMEOUT_MS = 20_000;
/** The windows are read one model after another, about half a second each; past this bound the list stands with those read. */
const WINDOWS_TIMEOUT_MS = 20_000;
const MODELS_OUTPUT_LIMIT = 4 * 1024 * 1024;

const STATUS_ARGS = ['auth', 'status'] as const;
const STATUS_SHIM_LINE = '"claude auth status"';
/** The tool as a model only, as the run host starts it: no built-in tools, no settings of the user's, no tool servers, nothing kept. */
const MODELS_ARGS = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence'] as const;
const MODELS_SHIM_LINE = '"claude -p --input-format stream-json --output-format stream-json --verbose --tools "" --strict-mcp-config --setting-sources "" --no-session-persistence"';

export interface ClaudeCodeTool {
  installed(): boolean;
  state(): Promise<LocalToolState>;
  /** `known` holds the windows read before, by the model they belong to (`windowKeyOf`): those models are not asked. */
  models(known?: ReadonlyMap<string, number>): Promise<readonly DiscoveredModel[] | null>;
}

export function claudeCodeTool(opts: { readonly cwd: string; readonly env?: NodeJS.ProcessEnv; readonly platform?: NodeJS.Platform; /** False: the list alone is asked for, which contacts no model. Reading a window does (`localToolWindowRequest`). */ readonly readWindows?: boolean }): ClaudeCodeTool {
  const base = opts.env ?? process.env;
  const platform = opts.platform ?? process.platform;
  const located = (): string | null => findExecutable('claude', base, platform);
  const shim = (): boolean => platform === 'win32' && /\.(cmd|bat)$/i.test(located() ?? '');
  /** The tool must not take itself for a session nested in another Claude Code session. */
  const environment = (): NodeJS.ProcessEnv => {
    const env = { ...base };
    delete env['CLAUDECODE'];
    delete env['CLAUDE_CODE_ENTRYPOINT'];
    return env;
  };
  return {
    installed: () => located() !== null,
    state: () => new Promise((resolve) => {
      const target = shim() ? { command: 'cmd.exe', args: ['/d', '/s', '/c', STATUS_SHIM_LINE], verbatim: true } : { command: 'claude', args: [...STATUS_ARGS], verbatim: false };
      execFile(target.command, target.args, { env: environment(), timeout: STATUS_TIMEOUT_MS, windowsHide: true, ...(target.verbatim ? { windowsVerbatimArguments: true } : {}) }, (error, stdout) => {
        const text = String(stdout).trim();
        resolve(localToolStateOf(text.startsWith('{') ? text : error && (error as NodeJS.ErrnoException).code === 'ENOENT' ? null : '{}'));
      });
    }),
    models: (known = new Map()) => new Promise((resolve) => {
      if (located() === null) { resolve(null); return; }
      const target = shim() ? { command: 'cmd.exe', args: ['/d', '/s', '/c', MODELS_SHIM_LINE], verbatim: true } : { command: 'claude', args: [...MODELS_ARGS], verbatim: false };
      let settled = false;
      let buffer = '';
      let read = 0;
      const child = spawn(target.command, target.args, { cwd: opts.cwd, env: environment(), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, ...(target.verbatim ? { windowsVerbatimArguments: true } : {}) });
      const finish = (models: readonly DiscoveredModel[] | null): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        child.stdin.on('error', () => undefined);
        if (child.stdin.writable) child.stdin.end();
        child.kill();
        resolve(models);
      };
      // rotaris/no-bare-timers binds engine code; this is main's own bound on a child process, as `execFile`'s timeout is.
      let timer = setTimeout(() => finish(null), MODELS_TIMEOUT_MS);
      // PD-PROVIDER-006 clause 1: null until the list has come; from then on it is the answer, whatever ends the reading.
      let listed: DiscoveredModel[] | null = null;
      let asking = 0;
      let step: WindowStep = 'model';
      const windows = new Map(known);
      const askWindow = (): void => {
        // One model behind several names is asked once.
        for (let m = listed?.[asking]; listed !== null && m !== undefined; m = listed[asking]) {
          const window = windows.get(windowKeyOf(m));
          if (window === undefined) break;
          listed[asking] = withWindowRead(m, window);
          asking += 1;
        }
        const model = listed?.[asking];
        if (model === undefined) finish(listed);
        else child.stdin.write(localToolWindowRequest(step, model, asking));
      };
      child.on('error', () => finish(listed));
      child.on('exit', () => finish(listed));
      child.stdin.on('error', () => undefined);
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        read += chunk.length;
        if (read > MODELS_OUTPUT_LIMIT) { finish(listed); return; }
        buffer += chunk;
        for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) {
          const line = buffer.slice(0, i);
          buffer = buffer.slice(i + 1);
          if (settled) return;
          if (listed === null) {
            const answer = localToolModelsOf(line);
            if (answer === null) continue;
            if (answer.length === 0) { finish(null); return; }
            if (opts.readWindows === false) { finish(answer); return; }
            listed = answer;
            clearTimeout(timer);
            timer = setTimeout(() => finish(listed), WINDOWS_TIMEOUT_MS);
            askWindow();
            continue;
          }
          const model = listed[asking];
          const answer = localToolWindowAnswer(line, step, asking);
          if (model === undefined || answer === undefined) continue;
          if (step === 'window') {
            const stated = withStatedWindow(model, answer);
            for (const [key, tokens] of windowsRead([stated])) windows.set(key, tokens);
            listed[asking] = stated;
            asking += 1;
          }
          step = step === 'model' ? 'window' : 'model';
          askWindow();
        }
      });
      child.stdin.write(LOCAL_TOOL_MODELS_REQUEST);
    }),
  };
}
