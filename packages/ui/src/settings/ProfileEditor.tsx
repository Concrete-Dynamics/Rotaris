import { useId, useState } from 'react';
import { MODEL_SLOT_NAMES, type ConfigSnapshot } from '@rotaris/contracts';
import { Button, Input, Select, TextArea } from '../design-system/index.js';
import { ORIGIN_WORDS } from '../design-system/origin.js';
import { Confirm } from './Confirm.js';
import type { ConfigSettingsProps } from './ConfigSettings.js';
import { applyProfileSlot, type PendingChange } from './config-state.js';
import { Hint } from './page.js';
import { fields, parseProfile, profileStates, underProfile, unsetInProfile, type Fields, type ProfiledPage, type TargetView } from './profile-view.js';

// PD-CONFIG-021: the editor holds only portable JSON. Never send profile edits through Tier B.
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

export interface ProfileDraft { original?: string; text: string; stamp: string }

/** `scope` says which controls of the page edit the draft, and which go on editing the configuration every profile stands on. */
export function useProfileEditor({ snapshot, pending, saveProfile, profileDraft }: ConfigSettingsProps, scope: string) {
  const catalog = snapshot?.runProfiles;
  const local = useState<ProfileDraft | null>(null);
  const [draft, setDraft] = profileDraft ?? local;
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [json, setJson] = useState(false);
  const targetId = useId();
  /** A profile opens with its JSON closed, whatever the one before it left open. */
  const open = (next: ProfileDraft) => { setJson(false); setDraft(next); setError(null); setNotice(null); };
  const data = draft && parseProfile(draft.text);
  const agents = fields(data?.['agents']);
  const personas = fields(agents['personas']);
  const name = textOf(data?.['name']);
  const original = catalog?.entries.find((item) => item.name === draft?.original);
  const write = (value: Fields) => {
    if (draft) setDraft({ ...draft, text: JSON.stringify(value, null, 2) });
  };
  const submit = async (remove: boolean) => {
    if (!saveProfile || !draft || busy) return;
    setBusy(true);
    try {
      const problem = await saveProfile({ stamp: draft.stamp, operation: remove && draft.original
        ? { kind: 'delete', name: draft.original, confirmed: true }
        : { kind: 'put', ...(draft.original ? { original: draft.original } : {}), portable: draft.text } });
      setError(problem);
      if (!problem) setDraft(null);
    } finally { setBusy(false); setConfirm(false); }
  };
  const role = (name: string): Fields => fields(personas[name]);
  /** Undefined takes the field out; anything else, null and `default` among it, is stated and wins over the inherited value. */
  const setRole = (name: string, key: string, value: unknown) => {
    const { [key]: _was, ...rest } = role(name);
    const next = value === undefined ? rest : { ...rest, [key]: value };
    const { [name]: _entry, ...others } = personas;
    agents['personas'] = Object.keys(next).length === 0 ? others : { ...others, [name]: next };
  };
  const change = (event: PendingChange) => {
    if (!data) return;
    if (event.kind === 'slot') applyProfileSlot(agents, event);
    else if (event.kind === 'slotThinking') agents[event.slot + '_thinking'] = event.value;
    else if (event.kind === 'role') {
      if (event.unsetModel || event.model !== undefined) setRole(event.role, 'model', event.model || undefined);
      if (event.unsetThinking || event.thinking !== undefined) setRole(event.role, 'thinking', event.thinking ?? undefined);
    }
    write(data);
  };
  const inherit = (key: string, of?: string) => {
    if (!data) return;
    if (of === undefined) {
      delete agents[key];
      // PD-CONFIG-021: a slot taken out of the profile takes its stated strength with it, so no `null` is left behind.
      if ((MODEL_SLOT_NAMES as readonly string[]).includes(key)) delete agents[`${key}_thinking`];
    } else setRole(of, key, undefined);
    write(data);
  };
  /** What the profile states, null included; undefined where it states nothing and the configured value shows through. */
  const value = (key: string, of?: string): string | null | undefined => {
    const stated = (of === undefined ? agents : role(of))[key];
    return typeof stated === 'string' || stated === null ? stated : undefined;
  };
  /** The page's configuration as a run under a profile would read it: the draft, the saved profile, and the draft less one slot. */
  const over = (stated: Fields): TargetView | null => (snapshot?.loadOk && pending ? underProfile(snapshot, pending, stated) : null);
  const view = data ? over(agents) : null;
  const saved = draft === null ? null : over(fields(fields(original === undefined ? null : parseProfile(original.portable))['agents']));
  const without = (slot: string): TargetView | null => { const { [slot]: _stated, ...rest } = agents; return over(rest); };

  const panel = catalog && saveProfile ? <section className="settings__actions settings__profiles" aria-label="Run profiles">
    {!draft ? <div className="settings__action">
      <label htmlFor={targetId}>Edit profile</label>
      <Select id={targetId} className="input select settings__select" value="" onChange={(e) => {
        const picked = catalog.entries.find((item) => item.name === e.currentTarget.value);
        if (picked) open({ original: picked.name, text: picked.portable, stamp: picked.stamp });
      }}>
        <option value="">Standard settings</option>
        {catalog.entries.map((item) => <option key={item.name} value={item.name}>{item.name} · revision {item.revision}</option>)}
      </Select>
      <Button type="button" className="btn btn-ghost btn-compact" onClick={() => open({ stamp: catalog.stamp, text: JSON.stringify({ version: 1, name: '', agents: {} }, null, 2) })}>New profile</Button>
      <Button type="button" className="btn btn-ghost btn-compact" onClick={() => setDraft({ stamp: catalog.stamp, text: '' })}>Import profile</Button>
      <Hint about="Edit profile">A run profile is a named set of models, personas, tools and instructions a run can start with. Standard settings are what applies without one, and what every profile stands on.</Hint>
      {catalog.activeDefault !== null && <p className="settings__profile-note" data-active-profile>
        <i className={`ph ${ORIGIN_WORDS.profile.glyph}`} aria-hidden="true" />{`Runs here start on the run profile ${catalog.activeDefault}. This page shows the Standard settings; what the profile sets wins over them.`}
      </p>}
    </div> : <>
      <p className="settings__profile-note"><i className={`ph ${ORIGIN_WORDS.profile.glyph}`} aria-hidden="true" />{`${draft.original === undefined ? 'New run profile.' : `Editing the run profile ${draft.original}.`} ${scope} Fields left as configured inherit. Save before leaving Settings.`}</p>
      {data && <>
        <div className="settings__action"><label htmlFor={`${targetId}-name`}>Profile name</label><Input id={`${targetId}-name`} className="input settings__entry" value={name} onChange={(e) => write({ ...data, name: e.currentTarget.value })} /></div>
        <div className="settings__action"><label htmlFor={`${targetId}-instructions`}>Shared instructions</label><TextArea id={`${targetId}-instructions`} rows={2} className="input settings__entry" value={textOf(data['instructions'])} onChange={(e) => write({ ...data, instructions: e.currentTarget.value })} /></div>
        {snapshot?.loadOk && pending && (() => {
          const unset = unsetInProfile(snapshot, pending, agents);
          const line = (items: readonly { readonly name: string; readonly model: string | null }[]) => items.map((i) => `${i.name}: ${i.model ?? 'no model'}`).join(' · ');
          return <div className="settings__profile-unset" data-profile-unset>
            <p className="settings__profile-unset-title">Not set in this profile; runs follow the configuration:</p>
            {unset.roles.length > 0 && <p className="settings__profile-unset-line" data-unset="roles">{`Roles · ${line(unset.roles)}`}</p>}
            {unset.slots.length > 0 && <p className="settings__profile-unset-line" data-unset="slots">{`Model slots · ${line(unset.slots)}`}</p>}
            {unset.breaker.length > 0 && <p className="settings__profile-unset-line" data-unset="breaker">{line(unset.breaker)}</p>}
          </div>;
        })()}
        {(() => {
          const strategy = textOf(fields(agents['rotaris'])['delegation_strategy']) || snapshot?.delegationStrategy;
          const withTools = Object.keys(personas).filter((role) => Array.isArray(fields(personas[role])['tools']));
          return strategy === 'single' && withTools.length > 0
            ? <p className="settings__profile-note" data-profile-tools-single>Under Single, a persona’s tool list applies to delegated roles; the entry role keeps its built-in tools (REQ-ORCH-025).</p>
            : null;
        })()}
      </>}
      <details className="settings__profile-json" open={json || !data} onToggle={(e) => setJson(e.currentTarget.open)}>
        <summary>Portable JSON · paste to import, or copy a saved profile to export</summary>
        <TextArea rows={8} aria-label="Portable JSON" className="input mono" spellCheck={false} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.currentTarget.value })} />
      </details>
      {!data && <p className="settings__profile-problem" role="alert">Enter a version 1 profile with a name and agents object to enable assignments.</p>}
      <p className="text-secondary settings__hint">Review prompts, permissions, tools and delegation before saving. Do not include credentials.</p>
      <div className="settings__profile-actions">
        <Button type="button" className="btn btn-secondary btn-compact" disabled={busy || !data || !name.trim()} onClick={() => { void submit(false); }}>Save profile</Button>
        <Button type="button" className="btn btn-ghost btn-compact" disabled={busy} onClick={() => { setDraft(null); setError(null); setNotice(null); }}>Cancel</Button>
        {draft.original && <>
          <Button type="button" className="btn btn-ghost btn-compact" disabled={busy || !data} onClick={() => setDraft({ stamp: draft.stamp, text: JSON.stringify({ ...data, name: name + ' copy' }, null, 2) })}>Duplicate</Button>
          <Button type="button" className="btn btn-ghost btn-compact" disabled={busy} onClick={() => {
            if (original) void navigator.clipboard.writeText(original.portable).then(() => { setError(null); setNotice('Copied the saved profile to the clipboard.'); }, () => setError('Clipboard unavailable. Copy the saved JSON instead.'));
          }}>Export saved profile</Button>
          <Button type="button" className="btn btn-ghost btn-compact" disabled={busy} onClick={() => setConfirm(true)}>Delete profile</Button>
          {confirm && (() => {
            const used = [catalog.global === draft.original ? 'the global default' : null, catalog.workspace === draft.original ? "this workspace's default" : null].filter((v): v is string => v !== null);
            return <Confirm title={'Delete ' + draft.original + '?'} yesLabel="Delete profile" body={`Every default using this profile${used.length === 0 ? '' : ` (${used.join(' and ')})`} will reset to Standard. Existing runs keep their settings.`} busy={busy} onYes={() => { void submit(true); }} onCancel={() => setConfirm(false)} />;
          })()}
        </>}
      </div>
    </>}
    {error && <p className="settings__profile-problem" role="alert">{error}</p>}
    {notice && <p className="settings__profile-note" role="status">{notice}</p>}
  </section> : null;
  return { panel, name: draft?.original ?? null, invalid: !!draft && !data, editing: draft !== null, change, inherit, value, view, saved, without };
}

