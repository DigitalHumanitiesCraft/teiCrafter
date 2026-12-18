// The word model of an edition whose every word is an element (the slot
// words): which element is a word and which a punctuation mark, the text of
// a word as it reads, and the word commands of the text view. A word is the
// outermost word element; one inside another is a part of it. Typing in a
// word keeps the reading attributes the edition names in step where they
// equalled the word's text, and changes no other byte. Every command reads
// the markup through the scanner of the library layer (TC-SEC-02) and
// returns its changes, in offsets of the text it was given, or the reason it
// writes nothing. Free of the DOM, so the unit tests run it as the page does.

import { decodeValue, escapeAttribute } from "./lib/escape.js";
import { readTag, referenceEnd } from "./lib/xmlscan.js";
import { t } from "./labels.js";

/**
 * @typedef {{
 *   element: string, punctuation?: string, readings?: string[], splitReset?: string[], firstChild?: string[],
 *   keep?: string[], join?: boolean,
 *   newId?: (context: { id: string, lineBreak: Record<string, string> | null, ids: string[], text: string, reserved: Reserved | null }) => string | null | false,
 *   breakInside?: boolean | { attribute: string, value: string },
 *   field?: { attribute: string, label: string },
 *   reserved?: { file: string, path: string[] },
 * }} WordsConfig the slot words of the edition
 * @typedef {Readonly<Record<string, number | readonly number[]>>} Reserved
 *   indices other files use, by a name the edition chooses, such as a zone
 * @typedef {{ value: Reserved | null, why: string }} ReservedRead
 *   the reserved indices as read beside the document, or why there are none
 * @typedef {import("./lib/xmlscan.js").Token} Token
 * @typedef {{ name: string, word: boolean, start: number, end: number, from: number, startTo: number, endFrom: number, to: number, textFrom: number, textTo: number }} Unit
 *   a word or a punctuation mark outside a word: the indices of its start and
 *   end token, the ends of its tags and the span of its visible characters
 *   (-1 without any)
 * @typedef {{ text: string, tokens: Token[], match: Int32Array, units: Unit[], config: WordsConfig, lineBreak: string, blocks: string[] }} Model
 * @typedef {{ from: number, to: number, insert: string }} Change
 * @typedef {{ changes: Change[], caret?: number } | { refused: string }} Outcome
 */

// A run of white space that holds a line end is the layout of the file, never text of a word.
const LAYOUT = /[ \t\r\n]*\n[ \t\r\n]*/g;
const NAMED = /** @type {Record<string, string>} */ ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" });

/** Character data as it reads: layout dropped, complete references resolved. @param {string} raw */
function readable(raw) {
  const s = raw.replace(LAYOUT, "");
  if (!s.includes("&")) return s;
  let out = "";
  let at = 0;
  for (let i = s.indexOf("&"); i >= 0; i = s.indexOf("&", i + 1)) {
    const { to } = referenceEnd(s, i);
    if (to < 0) continue;
    const ref = s.slice(i, to);
    const code = ref[1] === "#" ? (ref[2] === "x" ? Number.parseInt(ref.slice(3, -1), 16) : Number(ref.slice(2, -1))) : -1;
    out += s.slice(at, i) + (code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : (NAMED[ref.slice(1, -1)] ?? ref));
    at = to;
    i = to - 1;
  }
  return out + s.slice(at);
}

/** @param {Token | undefined} tok */
const isTag = (tok) => !!tok && (tok.kind === "start" || tok.kind === "end" || tok.kind === "empty");

/**
 * The word and punctuation units of a text from its tokens, in document
 * order, with the matching end of every start tag.
 * @param {string} text @param {Token[]} tokens tokens of the scanner, in order
 * @param {WordsConfig} config @param {{ lineBreak: string, blocks: string[] }} view the line-break element and the blocks of the text view
 * @returns {Model}
 */
