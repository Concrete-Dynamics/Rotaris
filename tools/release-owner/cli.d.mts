// The types for `cli.mjs`, declared for the tests beside it.

export type GhResult = { status: number; stdout: string; stderr: string };
export type Gh = (args: readonly string[]) => GhResult;

export declare const RELEASE_ENVIRONMENT: string;
export declare const RELEASE_WORKFLOW: string;
export declare const POLL_INTERVAL_MS: number;
export declare const WAIT_LIMIT_MS: number;
export declare function releaseRunFor(runs: unknown, tag: string): { databaseId: number; status: string; url: string } | null;
export declare function approvalTarget(pending: unknown): { environmentId: number } | { problem: string };
export declare function runOwnerCommand(
  argv: string[],
  options?: {
    gh?: Gh;
    sleep?: (ms: number) => void;
    now?: () => number;
    out?: (line: string) => void;
    err?: (line: string) => void;
  },
): 0 | 1 | 2;
