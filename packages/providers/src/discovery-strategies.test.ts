import { describe, expect, it } from 'vitest';
import { availabilitySentence, CODEX_CLIENT_VERSION, copilotRoute, discoverCodex, isAvailable } from './discovery-strategies.js';
import type { FetchLike } from './discovery.js';

describe('Copilot route selection (REQ-PROVIDER-074)', () => {
  it('normalizes the advertised endpoints and chooses the route', () => {
    expect(copilotRoute(undefined)).toBe('chat');
    expect(copilotRoute([])).toBe('chat');
    expect(copilotRoute([' /chat/completions ', '/responses'])).toBe('chat');
    expect(copilotRoute(['/v1/responses', '/v1/responses'])).toBe('responses');
    expect(copilotRoute(['/responses', 'ws:/responses'])).toBe('responses');
    expect(copilotRoute(['/v1/messages'])).toBeNull();
    // A websocket address is discarded, which leaves an empty set: chat.
    expect(copilotRoute(['wss://host/x'])).toBe('chat');
  });
});

describe('availability (REQ-PROVIDER-075, 082)', () => {
  it('renders one sentence per code, the provider detail after it, and nothing for an available model', () => {
    expect(availabilitySentence('available')).toBeNull();
    expect(availabilitySentence('')).toBeNull();
    expect(availabilitySentence('policy_disabled', 'Enable it in settings')).toBe("Your provider account has this model switched off. Enable it in the provider's settings, then refresh the model catalog. Enable it in settings.");
    expect(availabilitySentence('no_supported_route')).toBe('The provider offers this model only on an endpoint Rotaris cannot send requests to.');
    expect(availabilitySentence('something_else', '  ')).toBe('The provider will not accept requests for this model.');
    expect(isAvailable({ capabilities: {} })).toBe(true);
    expect(isAvailable({ capabilities: { availability: 'policy_disabled' } })).toBe(false);
  });
});

describe('the codex subscription catalogue (REQ-PROVIDER-076)', () => {
  const run = (body: unknown, status = 200, seen: { url?: string; headers?: Headers } = {}) => discoverCodex({
    providerId: 'codex', displayName: 'OpenAI Codex', token: 'at', accountId: 'acct', modelsUrl: 'https://chatgpt.com/backend-api/codex/models',
    fetch: async (url, init) => { seen.url = url; seen.headers = new Headers(init?.headers); return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }); },
  });

  it('asks with the fixed query and headers, skips hidden and API-unsupported entries, captures levels, modalities and the window', async () => {
    const seen: { url?: string; headers?: Headers } = {};
    const r = await run({ models: [
      { slug: 'gpt-a', display_name: 'GPT A', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }, 'high'], input_modalities: ['text', 'image'], context_window: 272000 },
      { slug: 'gpt-b', input_modalities: ['text'], max_context_window: 100000 },
      { slug: 'gpt-hidden', visibility: 'hide' },
      { slug: 'gpt-internal', supported_in_api: false },
    ] }, 200, seen);
    expect(seen.url).toBe('https://chatgpt.com/backend-api/codex/models?client_version=0.175.0');
    expect(seen.headers?.get('authorization')).toBe('Bearer at');
    expect(seen.headers?.get('originator')).toBe('codex_cli_rs');
    expect(seen.headers?.get('openai-beta')).toBe('responses=experimental');
    expect(seen.headers?.get('user-agent')).toBe('rotaris/discovery');
    expect(seen.headers?.get('chatgpt-account-id')).toBe('acct');
    expect(r.ok && r.value.map((m) => ({ id: m.qualifiedId, name: m.displayName, caps: m.capabilities, limits: m.limits }))).toEqual([
      { id: 'codex/gpt-a', name: 'GPT A', caps: { api_mode: 'responses', reasoning_levels: ['low', 'high'], accepts_image_input: true }, limits: { context_window: 272000 } },
      { id: 'codex/gpt-b', name: null, caps: { api_mode: 'responses', accepts_image_input: false }, limits: { context_window: 100000 } },
    ]);
  });

  it('maps a refusal and a malformed payload as generic discovery does', async () => {
    expect(await run('', 401)).toMatchObject({ ok: false, error: { kind: 'auth', status: 401, message: 'Authentication failed for OpenAI Codex: 401' } });
    expect(await run('', 503)).toMatchObject({ ok: false, error: { kind: 'server' } });
    expect(await run('not json')).toMatchObject({ ok: false, error: { kind: 'format' } });
    expect(await run({ nope: 1 })).toMatchObject({ ok: false, error: { message: 'Invalid response format: expected data list' } });
    expect(await run({ models: [{ id: 'no-slug' }] })).toMatchObject({ ok: false, error: { message: 'Invalid response format: expected model slug' } });
  });
});