export function wordModel(text, tokens, config, view) {
  const match = new Int32Array(tokens.length).fill(-1);
  /** @type {number[]} */
  const stack = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.kind === "start") stack.push(i);
    else if (tok.kind === "end") {
      const k = stack.findLastIndex((j) => tokens[j].name === tok.name);
      if (k < 0) continue;
      const j = stack[k];
      stack.length = k;
      match[j] = i;
      match[i] = j;
    }
  }
  /** @type {Unit[]} */
  const units = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const word = tok.name === config.element;
    if (tok.kind !== "start" || (!word && tok.name !== config.punctuation) || match[i] < 0) continue;
    const end = match[i];
    const span = textSpan(text, tokens, i, end);
    units.push({ name: tok.name, word, start: i, end, from: tok.from, startTo: tok.to, endFrom: tokens[end].from, to: tokens[end].to, ...span });
    // A word element inside a word is a part of it, and so is punctuation inside a word.
    i = end;
  }
  return { text, tokens, match, units, config, lineBreak: view.lineBreak, blocks: view.blocks };
}

/** The first and last visible character between two tokens. @param {string} text @param {Token[]} tokens @param {number} i @param {number} j */
function textSpan(text, tokens, i, j) {
  let textFrom = -1;
  let textTo = -1;
  for (let k = i; k < j; k++) {
    const a = tokens[k].to;
    const b = tokens[k + 1].from;
    const cdata = tokens[k].kind === "cdata";
    const raw = cdata ? text.slice(tokens[k].from + 9, tokens[k].to - 3) : text.slice(a, b);
    const base = cdata ? tokens[k].from + 9 : a;
    // A CDATA section is shown and not edited, so its characters are no place for the caret of a word.
    if (cdata) continue;
    const lead = /\S/.exec(raw);
    if (!lead) continue;
    if (textFrom < 0) textFrom = base + lead.index;
    textTo = base + raw.trimEnd().length;
  }
  return { textFrom, textTo };
}

/**
 * The text of the element between the tokens `i` and `j`, and its reading:
 * of an element that `firstChild` names only the first child counts, as an
 * abbreviation counts and its expansion does not.
 * @param {string} text @param {Token[]} tokens @param {number} i @param {number} j @param {WordsConfig} config
 */
export function elementText(text, tokens, i, j, config) {
  const first = config.firstChild ?? [];
  let all = "";
  let reading = "";
  // Per open element: its name, its element children so far, and whether it is a later child of a firstChild element.
  /** @type {{ name: string, children: number, later: boolean }[]} */
  const open = [];
  let later = 0;
  for (let k = i; k < j; k++) {
    const tok = tokens[k];
    if (k > i) {
      if (tok.kind === "start" || tok.kind === "empty") {
        const parent = open.at(-1);
        const isLater = !!parent && first.includes(parent.name) && ++parent.children > 1;
        if (tok.kind === "start") {
          open.push({ name: tok.name, children: 0, later: isLater });
          if (isLater) later++;
        }
      } else if (tok.kind === "end" && open.length) {
        if (open.pop()?.later) later--;
      }
    }
    const raw = tok.kind === "cdata" ? text.slice(tok.from + 9, tok.to - 3) : "";
    const piece = raw + readable(text.slice(tok.to, tokens[k + 1].from));
    all += piece;
    if (!later) reading += piece;
  }
  return { text: all.trim(), reading: reading.trim() };
}

/** The reading of an element written as a whole in a string, for the state after an edit. @param {string} source @param {WordsConfig} config @param {(text: string) => Token[]} tokensOf */
function readingOfSource(source, config, tokensOf) {
  const tokens = tokensOf(source);
  return tokens.length >= 2 ? elementText(source, tokens, 0, tokens.length - 1, config).reading : null;
}

/** The unit whose content holds `pos`, between its tags. @param {Model} model @param {number} pos */
export function unitAt(model, pos) {
  const { units } = model;
  let lo = 0;
  let hi = units.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (units[mid].endFrom < pos) lo = mid + 1;
    else hi = mid;
  }
  const u = units[lo];
  return u && u.startTo <= pos && pos <= u.endFrom ? u : null;
}

/** The units that overlap [from, to). @param {Model} model @param {number} from @param {number} to */
export function unitsIn(model, from, to) {
  return model.units.filter((u) => u.to > from && u.from < to);
}

/** The attributes of the start tag at `at` in order, each with its decoded value, or null where the scanner cannot read the tag. @param {string} text @param {number} at */
function attributesAt(text, at) {
  const { tag } = readTag(text, at);
  return tag ? tag.attributes.map((a) => ({ ...a, value: decodeValue(text.slice(a.valueFrom, a.valueTo)) })) : null;
}

