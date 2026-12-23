// Counted passages, such as the chapters and verses of a book: where a passage
// begins is set at a word, moved and removed again, and its number is written
// into its identifier. The module reads a text once into a model (readNumbering)
// and answers every edit as changes to that text, or as a reason in words why
// the place cannot take one. Only the tags of the counted elements, of the
// paragraphs an outer passage divides and the lines these tags stand on
// change; onlyBoundaries compares the rest before anything is written.
// Free of the DOM.

import { t } from "./labels.js";
import { decodeValue, escapeAttribute } from "./lib/escape.js";
import { readAttribute, readTag, scan } from "./lib/xmlscan.js";
import { unreadable } from "./state.js";
import { ChangeSet, Text } from "../vendor/codemirror/codemirror.js";

/**
 * @typedef {import("./lib/xmlscan.js").Token} Token
 * @typedef {{ from: number, to: number, insert: string }} Change
 * @typedef {string | { element: string, attribute: string, pattern: string }} Sign an element, or only those whose attribute fits a pattern
 * @typedef {{ element: string, label: string, attributes?: Record<string, string>, holds?: "words" | "paragraphs" }} Level
 * @typedef {{
 *   within: { element: string, attribute?: string, values?: string[] }, levels: Level[], attribute: string, form: string,
 *   paragraphs: string[], leads: Sign[], between: Sign[], counts: Record<string, number | number[]>, likelyAfter: string,
 *   lineBreak: string, pageBreak: string, columnBreak: string,
 *   words: { element: string, punctuation?: string, firstChild?: string[] } | null,
 * }} Rules the slot numbering with every value the edition leaves out (numberingRules)
 * @typedef {{ level: number, index: number, id: string, label: string, parent: Node | null, children: Node[] }} Node
 *   a counted passage, or with level -1 the part of the document that is counted; index is the token of its start tag
 * @typedef {{ text: string, rules: Rules, tokens: Token[], match: Int32Array, up: Int32Array, node: (Node | null)[], parts: Node[], error: string }} Model
 *   match pairs start and end tags, up names the enclosing start tag, node the innermost passage or part an element is or lies in
 * @typedef {{ changes: Change[] } | { reason: string, taken?: boolean }} Result taken says that only the number stands against the edit
 * @typedef {{ sign: string } | { text: string }} Piece
 * @typedef {{ kind: "word" | "break" | "aside", from: number, to: number, name: string, pieces: Piece[], likely: boolean }} Item
 */

/** The slot with the values of the core where the edition gives none. @param {any} slot @param {any} textView @param {any} words @returns {Rules} */
export function numberingRules(slot, textView, words) {
  const breaks = [textView.pageBreak, textView.columnBreak].filter(Boolean);
  return {
    attribute: "xml:id",
    form: "{parent}.{n}",
    paragraphs: ["p"],
    leads: [textView.lineBreak].filter(Boolean),
    between: breaks,
    counts: {},
    likelyAfter: "",
    ...slot,
    levels: slot.levels.map((/** @type {Level} */ l, /** @type {number} */ i) => ({ holds: i === slot.levels.length - 1 ? "words" : "paragraphs", attributes: {}, ...l })),
    lineBreak: textView.lineBreak ?? "",
    pageBreak: textView.pageBreak ?? "",
    columnBreak: textView.columnBreak ?? "",
    words: words ? { element: words.element, punctuation: words.punctuation, firstChild: words.firstChild } : null,
  };
}

const LABEL = /^(\d+)(?:-(\d+))?([a-z]?)$/;
/** The numbers a label counts, as 4, 4-5 or 4b, null for another text. @param {string} label */
export function numbersOf(label) {
  const m = LABEL.exec(label);
  if (!m) return null;
  const from = Number(m[1]);
  const to = m[2] ? Number(m[2]) : from;
  return to < from ? null : { from, to, part: m[3] };
}
/** A label counted on by a distance. @param {string} label @param {number} by */
function shifted(label, by) {
  const n = numbersOf(label);
  return n ? `${n.from + by}${n.to > n.from ? `-${n.to + by}` : ""}${n.part}` : label;
}

const blank = (/** @type {string} */ s) => !/[^\t\n\r ]/.test(s);

// Reading

/** @param {string} text @param {Rules} rules @returns {Model} */
export function readNumbering(text, rules) {
  const { tokens, error } = scan(text);
  const match = new Int32Array(tokens.length).fill(-1);
  const up = new Int32Array(tokens.length).fill(-1);
  /** @type {(Node | null)[]} */
  const node = new Array(tokens.length).fill(null);
  /** @type {Node[]} */
  const parts = [];
  const model = { text, rules, tokens, match, up, node, parts, error: error ? unreadable(text, error.at) : "" };
  /** @type {number[]} */
  const open = [];
  tokens.forEach((tok, i) => {
    if (tok.kind === "end") {
      const start = open.pop();
      if (start === undefined || tokens[start].name !== tok.name) {
        model.error ||= unreadable(text, tok.from);
        return;
      }
      match[start] = i;
      match[i] = start;
      up[i] = up[start];
      node[i] = node[start];
      return;
    }
    const parent = open.at(-1) ?? -1;
    up[i] = parent;
    const around = parent < 0 ? null : node[parent];
    node[i] = around;
    if (tok.kind === "empty") match[i] = i;
    if (tok.kind !== "start") return;
    open.push(i);
    const level = around ? around.level + 1 : -1;
    const { within, levels } = rules;
    const counted = around ? level < levels.length && tok.name === levels[level].element && hasAttributes(text, tok.from, levels[level].attributes ?? {}) : tok.name === within.element && (!within.attribute || (within.values ?? []).includes(valueOf(text, tok.from, within.attribute)));
    if (!counted) return;
    const id = valueOf(text, tok.from, rules.attribute);
    /** @type {Node} */
    const made = { level, index: i, id, label: around ? labelIn(rules, around.id, id) : "", parent: around, children: [] };
    node[i] = made;
    (around ? around.children : parts).push(made);
  });
  if (open.length) model.error ||= unreadable(text, tokens[open[0]].from);
  return model;
}

/** @param {string} text @param {number} at @param {string} name */
function valueOf(text, at, name) {
  const { attribute: a } = readAttribute(text, at, name);
  return a ? decodeValue(text.slice(a.valueFrom, a.valueTo)) : "";
}
/** @param {string} text @param {number} at @param {Record<string, string>} wanted */
const hasAttributes = (text, at, wanted) => Object.entries(wanted).every(([name, value]) => valueOf(text, at, name) === value);

