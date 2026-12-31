import { t } from '@rotaris/i18n';
import { Msg } from '../i18n.js';
import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { PROVIDER_STATE_LABELS, type ProviderRow, type ProviderStateName, providerText } from '@rotaris/contracts';
import { Button as DesignButton, Checkbox as DesignCheckbox, Input as DesignInput, ConfirmDialog, EmptyState, Table as DesignTable, TableCard, Tooltip as DesignTooltip } from '../design-system/index.js';
import type { ProviderUse } from './model-uses.js';
import { signInMethodText } from '../state-words.js';

/**
 * REQ-CONFIG-329's providers card and REQ-PROVIDER-140/141: one right-aligned "Add endpoint" action
 * (user-wide), one row per provider, and, opened per row, its settings - the masked key field
 * (api-key providers only, empty keeps the current one), the base URL (instances only), Save,
 * Validate, Re-authenticate, Sign out and, for a user-defined instance, Delete behind a confirmation
 * naming it. Every outcome is reported in the row.
 *
 * Row anatomy is REQ-CONFIG-367's: a status line - an indicator whose tooltip is the provider
 * detail, the provider label, the status word spelled beside the indicator (REQ-CONFIG-368, the
 * vocabulary of REQ-NOTIFY-200), and a detail line - plus the one destination sentence of
 * REQ-CONFIG-370 and a right-aligned action row. Status colours are REQ-CONFIG-369's pairs: the
 * indicator takes the ramp step that owes 3:1 against the card, the word the step that owes 4.5:1,
 * mapped checking=informational, healthy=success, warning=caution, unauthenticated and error=
 * failure, unknown and coming_soon=idle. The empty state is REQ-CONFIG-388's. Sign out asks a plain
 * confirmation naming the provider (REQ-CONFIG-383); delete asks a warning whose default is Cancel
 * (REQ-CONFIG-385). Language from the design system (.table-card, .status-dot, .tag, .empty-state,
 * .check); structure from the specification.
 *
 * PD-CONFIG-009: the card draws ONE filled control, "Add endpoint" in its head, in every state of the list. A row's
 * actions keep REQ-CONFIG-371's order and are drawn as a hairline, bare text or a link; a row's settings draw Save
 * first and as a hairline; the empty state names the head's control and draws none of its own.
 */

/** REQ-CONFIG-369's colour pairs: [indicator step, word step], total over REQ-NOTIFY-200's states. */
const STATE_TONES: Readonly<Record<ProviderStateName | 'idle', { dot: string; word: string }>> = Object.freeze({
  checking: { dot: 'var(--rt-info-500)', word: 'var(--rt-info-300)' },
  healthy: { dot: 'var(--rt-ok)', word: 'var(--rt-axis-y-300)' },
  warning: { dot: 'var(--rt-warn)', word: 'var(--rt-axis-x-300)' },
  unauthenticated: { dot: 'var(--rt-fail)', word: 'var(--rt-danger-300)' },
  error: { dot: 'var(--rt-fail)', word: 'var(--rt-danger-300)' },
  unknown: { dot: 'var(--rt-text-tertiary)', word: 'var(--rt-text-tertiary)' },
  coming_soon: { dot: 'var(--rt-text-tertiary)', word: 'var(--rt-text-tertiary)' },
  idle: { dot: 'var(--rt-text-tertiary)', word: 'var(--rt-text-tertiary)' },
});
/** The row's colour pair, for a line elsewhere that states the same health (PD-CONFIG-020 clause 4's repair). */
export function providerStateTone(state: ProviderStateName): { readonly dot: string; readonly word: string } {
  return STATE_TONES[state] ?? STATE_TONES.idle;
}

/**
 * What a press of Authenticate answers on a provider that signs in with a stored key, stated in the row's settings
 * under the key field. With a key stored it is REQ-PROVIDER-141's: "a replacement key must be entered and saved".
 * With none stored it says the provider signs in with a key (REQ-PROVIDER-050 states that answer for DeepSeek; every
 * `api-key` provider is treated so).
 */
export const KEY_PROVIDER_REPLACE_SENTENCE = () => t('settings.providers.enterAReplacementKeyInThe');
export const KEY_PROVIDER_FIRST_SENTENCE = () => t('settings.providers.thisProviderSignsInWithAn');

