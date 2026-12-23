// A table of letters of the edition (words.normalised.letters): what a letter
// with its marks becomes in the normalised spelling. The proposal for a word
// and the reading that follows an expansion or a correction both write with it.
// Free of the DOM.

/** The letters of a text, each with its combining marks, as written. @param {string} text @returns {string[]} */
export const lettersOf = (text) => text.match(/\P{M}\p{M}*|\p{M}+/gu) ?? [];

/** A letter without marks that a table need not name, since it stays as it is; a raised letter stands for an abbreviation. */
const PLAIN = /^[\p{Ll}\p{Lu}\p{Lo}]$/u;

/**
 * What the table makes of a reading, or "" where it holds a sign the table
 * does not name and that is no plain letter. A letter that stays keeps the
 * form it is written in, composed or not.
 * @param {string} reading @param {Record<string, string>} letters
 */
export const replaceLetters = (reading, letters) => written(reading, letters, true);

/** What the table makes of a text, in which every sign it does not name stays. @param {string} text @param {Record<string, string>} letters */
export const spellLetters = (text, letters) => written(text, letters, false);

/** Each table by its letters without composed forms, made once, since a search asks for every word of a folder. @type {WeakMap<Record<string, string>, Map<string, string>>} */
const tables = new WeakMap();

/** @param {string} text @param {Record<string, string>} letters @param {boolean} strict whether an unknown sign gives "" */
function written(text, letters, strict) {
  const table = tables.get(letters) ?? new Map(Object.entries(letters).map(([from, to]) => [from.normalize("NFD"), to]));
  tables.set(letters, table);
  let out = "";
  for (const letter of lettersOf(text)) {
    const key = letter.normalize("NFD");
    const to = table.get(key);
    if (strict && to === undefined && !PLAIN.test(key)) return "";
    out += to === undefined || to.normalize("NFD") === key ? letter : to;
  }
  return out;
}