/** @param {Rules} rules @param {string} parent @param {string} label */
const idFor = (rules, parent, label) => rules.form.split("{n}").map((s) => s.split("{parent}").join(parent)).join(label);
/** The number an identifier holds in the form of the edition, "" where it has another form. @param {Rules} rules @param {string} parent @param {string} id */
function labelIn(rules, parent, id) {
  const [before, after] = idFor(rules, parent, "\n").split("\n");
  if (!id.startsWith(before) || !id.endsWith(after) || id.length <= before.length + after.length) return "";
  const label = id.slice(before.length, id.length - after.length);
  return numbersOf(label) ? label : "";
}

/** Whether an element is one of the signs a rule names. @param {Model} m @param {number} i @param {Sign[]} signs */
const isSign = (m, i, signs) =>
  signs.some((s) => (typeof s === "string" ? m.tokens[i].name === s : m.tokens[i].name === s.element && new RegExp(s.pattern, "u").test(valueOf(m.text, m.tokens[i].from, s.attribute))));
/** @param {Model} m @param {number} i */
const isWord = (m, i) => !!m.rules.words && (m.tokens[i].name === m.rules.words.element || m.tokens[i].name === m.rules.words.punctuation);
/** Whether an element is one a boundary may stand in or divide. @param {Model} m @param {number} i */
const isFrame = (m, i) => m.rules.paragraphs.includes(m.tokens[i].name) || m.node[i]?.index === i;
/** @param {Model} m @param {number} i */
const isBreak = (m, i) => [m.rules.lineBreak, m.rules.pageBreak, m.rules.columnBreak].includes(m.tokens[i].name);

/** The index of the last token that begins at or before a position, -1 before the first. @param {Token[]} tokens @param {number} pos */
function tokenAt(tokens, pos) {
  let lo = 0;
  let hi = tokens.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tokens[mid].from <= pos) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
/** The start tag that encloses a position between two tokens. @param {Model} m @param {number} pos */
function enclosing(m, pos) {
  const i = tokenAt(m.tokens, pos);
  if (i < 0) return -1;
  const tok = m.tokens[i];
  return tok.kind === "start" && tok.from < pos ? i : m.up[i];
}
/** The innermost passage or part around a position, null outside every counted part. @param {Model} m @param {number} pos @returns {Node | null} */
export function passageAt(m, pos) {
  const i = tokenAt(m.tokens, pos);
  if (i < 0) return null;
  // A position at the start tag of a passage belongs to that passage.
  return m.tokens[i].kind === "start" || m.tokens[i].from === pos ? m.node[i] : m.up[i] < 0 ? null : m.node[m.up[i]];
}
/** @param {Model} m @param {Node} n */
export const spanOf = (m, n) => ({ from: m.tokens[n.index].from, to: m.tokens[m.match[n.index]].to });
/** The counted part a passage lies in. @param {Node} n */
const partOf = (n) => {
  let p = n;
  while (p.parent) p = p.parent;
  return p;
};
/** @param {Model} m @param {Node} n */
export const nameOf = (m, n) => `${m.rules.levels[n.level].label} ${n.label || n.id}`.trim();

/**
 * The words, breaks and other signs between two positions, in order. A word is
 * a word or punctuation element of the edition, or, without word elements,
 * text between white space, also where it runs across a mark. `likely` says
 * that a sign stands before the word after which the edition expects a passage
 * to begin.
 * @param {Model} m @param {number} from @param {number} to @param {number} [limit] the most words read
 * @returns {{ items: Item[], more: boolean }}
 */
export function itemsIn(m, from, to, limit = Infinity) {
  const { text, tokens, match, rules } = m;
  /** @type {Item[]} */
  const items = [];
  /** @type {Item | null} */
  let word = null;
  let count = 0;
  let after = false;
  const push = (/** @type {Item} */ item) => {
    if (item.kind === "word") {
      const shown = item.pieces.map((p) => ("text" in p ? p.text : "")).join("");
      const sign = !!rules.likelyAfter && [...shown].every((c) => rules.likelyAfter.includes(c));
      item.likely = after && !sign;
      after = (sign && !!shown) || (!!rules.likelyAfter && rules.likelyAfter.includes([...shown].at(-1) ?? "\n"));
      count++;
    }
    items.push(item);
  };
  const close = () => {
    if (word) push(word);
    word = null;
  };
  const plain = (/** @type {number} */ a, /** @type {number} */ b) => {
    for (const part of text.slice(a, b).matchAll(/[\t\n\r ]+|[^\t\n\r ]+/g)) {
      if (blank(part[0])) close();
      else {
        const at = a + part.index;
        word ??= { kind: "word", from: at, to: at, name: "", pieces: [], likely: false };
        word.pieces.push({ text: decodeValue(part[0]) });
        word.to = at + part[0].length;
      }
    }
  };
  let i = tokenAt(tokens, from);
  if (i < 0 || tokens[i].from < from) i++;
  let at = Math.max(from, i > 0 ? Math.min(tokens[i - 1].to, to) : from);
  for (; i < tokens.length && tokens[i].from < to; i++) {
    plain(at, tokens[i].from);
    if (count >= limit) return { items, more: true };
    const tok = tokens[i];
    at = tok.to;
    if (tok.kind === "cdata") {
      close();
      push({ kind: "word", from: tok.from, to: tok.to, name: "", pieces: [{ text: text.slice(tok.from + 9, tok.to - 3).trim() }], likely: false });
      continue;
    }
    if (tok.kind !== "start" && tok.kind !== "empty") {
      if (tok.kind === "end" && isFrame(m, match[i])) close();
      continue;
    }
    const end = match[i];
    if (tok.kind === "start" && isWord(m, i)) {
      close();
      push({ kind: "word", from: tok.from, to: tokens[end].to, name: tok.name, pieces: wordPieces(m, i), likely: false });
    } else if (isBreak(m, i)) {
      if (word && valueOf(text, tok.from, "break") === "no") word.pieces.push({ sign: tok.name });
      else {
        close();
        push({ kind: "break", from: tok.from, to: tokens[end].to, name: tok.name, pieces: [], likely: false });
      }
    } else if (isSign(m, i, rules.between) || isSign(m, i, rules.leads)) {
      close();
      push({ kind: "aside", from: tok.from, to: tokens[end].to, name: tok.name, pieces: wordPieces(m, i), likely: false });
    } else {
      if (isFrame(m, i)) close();
      continue;
    }
    i = end;
    at = tokens[end].to;
  }
  plain(at, to);
  close();
  return { items, more: false };
}

