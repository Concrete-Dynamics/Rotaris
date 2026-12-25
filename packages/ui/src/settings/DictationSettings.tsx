import { t } from '@rotaris/i18n';
import { useState, type ReactNode } from 'react';
import { DICTATION_BACKEND_NAMES, dictationFieldProblem, type DictationConfigView } from '@rotaris/contracts';
import { Button as DesignButton, Input as DesignInput, Select as DesignSelect } from '../design-system/index.js';
import type { PendingChange } from './config-state.js';

const BACKEND_LABELS: Readonly<Record<DictationConfigView['backend'], string>> = { get off() { return t('common.off'); }, get local() { return t('settings.dictationSettings.localModel'); }, get endpoint() { return t('settings.dictationSettings.openAICompatibleEndpoint'); } };

function Field({ id, label, hint, field, value, onChange }: { id: string; label: string; hint: string; field: keyof DictationConfigView; value: string | null; onChange: (change: PendingChange) => void }) {
  const problem = dictationFieldProblem(field, value);
  return (
    <div className="settings__dictation-field">
      <label htmlFor={id}>{label}</label>
      <DesignInput id={id} className="input" value={value ?? ''} spellCheck={false} aria-describedby={`${id}-hint`} aria-invalid={problem !== null}
        onChange={(e) => { const next = e.currentTarget.value.trim(); onChange({ kind: 'dictation', key: field, value: next === '' && field !== 'local_model' ? null : next }); }} />
      <span id={`${id}-hint`} className={problem === null ? 'text-secondary settings__hint' : 'composer__error'} role={problem === null ? undefined : 'alert'}>{problem ?? hint}</span>
    </div>
  );
}

/**
 * PD-CONFIG-010: the dictation endpoint's bearer, as the Settings field holds it. The value typed here is what the endpoint
 * sends; it is stored outside every configuration file, and once stored the field is empty and the value is reported masked,
 * so the only acts it offers are replacement and removal. The write is immediate and outside Save — REQ-CONFIG-417's
 * destination 4, the one the provider credential operations use — which the hint says in words.
 *
 * `masked` is `undefined` until the first read answers, `null` when nothing is stored, and the masked value when something is.
 * The field never renders the stored value in any state, and no answer it receives carries it.
 */
export interface DictationCredentialFieldProps {
  readonly masked: string | null | undefined;
  readonly busy: boolean;
  readonly message: string | null;
  readonly onStore: (value: string) => void;
  readonly onClear: () => void;
}

export function DictationCredentialField({ masked, busy, message, onStore, onClear }: DictationCredentialFieldProps) {
  const [draft, setDraft] = useState('');
  const id = 'dictation-credential';
  const hintId = `${id}-hint`;
  const reading = masked === undefined;
  const stored = typeof masked === 'string';
  const submit = () => {
    const value = draft.trim();
    if (value === '' || busy || reading) return;
    onStore(value);
    setDraft('');
  };
  return (
    <div className="settings__dictation-field">
      <label htmlFor={id}>{t('settings.dictationSettings.providerCredential')}</label>
      <div className="settings__action">
        <DesignInput id={id} className="input mono" type="password" autoComplete="off" spellCheck={false} value={draft} disabled={busy || reading}
          aria-label={t('settings.dictationSettings.providerCredential')} aria-describedby={hintId} onChange={(e) => setDraft(e.currentTarget.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }} />
        <DesignButton type="button" className="btn btn-secondary btn-compact" disabled={busy || reading || draft.trim() === ''} onClick={submit}>{stored ? t('settings.dictationSettings.replaceTheCredential') : t('settings.dictationSettings.storeTheCredential')}</DesignButton>
        {stored ? <DesignButton type="button" className="btn btn-secondary btn-compact" disabled={busy} onClick={onClear}>{t('settings.dictationSettings.deleteTheStoredCredential')}</DesignButton> : null}
      </div>
      <span id={hintId} className="text-secondary settings__hint">
        {reading ? t('settings.dictationSettings.readingTheStoredCredential')
          : stored ? t('settings.dictationSettings.storedValueStoringAgainReplacesIt', { masked })
            : t('settings.dictationSettings.optionalSentAsTheBearerStored')}
      </span>
      {message !== null ? <p className="composer__error" role="alert">{message}</p> : null}
    </div>
  );
}

/** OQ-457, PD-CONFIG-005, PD-CONFIG-010: Settings › Models › Dictation, saved with the rest of the screen. Each backend shows only what it reads. */
export function DictationSettings({ value, onChange, credential }: { value: DictationConfigView; onChange: (change: PendingChange) => void; credential?: ReactNode }) {
  return (
    <section aria-label={t('settings.dictationSettings.dictation')} data-testid="settings-dictation">
      <h2 className="settings__heading">{t('settings.dictationSettings.dictation')}</h2>
      <p className="text-secondary settings__hint settings__lede">{t('settings.dictationSettings.theComposersMicrophoneUsesThisModel')}</p>
      <div className="settings__dictation-field">
        <label htmlFor="dictation-backend">{t('settings.dictationSettings.modelSource')}</label>
        <DesignSelect id="dictation-backend" className="input select" value={value.backend} onChange={(e) => onChange({ kind: 'dictation', key: 'backend', value: e.currentTarget.value })}>
          {DICTATION_BACKEND_NAMES.map((name) => <option key={name} value={name}>{BACKEND_LABELS[name]}</option>)}
        </DesignSelect>
      </div>
      {value.backend === 'local' && <Field id="dictation-local-model" label={t('settings.dictationSettings.localModelName')} hint={t('settings.dictationSettings.aWhisperModelAlreadyOnThis')} field="local_model" value={value.local_model} onChange={onChange} />}
      {value.backend === 'endpoint' && <>
        <Field id="dictation-base-url" label={t('settings.dictationSettings.baseURL')} hint={t('settings.dictationSettings.whereAudioTranscriptionsIsServedSuch')} field="base_url" value={value.base_url} onChange={onChange} />
        <Field id="dictation-model" label={t('common.model')} hint={t('settings.dictationSettings.theNameTheEndpointKnowsIt')} field="model" value={value.model} onChange={onChange} />
        {credential ?? <p className="text-secondary settings__hint">{t('settings.dictationSettings.theCredentialFieldIsNotAvailable')}</p>}
      </>}
      {value.backend !== 'off' && <Field id="dictation-language" label={t('settings.dictationSettings.language')} hint={t('settings.dictationSettings.optionalALanguageTagSuchAs')} field="language" value={value.language} onChange={onChange} />}
    </section>
  );
}
