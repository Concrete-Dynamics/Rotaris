/**
 * `text` without the characters of `chars` at its end. A loop and not `/[…]+$/`: that expression starts again at every
 * character of a run that is not at the end, so its time grows with the square of the run (CodeQL js/polynomial-redos).
 */
export function trimEndChars(text: string, chars: string): string {
  let end = text.length;
  while (end > 0 && chars.includes(text.charAt(end - 1))) end -= 1;
  return text.slice(0, end);
}

/** `text` without the characters of `chars` at either end. */
export function trimChars(text: string, chars: string): string {
  let start = 0;
  while (start < text.length && chars.includes(text.charAt(start))) start += 1;
  return trimEndChars(text.slice(start), chars);
}
