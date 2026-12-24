import { t } from '@rotaris/i18n';
import { z } from 'zod';

/**
 * What the renderer sees of the provider subsystem (ADR-0030): rows, statuses, masked values, outcomes,
 * the authentication window's payload — and never a credential value. `providers.test.ts` asserts that
 * no field of any schema here has a secret-looking name (ADR-0030 consequence 2); the pasted key travels
 * inward only, on the `provider.signIn` command, and comes back as the display mask alone.
 */
export const SIGN_IN_METHOD_NAMES = ['device-code', 'browser-pkce', 'api-key'] as const;
export type SignInMethodName = (typeof SIGN_IN_METHOD_NAMES)[number];

/** REQ-NOTIFY-200: the seven states, each with its own label; colour never carries the state alone. */
export const PROVIDER_STATE_NAMES = ['checking', 'coming_soon', 'error', 'healthy', 'unauthenticated', 'unknown', 'warning'] as const;
export type ProviderStateName = (typeof PROVIDER_STATE_NAMES)[number];
export const PROVIDER_STATE_LABELS: Readonly<Record<ProviderStateName, string>> = Object.freeze({
  get checking() { return t('contracts.providers.checking'); }, get coming_soon() { return t('contracts.providers.comingSoon'); }, get error() { return t('contracts.providers.error'); }, get healthy() { return t('contracts.providers.healthy'); }, get unauthenticated() { return t('contracts.providers.notAuthenticated'); }, get unknown() { return t('contracts.providers.notChecked'); }, get warning() { return t('contracts.providers.partlyUsable'); },
});

export const CREDENTIAL_STATUS_NAMES = ['authenticated', 'unauthenticated', 'expired', 'refreshing'] as const;

export const ProviderHealthSchema = z.object({
  state: z.enum(PROVIDER_STATE_NAMES),
  detail: z.string(),
  available: z.boolean(),
});
export type ProviderHealthPayload = z.infer<typeof ProviderHealthSchema>;

/** REQ-PROVIDER-140: one row of the provider list. */
export const ProviderRowSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  method: z.enum(SIGN_IN_METHOD_NAMES).nullable(),
  methodLabel: z.string(),
  /** PD-PROVIDER-002: connected through the tool installed on this machine — no key field; Authenticate starts the check. */
  local: z.boolean(),
  authenticated: z.boolean(),
  status: z.enum(CREDENTIAL_STATUS_NAMES),
  /** REQ-PROVIDER-107: the display mask of a stored value, or null when none is stored. */
  displayMask: z.string().nullable(),
  baseUrl: z.string().nullable(),
  modelCount: z.number().int().nonnegative(),
  userDefined: z.boolean(),
  available: z.boolean(),
  lastError: z.string().nullable(),
  health: ProviderHealthSchema.nullable(),
});
export type ProviderRow = z.infer<typeof ProviderRowSchema>;

/** REQ-PROVIDER-117: one entry of the add-provider selector. */
export const ProviderChoiceSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  method: z.enum(SIGN_IN_METHOD_NAMES),
  methodLabel: z.string(),
  /** REQ-PROVIDER-117's destination hint, by connection mode. */
  hint: z.string(),
  /** REQ-PROVIDER-052: the endpoint URL the custom mode defaults to; null for a fixed endpoint. */
  defaultBaseUrl: z.string().nullable(),
  custom: z.boolean(),
  /** REQ-PROVIDER-142: shown as coming soon and not selectable. */
  available: z.boolean(),
  unavailabilityReason: z.string().nullable(),
  /** PD-PROVIDER-002: the sentence the window shows for a provider connected through the locally installed tool; absent otherwise. */
  localInstruction: z.string().optional(),
});
export type ProviderChoice = z.infer<typeof ProviderChoiceSchema>;

export const PROVIDER_DIALOG_MODES = ['add', 'authenticate', 'reauthenticate'] as const;
export type ProviderDialogMode = (typeof PROVIDER_DIALOG_MODES)[number];

/** What the authentication window reads (REQ-PROVIDER-116/117). */
export const ProviderDialogPayloadSchema = z.object({
  mode: z.enum(PROVIDER_DIALOG_MODES),
  /** Fixed for authenticate/reauthenticate; null in add mode until chosen. */
  providerId: z.string().nullable(),
  displayName: z.string().nullable(),
  choices: z.array(ProviderChoiceSchema),
});
export type ProviderDialogPayload = z.infer<typeof ProviderDialogPayloadSchema>;

/** The sign-in flow's one outcome (REQ-PROVIDER-012/142), plus the two in-flow choices the desktop asks. */
export const ProviderSignInResultSchema = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('signed-in'), id: z.string(), displayName: z.string(), discovered: z.number().int().nonnegative(), message: z.string(), keyValidated: z.boolean() }),
  z.object({ outcome: z.literal('needs-confirmation'), id: z.string(), message: z.string() }),
  z.object({ outcome: z.literal('no-models'), id: z.string(), message: z.string() }),
  z.object({ outcome: z.literal('cancelled') }),
  z.object({ outcome: z.literal('failed'), message: z.string() }),
]);
export type ProviderSignInResult = z.infer<typeof ProviderSignInResultSchema>;

/**
 * REQ-PROVIDER-012/096/116: the prompt an interactive sign-in shows while it waits for the user. A device-code prompt
 * carries the verification address, the code to enter there, the polling interval and how long the code stays valid;
 * a browser prompt carries the authorization address. Neither is a credential: the code and the address are what the
 * user is shown, and the tokens the flow ends in never leave main (ADR-0030).
 */
export const ProviderSignInPromptSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('device-code'), verificationUri: z.string(), userCode: z.string(), intervalSeconds: z.number().nonnegative(), expiresInSeconds: z.number().nonnegative() }),
  z.object({ kind: z.literal('browser'), url: z.string(), message: z.string() }),
]);
export type ProviderSignInPrompt = z.infer<typeof ProviderSignInPromptSchema>;

/** PD-PROVIDER-004: what `providers.cloudServer` answers. `stored*` is the user's choice (null = production); `effective*` is what a sign-in uses now. */
export const CloudServerSettingSchema = z.object({
  storedApiBase: z.string().nullable(), storedIssuer: z.string().nullable(),
  effectiveApiBase: z.string().nullable(), effectiveIssuer: z.string().nullable(),
  environment: z.boolean(), error: z.string().nullable(),
});
export type CloudServerSetting = z.infer<typeof CloudServerSettingSchema>;

export const ProviderActionResultSchema = z.object({ ok: z.boolean(), message: z.string() });
export type ProviderActionResult = z.infer<typeof ProviderActionResultSchema>;

/** REQ-WORKSPACE-152 (3): the notice's recovery command the renderer resolves to the add-provider window. */
export const PROVIDERS_ADD_COMMAND = 'providers.add' as const;
