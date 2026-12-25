import { t } from '@rotaris/i18n';
import { useState } from 'react';
import { Button as DesignButton } from './design-system/index.js';
import { DIFF_LINE_CAP } from './transcript/constants.js';
import { DIFF_PREVIEW_LINES } from './transcript/Row.js';
import type { ChangeLine } from './agent-changes.js';

/**
 * PD-MONITOR-011: a change drawn as a diff — the section's own block, built on the adopted language alone.
 *
 * The lines are `docs/design/system/components.css`'s: `.diff-line` in a `.diff` block, an `.diff-ln` and an
 * `.diff-op` cell per line, `is-add` / `is-del` / `is-meta` for the three looks and no class at all for a context
 * line (`guidelines/diff-colors.html`). Nothing here decides a colour or a measure: the two inks and their washes
 * are the `--rt-diff-*` tokens the shell declares, and the block's own box is the design material's.
 *
 * **Reach.** `DIFF_LINE_CAP` counts CHANGED lines — REQ-CHAT-050's own figure, "added-or-removed lines drawn
 * before the truncation line" — and it is the count the row's own text is capped by (`renderDiff`, then `capDiff`):
 * a file's heading, a context line and a truncation line a row already wrote are not what the cap sheds. A change
 * that arrives already capped therefore arrives whole: the block does not cap it a second time, and the number a
 * reader is told is the change's, never this block's own lines with the heading among them. Lines left out are
 * stated, never silently dropped: the block ends in the meta line the row's own cap writes. What stands behind the
 * preview of `DIFF_PREVIEW_LINES` is behind the transcript's own disclosure, which names in words how many lines it
 * is holding back; a large change therefore opens as a few lines rather than as a wall.
 *
 * **What a reader who cannot see the colour is told.** The `+` and the `-` stand in the `.diff-op` cell as text and
 * are announced with their line, so an add and a remove differ in words and not only in a wash. A meta line's two
 * cells are `aria-hidden`: its `@@ … @@` text carries the whole statement, and the `@` beside it would be read twice.
 */
export interface DiffBlockProps {
  readonly lines: readonly ChangeLine[];
  /** The named empty state, drawn where the change is (REQ-MONITOR-052's sections state theirs in words too). */
  readonly empty: string;
  /** The block's accessible name, e.g. `the agent's changes`. */
  readonly label: string;
  readonly testId?: string | undefined;
  readonly cap?: number | undefined;
  readonly preview?: number | undefined;
}

/** The class each line form takes; a context line carries none, as the guideline draws it. */
const LINE_CLASS: Record<ChangeLine['kind'], string> = {
  context: 'diff-line',
  add: 'diff-line is-add',
  del: 'diff-line is-del',
  meta: 'diff-line is-meta',
};

export function DiffBlock({ lines, empty, label, testId, cap = DIFF_LINE_CAP, preview = DIFF_PREVIEW_LINES }: DiffBlockProps) {
  const [expanded, setExpanded] = useState(false);
  if (lines.length === 0) {
    return <div className="text-secondary" data-testid={testId === undefined ? undefined : `${testId}-empty`}>{empty}</div>;
  }
  // The cap counts changed lines and only those — a heading, a context line and a truncation line the row already
  // wrote are not lines the cap sheds. A source the row capped (`renderDiff`) so arrives whole and is not capped
  // again, and the figure stated is the change's, never this block's own lines with the heading among them.
  let changed = 0;
  let dropped = 0;
  const kept: ChangeLine[] = [];
  for (const line of lines) {
    const isChange = line.kind === 'add' || line.kind === 'del';
    if (isChange && changed >= cap) {
      dropped += 1;
      continue;
    }
    if (isChange) changed += 1;
    kept.push(line);
  }
  const hidden = kept.length - preview;
  // One line more than the preview already is the whole change: a disclosure that hides nothing is not drawn.
  const drawn = expanded || hidden <= 1 ? kept : kept.slice(0, preview);
  return (
    <>
      <div className="diff" role="group" aria-label={t('ui.diffBlock.nPluralOneOtherOfThe', { label, n: drawn.length })} data-testid={testId} data-lines={kept.length} data-drawn={drawn.length}>
        {drawn.map((line, index) => (
          <div key={index} className={LINE_CLASS[line.kind]} data-kind={line.kind}>
            <span className="diff-ln" aria-hidden={line.kind === 'meta'}>{line.ln}</span>
            <span className="diff-op" aria-hidden={line.kind === 'meta'}>{line.op}</span>
            {line.text}
          </div>
        ))}
        {dropped > 0 && (
          <div className="diff-line is-meta" data-kind="meta">
            <span className="diff-ln" aria-hidden="true" />
            <span className="diff-op" aria-hidden="true">{'…'}</span>
            {t('ui.diffBlock.moreDroppedPluralOneOtherDiff', { dropped })}
          </div>
        )}
      </div>
      {hidden > 1 && (
        <DesignButton type="button" className="btn btn-ghost btn-compact diff__more" aria-expanded={expanded} onClick={() => setExpanded((open) => !open)} data-testid={testId === undefined ? undefined : `${testId}-more`}>
          {expanded ? t('ui.diffBlock.showFewerLines') : t('ui.diffBlock.showMoreLines', { hidden })}
        </DesignButton>
      )}
    </>
  );
}
