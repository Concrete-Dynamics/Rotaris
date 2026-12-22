// Windows CI collects a fraction of the suite on each machine. Only the merge
// uses the global thresholds and their auto-update in the original config.
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BaseSequencer, type TestSpecification } from 'vitest/node';
import config from '../vitest.config.js';
import { shardOf } from './vitest-shards.js';

if (!config.test?.coverage || !process.argv.some((arg) => arg.startsWith('--shard='))) {
  throw new Error('The CI coverage configuration requires a test shard');
}

const root = fileURLToPath(new URL('..', import.meta.url));

/** Vitest's own order within a shard, and the split by measured cost (`vitest-shards.ts`) between them. */
class CostSequencer extends BaseSequencer {
  override shard(specs: TestSpecification[]): Promise<TestSpecification[]> {
    const shard = this.ctx.config.shard;
    if (shard === undefined) throw new Error('The CI coverage configuration requires a test shard');
    const files = specs.map((spec) => ({ spec, project: spec.project.name, path: relative(root, spec.moduleId).replaceAll('\\', '/') }));
    return Promise.resolve(shardOf(files, shard.index, shard.count).map((f) => f.spec));
  }
}

export default {
  ...config,
  test: { ...config.test, sequence: { ...config.test.sequence, sequencer: CostSequencer }, coverage: { ...config.test.coverage, thresholds: {} } },
};
