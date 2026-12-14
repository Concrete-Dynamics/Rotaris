import { Fragment, useContext, useState } from 'react';
import type { ConfigSnapshot } from '@rotaris/contracts';
import { SettingsPageContext, SettingsTitle } from './page.js';
import { Button as DesignButton, Select as DesignSelect } from '../design-system/index.js';
import type { PendingChange, PendingSettings } from './config-state.js';
import {
  keyboardToolChange, pointerToolChange, runPolicyOf, takeBackToolChange, toolCardsOf, toolCountsOf, toolShelfOf, unsavedListEdits,
  type ToolPress,
} from './tools-board.js';

/**
 * PD-CONFIG-019 (R-157): Settings › Tools' board — the chosen persona's tool list over the shelf it is drawn from.
 *
 * The data is `tools-board.ts`'s; this file draws it and routes the one act. **Every deposit has a keyboard path**: each
 * shelf entry carries an `Add` control, and the drag a pointer makes ends in the same function's answer — one change,
 * two inputs. Every card of the list carries its removal, and the unsaved line names the persona each change belongs to
 * (and offers the take-back beside the name), so a switch of the chooser cannot hide whose list is unsaved. The four
 * facts at each card are the RUN's and are drawn as the run's; no control reaches them, and nothing here stores a value
 * per tool. Below the board the page's own surfaces stand, unmoved.
 */
export interface ToolsBoardProps {
  readonly snapshot: ConfigSnapshot | null;
  readonly pending: PendingSettings | null;
  readonly onChange: (change: PendingChange) => void;
  /** The configured tool servers (the MCP listing's rows' names); `null` before that read has arrived. */
  readonly serverNames: readonly string[] | null;
}

const SHELF_STATE_TEXT: Readonly<Record<string, string>> = Object.freeze({
  listed: 'In the list',
  delegation: 'Set on Delegation',
  'no-executor': 'No executor',
});
const CARD_STATE_TEXT: Readonly<Record<string, string>> = Object.freeze({
  delegation: 'Set on Delegation',
  'no-executor': 'No executor',
  server: 'A server’s name',
  unknown: 'Not a public name',
});

