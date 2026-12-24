import { describe, expect, it } from 'vitest';
import type { DiscoveredModel } from './discovery.js';
import { fillContextWindows, llamaCppWindow, lmStudioWindows, ollamaWindow } from './context-window.js';

const model = (id: string, tokens?: number): DiscoveredModel => ({ id, qualifiedId: `p/${id}`, displayName: null, capabilities: {}, limits: tokens === undefined ? {} : { context_window: tokens }, pricing: {}, raw: { id } });
const windows = (models: readonly DiscoveredModel[]) => models.map((m) => m.limits['context_window'] ?? null);

function server(routes: Record<string, (body: { model?: string } | null) => unknown>) {
  const asked: string[] = [];
  const auth: (string | null)[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    asked.push(`${init?.method} ${u.origin}${u.pathname}`);
    auth.push(new Headers(init?.headers).get('authorization'));
    const answer = routes[u.pathname]?.(typeof init?.body === 'string' ? JSON.parse(init.body) : null);
    return answer === undefined ? new Response('no', { status: 404 }) : new Response(JSON.stringify(answer));
  };
  return { fetch, asked, auth };
}
const at = (fetch: ReturnType<typeof server>['fetch'], modelsUrl = 'http://localhost:1234/v1/models') => ({ modelsUrl, token: 'k', fetch });

describe('PD-PROVIDER-006 clause 3 — a server whose catalogue states no context window', () => {
  it('asks nothing while every model has one', async () => {
    const s = server({});
    expect(windows(await fillContextWindows([model('a', 5)], at(s.fetch)))).toEqual([5]);
    expect(s.asked).toEqual([]);
  });

  it('LM Studio: the loaded length, else the most it can load; the same origin and key as the catalogue', async () => {
    const s = server({ '/api/v0/models': () => ({ data: [{ id: 'a', max_context_length: 131072 }, { id: 'b', max_context_length: 131072, loaded_context_length: 8192 }] }) });
    expect(windows(await fillContextWindows([model('a'), model('b'), model('c'), model('d', 7)], at(s.fetch)))).toEqual([131072, 8192, null, 7]);
    expect(s.asked.every((a) => a.includes('http://localhost:1234/'))).toBe(true);
    expect(new Set(s.auth)).toEqual(new Set(['Bearer k']));
  });

  it('llama.cpp: its one model takes the slot\u2019s context, and a list of several takes nothing from it', async () => {
    const s = server({ '/props': () => ({ default_generation_settings: { n_ctx: 32768 } }) });
    expect(windows(await fillContextWindows([model('a')], at(s.fetch)))).toEqual([32768]);
    expect(windows(await fillContextWindows([model('a'), model('b')], at(s.fetch)))).toEqual([null, null]);
  });

  it('Ollama: each model described, its num_ctx before what it was built for', async () => {
    const s = server({
      '/api/tags': () => ({ models: [] }),
      '/api/show': (body) => (body?.model === 'a' ? { model_info: { 'llama.context_length': 131072 } } : body?.model === 'b' ? { parameters: 'stop "x"\nnum_ctx                        4096', model_info: { 'llama.context_length': 131072 } } : undefined),
    });
    expect(windows(await fillContextWindows([model('a'), model('b'), model('c')], at(s.fetch)))).toEqual([131072, 4096, null]);
  });

  it('is silent about a server that answers none of it, throws, or never answers', async () => {
    expect(windows(await fillContextWindows([model('a')], at(server({}).fetch)))).toEqual([null]);
    expect(windows(await fillContextWindows([model('a')], at(async () => { throw new Error('refused'); })))).toEqual([null]);
    const hanging = (_url: string, init?: RequestInit) => new Promise<Response>((_r, reject) => { init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))); });
    expect(windows(await fillContextWindows([model('a')], { ...at(hanging), timeoutMs: 20 }))).toEqual([null]);
  });

  it('OpenAI itself: the build\u2019s table, and no request', async () => {
    const s = server({});
    expect(windows(await fillContextWindows([model('gpt-5.2'), model('gpt-unknown')], at(s.fetch, 'https://api.openai.com/v1/models')))).toEqual([272_000, null]);
    expect(s.asked).toEqual([]);
  });

  it('reads nothing from another shape', () => {
    for (const odd of [null, 5, [], { data: 'x' }, { default_generation_settings: 3 }, { model_info: null, parameters: 4 }]) {
      expect(lmStudioWindows(odd).size).toBe(0);
      expect(llamaCppWindow(odd)).toBeNull();
      expect(ollamaWindow(odd)).toBeNull();
    }
  });
});