/** The text of an element with the breaks inside it, without its indentation and the later children of a choice. @param {Model} m @param {number} i @returns {Piece[]} */
function wordPieces(m, i) {
  const { text, tokens, match, rules } = m;
  const first = rules.words?.firstChild ?? [];
  /** @type {Piece[]} */
  const pieces = [];
  const add = (/** @type {number} */ a, /** @type {number} */ b) => {
    const s = decodeValue(text.slice(a, b)).replace(/[\t\n\r ]+/g, " ").trim();
    if (s) pieces.push({ text: s });
  };
  const seen = new Set();
  for (let k = i; k < match[i]; k++) {
    const tok = tokens[k];
    if (k > i && (tok.kind === "start" || tok.kind === "empty")) {
      const parent = m.up[k];
      if (first.includes(tokens[parent].name) && seen.has(parent)) {
        k = match[k];
      } else {
        seen.add(parent);
        if (isBreak(m, k)) pieces.push({ sign: tok.name });
        // Words that a sign of its own holds, such as a line above the text, are apart from the word around them.
        if (isSign(m, k, rules.between)) k = match[k];
      }
    } else if (tok.kind === "cdata") add(tok.from + 9, tok.to - 3);
    add(tokens[k].to, tokens[k + 1].from);
    if (k > i && isWord(m, match[k]) && tokens[k].kind === "end") pieces.push({ text: " " });
  }
  return pieces;
}

/** Whether no word stands between two positions. @param {Model} m @param {number} from @param {number} to */
const noWord = (m, from, to) => !itemsIn(m, from, to, 1).items.some((x) => x.kind === "word");

// The place of a boundary

/**
 * Where a passage that begins with the word at a position is divided off:
 * `open` before the word with the signs that lead it and the marks that begin
 * with it, `close` before the signs that stand between two passages.
 * @param {Model} m @param {number} pos
 * @returns {{ open: number, close: number, around: number[] } | { reason: string }} around are the enclosing paragraphs and passages, the innermost first, up to the counted part
 */
function placeOf(m, pos) {
  const { text, tokens, rules } = m;
  let at = wordStart(m, pos);
  if (at < 0) return { reason: t("numbering.noWord") };
  for (let i = enclosing(m, at); i >= 0; i = m.up[i]) if (isSign(m, i, rules.between) || isSign(m, i, rules.leads)) return { reason: t("numbering.aside") };
  /** The token right before a position with only white space between them, -1 for text. @param {number} p */
  const before = (p) => {
    const i = tokenAt(tokens, p - 1);
    return i >= 0 && tokens[i].to <= p && blank(text.slice(tokens[i].to, p)) ? i : -1;
  };
  /** The start tag of a complete element that ends right before a position. @param {number} p */
  const complete = (p) => {
    const i = before(p);
    return i >= 0 && (tokens[i].kind === "end" || tokens[i].kind === "empty") ? m.match[i] : -1;
  };
  const sign = (/** @type {number} */ start) => start >= 0 && (isSign(m, start, rules.leads) || isSign(m, start, rules.between));
  for (;;) {
    // A mark begins with the word where nothing but such signs stands before it.
    let edge = at;
    for (let start = complete(edge); sign(start); start = complete(edge)) edge = tokens[start].from;
    const i = before(edge);
    const start = complete(at);
    if (i >= 0 && tokens[i].kind === "start" && !isFrame(m, i)) at = tokens[i].from;
    else if (start >= 0 && isSign(m, start, rules.leads)) at = tokens[start].from;
    else break;
  }
  let close = at;
  for (let p = at; ; ) {
    const start = complete(p);
    if (!sign(start)) break;
    p = tokens[start].from;
    if (isSign(m, start, rules.between)) close = p;
  }
  /** @type {number[]} */
  const around = [];
  for (let i = enclosing(m, at); i >= 0 && m.node[i]; i = m.up[i]) {
    if (m.parts.some((p) => p.index === i)) return { open: at, close, around: [...around, i] };
    if (!isFrame(m, i)) return { reason: cuts(m, i) };
    around.push(i);
  }
  return { reason: t("numbering.outside") };
}

/** Why no boundary stands inside an element, which is named by the words it begins with. @param {Model} m @param {number} i */
function cuts(m, i) {
  const { items, more } = itemsIn(m, m.tokens[i].to, m.tokens[m.match[i]].from, 6);
  return t("numbering.cuts", { text: `${shownText(items)}${more ? " …" : ""}` });
}
/** The words of a list of items as they are read. @param {Item[]} items */
export const shownText = (items) => items.filter((x) => x.kind === "word").map((x) => x.pieces.map((p) => ("text" in p ? p.text : "")).join("")).join(" ");

/** Where the word at a position begins, -1 where none stands. @param {Model} m @param {number} pos */
function wordStart(m, pos) {
  const { text, tokens } = m;
  const i = tokenAt(tokens, pos);
  let found = -1;
  for (let k = i >= 0 && tokens[i].from === pos && tokens[i].kind === "start" ? i : enclosing(m, pos); k >= 0; k = m.up[k]) if (isWord(m, k)) found = k;
  if (found >= 0) return tokens[found].from;
  if (i >= 0 && pos < tokens[i].to) return tokens[i].kind === "cdata" ? tokens[i].from : -1;
  if (pos >= text.length || blank(text[pos])) return -1;
  // A word may run across the tags of a mark; what divides text ends it.
  const divides = (/** @type {number} */ k) => {
    if (!["start", "end", "empty"].includes(tokens[k].kind)) return true;
    const j = tokens[k].kind === "end" ? m.match[k] : k;
    return isFrame(m, j) || isWord(m, j) || (isBreak(m, j) && valueOf(text, tokens[j].from, "break") !== "no") || isSign(m, j, m.rules.between);
  };
  let first = pos;
  let at = pos;
  for (let k = i; ; k--) {
    const start = k < 0 ? 0 : tokens[k].to;
    while (at > start && !blank(text[at - 1])) first = --at;
    if (at > start || k < 0 || divides(k)) return first;
    at = tokens[k].from;
  }
}

// Writing tags on their lines

