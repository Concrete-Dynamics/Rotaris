/**
 * `docs/architecture/views/README.md` is the router consulted before every change, so it stays a page. From 2026-09-16
 * to 2026-10-13 every change wrote its reconciliation entry under its "Last reconciled" heading, until the README was
 * 2,658 lines (`docs/archive/defects/the-views-reconciliation-entries-pile-up-in-the-readme-the-log-was-split-from.md`);
 * the move to `reconciliation-log.md` then dropped the maintenance rule's sentence that a view disagreeing with the code
 * is the change's defect. Since 2026-12-15 (`docs/development/workflow.md`) no change owes a date line or a log entry:
 * only a view whose model changed is updated, in the same pull request. This holds the router, the rule with its
 * defect clause, and the README's links, and fails a README that demands a date again.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkFile } from './check-record-links.mjs';

const views = join(import.meta.dirname, '..', 'docs', 'architecture', 'views');
const file = join(views, 'README.md');
const readme = readFileSync(file, 'utf8');

describe('the views README stays a router and keeps its maintenance rule', () => {
  it('routes to every view', () => {
    for (const view of ['01-component-view.md', '02-process-view.md', '03-runtime-view.md', '04-seams.md', '05-state-ownership.md', '06-sequences.md']) {
      expect(readme, view).toContain(`](${view})`);
    }
  });

  it('carries the maintenance rule, the defect clause included', () => {
    expect(readme).toContain('update the view **in the same pull request**');
    expect(readme.replace(/\s+/g, ' ')).toContain('A view that disagrees with the code is a defect of the change that made it so.');
  });

  it('demands no date line and holds no reconciliation entry', () => {
    expect(readme, 'a dated "Last reconciled" heading is a routine obligation again').not.toMatch(/^##\s+Last reconciled/m);
    expect(readme).not.toMatch(/the "last reconciled" line/i);
    const entries = readme.split('\n').filter((line) => /^\*\*\d{4}-\d{2}-\d{2}/.test(line));
    expect(entries, 'a reconciliation entry belongs to the history in reconciliation-log.md, not here').toEqual([]);
  });

  it('has no broken link: a view, the log or a section it names that moved fails here', () => {
    expect(checkFile(file)).toEqual([]);
  });
});
