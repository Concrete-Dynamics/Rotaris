import { acceptableLimit, DISCOVERY_USER_AGENT, type DiscoveredModel, type FetchLike } from './discovery.js';
import { KNOWN_LIMITS, lookupKnownLimits } from './limits.data.js';

/**
 * PD-PROVIDER-006 clause 3 — the context window of a model whose catalogue does not state it. An OpenAI-compatible
 * catalogue need not carry one, and the servers people run themselves state it elsewhere: LM Studio in its own model list,
 * llama.cpp in its properties, Ollama in each model's description. Each is asked by its documented read-only call, at the
 * same origin and with the same key as the catalogue, and only while a model still has no limit. Every failure is silent:
 * the limit stays unknown, as it was, and discovery itself has already succeeded.
 */
export interface ContextProbe {
  readonly modelsUrl: string;
  readonly token: string;
  readonly fetch?: FetchLike | undefined;
  /** One bound over every request of the pass, never one per request. */
  readonly timeoutMs?: number | undefined;
}

export const CONTEXT_PROBE_TIMEOUT_MS = 5_000;
/** Ollama answers per model, so a long list is read this far, a few at a time. */
const DESCRIBED_MODELS_MAX = 100;
const DESCRIBED_AT_ONCE = 8;

type Json = Readonly<Record<string, unknown>>;
const record = (v: unknown): Json | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null);
const unknownLimit = (m: DiscoveredModel): boolean => m.limits['context_window'] === undefined;
const withWindow = (m: DiscoveredModel, tokens: number | null | undefined): DiscoveredModel => (tokens === null || tokens === undefined || !unknownLimit(m) ? m : { ...m, limits: { ...m.limits, context_window: tokens } });

/** LM Studio's `GET /api/v0/models`: the length a loaded model was loaded with, else the most it can be loaded with. */
export function lmStudioWindows(payload: unknown): ReadonlyMap<string, number> {
  const out = new Map<string, number>();
  const data = record(payload)?.['data'];
  for (const item of Array.isArray(data) ? data : []) {
    const m = record(item);
    const tokens = acceptableLimit(m?.['loaded_context_length']) ?? acceptableLimit(m?.['max_context_length']);
    if (typeof m?.['id'] === 'string' && tokens !== null) out.set(m['id'], tokens);
  }
  return out;
}

/** llama.cpp's `GET /props`: the context of the one model it serves, per request slot. */
export function llamaCppWindow(payload: unknown): number | null {
  return acceptableLimit(record(record(payload)?.['default_generation_settings'])?.['n_ctx']);
}

/** Ollama's `POST /api/show`: the `num_ctx` the model is run with where its file states one, else what the model was built for. */
export function ollamaWindow(payload: unknown): number | null {
  const show = record(payload);
  const parameters = show?.['parameters'];
  const stated = typeof parameters === 'string' ? /^num_ctx[ \t]+(\d+)/m.exec(parameters)?.[1] : undefined;
  if (stated !== undefined) return acceptableLimit(stated);
  const info = record(show?.['model_info']) ?? {};
  const key = Object.keys(info).find((k) => k.endsWith('.context_length'));
  return key === undefined ? null : acceptableLimit(info[key]);
}

export async function fillContextWindows(models: readonly DiscoveredModel[], probe: ContextProbe): Promise<DiscoveredModel[]> {
  let filled = [...models];
  if (!filled.some(unknownLimit)) return filled;
  let origin: string;
  let host: string;
  try { const url = new URL(probe.modelsUrl); origin = url.origin; host = url.hostname; } catch { return filled; }
  // OpenAI's own endpoint states no limit and serves none of the calls below: the build's table is the only source.
  if (host === 'api.openai.com') return filled.map((m) => withWindow(m, lookupKnownLimits(KNOWN_LIMITS, 'openai', m.id)?.input));

  const fetchImpl = probe.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  const signal = AbortSignal.timeout(probe.timeoutMs ?? CONTEXT_PROBE_TIMEOUT_MS);
  const headers: Record<string, string> = { ...(probe.token.length > 0 ? { Authorization: `Bearer ${probe.token}` } : {}), 'User-Agent': DISCOVERY_USER_AGENT, Accept: 'application/json' };
  const ask = async (path: string, body?: Json): Promise<unknown> => {
    try {
      const r = await fetchImpl(`${origin}${path}`, { method: body ? 'POST' : 'GET', headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) }, redirect: 'error', signal, ...(body ? { body: JSON.stringify(body) } : {}) });
      return r.ok ? await r.json() : null;
    } catch { return null; }
  };

  const [studio, props, tags] = await Promise.all([ask('/api/v0/models'), ask('/props'), ask('/api/tags')]);
  const listed = lmStudioWindows(studio);
  filled = filled.map((m) => withWindow(m, listed.get(m.id)));
  // llama.cpp serves one model; a longer list is a router's, whose properties name none of them.
  if (filled.length === 1) filled = filled.map((m) => withWindow(m, llamaCppWindow(props)));
  if (!Array.isArray(record(tags)?.['models'])) return filled;
  const waiting = filled.filter(unknownLimit).slice(0, DESCRIBED_MODELS_MAX).map((m) => m.id);
  const described = new Map<string, number | null>();
  const next = async (): Promise<void> => {
    for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) described.set(id, ollamaWindow(await ask('/api/show', { model: id })));
  };
  await Promise.all(Array.from({ length: DESCRIBED_AT_ONCE }, next));
  return filled.map((m) => withWindow(m, described.get(m.id)));
}
