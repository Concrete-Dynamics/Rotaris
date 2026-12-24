import { createElement, Fragment, useMemo, useSyncExternalStore, type DependencyList, type ReactNode } from 'react';
import { currentLanguage, onLanguageChange, rich, type Language, type MessageId, type MessageValue } from '@rotaris/i18n';

/**
 * PD-SHELL-024: the running language, and a re-render when it changes. The window's root reads it, which redraws every
 * component under it; a memoised component reads it too, because its props do not change with the language.
 */
export const useLanguage = (): Language => useSyncExternalStore(onLanguageChange, currentLanguage, currentLanguage);

/** A message with elements among its values, drawn in the order the language puts them. Text alone is `t`'s. */
export function Msg({ id, values }: { readonly id: MessageId; readonly values: Readonly<Record<string, MessageValue | ReactNode>> }): ReactNode {
  return createElement(Fragment, null, ...rich<ReactNode>(id, values as Readonly<Record<string, ReactNode>>));
}

/** `useMemo` for a value that holds text: made again when the language changes, as when a dependency does. */
export function useWorded<T>(make: () => T, deps: DependencyList): T {
  // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/use-memo -- the caller's list, with the language it cannot see
  return useMemo(make, [...deps, useLanguage()]);
}
