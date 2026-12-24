import { Msg } from '../i18n.js';
import { loosensGuard, type GuardSetting } from '@rotaris/contracts';

/**
 * PD-CONFIG-022 clause 3: beside a guard changed and not saved, when the change counts. A stricter value binds the next run as it
 * stands; a looser one waits for Save. Nothing is drawn while the page shows what is saved.
 */
export function UnsavedCue({ setting, value, saved, changed = value !== saved }: { readonly setting: GuardSetting; readonly value: unknown; readonly saved: unknown; readonly changed?: boolean }) {
  if (!changed) return null;
  return <span className="perm-pending"><Msg id="settings.unsavedCue.notSavedAppliesAfterSave" values={{ span: <span className="perm-dot" aria-hidden="true" />, loosensGuard: String(loosensGuard(setting, value, saved)) }} /></span>;
}
