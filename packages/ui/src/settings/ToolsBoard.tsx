import { t } from '@rotaris/i18n';
import { Msg } from '../i18n.js';
import { useContext, useRef, useState } from 'react';
import { declaredToolsOf, type ConfigSnapshot } from '@rotaris/contracts';
import { Hint, SettingsPageContext } from './page.js';
import { Button as DesignButton, Checkbox as DesignCheckbox, Select as DesignSelect } from '../design-system/index.js';
import { settleRoleLists, type PendingChange, type PendingSettings } from './config-state.js';
import { TOOL_CATALOGUE, TOOL_GROUPS } from './tool-catalogue.js';
import { effectiveToolsOf, LAST_TOOL_NOTE, runPolicyOf, takeBackToolChange, toolCardsOf, toolPressChange, toolShelfOf, unsavedListEdits, type ToolPress } from './tools-board.js';

/**
 * PD-CONFIG-019 revision 2: Settings › Tools — one checklist of every tool, for the chosen persona. A checkbox is both the
 * state and the act, so a tool stands in one place whether the persona has it or not. What the run allows is the same for
 * every tool, so it is stated once, with the way to the page that sets it.
 */
export interface ToolsBoardProps {
  readonly snapshot: ConfigSnapshot | null;
  readonly pending: PendingSettings | null;
  readonly onChange: (change: PendingChange) => void;
  /** The configured tool servers (the MCP listing's rows' names); `null` before that read has arrived. */
  readonly serverNames: readonly string[] | null;
  /** Opens Settings › Permissions, where the run's policy is set. */
  readonly onOpenPermissions?: (() => void) | undefined;
}

