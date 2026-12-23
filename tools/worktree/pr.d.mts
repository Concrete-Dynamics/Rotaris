import type { RunResult } from './exec.mjs';

export const REQUIRED_WORKFLOW_PATH: string;
export const GATE_JOB: string;
export const PROOFS_JOB: string;
export const PROOF_JOBS: readonly string[];
export const REQUIRED_JOBS: string[];
export const SKIPPABLE_JOBS: string[];
export const RELEASE_WORKFLOW_PATH: string;
export const RELEASE_PROBE_JOB: string;
export const RELEASE_ONLY_JOBS: readonly string[];
export const DISPATCH_PROOF: string;
export const ACCEPTANCE_JOB: string;
export const ACCEPTANCE_STEP: string;
/** Said beside every piece of advice that would update a published topic: an orchestrated-build bundle is excluded. */
export const BUNDLE_EXCEPTION: string;
/** The repair for an owned pull request topic whose branch does not hold the current base: verify a local rebase before any same-branch update under an explicit lease. */
export const REBASE_TOPIC: string;
export function leasePush(branch: string, localSha: string, remoteSha: string): string;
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
  at: { repo: string; number: number; head: string; base: string; allowSkipped?: number[]; releaseOnlySkipped?: number[] },
): { problems: string[]; run: { id: number; html_url: string } | null };
export function releaseProbeEvidence(
  read: Read,
  at: { repo: string; number: number; head: string; base: string },
): { problems: string[]; run: { id: number; html_url: string } | null; releaseOnlySkipped: number[] };
export function dispatchEvidence(
  read: Read,
  at: { repo: string; branch: string; head: string },
): { problems: string[]; run: { id: number; html_url: string } | null; skippedProofs: number[] };
