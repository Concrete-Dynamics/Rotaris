import type { CredentialStatus, StoredCredential } from '../credentials/store.js';
import { acceptableLimit, type DiscoveredModel } from '../discovery.js';

/**
 * PD-PROVIDER-002 (superseding REQ-PROVIDER-044 to 046, narrowing REQ-PROVIDER-008 and 049) — the Claude Code
 * subscription provider is the Claude Code tool the user installed and signed in to. This product asks that tool
 * whether it is signed in and starts it to answer a model call; it never reads, asks for, stores or passes on the
 * tool's credential. What the credential store holds for the provider is a MARKER that the user connected it here,
 * not a secret: signing out removes the marker and leaves the tool's own sign-in alone.
 */
export const CLAUDE_CODE_MARKER = 'claude-code-local-tool';
export const CLAUDE_CODE_METHOD_LABEL = 'Uses Claude Code signed in on this computer';
export const CLAUDE_CODE_INSTRUCTION = 'Rotaris will use the Claude Code tool installed and signed in on this computer. Nothing is pasted here, and Rotaris never sees or stores your Claude sign-in.';
export const CLAUDE_CODE_NOT_INSTALLED = 'Claude Code is not installed on this computer, or is not on the search path Rotaris was started with. Install Claude Code, sign in to it with your Claude subscription, then authenticate again.';
export const CLAUDE_CODE_NOT_SIGNED_IN = 'Claude Code is installed but not signed in. Open Claude Code, sign in with your Claude subscription, then authenticate again.';
export const CLAUDE_CODE_NOT_A_SUBSCRIPTION = 'Claude Code is signed in with an API key or a cloud provider, not with a Claude subscription, so runs would be billed there. Sign in to Claude Code with your Claude subscription, then authenticate again.';
export const CLAUDE_CODE_NO_KEY = 'Claude Code (subscription) takes no key: it uses the Claude Code tool signed in on this computer. Press Authenticate instead.';

/** What the local tool says about itself when asked (`claude auth status`); nothing in it is a credential. */
export interface LocalToolState {
  readonly installed: boolean;
  readonly signedIn: boolean;
  /** Signed in with a Claude subscription, as opposed to an API key or a cloud provider. */
  readonly subscription: boolean;
  /** The plan the tool reports (`pro`, `max`, …), when it reports one. */
  readonly plan: string | null;
}

/** Reads the tool's own status answer. Anything unreadable is "installed, not signed in". */
export function localToolStateOf(statusJson: string | null): LocalToolState {
  if (statusJson === null) return { installed: false, signedIn: false, subscription: false, plan: null };
  try {
    const v: unknown = JSON.parse(statusJson);
    if (v === null || typeof v !== 'object') throw new Error('not an object');
    const o = v as Record<string, unknown>;
    const plan = typeof o['subscriptionType'] === 'string' && o['subscriptionType'].length > 0 ? o['subscriptionType'] : null;
    return { installed: true, signedIn: o['loggedIn'] === true, subscription: o['loggedIn'] === true && o['authMethod'] === 'claude.ai', plan };
  } catch {
    return { installed: true, signedIn: false, subscription: false, plan: null };
  }
}

/** The sentence for a tool that cannot serve the subscription, or null when it can. */
export function localToolProblem(state: LocalToolState): string | null {
  if (!state.installed) return CLAUDE_CODE_NOT_INSTALLED;
  if (!state.signedIn) return CLAUDE_CODE_NOT_SIGNED_IN;
  if (!state.subscription) return CLAUDE_CODE_NOT_A_SUBSCRIPTION;
  return null;
}

/** Authenticated exactly when the user connected the provider here; the tool's own state is asked when it matters. */
export function claudeCodeStatus(c: StoredCredential | null): CredentialStatus {
  return c !== null && c.access_token === CLAUDE_CODE_MARKER ? 'authenticated' : 'unauthenticated';
}

/** The window recorded where the tool does not state one (PD-PROVIDER-006 clause 1): the smallest any of its models has. */
export const LOCAL_TOOL_WINDOW_FALLBACK = 200_000;

/** REQ-PROVIDER-047: exactly three version-independent aliases; no network call. The catalogue where the tool cannot be asked. */
export function claudeCodeModels(): DiscoveredModel[] {
  return ([['opus', 'Claude Opus (subscription)'], ['sonnet', 'Claude Sonnet (subscription)'], ['haiku', 'Claude Haiku (subscription)']] as const)
    .map(([id, displayName]) => ({ id, qualifiedId: `claude-code/${id}`, displayName, capabilities: { accepts_image_input: true }, limits: { context_window: LOCAL_TOOL_WINDOW_FALLBACK }, pricing: {}, raw: { id } }));
}

/**
 * PD-PROVIDER-003 clause 1 — the request that asks the tool, started in its non-interactive mode, what it offers the
 * signed-in account. It carries no prompt, so nothing is spent; the answer is one line of the tool's output.
 */
export const LOCAL_TOOL_MODELS_REQUEST_ID = 'rotaris-models';
export const LOCAL_TOOL_MODELS_REQUEST = `${JSON.stringify({ type: 'control_request', request_id: LOCAL_TOOL_MODELS_REQUEST_ID, request: { subtype: 'initialize' } })}\n`;

/** What may be a model's name on the tool's command line: the launcher refuses anything else on Windows. */
const MODEL_NAME = /^[A-Za-z0-9_.:@-]{1,80}$/;

/**
 * Reads one line of the tool's output. Null for a line that is not the answer to the models request; an answer with
 * no usable model is an empty list, which the caller treats as "could not be asked". Only the models are read: the
 * same answer names the account, and nothing of that is kept.
 */