export function ToolsBoard({ snapshot, pending, onChange, serverNames, onOpenPermissions }: ToolsBoardProps) {
  const { explain } = useContext(SettingsPageContext);
  const [wanted, setWanted] = useState<string | null>(null);
  /** The control just pressed goes away or goes dead, so focus moves to the one that stays. */
  const chooser = useRef<HTMLSelectElement>(null);
  const roles = snapshot?.roles ?? [];
  const role = roles.find((r) => r.role === wanted) ?? roles.find((r) => r.role === snapshot?.defaultPersona) ?? roles[0] ?? null;
  if (snapshot === null || role === null) return <p className="text-secondary" data-tools-empty="no-persona">{t('settings.toolsBoard.noPersonaIsConfiguredDeclareOne')}</p>;

  const persona = role.role;
  const disabled = pending === null;
  const shelf = toolShelfOf(snapshot, pending, persona);
  const cards = toolCardsOf(snapshot, pending, persona, serverNames ?? []);
  const others = cards.filter((card) => !(card.name in TOOL_CATALOGUE));
  const listed = effectiveToolsOf(role, pending);
  const declared = declaredToolsOf(persona, role.tools);
  const lastOne = listed.length === 1 && declared.length > 0;
  const edits = unsavedListEdits(pending, roles);
  const changed = new Set(edits.filter((e) => e.persona === persona).flatMap((e) => [...e.added, ...e.removed]));
  const press = (change: Extract<PendingChange, { kind: 'role' }> | null) => {
    const owner = roles.find((r) => r.role === change?.role);
    if (change !== null && owner !== undefined) onChange(settleRoleLists(owner, change));
  };
  const toggle = (tool: string, on: boolean) => press(toolPressChange(persona, listed, { kind: on ? 'add' : 'remove', tool }, declared));
  const takeBack = (owner: string, change: ToolPress) => press(takeBackToolChange(owner, snapshot, pending, change));

  return (
    <div className="settings__section tools-list" data-tools-board>
      <div className="settings__action">
        <label htmlFor="tools-board-persona">{t('common.persona')}</label>
        <DesignSelect ref={chooser} id="tools-board-persona" className="input select settings__select" data-tools-persona value={persona} onChange={(event) => setWanted(event.currentTarget.value)}>
          {roles.map((r) => <option key={r.role} value={r.role}>{r.purpose === null ? r.role : `${r.role} — ${r.purpose}`}</option>)}
        </DesignSelect>
        <span className="text-secondary" data-tools-count="declared">{t('settings.toolsBoard.nPluralOneOtherOn', { n: listed.length })}</span>
        <Hint about={t('settings.toolsBoard.tools')}>{t('settings.toolsBoard.anAgentCanUseATool')}</Hint>
      </div>

      {edits.length === 0 ? null : (
        <ul className="tools-list__unsaved" aria-label={t('settings.toolsBoard.unsavedToolChanges')} data-tools-unsaved>
          {edits.flatMap((edit) => [
            ...edit.added.map((tool) => ({ persona: edit.persona, kind: 'add' as const, tool })),
            ...edit.removed.map((tool) => ({ persona: edit.persona, kind: 'remove' as const, tool })),
          ]).map((change) => (
            <li key={`${change.persona}:${change.kind}:${change.tool}`} data-tools-unsaved-change={`${change.persona}:${change.kind}:${change.tool}`}>
              <span role="status"><Msg id="settings.toolsBoard.unsavedKindSelectTrueOther" values={{ strong: <strong>{change.persona}</strong>, kind: String(change.kind === 'add'), span: <span className="mono">{change.tool}</span> }} /></span>
              <DesignButton type="button" className="btn btn-link btn-compact" data-tools-take-back={`${change.persona}:${change.kind}:${change.tool}`}
                aria-label={t('settings.toolsBoard.undoKindSelectTrueOther', { persona: change.persona, kind: String(change.kind === 'add'), tool: change.tool })}
                onClick={() => { takeBack(change.persona, { kind: change.kind, tool: change.tool }); chooser.current?.focus(); }}>{t('common.undo')}</DesignButton>
            </li>
          ))}
        </ul>
      )}

      <div className="tools-list__groups">
        {TOOL_GROUPS.map((group) => (
          <section key={group.id} className="tools-list__group" aria-labelledby={`tools-group-${group.id}`} data-tools-group={group.id}>
            <h2 className="settings__heading" id={`tools-group-${group.id}`}>{group.label}</h2>
            <ul className="tools-list__rows">
              {shelf.filter((entry) => TOOL_CATALOGUE[entry.name].group === group.id).map((entry) => {
                const on = listed.includes(entry.name);
                const unavailable = entry.state === 'no-executor';
                const last = on && lastOne;
                return (
                  <li key={entry.name} className="tools-list__row" data-tools-shelf-entry={entry.name} data-tools-shelf-state={entry.state} data-tools-runtime={entry.description} data-changed={changed.has(entry.name) ? '' : undefined}>
                    {/* A tool this build cannot run is not offered; one a file already lists can still be taken off. */}
                    <DesignCheckbox checked={on} disabled={disabled || last || (unavailable && !on)} data-tools-toggle={entry.name}
                      onChange={(event) => { toggle(entry.name, event.currentTarget.checked); if (unavailable) chooser.current?.focus(); }}
                      label={<span className="mono">{entry.name}</span>}
                      hint={<>{t('settings.toolsBoard.notAvailableInThisBuild', { does: TOOL_CATALOGUE[entry.name].does, unavailable: String(unavailable), last: String(last), lastToolNote: LAST_TOOL_NOTE() })}{explain ? <span className="mono tools-list__runtime">{unavailable ? entry.description : t('settings.toolsBoard.builtIn', { description: entry.description })}</span> : null}</>} />
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {others.length === 0 ? null : (
          <section className="tools-list__group" aria-labelledby="tools-group-other" data-tools-group="other">
            <h2 className="settings__heading" id="tools-group-other">{t('settings.toolsBoard.alsoInTheFile')}</h2>
            <ul className="tools-list__rows">
              {others.map((card) => (
                <li key={card.name} className="tools-list__row" data-tools-other={card.name} data-tools-other-state={card.state} data-changed={card.added ? '' : undefined}>
                  <DesignCheckbox checked disabled={disabled || lastOne} data-tools-toggle={card.name} onChange={() => { toggle(card.name, false); chooser.current?.focus(); }} label={<span className="mono">{card.name}</span>} hint={card.note} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <section aria-labelledby="tools-policy" data-tools-run-policy>
        <h2 className="settings__heading" id="tools-policy">{t('settings.toolsBoard.whatARunAllows')}</h2>
        <p className="text-secondary settings__hint">{t('settings.toolsBoard.theseHoldForEveryToolAnd')}</p>
        <dl className="tools-list__policy">
          {runPolicyOf(snapshot).map((fact) => (
            <div key={fact.id}>
              <dt data-tools-run-fact={fact.id}>{fact.label}</dt>
              <dd>{fact.value}{explain ? <span className="text-tertiary settings__hint">{fact.explanation}</span> : null}</dd>
            </div>
          ))}
        </dl>
        {onOpenPermissions ? <DesignButton type="button" className="btn btn-secondary btn-compact" data-action="open-permissions" onClick={onOpenPermissions}>{t('settings.toolsBoard.openPermissions')}</DesignButton> : null}
      </section>
    </div>
  );
}