/** The word as a refusal quotes it. @param {Model} model @param {Unit} u */
const quoted = (model, u) => t("words.quoted", { word: elementText(model.text, model.tokens, u.start, u.end, model.config).text });

/**
 * The changes that keep the reading attributes of the word elements around a
 * set of edits in step: an attribute that equalled the element's reading
 * before takes its reading after. Every word element holding all edits is
 * read, the word and a word inside it alike.
 * @param {Model} model @param {Unit} unit @param {Change[]} edits inside the content of the unit
 * @param {(text: string) => Token[]} tokensOf the scanner
 * @returns {Change[]}
 */
function inStep(model, unit, edits, tokensOf) {
  const { text, tokens, config } = model;
  const readings = config.readings ?? [];
  if (!readings.length) return [];
  const lo = Math.min(...edits.map((e) => e.from));
  const hi = Math.max(...edits.map((e) => e.to));
  /** @type {Change[]} */
  const out = [];
  for (let i = unit.start; i < unit.end; i++) {
    const tok = tokens[i];
    const j = model.match[i];
    if (tok.kind !== "start" || tok.name !== config.element || j < 0 || tok.to > lo || tokens[j].from < hi) continue;
    const attrs = attributesAt(text, tok.from);
    if (!attrs) continue;
    const before = elementText(text, tokens, i, j, config).reading;
    let source = "";
    let at = tok.from;
    for (const e of [...edits].sort((a, b) => a.from - b.from)) {
      source += text.slice(at, e.from) + e.insert;
      at = e.to;
    }
    source += text.slice(at, tokens[j].to);
    const after = readingOfSource(source, config, tokensOf);
    if (after === null || after === before) continue;
    for (const a of attrs) {
      if (!readings.includes(a.name) || a.value !== before) continue;
      out.push({ from: a.valueFrom, to: a.valueTo, insert: escapeAttribute(after, a.quote) });
    }
  }
  return out;
}

/**
 * Checks edits of the text view against the word model and adds the changes
 * that keep readings in step. An edit lies inside the content of one word or
 * punctuation mark, or touches none; text is written only into a word or a
 * punctuation mark, never beside them, a word keeps a character, and white
 * space typed into a word is refused, since a space splits it.
 * @param {Model} model @param {Change[]} edits in offsets of the model's text, as escaped for the document
 * @param {(text: string) => Token[]} tokensOf
 * @returns {Outcome}
 */
export function settle(model, edits, tokensOf) {
  /** @type {Map<Unit, Change[]>} */
  const byUnit = new Map();
  for (const e of edits) {
    const u = unitAt(model, e.from);
    // Typed text arrives escaped, so a "<" in an insertion opens markup the view writes, such as a line break, whose white space is no space of the word.
    const typed = e.insert.replace(/<[^>]*>/g, "");
    if (u && e.to <= u.endFrom) {
      if (/[ \t\r\n]/.test(typed)) return { refused: t("words.space") };
      byUnit.set(u, [...(byUnit.get(u) ?? []), e]);
      continue;
    }
    if (model.units.some((x) => (e.to > e.from ? x.from < e.to && e.from < x.to : x.from < e.from && e.from < x.to))) return { refused: t("words.across") };
    if (typed.replace(/[ \t\r\n]/g, "")) return { refused: t("words.noWord") };
    if (e.insert) return { refused: t("words.space") };
  }
  /** @type {Change[]} */
  const extra = [];
  for (const [u, list] of byUnit) {
    const { text } = model;
    let source = "";
    let at = u.from;
    for (const e of [...list].sort((a, b) => a.from - b.from)) {
      source += text.slice(at, e.from) + e.insert;
      at = e.to;
    }
    source += text.slice(at, u.to);
    const after = tokensOf(source);
    if (after.length >= 2 && !elementText(source, after, 0, after.length - 1, model.config).text) {
      return { refused: t(u.word ? "words.empty" : "words.emptyMark", { word: quoted(model, u) }) };
    }
    if (u.word) extra.push(...inStep(model, u, list, tokensOf));
  }
  return { changes: extra };
}