export function ToolsBoard({ snapshot, pending, onChange, serverNames }: ToolsBoardProps) {
  const { explain } = useContext(SettingsPageContext);
  const [wanted, setWanted] = useState<string | null>(null);
  const roles = snapshot?.roles ?? [];
  const chosen = roles.some((r) => r.role === wanted) ? wanted : roles.find((r) => r.role === snapshot?.defaultPersona)?.role ?? roles[0]?.role ?? null;
  const role = roles.find((r) => r.role === chosen) ?? null;
  const disabled = role === null || pending === null;
  const shelf = toolShelfOf(snapshot, pending, chosen ?? '');
  const cards = toolCardsOf(snapshot, pending, chosen ?? '', serverNames ?? []);
  const counts = toolCountsOf(snapshot, pending, chosen ?? '', serverNames);
  const facts = snapshot === null ? [] : runPolicyOf(snapshot);
  const edits = unsavedListEdits(pending, roles);
  // One route for every press: the change comes from the derivation module, so the keyboard and the pointer cannot
  // produce different intents (PD-CONFIG-019 clause 5/8).
  const press = (change: Extract<PendingChange, { kind: 'role' }> | null) => { if (change !== null) onChange(change); };
  const listed = cards.map((card) => card.name);
  const add = (tool: string) => press(keyboardToolChange(chosen ?? '', listed, { kind: 'add', tool }));
  const remove = (tool: string) => press(keyboardToolChange(chosen ?? '', listed, { kind: 'remove', tool }));
  const drop = (tool: string) => press(pointerToolChange(chosen ?? '', listed, { kind: 'add', tool }));
  const takeBack = (persona: string, change: ToolPress) => press(takeBackToolChange(persona, snapshot, pending, change));

  return (
    <div className="settings__section tools-board" data-tools-board>
      <div className="settings__sect-head">
        <SettingsTitle section="Tool board">Tools</SettingsTitle>
        <span className="settings__sect-count" data-tools-counts>
          <span className="mono" data-tools-count="declared">{counts.declared}</span> declared ·{' '}
          <span className="mono" data-tools-count="public">{counts.publicNames}</span> public names ·{' '}
          <span className="mono" data-tools-count="no-executor">{counts.withoutExecutor}</span> without an executor ·{' '}
          <span className="mono" data-tools-count="servers">{counts.servers === null ? '—' : counts.servers}</span> servers
        </span>
      </div>
      <p className="text-secondary settings__lede">
        Every persona holds its own tool list, and a tool reaches an agent only if the persona names it. Add a name from
        the shelf to the chosen persona’s list, or remove one from it; the change is written when you save, and Discard
        takes it back. What is drawn at every card is the <strong>run’s</strong> policy — the stage, the egress, the roots
        and the limits a run starts with — not a value of this tool’s: nothing here is stored per tool.
      </p>

      <div className="settings__action">
        <label htmlFor="tools-board-persona">Persona</label>
        <DesignSelect
          id="tools-board-persona" className="input select settings__select" data-tools-persona
          value={chosen ?? ''} disabled={roles.length === 0}
          onChange={(event) => setWanted(event.currentTarget.value)}
        >
          {roles.map((r) => <option key={r.role} value={r.role}>{r.purpose === null ? r.role : `${r.role} — ${r.purpose}`}</option>)}
        </DesignSelect>
        <span className="text-tertiary settings__hint">Switching the persona keeps every unsaved change: the store is keyed by role.</span>
      </div>

      {edits.length === 0 ? null : (
        <ul className="settings__hint tools-board__unsaved" aria-label="Unsaved tool-list changes" data-tools-unsaved>
          {edits.flatMap((edit) => [
            ...edit.added.map((tool) => ({ persona: edit.persona, kind: 'add' as const, tool })),
            ...edit.removed.map((tool) => ({ persona: edit.persona, kind: 'remove' as const, tool })),
          ]).map((change) => (
            <li key={`${change.persona}:${change.kind}:${change.tool}`} data-tools-unsaved-change={`${change.persona}:${change.kind}:${change.tool}`}>
              <span role="status">Unsaved: <strong>{change.persona}</strong>’s tool list — {change.kind === 'add' ? 'added' : 'removed'}{' '}
              <span className="mono">{change.tool}</span>.</span>{' '}
              <DesignButton type="button" className="btn btn-link btn-compact" data-tools-take-back={`${change.persona}:${change.kind}:${change.tool}`}
                aria-label={`Take back the ${change.kind === 'add' ? 'addition' : 'removal'} of ${change.tool} ${change.kind === 'add' ? 'to' : 'from'} ${change.persona}’s tool list`}
                onClick={() => takeBack(change.persona, { kind: change.kind, tool: change.tool })}>Take back</DesignButton>
            </li>
          ))}
        </ul>
      )}

      <div className="tools-board__grid">
        <section className="tools-board__shelf" aria-label="Available tools" data-tools-shelf>
          <h3 className="settings__heading">Available tools</h3>
          <p className="text-secondary settings__hint">
            The public tool names this build declares ({shelf.publicNames}), sorted. Drag a card onto the list, or use its
            Add control — the same change either way.
          </p>
          <ul className="tools-board__entries" role="list">
            {shelf.entries.map((entry) => (
              <li key={entry.name} className={`tools-board__entry tools-board__entry--${entry.state}`} data-tools-shelf-entry={entry.name} data-tools-shelf-state={entry.state}
                {...(entry.addable && !disabled ? { draggable: true, onDragStart: (event: { dataTransfer: DataTransfer }) => { event.dataTransfer.setData('text/plain', entry.name); event.dataTransfer.effectAllowed = 'copy'; } } : {})}>
                <span className="tools-board__grip" aria-hidden="true" />
                <span className="tools-board__line">
                  <span className="mono tools-board__name">{entry.name}</span>{' '}
                  {SHELF_STATE_TEXT[entry.state] === undefined ? null : <span className="tools-board__state" data-tools-state>{SHELF_STATE_TEXT[entry.state]}</span>}{' '}
                  {entry.addable ? null : <span className="text-tertiary settings__hint tools-board__why" data-tools-why>{entry.state === 'delegation' ? 'set on its Delegation row' : entry.state === 'no-executor' ? 'nobody is offered it' : 'already in the list'}</span>}
                </span>
                {entry.addable && !disabled ? (
                  <DesignButton type="button" className="btn btn-secondary btn-compact" data-tools-add={entry.name}
                    aria-label={`Add ${entry.name} to ${chosen ?? 'the persona'}`} aria-description={entry.descriptionText}
                    onClick={() => add(entry.name)}>Add</DesignButton>
                ) : null}
                <span className="text-tertiary settings__hint tools-board__runtime">{entry.description}</span>
              </li>
            ))}
          </ul>
        </section>

        <section
          className="tools-board__list" aria-label={`Tool list of ${chosen ?? 'the chosen persona'}`} data-tools-list
          onDragOver={(event) => { if (!disabled) event.preventDefault(); }}
          onDrop={(event) => { event.preventDefault(); if (!disabled) drop(event.dataTransfer.getData('text/plain')); }}
        >
          <h3 className="settings__heading">Tool list · {chosen ?? 'no persona'}</h3>
          {role === null ? (
            <p className="text-secondary" data-tools-empty="no-persona">No persona is configured, so there is no list to draw. Declare one in the configuration file.</p>
          ) : cards.length === 0 ? (
            <p className="text-secondary" data-tools-empty="empty-list">This persona names no tool yet. Add one from the shelf; the run then offers it wherever the permission policy admits it.</p>
          ) : cards.map((card) => (
            <article key={card.name} className="tools-board__card" data-tools-card={card.name} data-tools-card-state={card.state} data-tools-card-added={card.added ? 'yes' : 'no'}>
              <div className="tools-board__entry-head">
                <span className="mono tools-board__name">{card.name}</span>
                {card.added ? <span className="tools-board__state" data-tools-card-mark>Unsaved</span> : null}
                {CARD_STATE_TEXT[card.state] === undefined ? null : <span className="tools-board__state" data-tools-state>{CARD_STATE_TEXT[card.state]}</span>}
                {card.removable && !disabled ? (
                  <DesignButton type="button" className="btn btn-ghost btn-compact" data-tools-remove={card.name}
                    aria-label={`Remove ${card.name} from ${chosen ?? 'the persona'}`}
                    onClick={() => remove(card.name)}>Remove</DesignButton>
                ) : null}
              </div>
              {card.description === '' || card.state === 'listed' ? null : <p className="text-tertiary settings__hint" data-tools-card-note>{card.note}</p>}
              <dl className="tools-board__facts" aria-label={`The run’s policy, stated at ${card.name}`} data-tools-run-policy>
                {facts.map((fact) => (
                  <Fragment key={fact.id}>
                    <dt data-tools-run-fact={fact.id}>{fact.label}</dt>
                    <dd>{fact.value}{explain ? <span className="text-tertiary settings__hint"> {fact.explanation}</span> : null}</dd>
                  </Fragment>
                ))}
              </dl>
            </article>
          ))}
        </section>
      </div>

      <p className="text-tertiary settings__hint" data-tools-not-built>
        Not built here, and stated rather than drawn: no per-tool settings are stored (the four facts are the run’s), no
        server’s own tools are listed (the shelf is this build’s declared vocabulary), nothing counts a callable surface,
        and the delegation tool is set on Settings › Delegation rather than here. The per-server grant lists stay the
        Personas category’s, and a server’s own tool maps stay file edits.
      </p>
    </div>
  );
}
