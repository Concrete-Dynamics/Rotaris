import { t } from '@rotaris/i18n';
import { type AgentRecord, type EntryRoot, type TranscriptRow } from '@rotaris/contracts';
import { ownRow } from './agents.js';

/**
 * PD-MONITOR-011: the changes the shown agent made, as the inspector's diff section draws them.
 *
 * The data is the agent's own edit-diff rows (REQ-CHAT-050's `diff` field, one per edit-diff row, whose body the
 * engine writes as `<path>[ [Created]] +A -R` and then one `[<line>]± <text>` line per changed line — the text form
 * `packages/agent-tools/src/tools/diff.ts` renders). The section is agent-related, so the rows are the shown agent's
 * and no other's: `ownRow` is REQ-MONITOR-071's one attribution rule, which is why nothing new is wired for it.
 *
 * The lines are turned into the four forms the adopted sheet draws (`.diff-line`, `docs/design/system/components.css`,
 * `guidelines/diff-colors.html`): a meta line for a file's heading, an add, a remove and a context line (which stays
 * classless). The file's heading takes the `@@ … @@` form the guideline gives a meta line, and keeps the engine's own
 * `[Created]` word and counts rather than a second wording of them.
 */

/** The line forms `docs/design/system/components.css` draws; `context` alone carries no class. */
export type ChangeLineKind = 'context' | 'add' | 'del' | 'meta';

export interface ChangeLine {
  /** The look of the line: `is-add`, `is-del`, `is-meta`, or nothing at all for a context line. */
  readonly kind: ChangeLineKind;
  /** The line number cell (`diff-ln`); empty on a meta line, which belongs to no line of a file. */
  readonly ln: string;
  /** The operator cell (`diff-op`): `+`, `-`, `@` on a meta line, `…` on a truncation line, a space on a context line. */
  readonly op: string;
  /** The line's own text — the `+` or `-` therefore stands in the text the reader is told, never in a colour alone. */
  readonly text: string;
}

export interface AgentChanges {
  readonly lines: readonly ChangeLine[];
  /** The files the agent changed, each counted once however many edits of it its rows hold. */
  readonly files: number;
  readonly added: number;
  readonly removed: number;
  /** The figure line the section's kicker carries, e.g. `3 files · +42 −13`; empty when nothing changed. */
  readonly note: string;
}

/** Nothing changed: one value, so a caller cannot hand the section a fresh object on every render. */
export const NO_CHANGES_AGAINST: AgentChanges = { lines: [], files: 0, added: 0, removed: 0, note: '' };

/** `<path>[ [Created]] +A -R` — the heading line `renderDiff` writes. */
const HEADING = /^(.*?)(?: \[([A-Za-z]+)\])? \+(\d+) -(\d+)$/;
/** `[<line>]± <text>` — one changed line. */
const CHANGED = /^\[(\d+)\]([+-]) (.*)$/;
/** `… +N more lines, diff truncated` — the cap the row itself states. */
const TRUNCATED = /^… \+\d+ more lines?, diff truncated$/;

/**
 * One edit-diff row's text as lines of the block. A line the row's form does not claim is drawn as a context line with
 * no class — the block never guesses a look for text it did not write.
 */
export function changeLines(diff: string): readonly ChangeLine[] {
  const raw = diff.split('\n').filter((line) => line !== '');
  const lines: ChangeLine[] = [];
  raw.forEach((line, index) => {
    if (index === 0) {
      const heading = HEADING.exec(line);
      if (heading !== null) {
        const [, path = '', marker, added = '', removed = ''] = heading;
        lines.push({ kind: 'meta', ln: '', op: '@', text: `@@ ${path}${marker === undefined ? '' : ` [${marker}]`} +${added} -${removed} @@` });
        return;
      }
    }
    const changed = CHANGED.exec(line);
    if (changed !== null) {
      const [, ln = '', sign = '+', text = ''] = changed;
      lines.push({ kind: sign === '+' ? 'add' : 'del', ln, op: sign, text });
      return;
    }
    if (TRUNCATED.test(line)) {
      lines.push({ kind: 'meta', ln: '', op: '…', text: line });
      return;
    }
    lines.push({ kind: 'context', ln: '', op: ' ', text: line });
  });
  return lines;
}

/**
 * The shown agent's changes, in the order its rows were written: each row's heading as a meta line and then its
 * changed lines. `added`/`removed` are the sum of the per-row counts the engine wrote (a heading line's own figures),
 * and `files` counts the distinct paths, so a file edited twice is one file and two changes.
 */
export function agentChanges(rows: readonly TranscriptRow[], agent: AgentRecord, roots: readonly EntryRoot[] = []): AgentChanges {
  const lines: ChangeLine[] = [];
  const paths = new Set<string>();
  let added = 0;
  let removed = 0;
  for (const row of rows) {
    if (!ownRow(row, agent, roots)) continue;
    const diff = row.diff ?? '';
    if (diff === '') continue;
    const heading = HEADING.exec(diff.split('\n')[0] ?? '');
    if (heading !== null) {
      paths.add(heading[1] ?? '');
      added += Number.parseInt(heading[3] ?? '0', 10);
      removed += Number.parseInt(heading[4] ?? '0', 10);
    }
    lines.push(...changeLines(diff));
  }
  const files = paths.size;
  return { lines, files, added, removed, note: files === 0 ? '' : `${t('ui.agentChanges.filesPluralOneOther', { files })} · +${added} −${removed}` };
}
