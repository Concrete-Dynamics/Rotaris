/**
 * `pnpm dev-time parallel` — what `pnpm lint` runs its groups with — driven through the CLI against a throwaway root
 * whose package.json holds the scripts (`ROTARIS_DEV_TIME_ROOT`): the scripts really run at the same time, every one runs
 * to its end, and the first failure's code, in the order named, is the answer.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const CLI = join(dirname(fileURLToPath(import.meta.url)), 'cli.mjs');

/** Writes its own flag, then waits (bounded) for the other's: it can only end where both run at once. */
const rendezvous = (mine: string, theirs: string): string =>
  `node -e "const fs=require('fs');fs.writeFileSync('${mine}','1');const end=Date.now()+20000;(function wait(){if(fs.existsSync('${theirs}'))process.exit(0);if(Date.now()>end)process.exit(9);setTimeout(wait,25)})()"`;

let fixture: string;

const parallel = (scripts: Record<string, string>, ...names: string[]): { status: number | null; stdout: string } => {
  writeFileSync(join(fixture, 'package.json'), JSON.stringify({ name: 'fixture', private: true, scripts }));
  const run = spawnSync(process.execPath, [CLI, 'parallel', ...names], { cwd: fixture, encoding: 'utf8', env: { ...process.env, ROTARIS_DEV_TIME_ROOT: fixture } });
  return { status: run.status, stdout: run.stdout };
};

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), 'rotaris-dev-time-parallel-'));
});
afterEach(() => {
  // Windows can still hold a handle in the directory for a moment after the CLI and its scripts have exited, and the
  // removal answered EPERM there (the pull request's Windows gate, 2026-12-16). Node's own bounded retry on the recursive
  // removal (EBUSY, EMFILE, ENFILE, ENOTEMPTY, EPERM; a linear backoff of `retryDelay` per try); a failure past it still throws.
  rmSync(fixture, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('pnpm dev-time parallel — scripts side by side', () => {
  it('runs the scripts at the same time: two that wait for each other both end', () => {
    const run = parallel({ left: rendezvous('left.flag', 'right.flag'), right: rendezvous('right.flag', 'left.flag') }, 'left', 'right');
    expect(run.status, run.stdout).toBe(0);
  });

  it('lets every script run to its end, prints each whole, and answers the first failure in the order named', () => {
    const run = parallel(
      {
        first: 'node -e "console.log(\'first-ran\');process.exit(3)"',
        fine: 'node -e "console.log(\'fine-ran\')"',
        last: 'node -e "console.log(\'last-ran\');process.exit(5)"',
      },
      'last',
      'fine',
      'first',
    );
    expect(run.status).toBe(5);
    expect(run.stdout).toContain('first: FAILED (exit 3)');
    expect(run.stdout).toContain('fine: ok');
    for (const said of ['first-ran', 'fine-ran', 'last-ran']) expect(run.stdout).toContain(said);
  });

  it('refuses a call that names no script', () => {
    expect(parallel({}).status).toBe(2);
  });
});