/** PD-CONFIG-021 clause 2: the profile runs start on, for the user as a whole and for this workspace; drawn once there is one to choose. */
export function RunProfileDefaults({ snapshot, saveProfile }: Pick<ConfigSettingsProps, 'snapshot' | 'saveProfile'>) {
  const [error, setError] = useState<string | null>(null);
  const [repair, setRepair] = useState(false);
  const id = useId();
  const catalog = snapshot?.runProfiles;
  if (!snapshot || !saveProfile) return null;
  return <>
    {(snapshot.profileError ?? error) && <p className="settings__profile-problem" role="alert">{snapshot.profileError ?? error}</p>}
    {snapshot.profileError && <Button type="button" className="btn btn-ghost btn-compact" onClick={() => setRepair(true)}>Back up and reset profiles</Button>}
    {repair && <Confirm title="Reset run profiles?" body="Keep the invalid catalog beside the original file and return all defaults to Standard." onCancel={() => setRepair(false)} onYes={() => {
      setRepair(false);
      void saveProfile({ stamp: '', operation: { kind: 'repair', confirmed: true } }).then(setError);
    }} />}
    {catalog && catalog.names.length > 0 && <div className="settings__profile-defaults">{(['global', 'workspace'] as const).map((scope) => {
      const choice = catalog[scope];
      return <span key={scope} className="settings__profile-default">
        <label htmlFor={`${id}-${scope}`}>{scope === 'global' ? 'Global run profile' : 'Workspace run profile'}</label>
        <Select id={`${id}-${scope}`} className="input select settings__select" value={choice === undefined ? '' : choice ?? 'Standard'} onChange={(e) => {
          const name = e.currentTarget.value;
          void saveProfile({ stamp: catalog.stamp, operation: { kind: 'default', scope, ...(name === '' ? {} : { name: name === 'Standard' ? null : name }) } }).then(setError);
        }}>
          {scope === 'workspace' && <option value="">Use global default</option>}
          <option>Standard</option>
          {catalog.names.map((name) => <option key={name}>{name}</option>)}
        </Select>
      </span>;
    })}</div>}
  </>;
}

/** On a page a profile can state values of: which ones the profile runs start on sets, so the page never passes for what the next run takes. */
export function ProfileNote({ snapshot, page }: { readonly snapshot: ConfigSnapshot | null; readonly page: ProfiledPage }) {
  const active = profileStates(snapshot, page);
  if (active === null) return null;
  return <p className="settings__profile-note" data-profile-states={page}>
    <i className={`ph ${ORIGIN_WORDS.profile.glyph}`} aria-hidden="true" />{`Runs here start on the run profile ${active.name}. It sets ${active.states.join('; ')}, whatever this page says. Change it under Models.`}
  </p>;
}
