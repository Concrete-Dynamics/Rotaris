import type { RunResult } from './exec.mjs';

export const REQUIRED_WORKFLOW_PATH: string;
export const GATE_JOB: string;
export const PROOFS_JOB: string;
export const REQUIRED_JOBS: string[];
export const SKIPPABLE_JOBS: string[];
export const DISPATCH_PROOF: string;
export const ACCEPTANCE_JOB: string;
export const ACCEPTANCE_STEP: string;
/** The repair for a pull request whose branch does not hold the current base: a fresh branch, never a rewrite. */
export const FRESH_BRANCH: string;
export type Gh = (args: string[]) => RunResult;
/** A GET of one repository path, its JSON answer parsed; its shape is checked where it is read. */
export type Read = (path: string) => unknown;
export function githubRepoOf(url: string | null): string | null;
export function ghReader(gh: Gh): Read;
export function pullRequestProblems(
  pr: unknown,
  expected: { repo: string; number: number; branch: string; head: string },
): string[];
export function checkProblems(
  read: Read,
  at: { repo: string; number: number; head: string; base: string; allowSkipped?: number[] },
): { problems: string[]; run: { id: number; html_url: string } | null };
export function dispatchEvidence(
  read: Read,
  at: { repo: string; branch: string; head: string },
): { problems: string[]; run: { id: number; html_url: string } | null; skippedProofs: number[] };
