/**
 * The pseudo-language's text, made from the English message at run time so that it can never lag behind the catalogue.
 * It works on the message's source rather than its result: placeholders, plural arms and quoted text keep their syntax,
 * and only what a translator would translate changes.
 */
const ACCENTS: Readonly<Record<string, string>> = {
  a: 'å', b: 'ƀ', c: 'ç', d: 'ð', e: 'é', f: 'ƒ', g: 'ĝ', h: 'ĥ', i: 'î', j: 'ĵ', k: 'ķ', l: 'ļ', m: 'ɱ', n: 'ñ', o: 'ö', p: 'þ', q: 'ǫ', r: 'ŕ', s: 'š', t: 'ţ', u: 'û', v: 'ṽ', w: 'ŵ', x: 'ẋ', y: 'ý', z: 'ž',
  A: 'Å', B: 'Ɓ', C: 'Ç', D: 'Ð', E: 'É', F: 'Ƒ', G: 'Ĝ', H: 'Ĥ', I: 'Î', J: 'Ĵ', K: 'Ķ', L: 'Ļ', M: 'Ṁ', N: 'Ñ', O: 'Ö', P: 'Þ', Q: 'Ǫ', R: 'Ŕ', S: 'Š', T: 'Ţ', U: 'Û', V: 'Ṽ', W: 'Ŵ', X: 'Ẋ', Y: 'Ý', Z: 'Ž',
};

export const pseudoText = (text: string): string => text.replace(/[A-Za-z]/g, (c) => ACCENTS[c] ?? c);

/** Brackets show where one message ends, so a sentence glued together from two is seen; the padding is a third. */
export const pseudoWrap = (length: number): readonly [string, string] => ['[', `${'·'.repeat(Math.ceil(length / 3))}]`];
