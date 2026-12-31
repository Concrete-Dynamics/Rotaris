import { t } from '@rotaris/i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CloudServerSetting, ProviderChoice, ProviderDialogPayload, ProviderSignInPrompt, ProviderSignInResult } from '@rotaris/contracts';
import { OAUTH_INSTRUCTION, SignInPromptView, signInKindOf, useSignInPrompt } from './sign-in-prompt.js';
import { Button as DesignButton, Card as DesignCard, Input as DesignInput, Select as DesignSelect } from './design-system/index.js';
import { signInMethodText } from './state-words.js';
import { providerText } from '@rotaris/contracts';

/**
 * REQ-PROVIDER-116/117 — the provider authentication window (ADR-0048, its own modal window like the
 * approval and pause dialogs): in add mode a selector of "OpenAI-compatible endpoint (custom URL)" plus every
 * built-in provider not yet authenticated; custom mode collects a label, an endpoint URL and a masked key, each
 * required with its own "<field> is required." error; API-key flows show the fixed instruction and a password
 * input; the confirm button is "Authenticate" ("Add endpoint" for a custom instance), busy text as specified.
 * REQ-PROVIDER-052's replacement confirmation (default No) and REQ-PROVIDER-097's zero-model recovery
 * (retry at most twice, choose a different provider, abandon; editing by hand is owed) are asked in place.
 * A device-code or browser provider (REQ-PROVIDER-096/116) starts its own flow on "Authenticate": main opens the system
 * browser and this window shows the prompt it reads back — "Open <link> and enter code <code>." or the browser sentence
 * followed by the link — until the flow has its one outcome; Cancel ends the pending wait early.
 * Structure from the specification; language from the design system (`.dialog`, `.btn-*`, `.input`).
 */
export interface ProviderDialogProps {
  readonly payload: ProviderDialogPayload;
  readonly onSubmit: (req: { providerId: string; label: string; baseUrl: string; apiKey: string; replace: boolean; allowEmpty: boolean }) => Promise<ProviderSignInResult | { outcome: 'error'; message: string }>;
  /** REQ-PROVIDER-096: the provider's own flow; it answers once the user has finished at the provider, or cancelled. */
  readonly onAuthenticate?: (req: { providerId: string; reauthenticate: boolean; allowEmpty: boolean }) => Promise<ProviderSignInResult | { outcome: 'error'; message: string }>;
  /** The prompt the pending flow shows, or null while it has none yet. */
  readonly onPrompt?: () => Promise<ProviderSignInPrompt | null>;
  /** REQ-PROVIDER-116: ends a pending device or callback wait early. */
  readonly onCancelSignIn?: () => void;
  readonly onOpenLink?: (url: string) => void;
  /** PD-PROVIDER-004: the Rotaris Cloud server in force and stored, and the means to choose another (a development or a local backend). */
  readonly onLoadCloudServer?: () => Promise<CloudServerSetting | null>;
  readonly onSaveCloudServer?: (server: { apiBase: string | null; issuer: string | null }) => Promise<{ ok: boolean; message: string }>;
  readonly onClose: () => void;
}


export const KEY_INSTRUCTION = () => t('ui.providerDialog.enterTheProviderAPIKeyIt');
export { OAUTH_INSTRUCTION, PKCE_PROMPT } from './sign-in-prompt.js';
export const BUSY_AUTH = () => t('ui.providerDialog.authenticatingAndCheckingProviderHealth');
export const BUSY_ADD = () => t('ui.providerDialog.validatingEndpointAndDiscoveringModels');

