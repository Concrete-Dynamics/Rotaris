// The one place a count is spelled and the one place it is read back.
//
// `docs/product/directives.md` declares its total in words — "**One hundred and sixty-one.**" — and the register's
// own rule (`docs/product/README.md`) says that stays: the words are the document's voice, and a gate carries the
// number table rather than asking the register to change form for a machine. `docs/product/requests.md` declares its
// range the same way. So one side has to spell a number and the other has to read one, and two tables for that would
// be a pair that drifts. `tools/check-directive-register.mjs` held the reader alone; `tools/product-counts.mjs`
// needed the writer. Both import from here now, so the two directions cannot disagree.
//
// The forms are the documents' own, not a house style invented here: hundreds take "and" ("One hundred and forty"),
// a tens-and-units compound is hyphenated ("sixty-one"), and only the first word is capitalized. Every count the two
// documents hold today round-trips through `parse` and `spell` unchanged — the first describe block of
// `tools/product-counts.test.ts` holds that, since that writer is the reason this table has two directions.

const UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen',
  'eighteen', 'nineteen'];
/** @type {Record<string, number>} */
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
/** The tens, in the order the writer emits them; the reader reads any of them by name. */
const TENS_WORDS = Object.keys(TENS);

/**
 * A count, spelled the way the two product documents spell one. `0` to `999`; above that the documents would have
 * outgrown a sentence nobody could read anyway, and this says so rather than inventing a larger form.
 * @param {number} n
 * @returns {string}
 */
export function spell(n) {
  if (!Number.isInteger(n) || n < 0 || n > 999) {
    throw new RangeError(`number-words: ${n} is outside the 0 to 999 the product documents spell`);
  }
  const words = (/** @type {number} */ value) => {
    if (value < 20) return UNITS[value] ?? '';
    const tens = Math.floor(value / 10) * 10;
    const ones = value % 10;
    const name = TENS_WORDS[tens / 10 - 2] ?? '';
    return ones === 0 ? name : `${name}-${UNITS[ones]}`;
  };
  let out = words(n % 100);
  if (n >= 100) {
    const hundreds = Math.floor(n / 100);
    out = n % 100 === 0 ? `${UNITS[hundreds]} hundred` : `${UNITS[hundreds]} hundred and ${out}`;
  }
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/**
 * The number a spelled count names, or null when the text is not one this writer could have produced. Accepts
 * hyphenated or spaced compounds and a bare number, as the register's checker did before this module existed, so a
 * document that ever switches form is not made un-checkable.
 * @param {string} text
 * @returns {number | null}
 */
export function parse(text) {
  const w = text.trim().toLowerCase().replace(/\s+/g, ' ');
  if (/^\d+$/.test(w)) return Number.parseInt(w, 10);
  const hundreds = /^([a-z]+) hundred(?: and ([a-z]+(?:[-\s][a-z]+)?))?$/.exec(w);
  if (hundreds !== null) {
    const h = UNITS.indexOf(hundreds[1] ?? '');
    if (h < 1 || h > 9) return null;
    if (hundreds[2] === undefined) return h * 100;
    const rest = parse(hundreds[2]);
    return rest === null || rest >= 100 ? null : h * 100 + rest;
  }
  const unit = UNITS.indexOf(w);
  // `>= 0`, not `> 0`: `spell` writes "Zero" for 0, so a reader that answered null for it would be a writer/reader
  // pair that disagrees at the one value this file exists to keep in step. (The register's own checker carried `> 0`,
  // where a count of zero was never a state a document could legitimately be in — that gate refuses an empty register
  // outright. Here the pair's symmetry over its whole range is the property being held, so zero reads back.)
  if (unit >= 0) return unit;
  const compound = /^([a-z]+)[-\s]([a-z]+)$/.exec(w);
  if (compound !== null) {
    const tens = TENS[compound[1] ?? ''];
    const ones = UNITS.indexOf(compound[2] ?? '');
    if (tens !== undefined && ones > 0 && ones < 10) return tens + ones;
    return null;
  }
  return TENS[w] ?? null;
}
