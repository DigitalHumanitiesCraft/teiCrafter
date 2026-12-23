// The words of a document as a search over a folder reads them: each word
// once, however many marks and line breaks stand inside it, with what is
// written, its normalised reading where the edition has one (words.normalised),
// where it stands in the text and its place in the manuscript. Where the
// edition writes every word as an element, a word is that element; elsewhere
// words are held apart by white space, by line breaks and by the blocks of the
// text view, and a mark inside a word parts nothing. The worker of the folder
// (js/folder-worker.js) keeps one such index for each document. Free of the
// DOM and of the editor library.

import { decodeValue } from "./lib/escape.js";
import { spellLetters } from "./lib/letters.js";
import { readAttribute, scan } from "./lib/xmlscan.js";
import { keptChild, spellingOf } from "./linkhistory.js";
import { manuscriptPlaces, shownPart } from "./manuscript.js";
import { elementText, secondReading } from "./words.js";

/**
 * @typedef {{
 *   view: import("./manuscript.js").ManuscriptView & { blocks?: string[] },
 *   words?: { element: string, firstChild?: string[], normalised?: { attribute: string, letters?: Record<string, string> } } | null,
 * }} Reading what the edition says about the shown part and the words, data a worker receives in a message
 * @typedef {{ from: number, to: number, written: string, second: string, after: string }} Word
 *   the span of its visible characters, what is written, a second reading
 *   ("" for none), and the punctuation that follows
 * @typedef {{ text: string, words: Word[], forms: { exact: string, plain: string }[], written: Int32Array, second: Int32Array, places: string[] }} TextIndex
 *   `forms` are the distinct spellings as they are compared, and `written` and
 *   `second` give for each word its number among them, -1 for none
 * @typedef {{ from: number, to: number, place: string, line: number, before: string, word: string, after: string, reading: string, raw: string }} Hit
 *   `place` is the label of page, column and line, "" where the manuscript names none, `line` the
 *   line of the file, `reading` the normalised reading by which the words were found, "" where they were found as written,
 *   and `raw` the beginning of the stretch as it stands in the text, by which a place is known again
 */

/** How many words stand beside a hit on each side. */
const BESIDE = 6;
/** How much of a stretch is kept to know its place again. */
const RAW = 80;
/** What is never part of a word that is looked for: punctuation, white space and characters without a width. */
const NO_LETTER = /[\p{P}\s\u00ad\u200b-\u200d\u2060\ufeff]/gu;
/** A letter, a digit or a character of a private use area, as fonts for older writing assign them. */
const LETTER = /[\p{L}\p{N}\p{Co}]/u;

/** A spelling as an exact search compares it: letters, capitals and marks as written. @param {string} text */
const exactOf = (text) => text.normalize("NFC").replace(NO_LETTER, "");
/** A spelling as a search by plain letters compares it: by the table of the edition, without case and marks. @param {string} text @param {Record<string, string>} letters */
const plainOf = (text, letters) => spellingOf(spellLetters(text, letters));

/**
 * The words of the shown part of a text, in its order.
 * @param {string} text @param {Reading} reading
 * @returns {Word[]}
 */