/** The white space before a tag that is the first on its line, null for one inside a line. @param {Model} m @param {number} i */
function indentOf(m, i) {
  const line = m.text.lastIndexOf("\n", m.tokens[i].from - 1) + 1;
  const lead = m.text.slice(line, m.tokens[i].from);
  return line > 0 && blank(lead) ? lead : null;
}
/** The indentation of a new element inside another: that of a child of its kind, else one step deeper. @param {Model} m @param {number} holder @param {Node[]} siblings @param {number} pos */
function childIndent(m, holder, siblings, pos) {
  const near = siblings.filter((n) => indentOf(m, n.index) !== null);
  const sibling = near.findLast((n) => m.tokens[n.index].from < pos) ?? near[0];
  if (sibling) return /** @type {string} */ (indentOf(m, sibling.index));
  // The step is that of the counted part, since a paragraph can stand deeper than its parent asks for.
  const part = partOf(/** @type {Node} */ (m.node[holder])).index;
  const inner = indentOf(m, part) ?? "";
  const outer = m.up[part] < 0 ? "" : (indentOf(m, m.up[part]) ?? "");
  return (indentOf(m, holder) ?? "") + (inner.startsWith(outer) && inner.length > outer.length ? inner.slice(outer.length) : "  ");
}
/** Tags written before a position, on lines of their own where the position begins a line. @param {Model} m @param {number} pos @param {{ tag: string, indent: string }[]} tags @returns {Change} */
function putBefore(m, pos, tags) {
  const line = m.text.lastIndexOf("\n", pos - 1);
  const own = line >= 0 && blank(m.text.slice(line, pos));
  return { from: own ? line : pos, to: own ? line : pos, insert: tags.map((x) => (own ? `\n${x.indent}` : "") + x.tag).join("") };
}
/** The change that writes end tags behind the content that ends before a tag. @param {Model} m @param {number} before @param {{ tag: string, indent: string }[]} tags @returns {Change} */
function putBehind(m, before, tags) {
  let at = m.tokens[before].from;
  while (at > 0 && blank(m.text[at - 1])) at--;
  const own = m.text.slice(at, m.tokens[before].from).includes("\n");
  return { from: at, to: at, insert: tags.map((x) => (own ? `\n${x.indent}` : "") + x.tag).join("") };
}
/** The changes that take tags away with the lines they stand on; white space between two words stays. @param {Model} m @param {number[]} list the tokens in order @returns {Change[]} */
function dropTags(m, list) {
  const { text, tokens } = m;
  /** @type {Change[]} */
  const out = [];
  for (let k = 0; k < list.length; ) {
    let last = k;
    while (last + 1 < list.length && list[last + 1] === list[last] + 1 && blank(text.slice(tokens[list[last]].to, tokens[list[last + 1]].from))) last++;
    const to = tokens[list[last]].to;
    let from = tokens[list[k]].from;
    while (from > 0 && blank(text[from - 1])) from--;
    if (to < text.length && blank(text[to])) out.push({ from, to, insert: "" });
    // Without white space behind them the tags alone go, so the white space between two of them stays.
    else for (let j = k; j <= last; j++) out.push({ from: tokens[list[j]].from, to: tokens[list[j]].to, insert: "" });
    k = last + 1;
  }
  return out;
}

