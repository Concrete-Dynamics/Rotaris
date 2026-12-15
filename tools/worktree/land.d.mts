import type { Deps } from './steps.mjs';

export const USAGE: string;
export function parseLandArgs(args: string[]): {
  pr: number | null;
  worktree: string | null;
  help: boolean;
  /** The landing flags of the push-to-main sequence, refused by name. */
  removed: string[];
  unknown: string[];
};
export function runLand(options: { argv: string[]; cwd?: string; deps?: Deps }): number;
