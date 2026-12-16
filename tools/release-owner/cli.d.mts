// The types for `cli.mjs`, declared for the tests beside it.

export type GhResult = { status: number; stdout: string; stderr: string };
export type Gh = (args: readonly string[]) => GhResult;
export type Run = { id: number; status: string; conclusion: string | null; url: string };

export declare const RELEASE_WORKFLOW: string;
export declare const PUBLISH_WORKFLOW: string;
export declare const RELEASE_BRANCH: string;
export declare const POLL_INTERVAL_MS: number;
export declare const WAIT_LIMIT_MS: number;
export declare const FIND_INTERVAL_MS: number;
export declare const FIND_LIMIT_MS: number;
export declare function releaseRunName(tag: string): string;
export declare function publishRunName(tag: string): string;
export declare function cutProblems(
  meta: { tag: string; version: string },
  remote: { declared: unknown; keyRecord: unknown; refs: unknown },
): string[];
export declare function dispatchedRun(body: unknown, name: string, since: number): Run | null;
export declare function publishedFlag(meta: { prerelease: boolean }, releases: unknown): boolean;
export declare function draftAssetProblems(version: string, assets: unknown): string[];
export declare function newestRun(body: unknown, name: string): Run | null;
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
