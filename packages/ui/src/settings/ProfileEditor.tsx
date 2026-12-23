import { useState } from 'react';
import { Button, Input, Select, TextArea } from '../design-system/index.js';
import { Confirm } from './Confirm.js';
import type { ConfigSettingsProps } from './ConfigSettings.js';
import { applyProfileSlot, type PendingChange } from './config-state.js';

// PD-CONFIG-020: the editor holds only portable JSON. Never send profile edits through Tier B.
type Fields = Record<string, unknown>;
function fields(value: unknown): Fields {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Fields : {};
}
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
function parse(text: string): Fields | null {
  try {
    const value = fields(JSON.parse(text));
    return value['version'] === 1 && typeof value['name'] === 'string' && value['agents'] === fields(value['agents']) ? value : null;
  } catch { return null; }
}

export interface ProfileDraft { original?: string; text: string; stamp: string }

/** The reasoning option that takes a field out of the profile again, so the configured value shows through. */
export const AS_CONFIGURED = 'as-configured';

/** `scope` says which controls of the page edit the draft, and which go on editing the configuration every profile stands on. */
export function useProfileEditor({ snapshot, saveProfile, profileDraft }: ConfigSettingsProps, scope: string) {
  const catalog = snapshot?.runProfiles;
  const local = useState<ProfileDraft | null>(null);
  const [draft, setDraft] = profileDraft ?? local;
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const data = draft && parse(draft.text);
  const agents = fields(data?.['agents']);
  const personas = fields(agents['personas']);
  const name = textOf(data?.['name']);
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
    if (of === undefined) delete agents[key];
    else setRole(of, key, undefined);
    write(data);
  };
  /** What the profile states, null included; undefined where it states nothing and the configured value shows through. */
  const value = (key: string, of?: string): string | null | undefined => {
    const stated = (of === undefined ? agents : role(of))[key];
    return typeof stated === 'string' || stated === null ? stated : undefined;
  };
  const panel = catalog && saveProfile ? <section aria-label="Run profiles">
    <h3>Run profiles</h3>
    {!draft ? <>
      <label>Edit profile <Select className="input select" value="" onChange={(e) => {
        const picked = catalog.entries.find((item) => item.name === e.currentTarget.value);
        if (picked) setDraft({ original: picked.name, text: picked.portable, stamp: picked.stamp });
      }}>
        <option value="">Standard settings</option>
        {catalog.entries.map((item) => <option key={item.name} value={item.name}>{item.name} · revision {item.revision}</option>)}
      </Select></label>
      <Button type="button" className="btn btn-ghost" onClick={() => setDraft({ stamp: catalog.stamp, text: JSON.stringify({ version: 1, name: '', agents: {} }, null, 2) })}>New profile</Button>
      <Button type="button" className="btn btn-ghost" onClick={() => setDraft({ stamp: catalog.stamp, text: '' })}>Import profile</Button>
    </> : <>
      <p>{scope} Fields left as configured inherit. Save before leaving Settings.</p>
      {data && <>
        <label>Profile name<Input className="input" value={name} onChange={(e) => write({ ...data, name: e.currentTarget.value })} /></label>
        <label>Shared instructions<TextArea className="input" value={textOf(data['instructions'])} onChange={(e) => write({ ...data, instructions: e.currentTarget.value })} /></label>
      </>}
      <label>Portable JSON · paste to import, or copy a saved profile to export
        <TextArea rows={8} className="input mono" spellCheck={false} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.currentTarget.value })} />
      </label>
      {!data && <p role="alert">Enter a version 1 profile with a name and agents object to enable assignments.</p>}
      <p>Review prompts, permissions, tools and delegation before saving. Do not include credentials.</p>
      <Button type="button" className="btn btn-primary" disabled={busy || !data || !name.trim()} onClick={() => { void submit(false); }}>Save profile</Button>
      <Button type="button" className="btn btn-ghost" disabled={busy} onClick={() => { setDraft(null); setError(null); }}>Cancel</Button>
      {draft.original && <>
        <Button type="button" className="btn btn-ghost" disabled={busy || !data} onClick={() => setDraft({ stamp: draft.stamp, text: JSON.stringify({ ...data, name: name + ' copy' }, null, 2) })}>Duplicate</Button>
        <Button type="button" className="btn btn-ghost" disabled={busy} onClick={() => {
          const saved = catalog.entries.find((item) => item.name === draft.original);
          if (saved) void navigator.clipboard.writeText(saved.portable).catch(() => setError('Clipboard unavailable. Copy the saved JSON instead.'));
        }}>Export saved profile</Button>
        <Button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setConfirm(true)}>Delete profile</Button>
        {confirm && <Confirm title={'Delete ' + draft.original + '?'} body="Every default using this profile will reset to Standard. Existing runs keep their settings." busy={busy} onYes={() => { void submit(true); }} onCancel={() => setConfirm(false)} />}
      </>}
    </>}
    {error && <p role="alert">{error}</p>}
  </section> : null;
  return { panel, invalid: !!draft && !data, editing: draft !== null, change, inherit, value };
}