/** Every xml:id of the document, read through the scanner, so one written in a comment does not count. @param {string} text @param {(text: string) => Token[]} tokensOf */
function idsOf(text, tokensOf) {
  /** @type {string[]} */
  const out = [];
  for (const tok of tokensOf(text)) {
    if (tok.kind !== "start" && tok.kind !== "empty") continue;
    if (!text.slice(tok.from, tok.to).includes("xml:id")) continue;
    const id = attributesAt(text, tok.from)?.find((a) => a.name === "xml:id");
    if (id) out.push(id.value);
  }
  return out;
}

/** Whether an attribute of the document points to the identifier `id` with a pointer "#id". @param {Model} model @param {string} id */
function pointedTo(model, id) {
  const { text, tokens } = model;
  for (const tok of tokens) {
    if (tok.kind !== "start" && tok.kind !== "empty") continue;
    if (!text.slice(tok.from, tok.to).includes(`#${id}`)) continue;
    if (attributesAt(text, tok.from)?.some((x) => x.value.split(/\s+/).includes(`#${id}`))) return true;
  }
  return false;
}

/** The line break element that stands last before `pos` in the text, with its attributes, or null. @param {Model} model @param {number} pos */
function lineBreakBefore(model, pos) {
  for (let i = model.tokens.length - 1; i >= 0; i--) {
    const tok = model.tokens[i];
    if (tok.from >= pos || tok.name !== model.lineBreak || (tok.kind !== "start" && tok.kind !== "empty")) continue;
    const attrs = attributesAt(model.text, tok.from);
    return attrs ? Object.fromEntries(attrs.map((a) => [a.name, a.value])) : null;
  }
  return null;
}

/** Whether a position lies inside an element within a unit, so that a split there would cut it. @param {Model} model @param {Unit} u @param {number} pos */
function insidePart(model, u, pos) {
  let depth = 0;
  for (let i = u.start + 1; i < u.end && model.tokens[i].from < pos; i++) {
    const tok = model.tokens[i];
    if (tok.to > pos) return true;
    if (tok.kind === "start") depth++;
    else if (tok.kind === "end") depth--;
  }
  return depth > 0;
}

/** The largest file of reserved indices that is read, in characters. */
export const RESERVED_LIMIT = 4 * 1024 * 1024;

/**
 * The reserved indices in a JSON text beside the document, at the path the
 * edition names (`words.reserved`): an object of names to whole numbers of at
 * least 0, or to lists of them. Anything else, a text above the size limit
 * and a path the text does not hold give no value and the reason, since an
 * identifier minted from a value of another shape could already be in use.
 * The value has no prototype, so a name such as "constructor" reads as no
 * entry.
 * @param {string} text @param {string[]} path
 * @returns {ReservedRead}
 */
export function readReserved(text, path) {
  const none = (/** @type {string} */ why) => ({ value: null, why });
  if (text.length > RESERVED_LIMIT) return none(t("words.reservedLarge", { size: String(Math.ceil(text.length / 1024 / 1024)), limit: String(RESERVED_LIMIT / 1024 / 1024) }));
  /** @type {unknown} */
  let at;
  try {
    at = JSON.parse(text);
  } catch {
    return none(t("words.reservedJson"));
  }
  for (const key of path) {
    if (!at || typeof at !== "object" || Array.isArray(at) || !Object.hasOwn(at, key)) return none(t("words.reservedPath", { path: path.join(".") }));
    at = /** @type {Record<string, unknown>} */ (at)[key];
  }
  if (!at || typeof at !== "object" || Array.isArray(at)) return none(t("words.reservedShape", { path: path.join(".") }));
  const whole = (/** @type {unknown} */ n) => Number.isSafeInteger(n) && /** @type {number} */ (n) >= 0;
  /** @type {Record<string, number | readonly number[]>} */
  const value = Object.create(null);
  for (const [name, entry] of Object.entries(at)) {
    if (whole(entry)) value[name] = /** @type {number} */ (entry);
    else if (Array.isArray(entry) && entry.every(whole)) value[name] = Object.freeze([...entry]);
    else return none(t("words.reservedEntry", { name, path: path.join(".") }));
  }
  return { value: Object.freeze(value), why: "" };
}

