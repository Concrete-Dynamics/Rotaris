import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { claudeCodeTool } from './claude-code-tool.js';

/**
 * A stand-in for the tool, answering as 2.1.358 was seen to: a switch it refuses leaves the model before in place, and a
 * switch takes a moment during which a context question is answered about the model before.
 */
const STAND_IN = `#!/usr/bin/env node
const { appendFileSync } = require('node:fs');
const windows = { 'big-9': 1000000, 'small-9': 200000 };
let model = 'big-9';
const say = (id, response, subtype = 'success') => process.stdout.write(JSON.stringify({ type: 'control_response', response: { subtype, request_id: id, response } }) + '\\n');
let rest = '';
process.stdin.on('data', (d) => {
  rest += d;
  for (let i = rest.indexOf('\\n'); i >= 0; i = rest.indexOf('\\n')) {
    const { request_id: id, request: r } = JSON.parse(rest.slice(0, i));
    rest = rest.slice(i + 1);
    if (r.subtype === 'initialize') say(id, { models: [
      { value: 'big', resolvedModel: 'big-9' }, { value: 'locked', resolvedModel: 'locked-9' }, { value: 'small', resolvedModel: 'small-9' }, { value: 'big-9', resolvedModel: 'big-9' },
    ] });
    if (r.subtype === 'set_model') {
      appendFileSync(process.env.ASKED, r.model + '\\n');
      setTimeout(() => { if (r.model === 'locked') say(id, undefined, 'error'); else { model = r.model === 'big' ? 'big-9' : r.model === 'small' ? 'small-9' : r.model; say(id, {}); } }, 20);
    }
    if (r.subtype === 'get_context_usage') say(id, { model, maxTokens: windows[model], rawMaxTokens: windows[model] });
  }
});
`;

describe.skipIf(process.platform === 'win32')('PD-PROVIDER-006 clause 1 — the tool is asked how large each model\u2019s context is', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'rotaris-claude-tool-')); writeFileSync(join(dir, 'claude'), STAND_IN); chmodSync(join(dir, 'claude'), 0o755); writeFileSync(join(dir, 'asked'), ''); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });
  const tool = () => claudeCodeTool({ cwd: dir, env: { PATH: [dir, dirname(process.execPath)].join(delimiter), ASKED: join(dir, 'asked') } });
  const windows = (models: Awaited<ReturnType<ReturnType<typeof tool>['models']>>) => models?.map((m) => [m.id, m.limits['context_window'], m.capabilities['window_read_for'] ?? null]);
  const asked = () => readFileSync(join(dir, 'asked'), 'utf8').trim().split('\n').filter((l) => l !== '');

  it('reads each model once whatever names it goes by, and leaves a refused one at the fallback, not at its neighbour\u2019s', async () => {
    expect(windows(await tool().models())).toEqual([['big', 1_000_000, 'big-9'], ['locked', 200_000, null], ['small', 200_000, 'small-9'], ['big-9', 1_000_000, 'big-9']]);
    expect(asked()).toEqual(['big', 'locked', 'small']);
  });

  it('asks no model at all where windows are not to be read', async () => {
    const models = await claudeCodeTool({ cwd: dir, readWindows: false, env: { PATH: [dir, dirname(process.execPath)].join(delimiter), ASKED: join(dir, 'asked') } }).models();
    expect(models?.map((m) => m.id)).toEqual(['big', 'locked', 'small', 'big-9']);
    expect(asked()).toEqual([]);
  });

  it('does not ask again about a model whose window was read before', async () => {
    expect(windows(await tool().models(new Map([['big-9', 1_000_000], ['small-9', 200_000]])))).toEqual([['big', 1_000_000, 'big-9'], ['locked', 200_000, null], ['small', 200_000, 'small-9'], ['big-9', 1_000_000, 'big-9']]);
    expect(asked()).toEqual(['locked']);
  });
});