/**
 * What a press of a row's Authenticate does. A provider that signs in with a stored key has no flow to start: the
 * press opens the row's settings, moves focus to the key field and states the sentence there (REQ-PROVIDER-141);
 * every other provider's press starts its flow (REQ-PROVIDER-142). Until 2026-11-11 the key provider's press set
 * the sentence and left the settings closed, where the sentence is drawn: three of the six built-in rows answered
 * their first control with nothing on screen.
 */
export function authenticatePress(row: Pick<ProviderRow, 'method' | 'authenticated'> & { readonly local?: boolean }): { readonly kind: 'key-field'; readonly message: string } | { readonly kind: 'flow' } {
  // PD-PROVIDER-002: a provider connected through the locally installed tool has a check to start and no key to enter.
  if (row.method !== 'api-key' || row.local === true) return { kind: 'flow' };
  return { kind: 'key-field', message: row.authenticated ? KEY_PROVIDER_REPLACE_SENTENCE() : KEY_PROVIDER_FIRST_SENTENCE() };
}

/**
 * REQ-CONFIG-372: the action's TEXT follows stored credentials, its ACCESSIBLE NAME whether the provider is connected
 * now. Connected is a health that says so: `healthy`, or `warning` ("Partly usable"). A row nobody has checked
 * (`health` null), one being checked, one in error and one unavailable are not known to be connected and are named
 * "Authenticate". Until 2026-11-11 the name was taken from the set REQ-CONFIG-372 gives the dialog's re-authentication
 * flag (everything outside `unauthenticated` and `unknown`), and a null health fell to "Re-authenticate": every row
 * of a fresh list showed one word and was named the other (UIR-405 of that day's critiques).
 */
const CONNECTED_STATES: readonly ProviderStateName[] = ['healthy', 'warning'];
export function authenticateWords(row: Pick<ProviderRow, 'authenticated' | 'health'>): { readonly text: string; readonly name: string } {
  const connected = row.health !== null && CONNECTED_STATES.includes(row.health.state);
  return { text: row.authenticated ? t('settings.providers.reAuthenticate') : t('settings.providers.authenticate'), name: connected ? t('settings.providers.reAuthenticate') : t('settings.providers.authenticate') };
}

/**
 * PD-CONFIG-020 clause 5: a provider the models use whose sign-in is not stored. Its row states it — "Not signed in" beside a
 * health word that does not already say "Not authenticated" — so Settings › Models answers the configuration's reference
 * to it there, not in "Unresolved references". Signed in and healthy are two facts: the health word keeps its own.
 */
export function statesSignIn(row: Pick<ProviderRow, 'id' | 'authenticated'>, used: readonly string[]): boolean {
  return !row.authenticated && used.includes(row.id);
}

/** REQ-CONFIG-368: the status word, underscores replaced by spaces; an unrecognized value falls back to idle (REQ-CONFIG-369). */
function stateWord(row: ProviderRow): { name: ProviderStateName; label: string } {
  const name: ProviderStateName = row.health?.state ?? (row.available ? 'unknown' : 'coming_soon');
  const label = PROVIDER_STATE_LABELS[name] ?? PROVIDER_STATE_LABELS.unknown;
  return { name, label: label.replaceAll('_', ' ') };
}