/**
 * Splits the word whose text holds `at` into two: the first keeps its start
 * tag, the second receives every attribute the word carried, its reading
 * attributes with its own reading and, where the word had an identifier, one
 * from the edition's function or none. The function learns the indices other
 * files reserve, or null where none were read, and returns false where it
 * cannot give an identifier known to be free, which refuses the split. Each part takes its own text as its
 * reading, so a reading that differs from the word refuses the split. The attributes of the new tag keep the
 * order and quotes of the old.
 * @param {Model} model @param {number} at @param {string} separator what the editor writes between the two, as the file lays out its words
 * @param {(text: string) => Token[]} tokensOf
 * @param {ReservedRead} [reserved] the indices other files reserve, as read beside the document
 * @returns {Outcome}
 */
export function split(model, at, separator, tokensOf, reserved = { value: null, why: "" }) {
  const u = unitAt(model, at);
  if (!u || !u.word) return { refused: t("words.noWord") };
  if (at <= u.textFrom || at >= u.textTo) return { refused: t("words.edge") };
  if (insidePart(model, u, at)) return { refused: t("words.splitPart", { word: quoted(model, u) }) };
  const { text, config } = model;
  const attrs = attributesAt(text, u.from);
  if (!attrs) return { refused: t("words.unreadable", { word: quoted(model, u) }) };
  const firstSource = text.slice(u.from, at) + text.slice(u.endFrom, u.to);
  const secondSource = text.slice(u.from, u.startTo) + text.slice(at, u.to);
  const first = readingOfSource(firstSource, config, tokensOf) ?? "";
  const second = readingOfSource(secondSource, config, tokensOf) ?? "";
  if (!first || !second) return { refused: t("words.edge") };
  const readings = config.readings ?? [];
  const splitReset = config.splitReset ?? [];
  // A reading that differs from the word cannot be divided with it, unless splitReset resets it to each part's text.
  const whole = elementText(text, model.tokens, u.start, u.end, config).reading;
  const apart = attrs.find((a) => readings.includes(a.name) && !splitReset.includes(a.name) && a.value !== whole);
  if (apart) return { refused: t("words.splitApart", { word: quoted(model, u), name: apart.name, value: apart.value }) };
  const id = attrs.find((a) => a.name === "xml:id");
  const newId = id && config.newId ? config.newId({ id: id.value, lineBreak: lineBreakBefore(model, at), ids: idsOf(text, tokensOf), text, reserved: reserved.value }) : null;
  if (newId === false) return { refused: [t("words.noFreeId", { word: quoted(model, u) }), reserved.value ? "" : reserved.why].filter(Boolean).join(" ") };
  const kept = attrs.flatMap((a) => {
    if (readings.includes(a.name) || splitReset.includes(a.name)) return [` ${a.name}=${a.quote}${escapeAttribute(second, a.quote)}${a.quote}`];
    if (a.name === "xml:id") return newId ? [` ${a.name}=${a.quote}${escapeAttribute(newId, a.quote)}${a.quote}`] : [];
    return [` ${text.slice(a.nameFrom, a.valueTo + 1)}`];
  });
  const firstChanges = attrs.flatMap((a) => {
    if (splitReset.includes(a.name)) return a.value !== first ? [{ from: a.valueFrom, to: a.valueTo, insert: escapeAttribute(first, a.quote) }] : [];
    if (readings.includes(a.name) && a.value === whole && first !== whole) return [{ from: a.valueFrom, to: a.valueTo, insert: escapeAttribute(first, a.quote) }];
    return [];
  });
  const element = text.slice(u.from + 1, u.from + 1 + model.tokens[u.start].name.length);
  const insert = `</${element}>${separator}<${element}${kept.join("")}>`;
  return { changes: [{ from: at, to: at, insert }, ...firstChanges], caret: at };
}

/**
 * Joins a word with the word before it (`back`) or after it, where only
 * white space and at most one empty line break element stand between them,
 * so both share every enclosing element. The line break moves into the
 * joined word. Each reading attribute of the first word is joined with the
 * second word's, in step or not, as a reading of the original spelling needs;
 * a reading only the second carries, another attribute of the second that
 * the first does not share, and an identifier of the second the document
 * points to refuse the join, since they would be lost.
 * @param {Model} model @param {Unit} unit @param {boolean} back @param {(text: string) => Token[]} tokensOf
 * @returns {Outcome | null} null where no word stands on that side
 */
