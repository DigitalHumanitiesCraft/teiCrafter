// The number a Roman numeral in the text stands for, proposed for an
// attribute whose registry entry names the key `roman`. The proposal stands
// in the field of the dialog and a person confirms or changes it. Where the
// numeral does not read as one number there is none, since a wrong number
// that looks read is worse than an empty field.

/**
 * @typedef {{ letters?: Record<string, string>, skip?: string[] }} Roman
 *   `letters` maps a letter the source writes to the numeral it stands for,
 *   as U to V, and `skip` names words beside the numeral that are none
 */

const FORM = /^M*(?:CM|CD|D?C{0,4})(?:XC|XL|L?X{0,4})(?:IX|IV|V?I{0,4})$/;
/** @type {Record<string, number>} */
const VALUE = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };

/** The number one numeral stands for, or null. @param {string} numeral */
const read = (numeral) => (numeral && FORM.test(numeral) ? [...numeral].reduce((sum, c, i, all) => sum + (VALUE[c] < (VALUE[all[i + 1]] ?? 0) ? -VALUE[c] : VALUE[c]), 0) : null);

/**
 * The number a passage reads as, or null: its words without those to skip,
 * put together, form one numeral, also with a sign four times over. A word
 * that reads as more than the one before it is no part of the same numeral,
 * as where a wrong number stands beside its correction.
 * @param {string} text as the person reads it @param {Roman | true} [slot]
 */
export function romanNumber(text, slot = true) {
  const { letters = {}, skip = [] } = slot === true ? {} : slot;
  const signs = Object.fromEntries(Object.entries(letters).map(([from, to]) => [from.toUpperCase(), to]));
  const left = new Set(skip.map((w) => w.toUpperCase().replace(/[^\p{L}]/gu, "")));
  const words = text
    .toUpperCase()
    .split(/[^\p{L}]+/u)
    .filter((w) => w && !left.has(w))
    .map((w) => [...w].map((c) => signs[c] ?? c).join(""));
  if (words.some((w, i) => i > 0 && (read(w) ?? 0) > (read(words[i - 1]) ?? 0))) return null;
  return read(words.join(""));
}