export interface ProvidersCardProps {
  readonly rows: readonly ProviderRow[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly onAdd: () => void;
  readonly onReauthenticate: (id: string) => void;
  readonly onCheck: (id: string) => Promise<void>;
  readonly onSave: (id: string, edit: { apiKey: string; baseUrl: string | null; validate: boolean }) => Promise<{ ok: boolean; message: string }>;
  readonly onValidate: (id: string) => Promise<{ ok: boolean; message: string }>;
  readonly onSignOut: (id: string) => Promise<{ ok: boolean; message: string }>;
  readonly onDelete: (id: string) => Promise<{ ok: boolean; message: string }>;
  readonly onRefreshAll: () => Promise<{ ok: boolean; message: string }>;
  /**
   * PD-CONFIG-002 revision 2: the providers the models use, in the order the configuration as read gives — never a pending
   * edit's, so no row moves under the pointer. Absent or empty: no provider is used, and every row stands open by id.
   */
  readonly used?: readonly string[] | undefined;
  /** What each provider is used for, pending picks included. */
  readonly uses?: Readonly<Record<string, ProviderUse>> | undefined;
  /** "Model slots", drawn while the rows no model uses show. */
  readonly onJumpToSlots?: (() => void) | undefined;
  /** PD-CONFIG-020 clause 4: a slot's repair pressing a key provider's Authenticate — the row's own answer, opened in the row. */
  readonly keyRequest?: { readonly id: string; readonly seq: number } | null | undefined;
}

/** PD-CONFIG-002 revision 2: the uses line, parts joined by " · ", the identifiers in the mono face with the explanations. */
function UsesLine({ use }: { readonly use: ProviderUse }) {
  const parts = [
    ...(use.entry === null ? [] : [<span key="entry"><strong>{t('settings.providers.requiredFor', { name: use.entry.name })}</strong><span className="mono settings__lede">{` ${use.entry.id}`}</span></span>]),
    ...(use.slots.length === 0 ? [] : [<span key="slots">{use.slots.join(', ')}</span>]),
    ...(use.personas.length === 0 ? [] : [<span key="personas">{use.personas.map((p, i) => <span key={p.id} className="provider-row__use">{`${i > 0 ? ', ' : ''}${p.name}`}<span className="mono settings__lede">{` ${p.id}`}</span></span>)}</span>]),
    ...(use.others === undefined ? [] : [<span key="others">{use.others.join(', ')}</span>]),
  ];
  return <div className="provider-row__uses">{parts.map((part, i) => <Fragment key={part.key}>{i > 0 ? ' · ' : null}{part}</Fragment>)}</div>;
}

function Row({ row, props, hidden, use, signIn }: { row: ProviderRow; props: ProvidersCardProps; hidden: boolean; use: ProviderUse | undefined; signIn: boolean }) {
  const [open, setOpen] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(row.baseUrl ?? '');
  const [skipValidation, setSkipValidation] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const act = async (what: string, fn: () => Promise<{ ok: boolean; message: string }>) => {
    if (busy) return;
    setBusy(what);
    const r = await fn();
    setBusy(null);
    setMessage({ ok: r.ok, text: providerText(r.message) });
    if (r.ok && what === 'save') setApiKey('');
  };
  const { name: stateName, label: word } = stateWord(row);
  const tone = STATE_TONES[stateName] ?? STATE_TONES.idle;
  const canKey = row.method === 'api-key' && !row.local;
  const { text: authAction, name: authName } = authenticateWords(row);
  // REQ-PROVIDER-141: a key provider's press moves focus to the key field. The field exists only once the settings are
  // open, so the press asks (`keyFocus`) and the effect answers after the field is in the tree.
  const keyField = useRef<HTMLInputElement>(null);
  const [keyFocus, setKeyFocus] = useState(0);
  useEffect(() => { if (keyFocus > 0) keyField.current?.focus(); }, [keyFocus]);
  const messageId = useId();
  // PD-CONFIG-020 clause 4: a slot's repair asks for this row's key field; the row answers it as its own press does.
  const asked = props.keyRequest?.id === row.id ? props.keyRequest.seq : 0;
  const [answered, setAnswered] = useState(asked);
  if (asked !== answered) {
    setAnswered(asked);
    const press = authenticatePress(row);
    if (asked > 0 && press.kind === 'key-field') { setOpen(true); setMessage({ ok: true, text: providerText(press.message) }); setKeyFocus((n) => n + 1); }
  }
  return (
    <>
      <tr data-provider={row.id} data-authenticated={row.authenticated ? 'yes' : 'no'} data-health={stateName} hidden={hidden}>
        <td>
          <div className="provider-row__status">
            <DesignTooltip content={providerText(row.health?.detail ?? '') || word} placement="top">
              {/* A used provider that is not signed in draws its dot in the failure colour, as its first word. */}
              <span className="provider-row__dot" data-state={stateName} style={{ background: signIn && stateName !== 'unauthenticated' ? STATE_TONES.unauthenticated.dot : tone.dot }} />
            </DesignTooltip>
            <span className="provider-row__name" title={row.displayName}>{row.displayName}</span>
            <span className="mono text-tertiary settings__origin settings__lede">{row.id}</span>
            {signIn && stateName !== 'unauthenticated' && <><span className="provider-row__word" data-sign-in="missing" style={{ color: STATE_TONES.unauthenticated.word }}>{t('settings.providers.notSignedIn')}</span><span className="provider-row__word text-tertiary" aria-hidden="true">·</span></>}
            <span className="provider-row__word" style={{ color: tone.word }}>{word}</span>
          </div>
          {use !== undefined && <UsesLine use={use} />}
          <div className={`provider-row__detail text-tertiary${row.health?.detail ? '' : ' settings__lede'}`}>{providerText(row.health?.detail ?? '') || signInMethodText(row)}</div>
          {row.displayMask ? <div className="mono text-tertiary settings__origin" data-mask>{row.displayMask}</div> : null}
        </td>
        {/* UIR-309: a table cell, not `.settings__action`'s wrapping flex line — a flex box in a cell's place is only as
            tall as its own buttons, so the row's rule under it stood 17 px above the rule under the first cell. */}
        <td className="provider-row__action-cell">
          <div className="provider-row__actions">
            {/* PD-CONFIG-009: first in the row and a hairline, whether or not credentials are stored — the label
                (REQ-CONFIG-372), the status word and the indicator say which, and the fill is the card head's.
                What the press does is `authenticatePress`'s. REQ-CONFIG-371: it is enabled while the provider is actionable,
                available and not busy; unavailable, its tooltip is the provider's own detail. */}
            <DesignButton
              type="button"
              className="btn btn-secondary btn-compact"
              aria-label={`${authName} ${row.displayName}`}
              disabled={busy !== null || !row.available}
              title={row.available ? undefined : providerText(row.health?.detail ?? '') || word}
              onClick={() => { const press = authenticatePress(row); if (press.kind === 'key-field') { setOpen(true); setMessage({ ok: true, text: providerText(press.message) }); setKeyFocus((n) => n + 1); } else props.onReauthenticate(row.id); }}
            >
              {authAction}
            </DesignButton>
            <DesignButton
              type="button"
              className="btn btn-ghost btn-compact"
              disabled={busy !== null || !row.authenticated}
              onClick={() => setConfirmSignOut(true)}
            >
              {t('settings.providers.signOut')}
            </DesignButton>
            <DesignButton type="button" className="btn btn-link btn-compact settings__glyph ph ph-gear" title={open ? t('settings.providers.closeSettings', { displayName: row.displayName }) : t('settings.providers.settings', { displayName: row.displayName })} aria-expanded={open} aria-pressed={open} onClick={() => setOpen((o) => !o)}>
              {open ? t('common.close') : t('settings.providers.settings2')}
            </DesignButton>
          </div>
        </td>
      </tr>
      {open && (
        <tr className="provider-settings" data-provider-settings={row.id} hidden={hidden}>
          <td colSpan={2}>
            <div className="provider-settings__panel">
              <div className="card-kicker">{t('settings.providers.settings', { displayName: row.displayName })}</div>
              <div className="provider-settings__fields">
                <label className="provider-dialog__field">
                  <span className="text-secondary">{t('settings.providers.aPIKeyLeaveEmptyToKeep', { canKey: String(canKey) })}</span>
                  <DesignInput ref={keyField} className="input mono" type="password" autoComplete="off" value={apiKey} disabled={!canKey || busy !== null} onChange={(e) => setApiKey(e.currentTarget.value)} aria-label={t('settings.providers.aPIKeyFor', { displayName: row.displayName })} aria-describedby={message ? messageId : undefined} title={canKey ? undefined : t('settings.providers.doesNotSignInWithA', { displayName: row.displayName })} />
                </label>
                <label className="provider-dialog__field">
                  <span className="text-secondary">{t('settings.providers.baseURL', { userDefined: String(row.userDefined) })}</span>
                  <DesignInput className="input mono" value={baseUrl} disabled={!row.userDefined || busy !== null} onChange={(e) => setBaseUrl(e.currentTarget.value)} aria-label={t('settings.providers.baseURLFor', { displayName: row.displayName })} />
                </label>
                {canKey && (
                  <DesignCheckbox
                    className="provider-settings__opt"
                    label={t('settings.providers.skipValidationOnSave')}
                    hint={t('settings.providers.theKeyIsStoredWithoutA')}
                    checked={skipValidation}
                    disabled={busy !== null}
                    onChange={(e) => setSkipValidation(e.currentTarget.checked)}
                  />
                )}
              </div>
              <div className="provider-settings__actions">
                <DesignButton type="button" className="btn btn-secondary btn-compact" data-action="save-provider" disabled={busy !== null} onClick={() => { void act('save', () => props.onSave(row.id, { apiKey, baseUrl: row.userDefined && baseUrl.trim() !== (row.baseUrl ?? '') ? baseUrl.trim() : null, validate: !skipValidation })); }}>{busy === 'save' ? t('common.saving') : t('common.save')}</DesignButton>
                <DesignButton type="button" className="btn btn-secondary btn-compact" disabled={busy !== null} onClick={() => { void act('validate', () => props.onValidate(row.id)); }}>{busy === 'validate' ? t('settings.providers.validating') : t('settings.providers.validate')}</DesignButton>
                <DesignButton type="button" className="btn btn-secondary btn-compact" disabled={busy !== null} onClick={() => { void act('check', async () => { await props.onCheck(row.id); return { ok: true, message: t('settings.providers.checked') }; }); }}>{busy === 'check' ? t('common.checking') : t('settings.providers.checkHealth')}</DesignButton>
                {row.userDefined && <DesignButton type="button" className="btn btn-danger btn-compact" disabled={busy !== null} onClick={() => setConfirmDelete(true)}>{t('common.delete')}</DesignButton>}
              </div>
              {message && <p id={messageId} className={message.ok ? 'text-secondary' : 'composer__error'} role={message.ok ? 'status' : 'alert'} data-provider-message>{message.text}</p>}
            </div>
          </td>
        </tr>
      )}
      {confirmSignOut && (
        <ConfirmDialog
          title={t('settings.providers.signOutOf', { displayName: row.displayName })}
          confirmLabel={t('settings.providers.signOut')}
          cancelLabel={t('settings.providers.keepIt')}
          onConfirm={() => { setConfirmSignOut(false); void act('sign-out', () => props.onSignOut(row.id)); }}
          onCancel={() => setConfirmSignOut(false)}
        >
          {t('settings.providers.storedAuthenticationForIsRemovedIts', { displayName: row.displayName })}
        </ConfirmDialog>
      )}
      {confirmDelete && (
        <ConfirmDialog
          title={t('settings.providers.delete', { displayName: row.displayName })}
          danger
          confirmLabel={t('settings.providers.delete2', { displayName: row.displayName })}
          cancelLabel={t('settings.providers.keepIt')}
          onConfirm={() => { setConfirmDelete(false); void act('delete', () => props.onDelete(row.id)); }}
          onCancel={() => setConfirmDelete(false)}
        >
          <Msg id="settings.providers.theEndpointIsRemovedWithIts" values={{ strong: <strong>{row.displayName}</strong>, id: row.id }} />
        </ConfirmDialog>
      )}
    </>
  );
}

export const READING_PROVIDERS = () => t('settings.providers.readingProviders');
/** REQ-CONFIG-388's two statements, and REQ-NOTIFY-006's instruction: the control that puts a provider here, by its name. */
export const NO_PROVIDERS_HINT = () => t('settings.providers.noProvidersWereDiscoveredAProvider');

const byId = (a: ProviderRow, b: ProviderRow): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function ProvidersCard(props: ProvidersCardProps) {
  const [refreshing, setRefreshing] = useState<string | null>(null);
  // PD-CONFIG-002 revision 2: the used rows in the given order, then every other row by id, behind one control in the head.
  const sorted = [...props.rows].sort(byId);
  const used = (props.used ?? []).flatMap((id) => sorted.filter((r) => r.id === id));
  const unused = used.length === 0 ? [] : sorted.filter((r) => !used.includes(r));
  const [moreOpen, setMoreOpen] = useState(false);
  // An endpoint just added is no model's yet: the rows no model uses open so it is seen, as is a row a slot's repair asks for.
  const ids = sorted.map((r) => r.id).join('\n');
  const [seenIds, setSeenIds] = useState(ids);
  if (ids !== seenIds) {
    setSeenIds(ids);
    const before = new Set(seenIds.split('\n'));
    if (seenIds !== '' && unused.some((r) => !before.has(r.id))) setMoreOpen(true);
  }
  const [seenRequest, setSeenRequest] = useState(props.keyRequest?.seq ?? 0);
  if ((props.keyRequest?.seq ?? 0) !== seenRequest) {
    setSeenRequest(props.keyRequest?.seq ?? 0);
    if (unused.some((r) => r.id === props.keyRequest?.id)) setMoreOpen(true);
  }
  const shown = used.length === 0 ? sorted : used;
  const jump = props.onJumpToSlots !== undefined && sorted.length > 0 && (used.length === 0 || moreOpen);
  return (
    <TableCard
      className="providers-card"
      title={used.length === 0 ? t('settings.providers.providers') : t('settings.providers.providersYourModelsUse')}
      data-providers
      actions={
        <>
          {unused.length > 0 && (
            <DesignButton type="button" className="btn btn-ghost btn-compact providers-card__more" aria-expanded={moreOpen} title={unused.map((r) => r.displayName).join(', ')} onClick={() => setMoreOpen((o) => !o)}>
              <i className={`ph ${moreOpen ? 'ph-caret-down' : 'ph-caret-right'}`} aria-hidden="true" />{t('settings.providers.moreProviders', { n: unused.length })}
            </DesignButton>
          )}
          <div className="providers-card__actions">
            {jump && <DesignButton type="button" className="btn btn-link btn-compact" aria-controls="model-slots-heading" onClick={props.onJumpToSlots}><Msg id="settings.providers.modelSlots" values={{ i: <i className="ph ph-arrow-down" aria-hidden="true" /> }} /></DesignButton>}
            <DesignButton type="button" className="btn btn-secondary btn-compact settings__glyph ph ph-arrow-clockwise" title={t('settings.providers.refreshCatalogs')} disabled={refreshing !== null} onClick={() => { setRefreshing('…'); void props.onRefreshAll().then((r) => setRefreshing(r.message)); }}>{t('settings.providers.refreshCatalogs')}</DesignButton>
            <DesignButton type="button" className="btn btn-primary btn-compact" onClick={props.onAdd} data-action="add-endpoint">{t('settings.providers.addEndpoint')}</DesignButton>
          </div>
        </>
      }
      footer={t('settings.providers.endpointsAreUserWideAProvider')}
    >
      {props.error && <p className="composer__error" role="alert">{props.error}</p>}
      {refreshing && refreshing !== '…' && <p className="text-secondary" role="status">{refreshing}</p>}
      {props.rows.length === 0 ? (
        // A read in flight is not an empty list: it stood under "Reading providers…" with the sentence "No providers
        // were discovered." beneath it. REQ-CONFIG-388's state is drawn once the read has answered, and names the head's
        // control rather than drawing a second "Add endpoint" 60 px under the first (PD-CONFIG-009; REQ-NOTIFY-006).
        // A read that failed is stated by the error above and by nothing else: the empty state's sentence is for a
        // read that answered with no provider.
        props.loading ? <p className="text-secondary providers-card__reading" role="status" data-providers-reading>{READING_PROVIDERS()}</p> : props.error !== null ? null : (
          <EmptyState
            icon="ph-plugs-connected"
            title={t('settings.providers.noProvidersYet')}
            hint={NO_PROVIDERS_HINT()}
            data-providers-empty
          />
        )
      ) : (
        <DesignTable className="table providers-card__table" aria-label={t('settings.providers.providers')}>
          {/* PD-CONFIG-020: each row names itself, so the header row stays for a screen reader only. */}
          <thead className="visually-hidden">
            <tr><th scope="col">{t('common.provider')}</th><th scope="col">{t('common.actions')}</th></tr>
          </thead>
          <tbody>
            {shown.map((row) => <Row key={row.id} row={row} props={props} hidden={false} use={props.uses?.[row.id]} signIn={statesSignIn(row, props.used ?? [])} />)}
            {unused.length > 0 && <tr className="providers-card__group" hidden={!moreOpen}><td colSpan={2}>{t('settings.providers.noModelUsesThese')}</td></tr>}
            {unused.map((row) => <Row key={row.id} row={row} props={props} hidden={!moreOpen} use={props.uses?.[row.id]} signIn={false} />)}
          </tbody>
        </DesignTable>
      )}
    </TableCard>
  );
}