export function wordsOf(text, { view, words: slot }) {
  const s = scan(text);
  const { tokens } = s;
  const part = shownPart(s, view);
  // A text whose shown part cannot be bounded is read behind its header, as far as it can be read.
  const header = "from" in part ? -1 : tokens.findLastIndex((x) => x.kind === "end" && x.name === (view.header ?? "teiHeader"));
  const [from, to, first, last] = "from" in part ? [part.from, part.to, part.first, part.last] : [header < 0 ? 0 : tokens[header].to, s.error?.at ?? text.length, header + 1, tokens.length];
  const breaks = [view.lineBreak, view.pageBreak, view.columnBreak].filter(Boolean);
  const parts = new Set([...(view.blocks ?? []), ...(view.cells ?? []), "note"]);

  /** @type {Word[]} */
  const out = [];
  const add = (/** @type {Omit<Word, "after">} */ word) => {
    if (LETTER.test(word.written) || LETTER.test(word.second)) out.push({ ...word, after: "" });
    else if (out.length && word.written) out[out.length - 1].after += word.written;
  };
  /** The word that is being read outside a word element, with what each of two readings of a `choice` gives. */
  let open = { from: -1, to: -1, written: "", second: "" };
  /** Whether white space or a boundary stands before the next character, and whether a line break says that none does. */
  let gap = false;
  let joined = false;
  const flush = () => {
    if (open.from >= 0) add({ ...open, second: open.second.trim() === open.written ? "" : open.second.trim() });
    open = { from: -1, to: -1, written: "", second: "" };
  };
  /** The readings of the open `choice` elements that a child leaves out: the first child is what is written, the other what is meant. @type {{ first: number, kept: number }[]} */
  const choices = [];
  /** Per open element which reading it is left out of. @type {{ written: boolean, second: boolean, choice: boolean }[]} */
  const stack = [];
  const hidden = { written: 0, second: 0 };
  const characters = (/** @type {number} */ a, /** @type {number} */ b, raw = false) => {
    for (const m of text.slice(a, b).matchAll(/\s+|&[^;\s&]{1,12};|[^\s&]+|&/g)) {
      const at = a + m.index;
      if (/^\s/.test(m[0])) {
        if (hidden.written && !hidden.second) open.second += " ";
        else if (!joined) gap = true;
        continue;
      }
      if (gap) flush();
      gap = joined = false;
      const piece = raw ? m[0] : decodeValue(m[0]);
      if (open.from < 0) open.from = at;
      open.to = at + m[0].length;
      if (!hidden.written) open.written += piece;
      if (!hidden.second) open.second += piece;
    }
  };

  let at = from;
  for (let k = first; k <= last; k++) {
    const tok = tokens[k];
    const end = k < last && tok ? tok.from : to;
    if (end > at) characters(at, end);
    if (k >= last || !tok) break;
    at = tok.to;
    if (tok.kind === "cdata") characters(tok.from + 9, tok.to - 3, true);
    if (slot && tok.name === slot.element && tok.kind === "start") {
      const close = endOf(tokens, k);
      if (close < 0) break;
      flush();
      gap = joined = false;
      add(wordAt(text, tokens, k, close, slot));
      k = close;
      at = tokens[close].to;
      continue;
    }
    if (breaks.includes(tok.name)) {
      if (tok.kind === "end") continue;
      const { attribute } = readAttribute(text, tok.from, "break");
      joined = !!attribute && text.slice(attribute.valueFrom, attribute.valueTo) === "no";
      gap = !joined;
    } else if (parts.has(tok.name)) [gap, joined] = [true, false];
    if (tok.kind === "start") {
      const choice = stack.at(-1)?.choice ? choices.at(-1) : undefined;
      const left = { written: !!choice && k !== choice.first, second: !!choice && k !== choice.kept, choice: tok.name === "choice" };
      if (left.choice) {
        let child = k + 1;
        while (tokens[child]?.kind !== "start" && tokens[child]?.kind !== "end" && child < tokens.length) child++;
        choices.push({ first: child, kept: keptChild(tokens, k) });
      }
      if (left.written) hidden.written++;
      if (left.second) hidden.second++;
      stack.push(left);
    } else if (tok.kind === "end") {
      const left = stack.pop();
      if (left?.choice) choices.pop();
      if (left?.written) hidden.written--;
      if (left?.second) hidden.second--;
    }
  }
  flush();
  return out;
}

/** The index of the end tag of the element at token `i`, -1 without one. @param {import("./lib/xmlscan.js").Token[]} tokens @param {number} i */
function endOf(tokens, i) {
  let depth = 0;
  for (let k = i; k < tokens.length; k++) {
    if (tokens[k].name !== tokens[i].name) continue;
    if (tokens[k].kind === "start") depth++;
    else if (tokens[k].kind === "end" && !--depth) return k;
  }
  return -1;
}

/**
 * The word written as the element between two tokens: its visible characters
 * from the first to the last, so a line break before its first letter counts
 * for its place.
 * @param {string} text @param {import("./lib/xmlscan.js").Token[]} tokens @param {number} i @param {number} j @param {NonNullable<Reading["words"]>} slot
 */
function wordAt(text, tokens, i, j, slot) {
  const { reading } = elementText(text, tokens, i, j, slot);
  const name = slot.normalised?.attribute;
  const held = name ? readAttribute(text, tokens[i].from, name).attribute : undefined;
  let second = held ? decodeValue(text.slice(held.valueFrom, held.valueTo)).trim() : "";
  // A word without the attribute is read by its expansion or correction as well.
  if (!second && slot.firstChild?.length && tokens.slice(i, j).some((x) => slot.firstChild?.includes(x.name))) second = secondReading(text.slice(tokens[i].from, tokens[j].to), slot, (x) => scan(x).tokens);
  let from = -1;
  let to = -1;
  for (let k = i; k < j; k++) {
    const piece = text.slice(tokens[k].to, tokens[k + 1].from);
    const lead = piece.search(/\S/);
    if (lead < 0) continue;
    if (from < 0) from = tokens[k].to + lead;
    to = tokens[k].to + piece.trimEnd().length;
  }
  return { from: from < 0 ? tokens[i].to : from, to: from < 0 ? tokens[i].to : to, written: reading, second: second === reading ? "" : second };
}

/**
 * The index of a text, which a search and the places of links are read from.
 * @param {string} text as the editor counts it (lib/lineends.js) @param {Reading} reading
 * @returns {TextIndex}
 */
export function indexText(text, reading) {
  const words = wordsOf(text, reading);
  const letters = reading.words?.normalised?.letters ?? {};
  /** @type {Map<string, number>} */
  const numbers = new Map();
  /** @type {TextIndex["forms"]} */
  const forms = [];
  const numberOf = (/** @type {string} */ spelling) => {
    if (!spelling) return -1;
    let n = numbers.get(spelling);
    if (n === undefined) {
      numbers.set(spelling, (n = forms.length));
      forms.push({ exact: exactOf(spelling), plain: plainOf(spelling, letters) });
    }
    return n;
  };
  return {
    text,
    words,
    written: Int32Array.from(words, (w) => numberOf(w.written)),
    second: Int32Array.from(words, (w) => numberOf(w.second)),
    forms,
    places: manuscriptPlaces(text, reading.view, words.map((w) => ({ at: w.from }))),
  };
}