export function ProviderDialog({ payload, onSubmit, onAuthenticate, onPrompt, onCancelSignIn, onOpenLink, onLoadCloudServer, onSaveCloudServer, onClose }: ProviderDialogProps) {
  const fixed = payload.mode !== 'add';
  const initial = useMemo(() => (fixed ? payload.choices.find((c) => c.id === payload.providerId) ?? null : payload.choices.find((c) => c.custom) ?? payload.choices[0] ?? null), [fixed, payload]);
  const [choice, setChoice] = useState<ProviderChoice | null>(initial);
  const [label, setLabel] = useState('');
  const [baseUrl, setBaseUrl] = useState(initial?.defaultBaseUrl ?? '');
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ label?: string; baseUrl?: string; apiKey?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ message: string } | null>(null);
  const [noModels, setNoModels] = useState<{ retries: number } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const keyInput = useRef<HTMLInputElement>(null);
  // PD-PROVIDER-004: the Rotaris Cloud server fields. Blank means the production default; the effective values are the placeholders.
  const [server, setServer] = useState<CloudServerSetting | null>(null);
  const [serverApi, setServerApi] = useState('');
  const [serverIssuer, setServerIssuer] = useState('');
  const cloud = choice?.id === 'concrete-cloud' && onLoadCloudServer !== undefined && onSaveCloudServer !== undefined;
  useEffect(() => {
    if (!cloud || !onLoadCloudServer) return;
    let live = true;
    void onLoadCloudServer().then((c) => { if (live && c) { setServer(c); setServerApi(c.storedApiBase ?? ''); setServerIssuer(c.storedIssuer ?? ''); } });
    return () => { live = false; };
  }, [cloud, onLoadCloudServer]);
  const [waiting, setWaiting] = useState(false);
  const local = choice !== null && signInKindOf(choice) === 'local';
  const interactive = choice !== null && choice.available && signInKindOf(choice) !== 'key';
  // REQ-PROVIDER-116: while the provider's flow waits for the user, the prompt main holds is read back and shown.
  const prompt = useSignInPrompt(waiting, onPrompt);

  const cancel = (): void => {
    if (waiting) onCancelSignIn?.();
    onClose();
  };

  const name = choice ? (choice.custom ? (label.trim() || 'endpoint') : choice.displayName) : '';
  const title = payload.mode === 'reauthenticate' ? t('ui.providerDialog.reAuthenticate', { displayName: payload.displayName ?? name }) : payload.mode === 'authenticate' ? t('ui.providerDialog.authenticate', { displayName: payload.displayName ?? name }) : choice?.custom ? t('ui.providerDialog.addProvider') : t('ui.providerDialog.authenticate2', { name });
  useEffect(() => { document.title = title; }, [title]);
  useEffect(() => { keyInput.current?.focus(); }, [choice]);

  const pick = (id: string) => {
    const c = payload.choices.find((x) => x.id === id) ?? null;
    setChoice(c);
    setBaseUrl(c?.defaultBaseUrl ?? '');
    setFieldErrors({});
    setError(null);
  };

  const submit = async (opts: { replace?: boolean; allowEmpty?: boolean } = {}) => {
    if (!choice || busy) return;
    if (!choice.available) { setError((choice.unavailabilityReason === null ? null : providerText(choice.unavailabilityReason)) ?? t('ui.providerDialog.thisProviderIsNotAvailable')); return; }
    if (signInKindOf(choice) !== 'key') {
      if (cloud && onSaveCloudServer && server !== null && !server.environment && (serverApi.trim() !== (server.storedApiBase ?? '') || serverIssuer.trim() !== (server.storedIssuer ?? ''))) {
        setBusy(true);
        const saved = await onSaveCloudServer({ apiBase: serverApi.trim() === '' ? null : serverApi.trim(), issuer: serverIssuer.trim() === '' ? null : serverIssuer.trim() });
        setBusy(false);
        if (!saved.ok) { setError(providerText(saved.message)); return; }
      }
      if (!onAuthenticate) { setError(t('ui.providerDialog.signsInWithWhichThisWindow', { displayName: choice.displayName, methodLabel: signInMethodText(choice) })); return; }
      setBusy(true);
      setWaiting(true);
      setError(null);
      const r = await onAuthenticate({ providerId: choice.id, reauthenticate: payload.mode === 'reauthenticate', allowEmpty: opts.allowEmpty ?? false });
      setBusy(false);
      setWaiting(false);
      if (r.outcome === 'signed-in') { setDone(providerText(r.message)); return; }
      if (r.outcome === 'no-models') { setNoModels((n) => ({ retries: n?.retries ?? 0 })); return; }
      if (r.outcome === 'cancelled') { onClose(); return; }
      if (r.outcome === 'needs-confirmation') { setError(providerText(r.message)); return; }
      setError(providerText(r.message));
      return;
    }
    const errs: { label?: string; baseUrl?: string; apiKey?: string } = {};
    if (choice.custom && label.trim() === '') errs.label = t('ui.providerDialog.labelIsRequired');
    if (choice.custom && baseUrl.trim() === '') errs.baseUrl = t('ui.providerDialog.endpointURLIsRequired');
    if (apiKey.trim() === '') errs.apiKey = t('ui.providerDialog.aPIKeyIsRequired');
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setBusy(true);
    setError(null);
    setConfirm(null);
    const r = await onSubmit({ providerId: choice.id, label: label.trim(), baseUrl: baseUrl.trim(), apiKey, replace: opts.replace ?? false, allowEmpty: opts.allowEmpty ?? false });
    setBusy(false);
    if (r.outcome === 'signed-in') { setDone(providerText(r.message)); setApiKey(''); return; }
    if (r.outcome === 'needs-confirmation') { setConfirm({ message: providerText(r.message) }); return; }
    if (r.outcome === 'no-models') { setNoModels((n) => ({ retries: n?.retries ?? 0 })); return; }
    if (r.outcome === 'cancelled') { onClose(); return; }
    setError(providerText(r.message));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); if (waiting) onCancelSignIn?.(); onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, onCancelSignIn, waiting]);

  if (done !== null) {
    return (
      <div className="pause provider-dialog" role="dialog" aria-labelledby="provider-title">
        <h1 id="provider-title" className="dialog-title">{title}</h1>
        <p className="dialog-body" role="status" data-outcome="signed-in">{done}</p>
        <p className="text-secondary">{t('ui.providerDialog.modelSlotsWereAssignedFromThe')}</p>
        <div className="dialog-actions"><DesignButton type="button" className="btn btn-primary" autoFocus onClick={onClose}>{t('ui.providerDialog.done')}</DesignButton></div>
      </div>
    );
  }

  return (
    <div className="pause provider-dialog" role="dialog" aria-modal="true" aria-labelledby="provider-title">
      <h1 id="provider-title" className="dialog-title">{title}</h1>
      {!fixed && (
        <label className="provider-dialog__field">
          <span className="text-secondary">{t('common.provider')}</span>
          <DesignSelect id="provider-choice" className="input select" value={choice?.id ?? ''} disabled={busy} onChange={(e) => pick(e.currentTarget.value)} aria-label={t('common.provider')}>
            {payload.choices.map((c) => <option key={c.id} value={c.id} disabled={!c.available}>{`${c.displayName}${c.available ? '' : ` — ${(c.unavailabilityReason === null ? null : providerText(c.unavailabilityReason)) ?? t('ui.providerDialog.comingSoon')}`}`}</option>)}
          </DesignSelect>
        </label>
      )}
      {choice && <p className="text-secondary provider-dialog__hint" data-hint>{providerText(choice.hint)}</p>}
      {choice && choice.custom && (<>
        <label className="provider-dialog__field">
          <span className="text-secondary">{t('ui.providerDialog.endpointLabel')}</span>
          <DesignInput id="provider-label" className="input" value={label} disabled={busy} onChange={(e) => setLabel(e.currentTarget.value)} aria-invalid={fieldErrors.label ? true : undefined} placeholder={t('ui.providerDialog.openRouter')} />
          {fieldErrors.label && <span className="composer__error" role="alert">{fieldErrors.label}</span>}
        </label>
        <label className="provider-dialog__field">
          <span className="text-secondary">{t('ui.providerDialog.endpointURL')}</span>
          <DesignInput id="provider-url" className="input mono" value={baseUrl} disabled={busy} onChange={(e) => setBaseUrl(e.currentTarget.value)} aria-invalid={fieldErrors.baseUrl ? true : undefined} />
          {fieldErrors.baseUrl && <span className="composer__error" role="alert">{fieldErrors.baseUrl}</span>}
        </label>
      </>)}
      {cloud && server !== null && (
        <details className="provider-dialog__server" data-cloud-server open={server.storedApiBase !== null || server.storedIssuer !== null || server.environment ? true : undefined}>
          <summary className="text-secondary">{t('ui.providerDialog.server')}</summary>
          {server.environment && <p className="text-secondary" data-environment>{t('ui.providerDialog.theEnvironmentVariablesROTARISOIDCISSUER')}</p>}
          <label className="provider-dialog__field">
            <span className="text-secondary">{t('ui.providerDialog.aPIURL')}</span>
            <DesignInput id="cloud-api-base" className="input mono" value={serverApi} disabled={busy || server.environment} placeholder={server.effectiveApiBase ?? 'https://api.rotaris.ai/v1'} onChange={(e) => setServerApi(e.currentTarget.value)} aria-label={t('ui.providerDialog.rotarisCloudAPIURL')} />
          </label>
          <label className="provider-dialog__field">
            <span className="text-secondary">{t('ui.providerDialog.signInURLKeycloakRealm')}</span>
            <DesignInput id="cloud-issuer" className="input mono" value={serverIssuer} disabled={busy || server.environment} placeholder={server.effectiveIssuer ?? 'https://auth.rotaris.ai/realms/rotaris'} onChange={(e) => setServerIssuer(e.currentTarget.value)} aria-label={t('ui.providerDialog.rotarisCloudSignInURL')} />
          </label>
          <p className="text-secondary">{t('ui.providerDialog.leaveBothEmptyForRotarisCloud')}</p>
        </details>
      )}
      {choice && !choice.available && <p className="composer__error" role="alert" data-unavailable>{(choice.unavailabilityReason === null ? null : providerText(choice.unavailabilityReason)) ?? t('ui.providerDialog.thisProviderIsNotAvailable')}</p>}
      {choice && choice.available && choice.method === 'api-key' && !local && (
        <label className="provider-dialog__field">
          <span className="text-secondary">{KEY_INSTRUCTION()}</span>
          <DesignInput id="provider-key" ref={keyInput} className="input mono" type="password" autoComplete="off" value={apiKey} disabled={busy} onChange={(e) => setApiKey(e.currentTarget.value)} aria-label={t('common.aPIKey')} aria-invalid={fieldErrors.apiKey ? true : undefined} />
          {fieldErrors.apiKey && <span className="composer__error" role="alert">{fieldErrors.apiKey}</span>}
        </label>
      )}
      {interactive && !prompt && <p className="text-secondary" data-instruction={local ? 'local' : 'flow'}>{local ? providerText(choice.localInstruction ?? '') : OAUTH_INSTRUCTION()}</p>}
      {interactive && prompt && <SignInPromptView prompt={prompt} onOpenLink={onOpenLink} />}
      {confirm && (
        <DesignCard className="card provider-dialog__confirm" role="alertdialog" aria-label={t('ui.providerDialog.confirmReplacement')}>
          <p className="card-body">{confirm.message}</p>
          <div className="dialog-actions">
            <DesignButton type="button" className="btn btn-secondary" autoFocus onClick={() => setConfirm(null)}>{t('ui.providerDialog.no')}</DesignButton>
            <DesignButton type="button" className="btn btn-danger" onClick={() => { void submit({ replace: true }); }}>{t('ui.providerDialog.yesReplace')}</DesignButton>
          </div>
        </DesignCard>
      )}
      {noModels && (
        <DesignCard className="card provider-dialog__confirm" role="alertdialog" aria-label={t('ui.providerDialog.noModelsDiscovered')}>
          <p className="card-body">{t('ui.providerDialog.discoverySucceededButReturnedNoModels', { retries: String(noModels.retries >= 2) })}</p>
          <div className="dialog-actions">
            <DesignButton type="button" className="btn btn-secondary" onClick={() => { setNoModels(null); void submit({ replace: true, allowEmpty: true }); }}>{t('ui.providerDialog.continueAnyway')}</DesignButton>
            <DesignButton type="button" className="btn btn-secondary" disabled={noModels.retries >= 2} onClick={() => { setNoModels({ retries: noModels.retries + 1 }); void submit({ replace: true }); }}>{t('ui.providerDialog.retryDiscovery')}</DesignButton>
            {!fixed && <DesignButton type="button" className="btn btn-secondary" onClick={() => { setNoModels(null); setError(null); }}>{t('ui.providerDialog.chooseADifferentProvider')}</DesignButton>}
            <DesignButton type="button" className="btn btn-ghost" autoFocus onClick={onClose}>{t('ui.providerDialog.abandon')}</DesignButton>
          </div>
        </DesignCard>
      )}
      {busy && <p className="text-secondary" role="status" data-busy>{choice?.custom ? BUSY_ADD() : BUSY_AUTH()}</p>}
      {error && <p className="composer__error" role="alert" data-outcome="failed">{error}</p>}
      <div className="dialog-actions">
        <DesignButton type="button" className="btn btn-primary" disabled={busy || !choice || !choice.available} onClick={() => { void submit(); }} data-action="authenticate">{choice?.custom ? t('ui.providerDialog.addEndpoint') : t('ui.providerDialog.authenticate3')}</DesignButton>
        <DesignButton type="button" className="btn btn-secondary" disabled={busy && !waiting} onClick={cancel} title={t('ui.providerDialog.escape')} data-action="cancel">{t('common.cancel')}</DesignButton>
      </div>
    </div>
  );
}
