// @ts-check
// Approximate Linux seconds from Actions run 50674220757. Only scheduling uses
// these estimates. New suites get a weight and run even without a measurement.
const seconds = new Map(Object.entries({
  approvals: 79, artifacts: 164, attachments: 10, 'chat-controls': 96, checkpoint: 216,
  'code-intel': 856, composer: 96, compression: 70, continuation: 85, delegation: 41,
  dictation: 11, directive: 2, driver: 13, edits: 9, fetch: 61, git: 78, injection: 173,
  layout: 12, mcp: 168, 'mode-reset': 65, palette: 100, 'part-h': 219, 'part-j': 207,
  'persona-chip': 184, 'plan-gate': 72, questions: 287, resilience: 434, 'restore-kill': 4,
  rows: 15, sandbox: 54, sessions: 97, skills: 78, slash: 31, 'store-resolution': 14,
  'terminal-stream': 10, theme: 295, todo: 5, 'tool-shapes': 28, transcript: 346, 'update-depth': 36,
}));

/** @param {string} id */
const weight = (id) => seconds.get(id.replace(/-proof$/, '')) ?? 120;

/**
 * Longest first, always on the least loaded machine. Aim for six minutes,
 * cap at eight runners and never buy another runner just for one long suite.
 * An empty plan has one no-op worker so the required check need never accept a skip.
 * @param {readonly string[]} ids
 */
export function shards(ids) {
  const sorted = [...ids].sort().sort((a, b) => weight(b) - weight(a));
  const total = sorted.reduce((sum, id) => sum + weight(id), 0);
  const target = Math.max(360, weight(sorted[0] ?? ''));
  const count = Math.max(1, Math.min(8, ids.length, Math.ceil(total / target)));
  const bins = Array.from({ length: count }, () => ({ ids: /** @type {string[]} */ ([]), load: 0 }));
  for (const id of sorted) {
    const bin = bins.reduce((a, b) => a.load <= b.load ? a : b);
    bin.ids.push(id);
    bin.load += weight(id);
  }
  return bins.map((bin) => bin.ids);
}

/** @param {string[][]} groups */
export const matrix = (groups) => JSON.stringify(groups.map((_, i) => i));

/**
 * Recompute from the same strict plan on each verified checkout. Refuse a
 * truncated or repeated index list even if this worker's own entry is valid.
 * @param {string[][]} groups
 * @param {NodeJS.ProcessEnv} env
 */
export function assigned(groups, env) {
  const index = Number(env['PROOF_INDEX']);
  const ids = groups[index];
  if (!ids || String(index) !== env['PROOF_INDEX'] || env['PROOF_MATRIX'] !== matrix(groups)
    || Number(env['PROOF_COUNT']) !== groups.length) {
    throw new Error('proof matrix differs from the strict plan');
  }
  return ids;
}
