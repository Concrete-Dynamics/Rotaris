import type { Deps } from './steps.mjs';

export const USAGE: string;
export function parseLandArgs(args: string[]): {
  pr: number | null;
  keep: boolean;
  maxAttempts: number | null;
  worktree: string | null;
  help: boolean;
  /** Flags of the local proof run, refused by name: `--reviewed` (with its proof ids) and `--skip-proofs`. */
  removed: string[];
  unknown: string[];
};
export function runLand(options: { argv: string[]; cwd?: string; deps?: Deps }): number;