describe('the client version the codex catalogue is asked as (PD-PROVIDER-005, GitHub issue 169)', () => {
  // A stand-in for the backend: it returns only the models whose `minimal_client_version` is at or below the
  // `client_version` asked with. Slugs and visibility as GitHub issue 169 reported them; the gates are chosen so the
  // stand-in reproduces the issue's measured table (the test below holds it). Where the issue brackets a gate rather than
  // naming it (the 0.153.0–0.172.0 band), the value inside the band is this stand-in's choice, not a measurement. No secret.
  const CATALOGUE = [
    { slug: 'gpt-6.2-sol', visibility: 'list', minimal_client_version: '0.166.0' },
    { slug: 'gpt-6.2-astra', visibility: 'list', minimal_client_version: '0.166.0' },
    { slug: 'gpt-6.1-terra', visibility: 'list', minimal_client_version: '0.155.0' },
    { slug: 'gpt-reserve', visibility: 'hide', minimal_client_version: '0.144.0' },
    { slug: 'gpt-6.1-sol', visibility: 'list', minimal_client_version: '0.155.0' },
    { slug: 'gpt-6-astra', visibility: 'list', minimal_client_version: '0.153.0' },
    { slug: 'gpt-6-sol', visibility: 'list', minimal_client_version: '0.155.0' },
    { slug: 'gpt-6-luna', visibility: 'list', minimal_client_version: '0.155.0' },
    { slug: 'gpt-5.6-sol', visibility: 'hide', minimal_client_version: '0.144.0' },
    { slug: 'gpt-5.6-terra', visibility: 'hide', minimal_client_version: '0.144.0' },
    { slug: 'gpt-5.6-luna', visibility: 'list', minimal_client_version: '0.144.0' },
    { slug: 'codex-auto-review', visibility: 'hide', minimal_client_version: '0.98.0' },
  ];
  const parts = (v: string): number[] => v.split('.').map(Number);
  const atOrBelow = (gate: string, asked: string): boolean => {
    const [g, a] = [parts(gate), parts(asked)];
    for (let i = 0; i < 3; i += 1) if ((g[i] ?? 0) !== (a[i] ?? 0)) return (g[i] ?? 0) < (a[i] ?? 0);
    return true;
  };
  const backend: FetchLike = async (url) => {
    const asked = new URL(url).searchParams.get('client_version') ?? '0.0.0';
    return new Response(JSON.stringify({ models: CATALOGUE.filter((m) => atOrBelow(m.minimal_client_version, asked)) }), { status: 200 });
  };
  /** The same backend asked as another client: the query's value is replaced before it reaches it. */
  const askedAs = (version: string): FetchLike => async (url, init) => {
    const u = new URL(url);
    u.searchParams.set('client_version', version);
    return backend(u.toString(), init);
  };
  const discover = (fetchImpl: FetchLike, log?: (m: string) => void) => discoverCodex({
    providerId: 'codex', displayName: 'OpenAI Codex', token: 'at', accountId: null, modelsUrl: 'https://chatgpt.com/backend-api/codex/models', fetch: fetchImpl, ...(log ? { log } : {}),
  });
  const slugs = (r: Awaited<ReturnType<typeof discover>>): string[] => (r.ok ? r.value.map((m) => m.id) : []);

  it('reproduces the table GitHub issue 169 measured: models returned and models listed per client version', async () => {
    const returned = async (v: string): Promise<number> => ((await (await askedAs(v)(`https://chatgpt.com/backend-api/codex/models?client_version=${v}`)).json()) as { models: unknown[] }).models.length;
    const measured: [string, number, string[]][] = [
      ['0.144.0', 5, ['gpt-5.6-luna']],
      ['0.150.0', 5, ['gpt-5.6-luna']],
      ['0.152.0', 5, ['gpt-5.6-luna']],
      ['0.153.0', 6, ['gpt-6-astra', 'gpt-5.6-luna']],
      ['0.172.0', 12, ['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6-luna']],
    ];
    for (const [v, count, listed] of measured) {
      expect(await returned(v)).toBe(count);
      expect(slugs(await discover(askedAs(v)))).toEqual(listed);
    }
  });

  it('is a release-shaped version (major.minor.patch), at or above every gate the stand-in lists — that it is a published release is checked by hand, not here', () => {
    expect(CODEX_CLIENT_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    for (const m of CATALOGUE) expect(atOrBelow(m.minimal_client_version, CODEX_CLIENT_VERSION)).toBe(true);
  });

  it('lists more models than the specification\'s 0.144.6 did — the eight the account is given, not one', async () => {
    const now = slugs(await discover(backend));
    const before = slugs(await discover(askedAs('0.144.6')));
    expect(before).toEqual(['gpt-5.6-luna']);
    expect(now).toEqual(['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6-luna']);
    expect(now.length).toBeGreaterThan(before.length);
  });

  it('logs the client version it asked with beside what came back, and never the credential', async () => {
    const lines: string[] = [];
    await discover(backend, (m) => lines.push(m));
    await discover(async () => new Response('', { status: 401 }), (m) => lines.push(m));
    expect(lines).toEqual([
      'OpenAI Codex catalog asked with client_version 0.175.0: 8 models listed.',
      'OpenAI Codex catalog asked with client_version 0.175.0: Authentication failed for OpenAI Codex: 401',
    ]);
    expect(lines.join('\n')).not.toContain('Bearer');
  });
});

describe('the availability sentence reads a provider\'s detail in linear time (CodeQL js/polynomial-redos)', () => {
  it('drops the closing punctuation only, and is not slowed by a long run of it inside the text', () => {
    expect(availabilitySentence('policy_disabled', 'Really?!... yes!!!')).toBe("Your provider account has this model switched off. Enable it in the provider's settings, then refresh the model catalog. Really?!... yes.");
    const hostile = `${'!'.repeat(200_000)}x`;
    const started = performance.now();
    expect(availabilitySentence('no_supported_route', hostile)!.endsWith('x.')).toBe(true);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