export function localToolModelsOf(line: string): DiscoveredModel[] | null {
  let v: unknown;
  try { v = JSON.parse(line); } catch { return null; }
  if (v === null || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (o['type'] !== 'control_response') return null;
  const outer = o['response'];
  if (outer === null || typeof outer !== 'object') return null;
  const r = outer as Record<string, unknown>;
  if (r['request_id'] !== LOCAL_TOOL_MODELS_REQUEST_ID) return null;
  const inner = r['response'] !== null && typeof r['response'] === 'object' ? (r['response'] as Record<string, unknown>) : {};
  const listed = Array.isArray(inner['models']) ? inner['models'] : [];
  const models: DiscoveredModel[] = [];
  for (const raw of listed) {
    if (raw === null || typeof raw !== 'object') continue;
    const m = raw as Record<string, unknown>;
    const id = m['value'];
    // `default` names no model of its own: it is whichever one the account's plan makes the default.
    if (typeof id !== 'string' || id === 'default' || !MODEL_NAME.test(id) || models.some((x) => x.id === id)) continue;
    const name = typeof m['displayName'] === 'string' && m['displayName'].trim().length > 0 ? m['displayName'].trim() : id;
    const capabilities: Record<string, unknown> = { accepts_image_input: true };
    const levels = Array.isArray(m['supportedEffortLevels']) ? m['supportedEffortLevels'].filter((l): l is string => typeof l === 'string' && l.length > 0) : [];
    if (levels.length > 0) capabilities['reasoning_levels'] = levels;
    if (typeof m['resolvedModel'] === 'string' && m['resolvedModel'].length > 0) capabilities['resolved_model'] = m['resolvedModel'];
    models.push({ id, qualifiedId: `claude-code/${id}`, displayName: `${name} (subscription)`, capabilities, limits: { context_window: LOCAL_TOOL_WINDOW_FALLBACK }, pricing: {}, raw: { id } });
  }
  return models;
}

/**
 * PD-PROVIDER-006 clause 1 — the two control requests that ask the tool how large one model's context window is: make it
 * the model of this process, then say what its context holds. Neither carries a prompt of ours, but the tool checks a
 * switch with one short request to the model on the user's subscription (seen in 2.1.358's own log), so a model is asked
 * once and its window remembered (`WINDOW_READ_FOR`). The second request is sent only once the first is answered: the tool
 * does not take requests in the order they were written, and asked together it described the model before.
 */
export type WindowStep = 'model' | 'window';
const windowRequestId = (step: WindowStep, index: number): string => `rotaris-${step}-${index}`;
export function localToolWindowRequest(step: WindowStep, model: DiscoveredModel, index: number): string {
  const request = step === 'model' ? { subtype: 'set_model', model: model.id } : { subtype: 'get_context_usage' };
  return `${JSON.stringify({ type: 'control_request', request_id: windowRequestId(step, index), request })}\n`;
}

/** The payload of the tool's answer to one of those requests; undefined where the line is not that answer. A refusal has none. */
export function localToolWindowAnswer(line: string, step: WindowStep, index: number): Readonly<Record<string, unknown>> | undefined {
  let v: unknown;
  try { v = JSON.parse(line); } catch { return undefined; }
  const o = v as { readonly type?: unknown; readonly response?: { readonly request_id?: unknown; readonly response?: Readonly<Record<string, unknown>> | null } | null } | null;
  return o?.type === 'control_response' && o.response?.request_id === windowRequestId(step, index) ? o.response.response ?? {} : undefined;
}

/**
 * `model` with the window the tool stated. An answer naming another model than the one asked for is no answer about it
 * (the switch was refused, so the tool described the model before), and the window is left as it was.
 */
export function withStatedWindow(model: DiscoveredModel, usage: Readonly<Record<string, unknown>>): DiscoveredModel {
  // A variant's mark at the end of a name (`claude-x-9[1m]`) is not part of the model's.
  const plain = (name: unknown): string | null => {
    if (typeof name !== 'string') return null;
    const mark = name.endsWith(']') ? name.lastIndexOf('[') : -1;
    return mark < 0 ? name : name.slice(0, mark);
  };
  const tokens = acceptableLimit(usage['rawMaxTokens']) ?? acceptableLimit(usage['maxTokens']);
  const about = plain(usage['model']);
  if (tokens === null || about === null || (about !== plain(model.capabilities['resolved_model']) && about !== plain(model.id))) return model;
  return withWindowRead(model, tokens);
}

/** The capability naming the model a recorded window was read for; without it the window is only the fallback. */
export const WINDOW_READ_FOR = 'window_read_for';
/** What a window belongs to: the model an alias stands for now, so an alias the tool moves to a newer model is asked again. */
export function windowKeyOf(model: Pick<DiscoveredModel, 'id' | 'capabilities'>): string {
  const resolved = model.capabilities['resolved_model'];
  return typeof resolved === 'string' ? resolved : model.id;
}
export function withWindowRead(model: DiscoveredModel, tokens: number): DiscoveredModel {
  return { ...model, capabilities: { ...model.capabilities, [WINDOW_READ_FOR]: windowKeyOf(model) }, limits: { ...model.limits, context_window: tokens } };
}
/** The windows an earlier reading recorded, by the model they were read for. */
export function windowsRead(models: readonly { readonly capabilities: Readonly<Record<string, unknown>>; readonly limits: Readonly<Record<string, unknown>> }[]): ReadonlyMap<string, number> {
  const out = new Map<string, number>();
  for (const m of models) {
    const key = m.capabilities[WINDOW_READ_FOR];
    const tokens = acceptableLimit(m.limits['context_window']);
    if (typeof key === 'string' && tokens !== null) out.set(key, tokens);
  }
  return out;
}