export function join(model, unit, back, tokensOf) {
  const words = model.units;
  const k = words.indexOf(unit);
  const other = back ? words[k - 1] : words[k + 1];
  if (!other) return null;
  const [a, b] = back ? [other, unit] : [unit, other];
  const { text, tokens, config } = model;
  const refuse = (/** @type {string} */ why) => ({ refused: t("words.joinRefused", { a: quoted(model, a), b: quoted(model, b), why }) });
  // Across a block, as at the start of a paragraph, the keys do what they do without the word model.
  for (let i = a.end + 1; i < b.start; i++) if (isTag(tokens[i]) && model.blocks.includes(tokens[i].name)) return null;
  if (!a.word || !b.word) return refuse(t("words.whyPunctuation"));
  let between = "";
  let breaks = 0;
  for (let i = a.end + 1; i < b.start; i++) {
    const tok = tokens[i];
    const gap = text.slice(tokens[i - 1].to, tok.from);
    if (gap.trim()) return refuse(t("words.whyText"));
    if (tok.kind === "comment" || tok.kind === "pi" || tok.kind === "cdata") return refuse(t("words.whyQuiet"));
    const empty = tok.kind === "empty" || (tok.kind === "start" && model.match[i] === i + 1 && tokens[i + 1].from === tok.to);
    if (tok.name === model.lineBreak && empty) {
      if (++breaks > 1) return refuse(t("words.whyBreaks"));
      const to = tok.kind === "empty" ? tok.to : tokens[i + 1].to;
      between = text.slice(tok.from, to);
      if (tok.kind === "start") i++;
      continue;
    }
    return refuse(t("words.whyElement", { name: tok.name }));
  }
  if (text.slice(tokens[b.start - 1].to, b.from).trim()) return refuse(t("words.whyText"));
  const aAttrs = attributesAt(text, a.from);
  const bAttrs = attributesAt(text, b.from);
  if (!aAttrs || !bAttrs) return { refused: t("words.unreadable", { word: quoted(model, aAttrs ? b : a) }) };
  const readings = config.readings ?? [];
  const joinedAttrs = [...new Set([...readings, ...(config.splitReset ?? [])])];
  const lost = joinedAttrs.filter((r) => !aAttrs.some((x) => x.name === r) && bAttrs.some((x) => x.name === r));
  if (lost.length) return refuse(t("words.whyLost", { b: quoted(model, b), names: lost.join(", ") }));
  // The identifier of the second word goes with it, so a word the document points to stays.
  const bId = bAttrs.find((x) => x.name === "xml:id")?.value;
  if (bId && pointedTo(model, bId)) return refuse(t("words.whyPointed", { b: quoted(model, b), id: bId }));
  // Any other attribute of the second word would be lost unless the first carries the same value.
  const unshared = bAttrs.find((y) => y.name !== "xml:id" && !joinedAttrs.includes(y.name) && aAttrs.find((x) => x.name === y.name)?.value !== y.value);
  if (unshared) return refuse(t("words.whyAttribute", { b: quoted(model, b), name: unshared.name, value: unshared.value }));
  const aReading = elementText(text, tokens, a.start, a.end, config).reading;
  const bReading = elementText(text, tokens, b.start, b.end, config).reading;
  const joined = readingOfSource(text.slice(a.from, a.endFrom) + between + text.slice(b.startTo, b.to), config, tokensOf) ?? aReading + bReading;
  /** @type {Change[]} */
  const changes = [{ from: a.endFrom, to: b.startTo, insert: between }];
  for (const x of aAttrs) {
    if (!joinedAttrs.includes(x.name)) continue;
    const own = bAttrs.find((y) => y.name === x.name)?.value ?? bReading;
    // In step on both sides the reading is the joined text, which a line break inside the word does not split.
    const value = x.value === aReading && own === bReading ? joined : x.value + own;
    if (value !== x.value) changes.push({ from: x.valueFrom, to: x.valueTo, insert: escapeAttribute(value, x.quote) });
  }
  return { changes, caret: a.endFrom };
}

/**
 * Deletes whole words and punctuation marks selected in [from, to): the
 * units from the first to the last, with what stands between them, and the
 * white space before them, or after them where none stands before. Refused
 * where a unit is cut, where the range would cut an element or take an
 * element the edition keeps, such as a line break, and where it would leave
 * an element that is no block without a word.
 * @param {Model} model @param {number} from @param {number} to
 * @returns {Outcome | null} null where the range holds no unit
 */