/** @param {Rules} rules @param {number} level @param {string} id */
function startTag(rules, level, id) {
  const { element, attributes = {} } = rules.levels[level];
  const all = Object.entries({ ...attributes, [rules.attribute]: id }).map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`);
  return `<${element}${all.join("")}>`;
}
/** The start tag of a paragraph as its second half repeats it, without an identifier. @param {Model} m @param {number} i */
function repeated(m, i) {
  const { tag } = readTag(m.text, m.tokens[i].from);
  if (!tag) return m.text.slice(m.tokens[i].from, m.tokens[i].to);
  return `<${tag.name}${tag.attributes.filter((a) => a.name !== "xml:id").map((a) => m.text.slice(a.nameFrom, a.valueTo + 1)).map((s) => ` ${s}`).join("")}>`;
}

// Numbers

/** The new numbers of passages, as the changes of their identifiers and those of the passages inside them. */
class Renaming {
  /** @param {Model} m */
  constructor(m) {
    this.m = m;
    /** @type {Map<string, string>} */
    this.ids = new Map();
    /** @type {Change[]} */
    this.changes = [];
    /** The identifiers of the start tags that go. @type {string[]} */
    this.gone = [];
    this.refusal = "";
  }
  /** A passage whose tags go. What its start tag says beside its number would be lost with them. @param {Node} n */
  drop(n) {
    const { text, tokens, rules } = this.m;
    this.ids.set(n.id, "");
    this.gone.push(valueOf(text, tokens[n.index].from, "xml:id"));
    const known = [rules.attribute, "xml:id", ...Object.keys(rules.levels[n.level].attributes ?? {})];
    const more = (readTag(text, tokens[n.index].from).tag?.attributes ?? []).map((a) => a.name).filter((name) => !known.includes(name));
    if (more.length) this.refusal ||= t("numbering.holdsMore", { name: nameOf(this.m, n), names: more.join(", ") });
  }
  /** @param {Node} n @param {string} label @param {string} parent the identifier of the passage around it */
  set(n, label, parent = n.parent?.id ?? "") {
    const { text, tokens, rules } = this.m;
    const id = n.label ? idFor(rules, parent, label) : n.id;
    if (id === n.id) return;
    const { attribute } = readAttribute(text, tokens[n.index].from, rules.attribute);
    if (!attribute) return;
    this.ids.set(n.id, id);
    this.changes.push({ from: attribute.valueFrom, to: attribute.valueTo, insert: escapeAttribute(id) });
    for (const child of n.children) this.set(child, child.label, id);
  }
  /** Why the passages cannot take their new numbers or lose their tags, or "". Only an xml:id is one of its kind in the document and can be pointed to. @param {string[]} added identifiers of new passages @param {string[]} others the texts of other files that may point here */
  problem(added, others) {
    if (this.refusal) return this.refusal;
    const { text, rules } = this.m;
    const unique = rules.attribute === "xml:id";
    const wanted = unique ? [...added, ...this.ids.values()].filter(Boolean) : [];
    const twice = wanted.find((id, i) => wanted.indexOf(id) !== i || (!this.ids.has(id) && text.includes(`xml:id="${escapeAttribute(id)}"`)));
    if (twice !== undefined) return t("numbering.idTaken", { id: twice });
    const held = pointedAt([text, ...others], [...this.gone, ...(unique ? this.ids.keys() : [])].filter(Boolean));
    return held ? t("numbering.pointed", { id: held }) : "";
  }
}

/** The first of some identifiers that a pointer of the texts names, "" for none. @param {string[]} texts @param {string[]} ids */
export function pointedAt(texts, ids) {
  if (!ids.length) return "";
  const known = new Set(ids);
  // What all share keeps the search to the pointers that can name one of them.
  let shared = ids[0];
  for (const id of ids) while (!id.startsWith(shared)) shared = shared.slice(0, -1);
  const pattern = new RegExp(`[#(,]${shared.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^\\s"'<>(),#]*`, "g");
  for (const text of texts) for (const found of text.matchAll(pattern)) if (known.has(found[0].slice(1))) return found[0].slice(1);
  return "";
}

/** The last number of the passages of a passage. @param {Node | undefined} n */
const lastNumber = (n) => Math.max(0, ...(n?.children ?? []).map((c) => numbersOf(c.label)?.to ?? 0));
/** @param {Node} n @param {string} label */
const holder = (n, label) => {
  const wanted = numbersOf(label);
  return n.children.find((c) => c.label === label || (!!wanted && !wanted.part && !numbersOf(c.label)?.part && (numbersOf(c.label)?.from ?? -1) <= wanted.to && (numbersOf(c.label)?.to ?? -1) >= wanted.from));
};

/** How many passages a passage or part holds by the count of the edition, 0 where it says nothing. @param {Model} m @param {Node} n */
export function countOf(m, n) {
  const counts = m.rules.counts[partOf(n).id];
  if (Array.isArray(counts)) return n.level < 0 ? (m.rules.levels.length > 1 ? counts.length : (counts[0] ?? 0)) : (counts[Number(n.label) - 1] ?? 0);
  return typeof counts === "number" && n.level < 0 ? counts : 0;
}

/**
 * The passage that is expected to begin next at a position: the one after the
 * passage around or before it, and after the last one by the count of the
 * edition the next passage of the level above; with a level, the next
 * passage of that level.
 * @param {Model} m @param {number} pos @param {number} [level]
 * @returns {{ level: number, label: string, taken: boolean } | null} null outside the counted part
 */
export function expectedAt(m, pos, level) {
  const found = passageAt(m, pos);
  if (!found) return null;
  const last = m.rules.levels.length - 1;
  let around = found.level === last ? /** @type {Node} */ (found.parent) : found;
  while (level !== undefined && around.level >= level) around = /** @type {Node} */ (around.parent);
  const nextIn = (/** @type {Node} */ n) => {
    const before = n.children.findLast((c) => m.tokens[c.index].from <= pos);
    return String((before ? (numbersOf(before.label)?.to ?? 0) : 0) + 1);
  };
  let label = nextIn(around);
  const count = countOf(m, around);
  // Where passages of the chapter still follow, another one of them is meant.
  if (level === undefined && around.level >= 0 && count && Number(label) > count && !around.children.some((c) => m.tokens[c.index].from > pos)) {
    around = /** @type {Node} */ (around.parent);
    label = nextIn(around);
  }
  return { level: level ?? around.level + 1, label, taken: !!holder(around, label) };
}

/**
 * What stands out in the numbers of the passages of a passage: numbers that
 * are missing before one or at the end, one that stands after a higher one,
 * and one beyond the count of the edition.
 * @param {Model} m @param {Node} n
 * @returns {{ at: Map<Node, { missing: number[], late: string, beyond: number }>, rest: number[] }} rest are the numbers missing at the end, where a later passage shows that the end is reached
 */
export function gapsIn(m, n) {
  const count = countOf(m, n);
  const has = new Set(n.children.flatMap((c) => {
    const x = numbersOf(c.label);
    return x ? Array.from({ length: x.to - x.from + 1 }, (_, i) => x.from + i) : [];
  }));
  const at = new Map();
  let high = 0;
  let highLabel = "";
  for (const c of n.children) {
    const x = numbersOf(c.label);
    if (!x) continue;
    /** @type {number[]} */
    const missing = [];
    for (let k = high + 1; k < x.from; k++) if (!has.has(k)) missing.push(k);
    const late = x.from < high ? highLabel : "";
    const beyond = count && x.to > count ? count : 0;
    if (missing.length || late || beyond) at.set(c, { missing, late, beyond });
    if (x.to > high) {
      high = x.to;
      highLabel = c.label;
    }
  }
  const siblings = n.parent?.children ?? [];
  const done = n.level >= 0 && siblings.at(-1) !== n;
  const rest = [];
  if (done && n.children.length) for (let k = high + 1; k <= count; k++) rest.push(k);
  return { at, rest };
}

// Setting a boundary

/**
 * The changes that let a passage of a level begin with the word at a
 * position. A passage of an outer level divides the paragraph and begins the
 * first inner passage with it, and the inner passages behind it are counted
 * from there. `shift` counts the following passages on where the number is
 * taken; `tag` is the start tag to write in place of a new one, and `behind`
 * the distance by which the inner passages behind are counted where it is known.
 * @param {Model} m @param {number} pos
 * @param {{ level: number, label: string, shift?: boolean, tag?: string, first?: string, behind?: number, others?: string[] }} options
 * @returns {Result}
 */
export function setBoundary(m, pos, { level, label, shift = false, tag, first, behind, others = [] }) {
  if (m.error) return { reason: m.error };
  if (!numbersOf(label)) return { reason: t("numbering.notNumber", { typed: label }) };
  const place = placeOf(m, pos);
  if ("reason" in place) return place;
  const { levels } = m.rules;
  const inner = m.node[place.around[0]];
  let around = /** @type {Node} */ (inner);
  while (around.level >= level) around = /** @type {Node} */ (around.parent);
  if (around.level < level - 1) return { reason: t("numbering.needsOuter", { label: levels[level].label, outer: levels[around.level + 1].label }) };
  if (m.rules.form.includes("{parent}") && !around.id) return { reason: t("numbering.noParentId") };
  const names = new Renaming(m);
  const twin = holder(around, label);
  if (twin && !tag) {
    if (!shift) return { reason: t("numbering.taken", { name: nameOf(m, twin) }), taken: true };
    let high = /** @type {{ to: number }} */ (numbersOf(label)).to;
    for (const n of around.children.slice(around.children.indexOf(twin))) {
      const x = numbersOf(n.label);
      if (!x) continue;
      if (x.from > high) break;
      names.set(n, shifted(n.label, high + 1 - x.from));
      high += x.to - x.from + 1;
    }
  }
  const id = idFor(m.rules, around.id, label);
  const open = tag ?? startTag(m.rules, level, id);
  const plan = levels[level].holds === "words" ? inWords(m, place, level, open) : aroundParagraphs(m, place, level, open, around, id, first ?? "1", names, behind);
  if ("reason" in plan) return plan;
  const problem = names.problem(tag ? [] : [id, ...plan.ids], others);
  if (problem) return { reason: problem };
  return { changes: joined([...plan.changes, ...names.changes]) };
}

/** @typedef {{ open: number, close: number, around: number[] }} Place */

/** The end tag of a level. @param {Model} m @param {number} level */
const endTag = (m, level) => `</${m.rules.levels[level].element}>`;

/** @param {Model} m @param {Place} place @param {number} level @param {string} open @returns {{ changes: Change[], ids: string[] } | { reason: string }} */
function inWords(m, place, level, open) {
  const frame = place.around[0];
  const here = m.node[frame];
  const within = here?.index === frame && here.level === level ? here : null;
  if (!within && here && here.level >= level) return { reason: cuts(m, frame) };
  const holder = within ? m.up[within.index] : frame;
  const siblings = /** @type {Node} */ (within ? within.parent : here).children.filter((n) => m.up[n.index] === holder);
  const indent = childIndent(m, holder, siblings, place.open);
  if (within) {
    if (noWord(m, m.tokens[within.index].to, place.open)) return { reason: t("numbering.here", { name: nameOf(m, within) }) };
    const end = { tag: endTag(m, level), indent: indentOf(m, within.index) ?? indent };
    const start = { tag: open, indent: end.indent };
    return { ids: [], changes: place.close === place.open ? [putBefore(m, place.open, [end, start])] : [putBefore(m, place.close, [end]), putBefore(m, place.open, [start])] };
  }
  const next = siblings.find((n) => m.tokens[n.index].from > place.open);
  // The first passage of a chapter takes the signs before its first word along, as the chapter does.
  const at = noWord(m, m.tokens[/** @type {Node} */ (here).index].to, place.open) ? place.close : place.open;
  return { ids: [], changes: [putBefore(m, at, [{ tag: open, indent }]), closeBefore(m, next ? next.index : m.match[holder], at, [{ tag: endTag(m, level), indent }])] };
}

/** End tags behind the last content before a tag, leaving the signs between two passages outside. @param {Model} m @param {number} before @param {number} least the position the content begins at @param {{ tag: string, indent: string }[]} tags */
function closeBefore(m, before, least, tags) {
  let k = before;
  while (k > 0 && (m.tokens[k - 1].kind === "end" || m.tokens[k - 1].kind === "empty") && blank(m.text.slice(m.tokens[k - 1].to, m.tokens[k].from))) {
    const start = m.match[k - 1];
    if (m.tokens[start].from <= least || !isSign(m, start, m.rules.between)) break;
    k = start;
  }
  return putBehind(m, k, tags);
}

/**
 * A passage of a level that holds paragraphs: the paragraph around the place
 * is divided unless the passage begins with it.
 * @param {Model} m @param {Place} place @param {number} level @param {string} open @param {Node} around @param {string} id @param {string} first @param {Renaming} names @param {number} [known]
 * @returns {{ changes: Change[], ids: string[] } | { reason: string }}
 */
function aroundParagraphs(m, place, level, open, around, id, first, names, known) {
  const { tokens, rules, text } = m;
  const at = place.close;
  const frames = place.around.slice(0, place.around.indexOf(around.index));
  let edge = at;
  let carried = 0;
  while (carried < frames.length && blank(text.slice(tokens[frames[carried]].to, edge))) edge = tokens[frames[carried++]].from;
  const nodeAt = (/** @type {number} */ i) => (m.node[i]?.index === i ? m.node[i] : null);
  const begun = frames.slice(0, carried).map(nodeAt).find((n) => n?.level === level);
  if (begun) return { reason: t("numbering.here", { name: nameOf(m, begun) }) };
  const cut = frames.slice(carried);
  const old = cut.map(nodeAt).find((n) => n?.level === level) ?? null;
  const innerLevel = level + 1 < rules.levels.length && rules.levels[level + 1].holds === "words" ? level + 1 : -1;
  const firstId = idFor(rules, id, first);
  /** @type {string[]} */
  const ids = [];
  const base = (old && indentOf(m, old.index)) ?? childIndent(m, around.index, around.children, at);
  const indents = cut.map((i) => indentOf(m, i) ?? "");
  const tags = cut.map((i, k) => ({ tag: `</${tokens[i].name}>`, indent: indents[k] }));
  /** @type {{ tag: string, indent: string }[]} */
  const starts = [{ tag: open, indent: base }];
  for (let k = cut.length - 1; k >= 0; k--) {
    const n = nodeAt(cut[k]);
    if (n === old && n) continue;
    if (n) ids.push(firstId);
    starts.push({ tag: n ? startTag(rules, n.level, firstId) : repeated(m, cut[k]), indent: indents[k] });
  }
  /** @type {Change[]} */
  const changes = [];
  // The passage of the inner level that begins here: one already there is renamed, one that is divided was opened above, else a new one opens.
  const innerCut = cut.some((i) => nodeAt(i)?.level === innerLevel);
  const innerHere = frames.slice(0, carried).map(nodeAt).find((n) => n?.level === innerLevel) ?? null;
  const behind = /** @type {Node | null} */ (old)?.children.filter((n) => tokens[n.index].from >= edge && n !== innerHere) ?? [];
  if (innerLevel >= 0 && !innerCut && !innerHere) {
    const holder = place.around[0];
    const next = behind.find((n) => m.up[n.index] === holder);
    const indent = childIndent(m, holder, behind.filter((n) => m.up[n.index] === holder), at);
    const start = { tag: startTag(rules, innerLevel, firstId), indent };
    ids.push(firstId);
    if (carried) changes.push(putBefore(m, at, [start]));
    else starts.push(start);
    const bound = next ? next.index : holder === around.index ? limitOf(m, around, level, at) : m.match[holder];
    changes.push(closeBefore(m, bound, at, [{ tag: endTag(m, innerLevel), indent }]));
  }
  changes.push(putBefore(m, edge, [...tags, ...starts]));
  if (!old) changes.push(putBehind(m, limitOf(m, around, level, at), [{ tag: endTag(m, level), indent: base }]));
  const begins = numbersOf(first)?.to ?? 1;
  if (innerHere) names.set(innerHere, first, id);
  const lead = numbersOf((innerHere ?? behind[0])?.label ?? "");
  const by = known ?? (lead ? (innerHere ? begins - lead.to : begins + 1 - lead.from) : 0);
  for (const n of behind) {
    if (n.label && (numbersOf(n.label)?.from ?? 0) + by < 1) return { reason: t("numbering.orderBehind", { name: nameOf(m, n) }) };
    names.set(n, shifted(n.label, by), id);
  }
  return { changes, ids };
}

/** The tag before which a new passage inside another ends: the next passage of its level or the end of the one around it. @param {Model} m @param {Node} around @param {number} level @param {number} at */
function limitOf(m, around, level, at) {
  const next = around.children.find((n) => n.level === level && m.tokens[n.index].from > at);
  return next ? next.index : m.match[around.index];
}

/** Changes at one position as one, in order. @param {Change[]} changes */
function joined(changes) {
  /** @type {Change[]} */
  const out = [];
  for (const c of [...changes].sort((a, b) => a.from - b.from || a.to - b.to)) {
    const last = out.at(-1);
    if (last && last.from === c.from && last.to === c.to && c.from === c.to) last.insert += c.insert;
    else out.push({ ...c });
  }
  return out;
}

// Taking a boundary away, ending a passage, other numbers

/**
 * The changes that take the beginning of a passage away: its text joins the
 * passage before it, and stands in none where there is none before it in its
 * paragraph. The passages inside a chapter are then counted on.
 * @param {Model} m @param {Node} n @param {{ others?: string[] }} [options]
 * @returns {Result}
 */
export function removeBoundary(m, n, { others = [] } = {}) {
  if (m.error) return { reason: m.error };
  const { tokens, match, text, rules } = m;
  const siblings = /** @type {Node} */ (n.parent).children;
  const at = siblings.indexOf(n);
  const before = siblings[at - 1];
  const names = new Renaming(m);
  names.drop(n);
  if (before && m.up[before.index] !== m.up[n.index] && rules.levels[n.level].holds === "paragraphs") return { reason: t("numbering.apart", { name: nameOf(m, before) }) };
  const joins = !!before && m.up[before.index] === m.up[n.index];
  /** @type {number[]} */
  let drop = joins ? [match[before.index], n.index] : [n.index, match[n.index]];
  if (rules.levels[n.level].holds === "paragraphs") {
    if (joins) {
      // The two halves of a divided paragraph become one again.
      const a = match[before.index] - 1;
      const b = n.index + 1;
      const halves = tokens[a]?.kind === "end" && tokens[b]?.kind === "start" && rules.paragraphs.includes(tokens[b].name) && repeated(m, match[a]) === text.slice(tokens[b].from, tokens[b].to);
      if (halves && blank(text.slice(tokens[a].to, tokens[a + 1].from)) && blank(text.slice(tokens[n.index].to, tokens[b].from))) drop = [a, ...drop, b];
      const by = lastNumber(before);
      for (const c of n.children) names.set(c, shifted(c.label, by), before.id);
    } else {
      const [only, ...more] = n.children;
      const begins = only && noWord(m, tokens[n.index].to, tokens[only.index].from);
      if (more.length || (only && !begins)) return { reason: t("numbering.firstHolds", { name: nameOf(m, n), label: rules.levels[n.level + 1].label }) };
      if (only) {
        drop = [n.index, only.index, match[only.index], match[n.index]];
        names.drop(only);
      }
    }
  }
  const problem = names.problem([], others);
  if (problem) return { reason: problem };
  return { changes: joined([...dropTags(m, drop.sort((a, b) => a - b)), ...names.changes]) };
}

/** The changes that end the innermost passage before the word at a position, so that the text from there to the next passage is counted in none. @param {Model} m @param {number} pos @param {{ others?: string[] }} [options] @returns {Result} */
export function endPassage(m, pos, { others = [] } = {}) {
  if (m.error) return { reason: m.error };
  const place = placeOf(m, pos);
  if ("reason" in place) return place;
  const last = m.rules.levels.length - 1;
  const n = m.node[place.around[0]];
  if (!n || n.index !== place.around[0] || n.level !== last || m.rules.levels[last].holds !== "words") return { reason: t("numbering.inNone", { label: m.rules.levels[last].label }) };
  const { tokens, match } = m;
  if (noWord(m, tokens[n.index].to, place.open)) {
    const names = new Renaming(m);
    names.drop(n);
    const problem = names.problem([], others);
    return problem ? { reason: problem } : { changes: dropTags(m, [n.index, match[n.index]]) };
  }
  return { changes: joined([putBefore(m, place.close, [{ tag: endTag(m, last), indent: indentOf(m, n.index) ?? "" }]), ...dropTags(m, [match[n.index]])]) };
}

/** The changes that give a passage another number, with `follow` also the passages after it by the same distance. @param {Model} m @param {Node} n @param {string} label @param {{ follow?: boolean, others?: string[] }} [options] @returns {Result} */
export function renumber(m, n, label, { follow = false, others = [] } = {}) {
  if (m.error) return { reason: m.error };
  const wanted = numbersOf(label);
  if (!wanted) return { reason: t("numbering.notNumber", { typed: label }) };
  const siblings = /** @type {Node} */ (n.parent).children;
  const { attribute } = readAttribute(m.text, m.tokens[n.index].from, m.rules.attribute);
  const names = new Renaming(m);
  const by = wanted.to - (numbersOf(n.label)?.to ?? wanted.to);
  const moved = follow ? siblings.slice(siblings.indexOf(n) + 1).filter((s) => s.label) : [];
  const twin = siblings.find((s) => s !== n && !moved.includes(s) && holder({ ...n, children: [s] }, label));
  if (twin) return { reason: t("numbering.taken", { name: nameOf(m, twin) }), taken: true };
  // A passage without a number the edition can read gets its identifier in the form of the edition.
  const id = idFor(m.rules, n.parent?.id ?? "", label);
  if (!n.label) {
    if (n.id) names.ids.set(n.id, "");
    const problem = names.problem([id], others);
    if (problem) return { reason: problem };
    const end = m.tokens[n.index].from + 1 + m.tokens[n.index].name.length;
    return { changes: [attribute ? { from: attribute.valueFrom, to: attribute.valueTo, insert: escapeAttribute(id) } : { from: end, to: end, insert: ` ${m.rules.attribute}="${escapeAttribute(id)}"` }] };
  }
  names.set(n, label);
  for (const s of moved) names.set(s, shifted(s.label, by));
  const problem = names.problem([], others);
  return problem ? { reason: problem } : { changes: joined(names.changes) };
}

/**
 * The changes that let a passage begin with another word: between the
 * beginning of the passage before it and its own end. The first inner passage
 * of a chapter moves with it where no other beginning lies in between.
 * @param {Model} m @param {Node} n @param {number} pos @param {{ others?: string[] }} [options]
 * @returns {Result}
 */
export function moveBoundary(m, n, pos, { others = [] } = {}) {
  if (m.error) return { reason: m.error };
  const { tokens, match, text, rules } = m;
  const siblings = /** @type {Node} */ (n.parent).children;
  const k = siblings.indexOf(n);
  const before = siblings[k - 1];
  const least = before ? tokens[before.index].to : tokens[/** @type {Node} */ (n.parent).index].to;
  if (pos < least || pos >= tokens[match[n.index]].from) return { reason: t("numbering.moveRange", { name: nameOf(m, n) }) };
  const place = placeOf(m, pos);
  if ("reason" in place) return place;
  const start = tokens[n.index];
  if (pos > start.from && noWord(m, start.to, place.open)) return { reason: t("numbering.here", { name: nameOf(m, n) }) };
  const paragraphs = rules.levels[n.level].holds === "paragraphs";
  const inner = paragraphs && n.children[0] && noWord(m, start.to, tokens[n.children[0].index].from) ? n.children[0] : undefined;
  // The beginning of another inner passage at the word, or between it and the present beginning, stays where it is.
  const target = passageAt(m, place.open);
  const low = target && target.level > n.level && noWord(m, tokens[target.index].to, place.open) ? tokens[target.index].from : place.open;
  const crossed = [...(before?.children ?? []), ...n.children].some((c) => {
    const a = tokens[c.index].from;
    return c !== inner && (pos < start.from ? a >= low && a < start.from : a > start.from && a <= place.open);
  });
  /** @type {((m: Model, pos: number) => Result)[]} */
  const steps = [];
  const again = (/** @type {Model} */ now) => now.parts[m.parts.indexOf(partOf(n))];
  if (paragraphs) {
    // The inner passages behind the first keep their numbers: joining counts them on, dividing counts them back.
    const along = !!inner && !crossed && !!before?.children.length;
    if (along) {
      steps.push((now) => removeBoundary(now, again(now).children[k], { others }));
      steps.push((now) => removeBoundary(now, again(now).children[k - 1].children[before.children.length]));
    } else steps.push((now) => removeBoundary(now, again(now).children[k], { others }));
    steps.push((now, at) => setBoundary(now, at, { level: n.level, label: n.label, first: (along && inner?.label) || "1", behind: along ? -lastNumber(before) : undefined }));
  } else {
    // The passage keeps its tag and with it its identifier, so a pointer to it does not stand against the move.
    steps.push((now) => ({ changes: dropTags(now, before && now.up[before.index] === now.up[n.index] ? [now.match[before.index], n.index] : [n.index, now.match[n.index]]) }));
    steps.push((now, at) => setBoundary(now, at, { level: n.level, label: n.label || "1", tag: text.slice(start.from, start.to) }));
  }
  let done = ChangeSet.empty(text.length);
  let doc = Text.of(text.split("\n"));
  let now = m;
  let at = pos;
  for (const step of steps) {
    const result = step(now, at);
    if ("reason" in result) return result;
    const set = ChangeSet.of(result.changes, doc.length);
    done = done.compose(set);
    doc = set.apply(doc);
    at = set.mapPos(at, 1);
    now = readNumbering(doc.toString(), rules);
  }
  return { changes: smallest(text, done) };
}

/** A change set as changes without the characters both sides share at their ends. @param {string} text @param {ChangeSet} set @returns {Change[]} */
function smallest(text, set) {
  /** @type {Change[]} */
  const out = [];
  set.iterChanges((from, to, _a, _b, inserted) => {
    const old = text.slice(from, to);
    const insert = inserted.toString();
    let a = 0;
    while (a < old.length && a < insert.length && old[a] === insert[a]) a++;
    let b = 0;
    while (b < old.length - a && b < insert.length - a && old[old.length - 1 - b] === insert[insert.length - 1 - b]) b++;
    if (a + b < old.length || a + b < insert.length) out.push({ from: from + a, to: to - b, insert: insert.slice(a, insert.length - b) });
  });
  return out;
}

/** @param {string} text @param {Change[]} changes */
export function applied(text, changes) {
  let out = "";
  let at = 0;
  for (const c of [...changes].sort((a, b) => a.from - b.from || a.to - b.to)) {
    out += text.slice(at, c.from) + c.insert;
    at = c.to;
  }
  return out + text.slice(at);
}

/**
 * Whether two states of a document differ in nothing but boundaries: every
 * other tag and the text are the same, white space counting as one space, and
 * every passage stands where the counted elements belong.
 * @param {Model} a @param {Model} b
 */
export function onlyBoundaries(a, b) {
  if (a.error || b.error) return false;
  const rest = (/** @type {Model} */ m) => {
    const parts = [];
    let gap = "";
    let at = 0;
    const flush = () => {
      if (gap) parts.push(gap.replace(/[\t\n\r ]+/g, " "));
      gap = "";
    };
    m.tokens.forEach((tok, i) => {
      gap += m.text.slice(at, tok.from);
      at = tok.to;
      const start = tok.kind === "end" ? m.match[i] : i;
      const n = m.node[start];
      if (n && ["start", "end", "empty"].includes(tok.kind) && isFrame(m, start) && !(n.index === start && n.level < 0)) return;
      flush();
      parts.push(m.text.slice(tok.from, tok.to));
    });
    gap += m.text.slice(at);
    flush();
    return parts;
  };
  const x = rest(a);
  const y = rest(b);
  return x.length === y.length && x.every((s, i) => s === y[i]);
}

/**
 * The parts of the document a person works through one at a time: each
 * passage of the outer level, and the text before, between or without them.
 * @param {Model} m
 * @returns {{ part: Node, node: Node | null, from: number, to: number }[]} node is null for text outside every outer passage
 */
export function sectionsOf(m) {
  const out = [];
  for (const part of m.parts) {
    const from = m.tokens[part.index].to;
    const to = m.tokens[m.match[part.index]].from;
    if (m.rules.levels.length === 1) {
      out.push({ part, node: part, from, to });
      continue;
    }
    let at = from;
    const loose = (/** @type {number} */ end) => {
      if (!noWord(m, at, end)) out.push({ part, node: null, from: at, to: end });
    };
    for (const n of part.children) {
      const span = spanOf(m, n);
      loose(span.from);
      out.push({ part, node: n, ...span });
      at = span.to;
    }
    loose(to);
  }
  return out;
}

/** Where the text of a word begins, as a place for the caret. @param {Model} m @param {number} pos the beginning of a word of itemsIn */
export function textPlace(m, pos) {
  const i = tokenAt(m.tokens, pos);
  return i >= 0 && m.tokens[i].from === pos ? m.tokens[i].to : pos;
}

/** @typedef {{ passage: Node | null, from: number, to: number, items: Item[], more: boolean }} Row */
/** The rows of a section: a passage of the innermost level each, and the text between them. @param {Model} m @param {{ node: Node | null, from: number, to: number }} section @param {number} limit the most words read in one row @returns {Row[]} */
export function rowsOf(m, section, limit) {
  /** @type {Row[]} */
  const rows = [];
  let at = section.from;
  const row = (/** @type {Node | null} */ passage, /** @type {number} */ from, /** @type {number} */ to) => ({ passage, from, to, ...itemsIn(m, from, to, limit) });
  const loose = (/** @type {number} */ to) => {
    const between = row(null, at, to);
    if (between.items.length) rows.push(between);
  };
  for (const n of section.node?.children ?? []) {
    const span = spanOf(m, n);
    loose(span.from);
    rows.push(row(n, m.tokens[n.index].to, m.tokens[m.match[n.index]].from));
    at = span.to;
  }
  loose(section.to);
  return rows;
}
