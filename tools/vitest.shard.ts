// Windows CI collects a fraction of the suite on each machine. Only the merge
// uses the global thresholds and their auto-update in the original config.
import config from '../vitest.config.js';

if (!config.test?.coverage || !process.argv.some((arg) => arg.startsWith('--shard='))) {
  throw new Error('The CI coverage configuration requires a test shard');
}
export default {
  ...config,
  test: { ...config.test, coverage: { ...config.test.coverage, thresholds: {} } },
};
