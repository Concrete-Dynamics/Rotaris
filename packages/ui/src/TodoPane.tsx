import { t } from '@rotaris/i18n';
import { useState, type KeyboardEvent } from 'react';
import type { TaskPlan } from '@rotaris/contracts';
import { Button as DesignButton, Input as DesignInput } from './design-system/index.js';
import { planSourceText } from '@rotaris/contracts';
import { TASK_WORDS } from './state-words.js';

export interface TodoEdit {
  readonly op: 'add' | 'update' | 'remove';
  readonly id?: string;
  readonly text?: string;
  readonly phaseId?: string;
  readonly source: TaskPlan['source'];
  readonly ownerId: string | null;
}

export interface TodoPaneProps {
  readonly plan: TaskPlan | null;
  readonly onEdit?: ((edit: TodoEdit) => Promise<{ ok: true; value?: string } | { ok: false; reason: string }>) | undefined;
  readonly onError?: ((message: string) => void) | undefined;
}

const GLYPH = { done: '✓', active: '◌', open: '○', abandoned: '⊘' } as const;
let nextLocalId = 1;

export function todoCountLabel(done: number, total: number): string {
  return t('ui.todoPane.ofTotalPluralOneOtherDone', { done, total });
}

export function TodoPane({ plan, onEdit, onError }: TodoPaneProps) {
  const fingerprint = JSON.stringify(plan);
  const [seen, setSeen] = useState(fingerprint);
  const [shown, setShown] = useState(plan);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [adding, setAdding] = useState<string | null>(null);
  const [addText, setAddText] = useState('');
  if (seen !== fingerprint) {
    setSeen(fingerprint);
    setShown(plan);
  }

  const tasks = shown?.phases.flatMap((phase) => phase.tasks) ?? [];
  const done = tasks.filter((task) => task.state === 'done').length;
  const fail = (message: string) => {
    setShown(plan);
    onError?.(message);
  };
  const edit = async (request: TodoEdit): Promise<{ ok: true; value?: string } | { ok: false; reason: string }> => onEdit?.(request) ?? { ok: true };

  const commitRename = async (id: string) => {
    const current = shown?.phases.flatMap((phase) => phase.tasks).find((task) => task.id === id);
    const body = renameText.trim();
    setRenaming(null);
    if (!shown || !current || body === '' || body === current.text) return;
    setShown({ ...shown, phases: shown.phases.map((phase) => ({ ...phase, tasks: phase.tasks.map((task) => task.id === id ? { ...task, text: body } : task) })) });
    const result = await edit({ op: 'update', id, text: body, source: shown.source, ownerId: shown.ownerId });
    if (!result.ok) fail(result.reason || t('ui.todoPane.todoEditingIsNotReadyFor'));
  };

  const remove = async (id: string) => {
    if (!shown) return;
    setShown({ ...shown, phases: shown.phases.map((phase) => ({ ...phase, tasks: phase.tasks.filter((task) => task.id !== id) })) });
    const result = await edit({ op: 'remove', id, source: shown.source, ownerId: shown.ownerId });
    if (!result.ok) fail(result.reason || t('ui.todoPane.todoEditingIsNotReadyFor'));
  };

  const commitAdd = async (phaseId: string) => {
    const body = addText.trim();
    setAdding(null);
    setAddText('');
    if (!shown || body === '') return;
    const localId = `local-${nextLocalId++}`;
    setShown({ ...shown, phases: shown.phases.map((phase) => phase.id === phaseId ? { ...phase, tasks: [...phase.tasks, { id: localId, text: body, state: 'open' as const }] } : phase) });
    const result = await edit({ op: 'add', text: body, phaseId, source: shown.source, ownerId: shown.ownerId });
    if (!result.ok) { fail(result.reason || t('ui.todoPane.todoEditingIsNotReadyFor')); return; }
    if (result.value) setShown((current) => current === null ? current : { ...current, phases: current.phases.map((phase) => ({ ...phase, tasks: phase.tasks.map((task) => task.id === localId ? { ...task, id: result.value! } : task) })) });
  };

  const editorKey = (event: KeyboardEvent<HTMLInputElement>, commit: () => void, cancel: () => void) => {
    if (event.key === 'Enter') { event.preventDefault(); commit(); }
    if (event.key === 'Escape') { event.preventDefault(); cancel(); }
  };

  return (
    <section className="todo-pane" aria-label={t('ui.todoPane.taskPlan')} data-source={shown?.source ?? 'none'}>
      <div className="todo-pane__header">
        <span className="todo-pane__title">{t('ui.todoPane.taskPlan')}</span>
        <span className="todo-pane__count" data-total={tasks.length}>{todoCountLabel(done, tasks.length)}</span>
      </div>
      {shown && <div className="todo-pane__source">{planSourceText(shown.sourceLabel)}</div>}
      {tasks.length === 0 && (
        <div className="todo-pane__empty">
          <strong>{t('ui.todoPane.noTaskPlan')}</strong>
          <span>{t('ui.todoPane.agentCreatedTasksWillAppearDuring')}</span>
        </div>
      )}
      {shown?.phases.map((phase, phaseIndex) => (
        <div className="todo-phase" key={phase.id}>
          <div className="todo-phase__kicker mono">{(phase.name || phase.id || t('ui.todoPane.phase', { phaseIndex: phaseIndex + 1 })).toUpperCase()}</div>
          {phase.tasks.map((task) => (
            <div className={`todo-task todo-task--${task.state}`} key={task.id} data-task-id={task.id}>
              <span className="todo-task__glyph" aria-label={TASK_WORDS[task.state]}>{GLYPH[task.state]}</span>
              {renaming === task.id ? (
                <DesignInput className="input todo-task__editor" aria-label={t('ui.todoPane.renameTask', { text: task.text })} value={renameText} autoFocus
                  onChange={(event) => setRenameText(event.currentTarget.value)} onBlur={() => { void commitRename(task.id); }}
                  onKeyDown={(event) => editorKey(event, () => { void commitRename(task.id); }, () => setRenaming(null))} />
              ) : (
                <DesignButton type="button" className="todo-task__text" title={t('ui.todoPane.clickTextToRename')} aria-label={t('ui.todoPane.clickToRename', { text: task.text })}
                  onClick={() => { setRenaming(task.id); setRenameText(task.text); }}>{task.text}</DesignButton>
              )}
              <DesignButton type="button" className="todo-task__remove" aria-label={t('ui.todoPane.remove', { text: task.text })} title={t('ui.todoPane.removeTask')} onClick={() => { void remove(task.id); }}>×</DesignButton>
            </div>
          ))}
          {adding === phase.id ? (
            <DesignInput className="input todo-task__editor todo-task__editor--add" placeholder={t('ui.todoPane.taskName')} aria-label={t('ui.todoPane.newTaskName')} value={addText} autoFocus
              onChange={(event) => setAddText(event.currentTarget.value)} onBlur={() => { void commitAdd(phase.id); }}
              onKeyDown={(event) => editorKey(event, () => { void commitAdd(phase.id); }, () => { setAdding(null); setAddText(''); })} />
          ) : (
            <DesignButton type="button" className="todo-phase__add" onClick={() => { setAdding(phase.id); setAddText(''); }}>{t('ui.todoPane.addTask')}</DesignButton>
          )}
        </div>
      ))}
    </section>
  );
}
