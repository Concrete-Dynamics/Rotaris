/**
 * PD-SHELL-024: the languages the interface can be shown in, and how a stored choice and the operating system's
 * languages resolve to one of them.
 *
 * `numbers` and `dates` are the BCP 47 tags `Intl` formats with. English names two: REQ-SHELL-044 groups digits with
 * commas, and the notification bell has always written "24 December" on a 24-hour clock.
 */
export interface Language {
  readonly tag: string;
  /** The language's name in itself, never translated: a person looking for their language reads it in that language. */
  readonly label: string;
  readonly numbers: string;
  readonly dates: string;
  readonly direction: 'ltr' | 'rtl';
}

export const DEFAULT_LANGUAGE = 'en';
/** The stored value that follows the operating system. */
export const SYSTEM_LANGUAGE = 'system';
/** The pseudo-language: English with accents, brackets and a third more length. Test and development builds only. */
export const PSEUDO_LANGUAGE = 'en-XA';

const ENGLISH: Language = { tag: DEFAULT_LANGUAGE, label: 'English', numbers: 'en-US', dates: 'en-GB', direction: 'ltr' };
// German number and date forms, so a figure that ignores the language is as visible as a label that does.
const PSEUDO: Language = { tag: PSEUDO_LANGUAGE, label: '[Ƥšéûðö]', numbers: 'de-DE', dates: 'de-DE', direction: 'ltr' };

/** The languages a build offers; `development` adds the pseudo-language. */
export const languagesOffered = (development: boolean): readonly Language[] => (development ? [ENGLISH, PSEUDO] : [ENGLISH]);

/**
 * The language to show. A stored tag this build offers wins; `system`, nothing, or a tag it no longer offers follows
 * the operating system's preferred languages in order, by exact tag and then by primary subtag; English is last.
 */
export function resolveLanguage(stored: string | undefined, system: readonly string[], offered: readonly Language[]): Language {
  const chosen = offered.find((l) => l.tag === stored);
  if (chosen) return chosen;
  // The pseudo-language is a choice, never a match: an `en-XA` host is no reason to open a build in it.
  const real = offered.filter((l) => l.tag !== PSEUDO_LANGUAGE);
  for (const tag of system) {
    const primary = tag.toLowerCase().split('-')[0];
    const match = real.find((l) => l.tag.toLowerCase() === tag.toLowerCase()) ?? real.find((l) => l.tag.toLowerCase().split('-')[0] === primary);
    if (match) return match;
  }
  return ENGLISH;
}