/**
 * The words of a query as they are compared, without those that hold no letter or digit.
 * @param {string} query @param {boolean} exact @param {Record<string, string>} [letters]
 */
export const termsOf = (query, exact, letters = {}) => query.split(/\s+/).map((x) => (exact ? exactOf(x) : plainOf(x, letters))).filter(Boolean);

/**
 * The places of a document where the words of a query stand one after the
 * other. The first may end a longer word and the last begin one, and a single
 * word is found inside a longer one. By plain letters each word counts as
 * written or by its normalised reading; exactly, only as written.
 * @param {TextIndex} index @param {string[]} terms from `termsOf` @param {{ exact: boolean, skip?: number, limit: number }} options `skip` hits are counted and left out
 * @returns {{ count: number, hits: Hit[] }}
 */
export function searchIndex(index, terms, { exact, skip = 0, limit }) {
  /** @type {Hit[]} */
  const hits = [];
  let count = 0;
  if (!terms.length) return { count, hits };
  const lastTerm = terms.length - 1;
  // Every distinct spelling is compared once with every word of the query.
  const fits = terms.map((term, i) =>
    Uint8Array.from(index.forms, (form) => {
      const s = exact ? form.exact : form.plain;
      return Number(!lastTerm ? s.includes(term) : i === 0 ? s.endsWith(term) : i === lastTerm ? s.startsWith(term) : s === term);
    }),
  );
  const { written, second } = index;
  const asWritten = (/** @type {number} */ i, /** @type {number} */ word) => written[word] >= 0 && fits[i][written[word]] === 1;
  const stands = (/** @type {number} */ i, /** @type {number} */ word) => asWritten(i, word) || (!exact && second[word] >= 0 && fits[i][second[word]] === 1);
  for (let w = 0; w + lastTerm < written.length; w++) {
    if (!stands(0, w)) continue;
    let i = 1;
    while (i <= lastTerm && stands(i, w + i)) i++;
    if (i <= lastTerm) continue;
    if (count++ >= skip && hits.length < limit) {
      const found = Array.from(terms, (_, k) => k);
      const byReading = found.some((k) => !asWritten(k, w + k));
      hits.push(hitAt(index, w, w + lastTerm, byReading ? found.map((k) => index.words[w + k].second || index.words[w + k].written).join(" ") : ""));
    }
  }
  return { count, hits };
}

/** A word with the punctuation after it, as it is shown. @param {Word} word */
const shown = (word) => (word.written || word.second) + word.after;
/** The line of the file at an offset, counted from 1. @param {string} text @param {number} at */
function lineAt(text, at) {
  let line = 1;
  for (let i = text.indexOf("\n"); i >= 0 && i < at; i = text.indexOf("\n", i + 1)) line++;
  return line;
}

/** The words `a` to `b` as a hit with the words around them. @param {TextIndex} index @param {number} a @param {number} b @param {string} reading @returns {Hit} */
function hitAt({ text, words, places }, a, b, reading) {
  const from = words[a].from;
  return {
    from,
    to: words[b].to,
    place: places[a],
    line: places[a] ? 0 : lineAt(text, from),
    before: words.slice(Math.max(0, a - BESIDE), a).map(shown).join(" "),
    word: words.slice(a, b + 1).map((w, i, all) => (i < all.length - 1 ? shown(w) : w.written || w.second)).join(" "),
    after: `${words[b].after} ${words.slice(b + 1, b + 1 + BESIDE).map(shown).join(" ")}`.trimEnd(),
    reading,
    raw: text.slice(from, Math.min(words[b].to, from + RAW)),
  };
}

/**
 * The stretches of a document, as those of links, each with its place and the
 * words around it. A stretch without a word stands where the next word would.
 * @param {TextIndex} index @param {{ from: number, to: number }[]} stretches
 * @returns {Hit[]}
 */
export function placesIn(index, stretches) {
  const { words, text } = index;
  return stretches.map(({ from, to }) => {
    const raw = text.slice(from, Math.min(to, from + RAW));
    let lo = 0;
    let hi = words.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (words[mid].to <= from) lo = mid + 1;
      else hi = mid;
    }
    let end = lo;
    while (end < words.length && words[end].from < to) end++;
    if (end > lo) return { ...hitAt(index, lo, end - 1, ""), from, to, raw };
    const place = lo > 0 && lo < words.length ? index.places[lo] : "";
    return { from, to, place, line: place ? 0 : lineAt(text, from), before: words.slice(Math.max(0, lo - BESIDE), lo).map(shown).join(" "), word: "", after: words.slice(lo, lo + BESIDE).map(shown).join(" "), reading: "", raw };
  });
}
