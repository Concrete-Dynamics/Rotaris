import type { ProcessReply, WorktreeBinding } from '@rotaris/contracts';
import type { Clocks } from '@rotaris/kernel';
import { countUnlandedFiles, type UnlandedDeps } from '@rotaris/workspace';

/**
 * PD-SESSION-007 clause 1: the counts of changed files this process is asked for. A count is a read nobody waits for once
 * the application closes, so it is not among the Git operations a shutdown waits for (REQ-GIT-101): `stop` ends the one
 * under way, and none is started after it.
 */
export function unlandedCounts(deps: { readonly clocks: Clocks } & Pick<UnlandedDeps, 'executable'>): { answer(binding: WorktreeBinding): Promise<ProcessReply>; stop(): void } {
  const closing = new AbortController();
  return {
    answer: async (binding) => {
      const r = await countUnlandedFiles(binding, { ...deps, signal: closing.signal });
      return r.ok ? { kind: 'worktree.unlandedCounted', files: r.value } : { kind: 'worktree.unlandedCounted', files: null, detail: r.error };
    },
    stop: () => { closing.abort(); },
  };
}