export function remove(model, from, to) {
  const units = unitsIn(model, from, to);
  if (!units.length) return null;
  if (units.some((u) => u.textFrom >= 0 && (u.textFrom < from || u.textTo > to))) return { refused: t("words.partial") };
  const { text, tokens, config } = model;
  const first = units[0];
  const last = /** @type {Unit} */ (units.at(-1));
  const keep = config.keep ?? [model.lineBreak];
  /** @type {Token[]} */
  const open = [];
  for (let i = first.start; i <= last.end; i++) {
    const tok = tokens[i];
    if (tok.kind === "comment" || tok.kind === "pi" || tok.kind === "cdata") return { refused: t("words.kept", { word: quoted(model, first), name: tok.kind }) };
    if (!isTag(tok)) continue;
    if (keep.includes(tok.name) && tok.kind !== "end") return { refused: t("words.kept", { word: quoted(model, units.find((u) => u.from <= tok.from && tok.to <= u.to) ?? first), name: tok.name }) };
    if (tok.kind === "start") open.push(tok);
    else if (tok.kind === "end") {
      if (!open.length) return { refused: t("words.cut", { name: tok.name }) };
      open.pop();
    }
  }
  if (open.length) return { refused: t("words.cut", { name: open[0].name }) };
  // The element around the range that is no block must keep a word or a punctuation mark.
  let depth = 0;
  for (let i = first.start - 1; i >= 0; i--) {
    const tok = tokens[i];
    if (tok.kind === "end") depth++;
    else if (tok.kind === "start" && depth) depth--;
    else if (tok.kind === "start") {
      if (model.blocks.includes(tok.name)) break;
      const end = model.match[i];
      const others = model.units.some((u) => !units.includes(u) && u.from > tok.from && (end < 0 || u.to <= tokens[end].to));
      if (!others && end >= 0) return { refused: t("words.onlyWord", { word: quoted(model, first), name: tok.name }) };
      break;
    }
  }
  let a = first.from;
  let b = last.to;
  while (a > 0 && /[ \t\r\n]/.test(text[a - 1])) a--;
  let c = b;
  while (c < text.length && /[ \t]/.test(text[c])) c++;
  // A word that starts its source line takes the space after it, so the line keeps its break and indentation.
  if (a === first.from || (/\n/.test(text.slice(a, first.from)) && c > b && c < text.length && !/[\r\n]/.test(text[c]))) {
    a = first.from;
    b = c;
  }
  return { changes: [{ from: a, to: b, insert: "" }], caret: a };
}

/**
 * Where Enter writes a line break element for a caret at `pos`: before the
 * start tag of a word or punctuation mark whose text begins there, after the
 * end tag of one whose text ends there, at the caret inside a word's text,
 * or null beside no unit. Right beside a line break inside the word the edge
 * is "break": the word already breaks there, and a second break would leave
 * an empty line.
 * @param {Model} model @param {number} pos
 * @returns {{ at: number, edge: "before" | "after" | "inside" | "break" } | null}
 */
export function lineBreakPlace(model, pos) {
  const u = unitAt(model, pos);
  if (!u || u.textFrom < 0) return null;
  if (pos <= u.textFrom) return { at: u.from, edge: "before" };
  if (pos >= u.textTo) return { at: u.to, edge: "after" };
  for (let i = u.start + 1; i < u.end; i++) {
    const tok = model.tokens[i];
    // The line break may be written empty or as a start tag with its end tag.
    if (tok.name === model.lineBreak && isTag(tok) && (tok.from === pos || tok.to === pos)) return { at: pos, edge: "break" };
  }
  return { at: pos, edge: "inside" };
}

/**
 * Whether the element closed by the end tag at index `i` joins the text after
 * it, or the element opened at `i` the text before it, by its @join: right
 * and both join after, left and both before, overlap on either side.
 * @param {string} text @param {Token[]} tokens @param {Int32Array} match @param {number} i @param {boolean} after
 */
export function joins(text, tokens, match, i, after) {
  const start = tokens[i].kind === "end" ? match[i] : i;
  if (start < 0) return false;
  const value = attributesAt(text, tokens[start].from)?.find((a) => a.name === "join")?.value ?? "";
  return value === "both" || value === "overlap" || value === (after ? "right" : "left");
}
