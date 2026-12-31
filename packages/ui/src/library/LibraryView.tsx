import { t } from '@rotaris/i18n';
import { useId, useState, type ReactNode } from 'react';
import { LIBRARY_TABS } from '@rotaris/contracts';
import { useShellState } from '../shell-state.js';
import {
  Input as DesignInput,
  PageHeader as DesignPageHeader,
  Tabs as DesignTabs,
  layoutContractAttributes,
  type TabItem,
  type UiLayoutContract,
} from '../design-system/index.js';

/**
 * REQ-SHELL-023's fifth primary view (PD-SHELL-015), and Part X's half of it: the page title, the one search
 * field and the three tabs. Structure from the specification — REQ-LIBRARY-102 (the view, its label, the deep
 * link), REQ-LIBRARY-103 (the title, the field's placeholder and accessible name, live filtering, the three
 * tabs in order, addressed by stable name, an unknown name ignored), REQ-LIBRARY-104 (case-insensitive
 * substring matching, one query across all three tabs) and PD-LIBRARY-006 (exact mono match count beside each
 * tab label while the query is non-empty, carried to assistive technology as accessible description rather than
 * name). Language from docs/design/system (adopted 2026-11-14 ruled-section List/Rules view): page header with
 * search icon, Tabs, ruled sections, dense rule tables; every value a token.
 *
 * The three tab BODIES arrive as nodes, and the query is the CALLER's state rather than this component's. That
 * is deliberate and it is what REQ-LIBRARY-105 asks for: "Updates MUST NOT disturb work in progress: text being
 * typed in the search field is never cleared or reordered." A refresh replaces the tabs' data, and the query
 * sits above the refresh where nothing the refresh does can reach it. The field itself is still the Library's,
 * as REQ-LIBRARY-103 requires — it is drawn here and nowhere else, and the tabs never draw one of their own.
 *
 * This file is also the seam between the Library's parts: it owns the shell, `PromptsTab` is Part X's,
 * `ArtifactsTab` is Part Y's, and `ProposalsTab` is the third, each built against `LibraryTabProps`.
 */
export const LIBRARY_TITLE = () => t('library.libraryView.library');
export const LIBRARY_SEARCH_PLACEHOLDER = () => t('library.libraryView.searchPromptsArtifactsAndProposals');
export const LIBRARY_SEARCH_NAME = () => t('library.libraryView.searchLibrary');

/** The Library shell stays contained in the primary view and never scrolls the window horizontally. */
export const LIBRARY_LAYOUT: UiLayoutContract = {
  id: 'library-view',
  relations: [{ kind: 'containment', target: 'shell-primary-view' }, { kind: 'viewport-scroll', axis: 'x', expected: false }],
};

export type LibraryTab = (typeof LIBRARY_TABS)[number];

/** REQ-LIBRARY-103's three labels, keyed by the stable names that requirement closes the set to. */
export const LIBRARY_TAB_LABELS: Readonly<Record<LibraryTab, string>> = { get prompts() { return t('library.libraryView.prompts'); }, get artifacts() { return t('library.libraryView.artifacts'); }, get proposals() { return t('common.improvementProposals'); } };

/** PD-LIBRARY-006: accessible description for a tab's exact match count while a search query applies. */
export function libraryTabMatchDescription(count: number): string {
  return t('library.libraryView.matchingRows', { count });
}

/** REQ-LIBRARY-103: tabs are addressed by stable name; activating an unknown name is ignored. */
export function isLibraryTab(name: string): name is LibraryTab {
  return (LIBRARY_TABS as readonly string[]).includes(name);
}

/** The shell folds the query ONCE and hands it down already lower-cased (`LibraryTabProps.query`). */
export function foldLibraryQuery(query: string): string {
  return query.toLowerCase();
}

/**
 * REQ-LIBRARY-104: case-insensitive substring matching over the fields the requirement lists for that kind of
 * row. The query arrives folded, so the fold happens once per keystroke rather than once per row. An empty
 * query matches everything, which is what a field that live-filters shows before anything is typed.
 */
export function matchesQuery(query: string, ...fields: readonly (string | null | undefined)[]): boolean {
  if (query === '') return true;
  return fields.some((f) => typeof f === 'string' && f.toLowerCase().includes(query));
}

export interface LibraryViewProps {
  /** The raw text in the field, held by the caller so no refresh can clear it (REQ-LIBRARY-105). */
  readonly query: string;
  readonly onQuery: (query: string) => void;
  /** PD-LIBRARY-006: exact matching-row count per tab while `query` is non-empty; ignored when `query` is empty. */
  readonly counts?: Readonly<Record<LibraryTab, number>> | undefined;
  readonly prompts: ReactNode;
  readonly artifacts: ReactNode;
  readonly proposals: ReactNode;
}

export function LibraryView({ query, onQuery, counts, prompts, artifacts, proposals }: LibraryViewProps) {
  const searchId = useId();
  const [chosen, setChosen] = useState<LibraryTab>('prompts');
  // A tab a notice action asked for (REQ-SHELL-115, REQ-LIBRARY-102) selects itself until the user picks another —
  // the same shape the Settings view uses for REQ-NOTIFY-223's category: derived during render, no effect, no cascade.
  const wanted = useShellState((s) => s.libraryTab);
  const take = useShellState((s) => s.takeLibraryTab);
  const active: LibraryTab = wanted !== null && isLibraryTab(wanted) ? wanted : chosen;
  const choose = (tab: LibraryTab) => { take(); setChosen(tab); };
  const bodies: Readonly<Record<LibraryTab, ReactNode>> = { prompts, artifacts, proposals };
  const showCounts = query !== '' && counts !== undefined;
  const tabs: readonly TabItem[] = LIBRARY_TABS.map((tab) => ({
    value: tab,
    label: LIBRARY_TAB_LABELS[tab],
    dataTab: tab,
    testId: 'library-tab',
    ...(showCounts ? {
      count: counts[tab],
      accessibleName: LIBRARY_TAB_LABELS[tab],
      description: libraryTabMatchDescription(counts[tab]),
    } : {}),
  }));

  return (
    <div className="library" data-testid="library" data-tab={active} {...layoutContractAttributes(LIBRARY_LAYOUT)}>
      <DesignPageHeader className="library__header page-header">
        <h1 className="display library__title">{LIBRARY_TITLE()}</h1>
        <span className="library__spacer" />
        <div className="field library__search">
          <label className="visually-hidden" htmlFor={searchId}>{LIBRARY_SEARCH_NAME()}</label>
          <i className="ph ph-magnifying-glass library__search-icon" aria-hidden="true" />
          <DesignInput
            id={searchId}
            className="input library__search-input"
            type="search"
            aria-label={LIBRARY_SEARCH_NAME()}
            placeholder={LIBRARY_SEARCH_PLACEHOLDER()}
            data-testid="library-search"
            value={query}
            onChange={(event) => onQuery(event.currentTarget.value)}
          />
        </div>
      </DesignPageHeader>
      <DesignTabs
        className="library__tabs"
        label={t('library.libraryView.librarySections')}
        tabs={tabs}
        value={active}
        onChange={(next) => { if (isLibraryTab(next)) choose(next); }}
      />
      <div className="library__body" data-testid="library-body">{bodies[active]}</div>
    </div>
  );
}
