// The word model of an edition whose every word is an element (the slot
// words): which element is a word and which a punctuation mark, the text of
// a word as it reads, windowed O(1) lookup helpers and the word commands of
// the text view. A word is the outermost word element; one inside another is
// a part of it. Typing in a word keeps the reading attributes the edition
// names in step where they equalled the word's text, and changes no other
// byte. Every command reads the markup through the scanner of the library
// layer (TC-SEC-02) and returns its changes, in offsets of the text it was
// given, or the reason it writes nothing, in human labels and never raw tags.
// Free of the DOM, so the unit tests run it as the page does.

import { decodeValue, escapeAttribute } from "./lib/escape.js";
import { spellLetters } from "./lib/letters.js";
import { readTag, referenceEnd, scan } from "./lib/xmlscan.js";
import { t } from "./labels.js";

/**
 * @typedef {{
 *   element: string, punctuation?: string, readings?: string[], splitReset?: string[], splitKeep?: string[], firstChild?: string[],
 *   keep?: string[], join?: boolean,
 *   newId?: (context: { id: string, lineBreak: Record<string, string> | null, ids: string[], text: string, reserved: Reserved | null }) => string | null | false,
 *   newBreakId?: WordsConfig["newId"],
 *   breakInside?: boolean | { attribute: string, value: string },
 *   field?: { attribute: string, label: string },
 *   normalised?: { attribute: string, letters?: Record<string, string>, except?: string[] },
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
 * @typedef {{ lineBreak: string, blocks: string[], root?: string, pageBreak?: string, columnBreak?: string, numbered?: boolean, labels?: Record<string, string>, marks?: Record<string, string> | null, titleOf?: (name: string, attrs: string) => string }} WordView
 * @typedef {{ text: string, tokens: Token[], match: Int32Array, units: Unit[], config: WordsConfig, lineBreak: string, blocks: string[], root?: string, pageBreak?: string, columnBreak?: string, numbered?: boolean, labels?: Record<string, string>, marks?: Record<string, string> | null, titleOf?: (name: string, attrs: string) => string }} Model
 *   `titleOf` gives the name the edition's registry has for an element, by the text of its tag after the name
 * @typedef {{ from: number, to: number, insert: string }} Change
 * @typedef {{ changes: Change[], caret?: number, note?: string } | { refused: string }} Outcome
 *   `note` says what the person cannot see in the text, as a reading that no longer equals it
 * @typedef {{ length: number, sliceString(from: number, to: number): string }} TextLike
 */

// A run of white space that holds a line end is the layout of the file, never text of a word.
const LAYOUT = /[ \t\r\n]*\n[ \t\r\n]*/g;
const NAMED = /** @type {Record<string, string>} */ ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" });
const QUIET_MARKS = /** @type {const} */ ([["<!--", "-->"], ["<![CDATA[", "]]>"], ["<?", "?>"]]);
const QUIET_REACH = 65536;

/** Returned by a windowed search when it reached the window's edge and needs a larger slice. */
export const MORE = Symbol("more");
/** Returned by unitAroundIn when only the backward side of the window needs to grow. */
const MORE_BACK = Symbol("more-back");
/** Returned when a backward search hits an ambiguous closing marker before QUIET_REACH. */
export const UNSURE = Symbol("unsure");

/**
 * Runs `fn` on an expanding window of `doc` around [from, to] (2 KiB -> 8 KiB
 * -> 32 KiB -> 64 KiB -> full document or `limit`) while `fn` returns MORE.
 * @template T
 * @param {TextLike} doc @param {number} from @param {number} to
 * @param {(text: string, base: number, partial: boolean) => T | typeof MORE} fn
 * @param {number} [limit]
 * @returns {T | null}
 */
export function windowed(doc, from, to, fn, limit = Infinity, initial = 2048) {
  const lo = Math.max(0, Math.min(from, to));
  const hi = Math.min(doc.length, Math.max(from, to));
  for (let size = initial; ; size *= 4) {
    const reach = Math.min(size, limit);
    const a = Math.max(0, lo - reach);
    const b = Math.min(doc.length, hi + reach);
    const partial = a > 0 || b < doc.length;
    const r = fn(doc.sliceString(a, b), a, partial);
    if (r !== MORE) return r;
    if (!partial || reach >= limit) return null;
  }
}

/** Wraps a string as a TextLike for callers that pass a string. @param {string} text @returns {TextLike} */
export const asTextLike = (text) => ({ length: text.length, sliceString: (a, b) => text.slice(a, b) });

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
 * Resolves an XML element name to a plain-language human label, never raw
 * `<name>` syntax. Uses edition labels, textView marks, structural names,
 * and falls back to `other`, the generic mark label.
 * @param {Pick<Model, "config" | "lineBreak" | "pageBreak" | "columnBreak" | "labels" | "marks">} view
 * @param {string} name @param {string} [other]
 */
export function elementLabel(view, name, other = t("words.labelMark")) {
  if (name === "comment" || name === "pi" || name === "cdata") return t(`textview.quiet.${name}`);
  const explicit = view.labels?.[name] ?? view.marks?.[name];
  if (explicit) return t("common.quoted", { text: explicit });
  if (name === view.lineBreak) return t("common.quoted", { text: t("words.labelLineBreak") });
  if (view.pageBreak && name === view.pageBreak) return t("common.quoted", { text: t("words.labelPageBreak") });
  if (view.columnBreak && name === view.columnBreak) return t("common.quoted", { text: t("words.labelColumnBreak") });
  if (view.config?.element && name === view.config.element) return t("common.quoted", { text: t("words.labelWord") });
  if (view.config?.punctuation && name === view.config.punctuation) return t("common.quoted", { text: t("words.labelPunctuation") });
  return t("common.quoted", { text: other });
}

/**
 * A kept element as a refusal names it: by the label of the edition, else by
 * its element name, since a note or an anchor in a word is no mark.
 * @param {Model} model @param {string} source the text the token stands in @param {Token} tok a start tag or an empty element
 */
function keptLabel(model, source, tok) {
  const title = model.titleOf?.(tok.name, source.slice(tok.from + 1 + tok.name.length, tok.to - (tok.kind === "empty" ? 2 : 1)));
  return title ? t("common.quoted", { text: title }) : elementLabel(model, tok.name, tok.name);
}

/**
 * Streams character data and markup tokens over `[start, limit)` through
 * `scan` of lib/xmlscan.js in growing chunks so local searches stop early.
 * @param {string} text @param {number} start @param {number} limit
 * @returns {Generator<{ kind: "text" | import("./lib/xmlscan.js").Kind, from: number, to: number, name: string }>}
 */
function* scanRange(text, start, limit) {
  let pos = start;
  let textFrom = start;
  let size = Math.min(4096, limit - start);
  while (pos < limit) {
    const end = Math.min(limit, pos + size);
    const slice = pos === 0 && end === text.length ? text : text.slice(pos, end);
    const s = scan(slice);
    for (const tok of s.tokens) {
      const tFrom = pos + tok.from;
      const tTo = pos + tok.to;
      if (tFrom > textFrom) yield { kind: "text", from: textFrom, to: tFrom, name: "" };
      yield { kind: tok.kind, from: tFrom, to: tTo, name: tok.name };
      textFrom = tTo;
    }
    if (!s.error) {
      pos = end;
      size = Math.min(size * 16, limit - pos);
      continue;
    }
    const errAt = pos + s.error.at;
    const gt = text.indexOf(">", errAt);
    if (end < limit && (/is not closed$/.test(s.error.reason) || gt < 0 || gt >= end || errAt + 16 >= end)) {
      pos = textFrom;
      size = Math.min(Math.max(size * 16, 65536), limit - pos);
      continue;
    }
    if (/is not closed$/.test(s.error.reason)) {
      const kind = text.startsWith("<!--", errAt) ? "comment" : text.startsWith("<![CDATA[", errAt) ? "cdata" : text.startsWith("<?", errAt) ? "pi" : text.startsWith("<!DOCTYPE", errAt) ? "doctype" : "";
      if (kind) {
        if (errAt > textFrom) yield { kind: "text", from: textFrom, to: errAt, name: "" };
        yield { kind, from: errAt, to: limit, name: "" };
        return;
      }
    }
    // Advance past the opening `<` of the broken construct rather than `errAt`
    // (which can sit on the next tag's `<`, such as `</w>` after `<lkkes</w>`).
    const bad = text.indexOf("<", textFrom);
    pos = bad >= 0 && bad <= errAt ? bad + 1 : errAt + 1;
  }
  if (limit > textFrom) yield { kind: "text", from: textFrom, to: limit, name: "" };
}

/** The literal character data inside a CDATA token. @param {string} text @param {{ from: number, to: number }} tok */
const cdataText = (text, tok) => text.slice(tok.from + 9, tok.to - tok.from >= 12 && text.endsWith("]]>", tok.to) ? tok.to - 3 : tok.to);

/**
 * The tag that begins at `at`, read through the scanner, or null.
 * @param {string} text @param {number} at
 * @returns {{ from: number, to: number, name: string, kind: "start" | "end" | "empty" } | null}
 */
function tagAt(text, at) {
  if (text.charCodeAt(at) !== 60) return null;
  const next = text.charCodeAt(at + 1);
  if (next === 47) {
    const gt = text.indexOf(">", at + 2);
    if (gt < 0) return null;
    const s = scan(text.slice(at, gt + 1));
    const tok = s.tokens[0];
    return tok && tok.kind === "end" && tok.from === 0 ? { from: at, to: at + tok.to, name: tok.name, kind: "end" } : null;
  }
  if (next === 33 || next === 63) return null;
  const { tag } = readTag(text, at);
  return tag ? { from: tag.from, to: tag.to, name: tag.name, kind: tag.empty ? "empty" : "start" } : null;
}

/**
 * Comments, CDATA sections, processing instructions and doctypes before `pos`,
 * so backward walks never mistake markup written inside one for real tags.
 * @param {string} text @param {number} pos @param {boolean} partial
 * @returns {{ inside: (at: number) => boolean, unsure: number } | null}
 */
export function quietBefore(text, pos, partial) {
  if (!QUIET_MARKS.some(([open, close]) => text.lastIndexOf(open, pos) >= 0 || (partial && text.lastIndexOf(close, pos) >= 0))) return null;
  /** @type {[number, number][]} */
  const ranges = [];
  let i = 0;
  if (partial) {
    for (const [open, close] of QUIET_MARKS) {
      const c = text.indexOf(close);
      const o = text.indexOf(open);
      if (c >= 0 && c < pos && (o < 0 || c < o)) i = Math.max(i, c + close.length);
    }
    if (i && text.length < QUIET_REACH) ranges.push([0, i]);
  }
  const unsure = ranges.length ? 0 : i;
  for (const tok of scanRange(text, i, text.length)) {
    if (tok.from >= pos) break;
    if (tok.kind === "comment" || tok.kind === "cdata" || tok.kind === "pi" || tok.kind === "doctype") ranges.push([tok.from, tok.to]);
  }
  return ranges.length || unsure ? { inside: (/** @type {number} */ at) => ranges.some(([a, b]) => a <= at && at < b), unsure } : null;
}

/**
 * The word and punctuation units of a text from its tokens, in document
 * order, with the matching end of every start tag.
 * @param {string} text @param {Token[]} tokens tokens of the scanner, in order
 * @param {WordsConfig} config @param {WordView} view the line-break element and the blocks of the text view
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
  return {
    text,
    tokens,
    match,
    units,
    config,
    lineBreak: view.lineBreak,
    blocks: view.blocks,
    ...(view.root ? { root: view.root } : {}),
    ...(view.pageBreak ? { pageBreak: view.pageBreak } : {}),
    ...(view.columnBreak ? { columnBreak: view.columnBreak } : {}),
    ...(view.numbered !== undefined ? { numbered: view.numbered } : {}),
    ...(view.labels ? { labels: view.labels } : {}),
    ...(view.marks ? { marks: view.marks } : {}),
    ...(view.titleOf ? { titleOf: view.titleOf } : {}),
  };
}

/** The first and last visible character between two tokens. @param {string} text @param {Token[]} tokens @param {number} i @param {number} j */
function textSpan(text, tokens, i, j) {
  let textFrom = -1;
  let textTo = -1;
  for (let k = i; k < j; k++) {
    const a = tokens[k].to;
    const b = tokens[k + 1].from;
    const cdata = tokens[k].kind === "cdata";
    // A CDATA section is shown and not edited, so its characters are no place for the caret of a word.
    if (cdata) continue;
    const raw = text.slice(a, b);
    const lead = /\S/.exec(raw);
    if (!lead) continue;
    if (textFrom < 0) textFrom = a + lead.index;
    textTo = a + raw.trimEnd().length;
  }
  return { textFrom, textTo };
}

/**
 * Reads a single word or punctuation unit starting at `from` in `text`, or
 * null where none starts there, or MORE when its end tag lies beyond `text`.
 * @param {string} text @param {number} from @param {WordsConfig} config
 * @returns {Unit | null | typeof MORE}
 */
function readUnitAt(text, from, config, partialAhead = false) {
  const start = tagAt(text, from);
  if (!start) {
    if (partialAhead && text.charCodeAt(from) === 60 && /[A-Za-z_:]/.test(text[from + 1] ?? "") && /is not closed$/.test(readTag(text, from).error?.reason ?? "")) return MORE;
    return null;
  }
  if (start.kind !== "start") return null;
  const word = start.name === config.element;
  if (!word && start.name !== config.punctuation) return null;
  let depth = 0;
  let textFrom = -1;
  let textTo = -1;
  for (const tok of scanRange(text, start.to, text.length)) {
    if (tok.kind === "text") {
      const raw = text.slice(tok.from, tok.to);
      const lead = /\S/.exec(raw);
      if (lead) {
        if (textFrom < 0) textFrom = tok.from + lead.index;
        textTo = tok.from + raw.trimEnd().length;
      }
      continue;
    }
    if (tok.kind === "start" && tok.name === start.name) depth++;
    else if (tok.kind === "end" && tok.name === start.name && depth-- === 0) {
      return { name: start.name, word, start: 0, end: 0, from, startTo: start.to, endFrom: tok.from, to: tok.to, textFrom, textTo };
    }
  }
  return MORE;
}

/** Shifts a Unit from window offsets to document offsets. @param {Unit} u @param {number} base @returns {Unit} */
const shiftUnit = (u, base) => ({
  ...u,
  from: u.from + base,
  startTo: u.startTo + base,
  endFrom: u.endFrom + base,
  to: u.to + base,
  textFrom: u.textFrom < 0 ? -1 : u.textFrom + base,
  textTo: u.textTo < 0 ? -1 : u.textTo + base,
});

/**
 * Finds the outermost word or punctuation unit around `pos` in a window `text`.
 * With `includeTags`, a position at or inside the start/end tag matches too.
 * @param {string} text @param {number} pos @param {WordsConfig} config @param {WordView} view @param {boolean} partial @param {boolean} [includeTags]
 * @returns {Unit | null | typeof MORE}
 */
function unitAroundIn(text, pos, config, view, partialBack, partialAhead, includeTags = false) {
  // A block ends the search for a word around it, except one the edition keeps in words, as a note at the start of a word.
  const blocks = (view.blocks ?? []).filter((name) => !config.keep?.includes(name));
  const root = view.root ?? "body";
  const isTarget = (/** @type {string} */ name) => name === config.element || (!!config.punctuation && name === config.punctuation);
  const quiet = quietBefore(text, pos, partialBack);
  if (quiet && quiet.inside(pos)) return null;
  if (quiet && pos < quiet.unsure) return partialBack ? MORE_BACK : null;
  // When includeTags is true, check a start tag beginning right at `pos`.
  if (includeTags && text.charCodeAt(pos) === 60) {
    const rightHere = readUnitAt(text, pos, config, partialAhead);
    if (rightHere === MORE) return partialAhead ? MORE : null;
    if (rightHere) {
      // Make sure it is not nested inside an outer word element.
      const outer = unitAroundIn(text, pos, config, view, partialBack, partialAhead, false);
      if (outer === MORE || outer === MORE_BACK) return outer;
      return outer ?? rightHere;
    }
  }
  /** @type {Map<string, number>} */
  const depths = new Map();
  /** @type {Map<string, number>} */
  const blockDepths = new Map();
  let outer = -1;
  let block = false;
  let at = text.lastIndexOf("<", includeTags ? pos : pos - 1);
  for (; at >= 0; at = at > 0 ? text.lastIndexOf("<", at - 1) : -1) {
    if (quiet && quiet.inside(at)) continue;
    if (quiet && at < quiet.unsure) return partialBack ? MORE_BACK : null;
    const tok = tagAt(text, at);
    if (!tok) {
      if (partialAhead && text.charCodeAt(at) === 60 && /[A-Za-z_:]/.test(text[at + 1] ?? "") && /is not closed$/.test(readTag(text, at).error?.reason ?? "")) return MORE;
      continue;
    }
    if (!includeTags && tok.to > pos) continue;
    if (isTarget(tok.name) && tok.kind !== "empty") {
      const d = depths.get(tok.name) ?? 0;
      if (tok.kind === "end") {
        // When includeTags is true and pos lies inside this end tag (at < pos < tok.to), it closes our own unit!
        if (includeTags && tok.from <= pos && pos < tok.to) continue;
        if (block) break;
        depths.set(tok.name, d + 1);
      } else if (d > 0) {
        depths.set(tok.name, d - 1);
      } else {
        outer = tok.from;
        block = false;
      }
    } else if (tok.kind === "start" && tok.name === root) break;
    else if (blocks.includes(tok.name) && tok.kind !== "empty") {
      const bd = blockDepths.get(tok.name) ?? 0;
      if (tok.kind === "end") {
        blockDepths.set(tok.name, bd + 1);
        if (![...depths.values()].some((d) => d > 0)) block = true;
      } else if (bd > 0) {
        blockDepths.set(tok.name, bd - 1);
        if (![...blockDepths.values()].some((v) => v > 0)) block = false;
      } else if (![...depths.values()].some((d) => d > 0)) break;
    }
  }
  if (at < 0 && partialBack) return MORE_BACK;
  if (outer < 0) return null;
  const u = readUnitAt(text, outer, config, partialAhead);
  if (u === MORE) return partialAhead ? MORE : null;
  if (!u) return null;
  return includeTags ? (u.from <= pos && pos < u.to ? u : null) : u.startTo <= pos && pos <= u.endFrom ? u : null;
}

/**
 * Windowed O(1) lookup of the outermost word or punctuation unit at `pos`.
 * @param {TextLike} doc @param {number} pos @param {WordsConfig} config @param {WordView} view @param {{ includeTags?: boolean }} [opts]
 * @returns {Unit | null}
 */
export function unitAround(doc, pos, config, view, { includeTags = false } = {}) {
  const p = Math.max(0, Math.min(doc.length, pos));
  let back = 2048;
  let ahead = 512;
  for (;;) {
    const a = Math.max(0, p - back);
    const b = Math.min(doc.length, p + ahead);
    const partialBack = a > 0;
    const partialAhead = b < doc.length;
    const u = unitAroundIn(doc.sliceString(a, b), p - a, config, view, partialBack, partialAhead, includeTags);
    if (u === MORE_BACK) {
      if (!partialBack) return null;
      back = back < 4096 ? 4096 : back * 4;
      continue;
    }
    if (u === MORE) {
      if (!partialAhead) return null;
      ahead *= 4;
      continue;
    }
    return u ? shiftUnit(u, a) : null;
  }
}

/**
 * Windowed O(1) lookup of an empty word element `<w .../>` covering `[from, to]`.
 * @param {TextLike} doc @param {number} from @param {number} to @param {WordsConfig} config
 * @returns {{ from: number, to: number } | null}
 */
export function emptyWordAt(doc, from, to, config) {
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  return windowed(doc, lo, hi, (text, base, partial) => {
    const l = lo - base;
    const h = hi - base;
    const quiet = quietBefore(text, l, partial);
    if (quiet && quiet.inside(l)) return null;
    if (quiet && l < quiet.unsure) return partial ? MORE : null;
    // Check tag starting at or right before `l`.
    let at = text.lastIndexOf("<", l);
    while (at >= 0) {
      if (quiet && quiet.inside(at)) {
        at = at > 0 ? text.lastIndexOf("<", at - 1) : -1;
        continue;
      }
      if (quiet && at < quiet.unsure) return partial ? MORE : null;
      const tok = tagAt(text, at);
      if (!tok) {
        if (partial && text.charCodeAt(at) === 60 && /[A-Za-z_:]/.test(text[at + 1] ?? "") && /is not closed$/.test(readTag(text, at).error?.reason ?? "")) return MORE;
      } else {
        if (tok.kind === "empty" && tok.name === config.element && l >= tok.from && h <= tok.to) {
          return { from: tok.from + base, to: tok.to + base };
        }
        if (tok.to < l) break;
      }
      at = at > 0 ? text.lastIndexOf("<", at - 1) : -1;
    }
    if (at < 0 && partial) {
      const nextGt = text.indexOf(">", h);
      const nextLt = text.indexOf("<", h);
      if (nextGt >= 0 && (nextLt < 0 || nextGt < nextLt)) return MORE;
    }
    // Also check if `l === h` sits right at the end `tok.to` of an empty element.
    if (l === h && l > 0 && text.charCodeAt(l - 1) === 62) {
      const start = text.lastIndexOf("<", l - 1);
      if (start < 0 && partial) return MORE;
      if (start >= 0 && !(quiet && quiet.inside(start))) {
        const tok = tagAt(text, start);
        if (tok && tok.kind === "empty" && tok.name === config.element && tok.to === l) {
          return { from: tok.from + base, to: tok.to + base };
        }
      }
    }
    return null;
  }, Infinity, 256);
}

/**
 * Windowed O(1) lookup of all outermost word and punctuation units overlapping `[from, to]`.
 * @param {TextLike} doc @param {number} from @param {number} to @param {WordsConfig} config @param {WordView} view
 * @returns {Unit[]}
 */
export function unitsAround(doc, from, to, config, view) {
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  const first = unitAround(doc, lo, config, view, { includeTags: true });
  const startPos = first ? first.from : lo;
  return (
    windowed(doc, startPos, hi, (text, base, partial) => {
      const s = startPos - base;
      const e = hi - base;
      const quiet = quietBefore(text, s, partial);
      if (quiet && quiet.inside(s)) return [];
      if (partial && quiet && s < quiet.unsure) return MORE;
      /** @type {Unit[]} */
      const out = [];
      let skipTo = s;
      let unclosed = false;
      const isTarget = (/** @type {string} */ name) => name === config.element || (!!config.punctuation && name === config.punctuation);
      for (const tok of scanRange(text, s, text.length)) {
        if (tok.from >= e) break;
        if (tok.kind === "text" && tok.to === text.length) {
          const lt = text.indexOf("<", Math.max(skipTo, tok.from));
          if (lt >= 0 && lt < e) unclosed = true;
        }
        if (tok.from < skipTo || tok.kind !== "start" || !isTarget(tok.name)) continue;
        const u = readUnitAt(text, tok.from, config);
        if (u === MORE) return partial ? MORE : out;
        if (!u) continue;
        if (u.to > lo - base && u.from < hi - base) out.push(shiftUnit(u, base));
        skipTo = u.to;
      }
      if (partial && unclosed) return MORE;
      return out;
    }) ?? []
  );
}

/**
 * Windowed O(1) lookup of the last line break element starting before `pos`.
 * @param {TextLike} doc @param {number} pos @param {string} lineBreak
 * @returns {{ from: number, to: number, attrs: Record<string, string> | null } | null}
 */
export function lineBreakBeforeIn(doc, pos, lineBreak) {
  if (!lineBreak) return null;
  return windowed(doc, pos, pos, (text, base, partial) => {
    const p = pos - base;
    const quiet = quietBefore(text, p, partial);
    const needle = `<${lineBreak}`;
    for (let at = text.lastIndexOf(needle, p - 1); at >= 0; at = at > 0 ? text.lastIndexOf(needle, at - 1) : -1) {
      if (quiet && quiet.inside(at)) continue;
      if (quiet && at < quiet.unsure) return partial ? MORE : null;
      const tok = tagAt(text, at);
      if (tok && tok.name === lineBreak && tok.kind !== "end") {
        const attrs = attributesAt(text, tok.from);
        return { from: tok.from + base, to: tok.to + base, attrs: attrs ? Object.fromEntries(attrs.map((a) => [a.name, a.value])) : null };
      }
    }
    return partial ? MORE : null;
  });
}

/**
 * Windowed O(1) lookup of the `<lb>` belonging to `pos`: resolves the word at
 * `pos` first and locates the `<lb>` before `word.textFrom`, so a word spanning
 * `<lb>` (such as `vor<lb/>her`) belongs to the line where it begins.
 * @param {TextLike} doc @param {number} pos @param {WordsConfig} config @param {WordView} view
 */
export function lineAtIn(doc, pos, config, view) {
  const u = unitAround(doc, pos, config, view, { includeTags: true });
  const target = u && u.textFrom >= 0 ? u.textFrom : pos;
  return lineBreakBeforeIn(doc, target, view.lineBreak);
}

/**
 * Windowed O(1) token span of the manuscript line starting at `lbFrom`: covers
 * all tokens (words and punctuation outside words) whose first visible character
 * belongs to this line, ignoring `<lb>` inside words and block boundaries when
 * `view.numbered` is true, and excluding unrelated wrapper tags before the first
 * token.
 * @param {TextLike} doc @param {number} lbFrom @param {WordsConfig} config @param {WordView} view
 * @returns {{ from: number, to: number } | null}
 */
export function lineSpanIn(doc, lbFrom, config, view) {
  const root = view.root ?? "body";
  const blocks = view.blocks ?? [];
  const numbered = !!view.numbered;
  const isDivider = (/** @type {string} */ name) => name === view.pageBreak || (!!view.columnBreak && name === view.columnBreak);
  return windowed(doc, lbFrom, lbFrom, (text, base, partial) => {
    const start = lbFrom - base;
    let line = start;
    /** @type {{ from: number, to: number } | null} */
    let span = null;
    let token = "";
    let tokenFrom = -1;
    let depth = 0;
    /** @type {boolean | null} */
    let belongs = null;
    for (const tok of scanRange(text, start, text.length)) {
      if (tok.kind === "text" || tok.kind === "cdata") {
        if (!depth) continue;
        const raw = tok.kind === "cdata" ? cdataText(text, tok) : text.slice(tok.from, tok.to);
        if (!/\S/.test(raw)) continue;
        if (belongs === null) {
          belongs = line === start;
          if (!belongs) return span ? { from: span.from + base, to: span.to + base } : null;
          span ??= { from: tokenFrom, to: tokenFrom };
        }
        continue;
      }
      if (tok.kind !== "start" && tok.kind !== "end" && tok.kind !== "empty") continue;
      if (tok.kind === "end" && tok.name === root) return span ? { from: span.from + base, to: span.to + base } : null;
      if (!depth && isDivider(tok.name)) return span ? { from: span.from + base, to: span.to + base } : null;
      if (!depth && !numbered && tok.kind === "end" && blocks.includes(tok.name)) {
        return span ? { from: span.from + base, to: span.to + base } : null;
      }
      if (tok.kind !== "end" && tok.name === view.lineBreak) {
        if (tok.from > start && !depth && span) return { from: span.from + base, to: span.to + base };
        line = tok.from;
        continue;
      }
      if (tok.kind === "empty") continue;
      if (!depth && tok.kind === "start" && (tok.name === config.element || tok.name === config.punctuation)) {
        token = tok.name;
        tokenFrom = tok.from;
        depth = 1;
        belongs = null;
      } else if (depth && tok.name === token) {
        depth += tok.kind === "end" ? -1 : 1;
        if (depth === 0 && belongs) {
          span = { from: /** @type {{ from: number }} */ (span).from, to: tok.to };
        }
      }
    }
    return partial ? MORE : span ? { from: span.from + base, to: span.to + base } : null;
  });
}

/**
 * The text of the element between the tokens `i` and `j`, and its reading:
 * of an element that `firstChild` names only the first child counts, as an
 * abbreviation counts and its expansion does not.
 * @param {string} text @param {Token[]} tokens @param {number} i @param {number} j @param {WordsConfig} config
 * @param {string} [without] an element whose text the reading leaves out
 */
export function elementText(text, tokens, i, j, config, without = "") {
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
        const isLater = (!!parent && first.includes(parent.name) && ++parent.children > 1) || tok.name === without;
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

/** The reading of an element written as a whole in a string, for the state after an edit. @param {string} source @param {WordsConfig} config @param {(text: string) => Token[]} tokensOf @param {string} [without] as of elementText */
function readingOfSource(source, config, tokensOf, without) {
  const tokens = tokensOf(source);
  return tokens.length >= 2 ? elementText(source, tokens, 0, tokens.length - 1, config, without).reading : null;
}

/**
 * The second reading of an element written as a whole in a string: of an
 * element that `firstChild` names the second child counts, or the first where
 * it stands alone. Without the elements named `without`, since a hyphen at a
 * line end is a mark of the manuscript that a normalised reading may leave out.
 * @param {string} source @param {WordsConfig} config @param {(text: string) => Token[]} tokensOf @param {string} [without]
 */
export function secondReading(source, config, tokensOf, without = "") {
  const tokens = tokensOf(source);
  let k = 0;
  /** The text of the element whose start tag is token `k`, which ends at its end tag. @returns {string} */
  const read = () => {
    const { name } = tokens[k];
    /** @type {string[]} */
    const children = [];
    let out = "";
    while (k < tokens.length - 1) {
      out += readable(source.slice(tokens[k].to, tokens[k + 1].from));
      const tok = tokens[++k];
      if (tok.kind === "end") break;
      if (tok.kind === "cdata") out += cdataText(source, tok);
      if (tok.kind !== "start" && tok.kind !== "empty") continue;
      const child = tok.kind === "start" ? read() : "";
      children.push(child);
      out += child;
    }
    if (name === without) return "";
    return config.firstChild?.includes(name) ? (children[1] ?? children[0] ?? "") : out;
  };
  return tokens[0]?.kind === "start" ? read().trim() : "";
}

/** A text in the normalised spelling of the edition (words.normalised.letters). @param {string} text @param {WordsConfig} config */
export const normalisedSpelling = (text, config) => spellLetters(text, config.normalised?.letters ?? {});

/**
 * What the normalised reading of a word becomes when the word changes from
 * `before` to `after`, each the word element as a whole: a value that follows
 * from the second reading before takes the one after. Any other was written
 * by a person and stays, with `expected` naming what would have followed.
 * null where the word has none or it stays right.
 * @param {string} before @param {string} after @param {WordsConfig} config @param {(text: string) => Token[]} tokensOf
 * @returns {{ change: Change, value: string } | { kept: string, expected: string } | null} the change in offsets of `before` and the value it writes
 */
export function normalisedChange(before, after, config, tokensOf) {
  const name = config.normalised?.attribute;
  const held = name ? attributesAt(before, 0)?.find((a) => a.name === name) : undefined;
  if (!held) return null;
  let expected = "";
  for (const without of config.punctuation ? [config.punctuation, ""] : [""]) {
    const [was, is] = [before, after].map((x) => normalisedSpelling(secondReading(x, config, tokensOf, without), config));
    if (held.value === is) return null;
    if (held.value === was) return { change: { from: held.valueFrom, to: held.valueTo, insert: escapeAttribute(is, held.quote) }, value: is };
    expected ||= is;
  }
  return { kept: held.value, expected };
}

/** The elements a word never loses, the line break where the edition names none. @param {Pick<Model, "config" | "lineBreak">} model */
const keptNames = (model) => model.config.keep ?? [model.lineBreak];

/** Whether a part of a document holds text, in a CDATA section as well, and not in a tag, a comment or a processing instruction alone. @param {string} source @param {(text: string) => Token[]} tokensOf */
function holdsText(source, tokensOf) {
  let at = 0;
  for (const tok of tokensOf(source)) {
    if (source.slice(at, tok.from).trim() || (tok.kind === "cdata" && cdataText(source, tok).trim())) return true;
    at = tok.to;
  }
  return !!source.slice(at).trim();
}

/**
 * The name of the first kept element with text in an element written as a
 * whole, where no text stands beside the kept ones, or "": such a word would
 * hold nothing but what the edition keeps in it.
 * @param {Model} model @param {string} source @param {(text: string) => Token[]} tokensOf
 */
function onlyKept(model, source, tokensOf) {
  const keep = keptNames(model);
  const tokens = tokensOf(source);
  let depth = 0;
  let name = "";
  for (let k = 0; k < tokens.length - 1; k++) {
    const tok = tokens[k];
    if (k && tok.kind === "start" && (depth || keep.includes(tok.name))) depth++;
    else if (k && tok.kind === "end" && depth) depth--;
    const has = tok.kind === "cdata" || !!source.slice(tok.to, tokens[k + 1].from).trim();
    if (has && !depth) return "";
    if (has && !name) {
      const held = tokens.slice(0, k + 1).findLast((x) => x.kind === "start" && keep.includes(x.name));
      if (held) name = keptLabel(model, source, held);
    }
  }
  return name;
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
export function attributesAt(text, at) {
  const { tag } = readTag(text, at);
  return tag ? tag.attributes.map((a) => ({ ...a, value: decodeValue(text.slice(a.valueFrom, a.valueTo)) })) : null;
}

/** The word as a refusal quotes it. @param {Model} model @param {Unit} u */
const quoted = (model, u) => t("words.quoted", { word: elementText(model.text, model.tokens, u.start, u.end, model.config).text });

/**
 * The changes that keep the reading attributes of the word elements around a
 * set of edits in step: an attribute that equalled the element's reading
 * before takes its reading after. One that equalled it without the punctuation
 * marks inside the word, as at a hyphen before a line break, goes on without
 * them. Every word element holding all edits is read, the word and a word
 * inside it alike.
 * @param {Model} model @param {Unit} unit @param {Change[]} edits inside the content of the unit
 * @param {(text: string) => Token[]} tokensOf the scanner
 * @returns {Change[]}
 */
function inStep(model, unit, edits, tokensOf) {
  const { text, tokens, config } = model;
  const readings = config.readings ?? [];
  if (!readings.length && !config.normalised) return [];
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
    // A change of the second reading alone, as of an expansion, takes the normalised reading along.
    if (after === before) {
      const follows = normalisedChange(text.slice(tok.from, tokens[j].to), source, config, tokensOf);
      if (follows && "change" in follows) out.push({ ...follows.change, from: follows.change.from + tok.from, to: follows.change.to + tok.from });
    }
    if (after === null || after === before) continue;
    for (const a of attrs) {
      if (!readings.includes(a.name) || a.value !== before) continue;
      out.push({ from: a.valueFrom, to: a.valueTo, insert: escapeAttribute(after, a.quote) });
    }
    const bare = config.punctuation ? elementText(text, tokens, i, j, config, config.punctuation).reading : before;
    const next = bare === before ? bare : readingOfSource(source, config, tokensOf, config.punctuation);
    if (next === null || next === bare) continue;
    for (const a of attrs) if (readings.includes(a.name) && a.value === bare) out.push({ from: a.valueFrom, to: a.valueTo, insert: escapeAttribute(next, a.quote) });
  }
  return out;
}

/**
 * Why edits inside a unit would take an element of `keep` or all its text,
 * or "". A line break on its own may go, since the key beside it joins the
 * two lines and the text shows it.
 * @param {Model} model @param {Unit} u @param {Change[]} edits @param {(text: string) => Token[]} tokensOf
 */
function keptLoss(model, u, edits, tokensOf) {
  const { text, tokens } = model;
  const keep = keptNames(model);
  for (let i = u.start + 1; i < u.end; i++) {
    const tok = tokens[i];
    if ((tok.kind !== "start" && tok.kind !== "empty") || !keep.includes(tok.name)) continue;
    const end = tok.kind === "empty" ? tok : tokens[model.match[i]];
    if (!end) continue;
    const over = edits.find((e) => e.from <= tok.from && end.to <= e.to);
    if (over) {
      const rest = text.slice(over.from, tok.from) + text.slice(end.to, over.to);
      if (tok.name === model.lineBreak && !rest.trim()) continue;
      return t("words.keptInside", { word: quoted(model, u), label: keptLabel(model, text, tok) });
    }
    const within = edits.filter((e) => tok.to <= e.from && e.to <= end.from && end !== tok);
    if (!within.length) continue;
    let content = "";
    let at = tok.to;
    for (const e of within.sort((a, b) => a.from - b.from)) {
      content += text.slice(at, e.from) + e.insert;
      at = e.to;
    }
    content += text.slice(at, end.from);
    if (!holdsText(content, tokensOf) && holdsText(text.slice(tok.to, end.from), tokensOf)) return t("words.keptEmpty", { word: quoted(model, u), label: keptLabel(model, text, tok) });
  }
  return "";
}

/**
 * Why whole units in [from, to) are not written over: one of them holds an
 * element of `keep`. "" where none does.
 * @param {TextLike} doc @param {number} from @param {number} to @param {WordsConfig} config @param {WordView} view
 */
export function keptInUnits(doc, from, to, config, view) {
  for (const u of unitsAround(doc, from, to, config, view)) {
    if (u.from < from || u.to > to) continue;
    const local = sliceModel(doc, u.from, u.to, config, view);
    const held = local.tokens.slice(1, -1).find((tok) => tok.kind !== "end" && keptNames(local).includes(tok.name));
    if (held) return t("words.keptOver", { word: quoted(local, local.units[0]), label: keptLabel(local, local.text, held) });
  }
  return "";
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
      if (!u.word && typed) return { refused: t("words.noWord") };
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
    const lost = keptLoss(model, u, list, tokensOf);
    if (lost) return { refused: lost };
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
    const alone = onlyKept(model, source, tokensOf);
    if (alone && !onlyKept(model, text.slice(u.from, u.to), tokensOf)) return { refused: t("words.keptAlone", { word: quoted(model, u), label: alone }) };
    if (u.word) extra.push(...inStep(model, u, list, tokensOf));
  }
  return { changes: extra };
}

/** Every xml:id of the document, read through the scanner, so one written in a comment does not count. @param {string} text @param {(text: string) => Token[]} tokensOf */
export function idsOf(text, tokensOf) {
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

/** Whether an attribute of the document points to `id` with a pointer "#id". @param {Model} model @param {string} id */
function pointedTo(model, id) {
  const { text, tokens } = model;
  for (const tok of tokens) {
    if (tok.kind !== "start" && tok.kind !== "empty") continue;
    if (!text.slice(tok.from, tok.to).includes(`#${id}`)) continue;
    if (attributesAt(text, tok.from)?.some((x) => x.value.split(/\s+/).includes(`#${id}`))) return true;
  }
  return false;
}

/**
 * Chunked pointer check over a full document: searches for `#id` in chunks and
 * expands around each hit via `windowed` so tags and comments crossing chunk
 * boundaries are read completely.
 * @param {TextLike} doc @param {string} id
 */
export function hasPointerIn(doc, id) {
  const needle = `#${id}`;
  const chunk = 262144;
  const overlap = needle.length;
  for (let start = 0; start < doc.length; start += chunk) {
    const b = Math.min(doc.length, start + chunk + overlap);
    const slice = doc.sliceString(start, b);
    for (let idx = slice.indexOf(needle); idx >= 0 && idx < chunk; idx = slice.indexOf(needle, idx + 1)) {
      const hitPos = start + idx;
      const found = windowed(doc, hitPos, hitPos + needle.length, (text, base, _partial) => {
        const p = hitPos - base;
        const tagStart = text.lastIndexOf("<", p);
        if (tagStart < 0) return base > 0 ? MORE : false;
        const quiet = quietBefore(text, tagStart, base > 0);
        if (quiet && quiet.inside(tagStart)) return false;
        if (base > 0 && quiet && tagStart < quiet.unsure) return MORE;
        const { tag, error } = readTag(text, tagStart);
        if (!tag) {
          if (base + text.length < doc.length && error && /is not closed$/.test(error.reason)) return MORE;
          return false;
        }
        if (tag.to <= p) return false;
        if (!tag.attributes.some((x) => decodeValue(text.slice(x.valueFrom, x.valueTo)).split(/\s+/).includes(needle))) return false;
        // Confirm the matching tag does not lie inside a quiet construct opened before `base`.
        return base > 0 ? MORE : true;
      });
      if (found) return true;
    }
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

/** First non-whitespace character offset in `[from, to)` skipping tokens in `model`. @param {Model} model @param {Unit} u @param {number} from */
function firstCharAfter(model, u, from) {
  const { text, tokens } = model;
  let at = from;
  for (let i = u.start + 1; i <= u.end; i++) {
    const tok = tokens[i];
    if (tok.to <= at) continue;
    if (tok.from > at) {
      const lead = /\S/.exec(text.slice(at, tok.from));
      if (lead) return at + lead.index;
    }
    at = Math.max(at, tok.to);
  }
  return u.endFrom;
}

/**
 * If a line-break element stands directly at the split point `at` inside `u`
 * (either right at `lb.from` or right after `lb`), returns the `{ closeAt, openAt }`
 * bounds that keep the `<lb>` intact between the two split words.
 * @param {Model} model @param {Unit} u @param {number} at
 */
function splitAroundLineBreak(model, u, at) {
  const { text, tokens } = model;
  if (!model.lineBreak) return { closeAt: at, openAt: at };
  // Check an <lb> starting at or right after `at` (only whitespace between).
  for (let i = u.start + 1; i < u.end; i++) {
    const tok = tokens[i];
    const empty = tok.kind === "empty" || (tok.kind === "start" && model.match[i] === i + 1 && tokens[i + 1].from === tok.to);
    if (!empty || tok.name !== model.lineBreak) continue;
    const lbTo = tok.kind === "empty" ? tok.to : tokens[i + 1].to;
    if (tok.from >= at && !text.slice(at, tok.from).trim()) {
      let openAt = lbTo;
      while (openAt < u.endFrom && /[ \t\r\n]/.test(text[openAt])) openAt++;
      return { closeAt: at, openAt };
    }
    if (lbTo <= at && !text.slice(lbTo, at).trim()) {
      let closeAt = tok.from;
      while (closeAt > u.startTo && /[ \t\r\n]/.test(text[closeAt - 1])) closeAt--;
      return { closeAt, openAt: at };
    }
  }
  return { closeAt: at, openAt: at };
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
 * from the edition's function or none. The note says which value was kept
 * whole or given up, and that an identifier given without the indices of the
 * other files may be in use there. When `at` stands beside an `<lb>` inside
 * the word, the `<lb>` stays between the two words and determines the second
 * part's line and zone.
 * @param {Model} model @param {number} at @param {string} separator what the editor writes between the two, as the file lays out its words
 * @param {(text: string) => Token[]} tokensOf
 * @param {ReservedRead} [reserved] the indices other files reserve, as read beside the document
 * @param {{ lineBreakBefore?: (pos: number) => Record<string, string> | null, idsOf?: () => string[], fullText?: () => string }} [opts]
 * @returns {Outcome}
 */
export function split(model, at, separator, tokensOf, reserved = { value: null, why: "" }, opts = {}) {
  const u = unitAt(model, at);
  if (!u || !u.word) return { refused: t("words.noWord") };
  if (at <= u.textFrom || at >= u.textTo) return { refused: t("words.edge") };
  if (insidePart(model, u, at)) return { refused: t("words.splitPart", { word: quoted(model, u) }) };
  for (let i = u.start + 1; i < u.end; i++) {
    const tok = model.tokens[i];
    if (isTag(tok) && tok.name === model.config.element) return { refused: t("words.splitPart", { word: quoted(model, u) }) };
  }
  const { text, config } = model;
  const attrs = attributesAt(text, u.from);
  if (!attrs) return { refused: t("words.unreadable", { word: quoted(model, u) }) };
  const { closeAt, openAt } = splitAroundLineBreak(model, u, at);
  const firstSource = text.slice(u.from, closeAt) + text.slice(u.endFrom, u.to);
  const secondSource = text.slice(u.from, u.startTo) + text.slice(openAt, u.to);
  const first = readingOfSource(firstSource, config, tokensOf) ?? "";
  const second = readingOfSource(secondSource, config, tokensOf) ?? "";
  if (!first || !second) return { refused: t("words.edge") };
  const alone = onlyKept(model, firstSource, tokensOf) || onlyKept(model, secondSource, tokensOf);
  if (alone) return { refused: t("words.splitKept", { word: quoted(model, u), label: alone }) };
  const readings = config.readings ?? [];
  const splitReset = config.splitReset ?? [];
  const splitKeep = config.splitKeep ?? [];
  // A reading that differs from the word cannot be divided with it, unless splitReset resets it to each part's text or splitKeep leaves it whole on the first part.
  const whole = elementText(text, model.tokens, u.start, u.end, config).reading;
  const apart = attrs.find((a) => readings.includes(a.name) && !splitReset.includes(a.name) && !splitKeep.includes(a.name) && a.value !== whole);
  if (apart) return { refused: t("words.splitApart", { word: quoted(model, u), name: apart.name, value: apart.value }) };
  const id = attrs.find((a) => a.name === "xml:id");
  const secondChar = firstCharAfter(model, u, openAt);
  const lb = opts.lineBreakBefore ? opts.lineBreakBefore(secondChar) : lineBreakBefore(model, secondChar);
  const newId =
    id && config.newId
      ? config.newId({
          id: id.value,
          lineBreak: lb,
          ids: opts.idsOf ? opts.idsOf() : idsOf(text, tokensOf),
          text: opts.fullText ? opts.fullText() : text,
          reserved: reserved.value,
        })
      : null;
  if (newId === false) return { refused: [t("words.noFreeId", { word: quoted(model, u) }), reserved.value ? "" : reserved.why].filter(Boolean).join(" ") };
  const kept = attrs.flatMap((a) => {
    if (readings.includes(a.name) || splitReset.includes(a.name) || splitKeep.includes(a.name)) return [` ${a.name}=${a.quote}${escapeAttribute(second, a.quote)}${a.quote}`];
    if (a.name === "xml:id") return newId ? [` ${a.name}=${a.quote}${escapeAttribute(newId, a.quote)}${a.quote}`] : [];
    return [` ${text.slice(a.nameFrom, a.valueTo + 1)}`];
  });
  const firstChanges = attrs.flatMap((a) => {
    if (splitReset.includes(a.name)) return a.value !== first ? [{ from: a.valueFrom, to: a.valueTo, insert: escapeAttribute(first, a.quote) }] : [];
    if ((readings.includes(a.name) || splitKeep.includes(a.name)) && a.value === whole && first !== whole) return [{ from: a.valueFrom, to: a.valueTo, insert: escapeAttribute(first, a.quote) }];
    return [];
  });
  const note = [
    ...attrs
      .filter((a) => (splitKeep.includes(a.name) || splitReset.includes(a.name)) && a.value !== whole)
      .map((a) => t(splitReset.includes(a.name) ? "words.splitGivenUp" : "words.splitWhole", { name: a.name, value: a.value, first, second })),
    // An identifier the edition gave without the indices of the other files may be in use in one of them.
    ...(newId && !reserved.value && reserved.why ? [t("words.splitIdUnknown", { second, id: newId, why: reserved.why })] : []),
  ].join(" ");
  const said = note ? { note } : {};
  const element = text.slice(u.from + 1, u.from + 1 + model.tokens[u.start].name.length);
  if (closeAt < openAt) {
    return {
      ...said,
      changes: [
        ...firstChanges,
        { from: closeAt, to: closeAt, insert: `</${element}>` },
        { from: openAt, to: openAt, insert: `<${element}${kept.join("")}>` },
      ],
      caret: openAt,
    };
  }
  const insert = `</${element}>${separator}<${element}${kept.join("")}>`;
  return { ...said, changes: [{ from: at, to: at, insert }, ...firstChanges], caret: at };
}

/**
 * Joins a word with the word before it (`back`) or after it, where only
 * white space and at most one empty line break element stand between them,
 * so both share every enclosing element. The line break moves into the
 * joined word. Under `splitKeep` a value that equals the text of its word
 * may be one a split filled in, so on the second word it adds nothing to a
 * value of the first that differs from its text, which stays as it is. Every
 * other pair is put together, and the note names both the values and what
 * the attribute holds, since the document does not say who wrote them.
 * @param {Model} model @param {Unit} unit @param {boolean} back @param {(text: string) => Token[]} tokensOf
 * @param {{ hasPointer?: (id: string) => boolean, pointedFrom?: (id: string) => string[] }} [opts]
 *   `pointedFrom` names the other files that point to an identifier
 * @returns {Outcome | null} null where no word stands on that side
 */
export function join(model, unit, back, tokensOf, opts = {}) {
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
    return refuse(t("words.whyElement", { label: elementLabel(model, tok.name) }));
  }
  if (text.slice(tokens[b.start - 1].to, b.from).trim()) return refuse(t("words.whyText"));
  const aAttrs = attributesAt(text, a.from);
  const bAttrs = attributesAt(text, b.from);
  if (!aAttrs || !bAttrs) return { refused: t("words.unreadable", { word: quoted(model, aAttrs ? b : a) }) };
  const readings = config.readings ?? [];
  const splitKeep = (config.splitKeep ?? []).filter((n) => !config.splitReset?.includes(n));
  const joinedAttrs = [...new Set([...readings, ...(config.splitReset ?? []), ...splitKeep])];
  const lost = joinedAttrs.filter((r) => !aAttrs.some((x) => x.name === r) && bAttrs.some((x) => x.name === r));
  if (lost.length) return refuse(t("words.whyLost", { b: quoted(model, b), names: lost.join(", ") }));
  // The identifier of the second word goes with it, so a word the document or another file points to stays.
  const bId = bAttrs.find((x) => x.name === "xml:id")?.value;
  if (bId && (opts.hasPointer ? opts.hasPointer(bId) : pointedTo(model, bId))) return refuse(t("words.whyPointed", { b: quoted(model, b), id: bId }));
  const files = bId ? (opts.pointedFrom?.(bId) ?? []) : [];
  if (bId && files.length) return refuse(t("words.whyPointedFrom", { b: quoted(model, b), id: bId, files: files.join(", ") }));
  // Any other attribute of the second word would be lost unless the first carries the same value.
  const unshared = bAttrs.find((y) => y.name !== "xml:id" && !joinedAttrs.includes(y.name) && aAttrs.find((x) => x.name === y.name)?.value !== y.value);
  if (unshared) return refuse(t("words.whyAttribute", { b: quoted(model, b), name: unshared.name, value: unshared.value }));
  const aReading = elementText(text, tokens, a.start, a.end, config).reading;
  const bReading = elementText(text, tokens, b.start, b.end, config).reading;
  const joined = readingOfSource(text.slice(a.from, a.endFrom) + between + text.slice(b.startTo, b.to), config, tokensOf) ?? aReading + bReading;
  /** @type {Change[]} */
  const changes = [{ from: a.endFrom, to: b.startTo, insert: between }];
  /** @type {string[]} */
  const notes = [];
  for (const x of aAttrs) {
    if (!joinedAttrs.includes(x.name)) continue;
    const own = bAttrs.find((y) => y.name === x.name)?.value ?? bReading;
    // In step on both sides the reading is the joined text, which a line break inside the word does not split.
    const level = x.value === aReading && own === bReading;
    const whole = splitKeep.includes(x.name) && x.value !== aReading && own === bReading;
    const value = level ? joined : whole ? x.value : x.value + own;
    if (splitKeep.includes(x.name)) notes.push(t(whole ? "words.joinWhole" : "words.joinRead", { name: x.name, value, first: x.value, second: own }));
    if (value !== x.value) changes.push({ from: x.valueFrom, to: x.valueTo, insert: escapeAttribute(value, x.quote) });
  }
  return { changes, caret: a.endFrom, ...(notes.length ? { note: notes.join(" ") } : {}) };
}

/**
 * Deletes whole words and punctuation marks selected in [from, to), validating
 * and deleting each selected unit individually with its surrounding whitespace
 * so comments and `<lb>` standing between deleted units are preserved. Refused
 * where a unit is cut, where a `keep` element lies inside a deleted unit, or
 * where removing the set would leave a non-block container without a unit.
 * @param {Model} model @param {number} from @param {number} to
 * @param {{ enclosingCheck?: (u: Unit, deletedFroms: Set<number>, deletedUnits: Unit[]) => { name: string, others: boolean } | null }} [opts]
 * @returns {Outcome | null} null where the range holds no unit
 */
export function remove(model, from, to, opts = {}) {
  const all = unitsIn(model, from, to);
  const units = all.filter((u) => !all.some((o) => o !== u && o.from < u.from && u.to < o.to));
  if (!units.length) return null;
  if (units.some((u) => u.textFrom >= 0 && (u.textFrom < from || u.textTo > to))) return { refused: t("words.partial") };
  const { text, tokens, config } = model;
  const keep = config.keep ?? [model.lineBreak];
  const deletedSet = new Set(units);
  const deletedFroms = new Set(units.map((u) => u.from));
  for (const u of units) {
    /** @type {Token[]} */
    const open = [];
    for (let i = u.start + 1; i < u.end; i++) {
      const tok = tokens[i];
      if (tok.kind === "comment" || tok.kind === "pi" || tok.kind === "cdata") {
        return { refused: t("words.kept", { word: quoted(model, u), label: elementLabel(model, tok.kind) }) };
      }
      if (!isTag(tok)) continue;
      if (keep.includes(tok.name) && tok.kind !== "end") {
        return {
          refused: tok.name === model.lineBreak
            ? t("words.keptBreak", { word: quoted(model, u) })
            : t("words.kept", { word: quoted(model, u), label: keptLabel(model, text, tok) }),
        };
      }
      if (tok.kind === "start") open.push(tok);
      else if (tok.kind === "end") {
        if (!open.length) return { refused: t("words.cut", { label: elementLabel(model, tok.name) }) };
        open.pop();
      }
    }
    if (open.length) return { refused: t("words.cut", { label: elementLabel(model, open[0].name) }) };
    // Every non-block container enclosing `u` must keep another unit outside the deleted set.
    if (opts.enclosingCheck) {
      const parent = opts.enclosingCheck(u, deletedFroms, units);
      if (parent && !parent.others) {
        return { refused: t(u.word ? "words.onlyWord" : "words.onlyMark", { word: quoted(model, u), label: elementLabel(model, parent.name) }) };
      }
    } else {
      let depth = 0;
      for (let i = u.start - 1; i >= 0; i--) {
        const tok = tokens[i];
        if (tok.kind === "end") depth++;
        else if (tok.kind === "start" && depth) depth--;
        else if (tok.kind === "start") {
          if (model.blocks.includes(tok.name) || tok.name === model.root) break;
          const end = model.match[i];
          const others = model.units.some((x) => !units.some((d) => x.from >= d.from && x.to <= d.to) && x.from > tok.from && (end < 0 || x.to <= tokens[end].to));
          if (!others && end >= 0) {
            return { refused: t(u.word ? "words.onlyWord" : "words.onlyMark", { word: quoted(model, u), label: elementLabel(model, tok.name) }) };
          }
          break;
        }
      }
    }
  }
  /** @type {Change[]} */
  const raw = [];
  let prevTo = 0;
  for (const u of units) {
    let a = u.from;
    let b = u.to;
    while (a > prevTo && /[ \t\r\n]/.test(text[a - 1])) a--;
    let c = b;
    while (c < text.length && /[ \t]/.test(text[c])) c++;
    // A word that starts its source line (or follows an already-removed space) takes the space after it,
    // unless what follows on the same line is a comment, PI or CDATA (keeping the space before it intact).
    if (
      a === u.from ||
      (/\n/.test(text.slice(a, u.from)) &&
        c > b &&
        c < text.length &&
        !/[\r\n]/.test(text[c]) &&
        !text.startsWith("<!--", c) &&
        !text.startsWith("<?", c) &&
        !text.startsWith("<![CDATA[", c))
    ) {
      a = u.from;
      b = c;
    }
    raw.push({ from: a, to: b, insert: "" });
    prevTo = b;
  }
  /** @type {Change[]} */
  const merged = [];
  for (const ch of raw) {
    const last = merged.at(-1);
    if (last && ch.from <= last.to) last.to = Math.max(last.to, ch.to);
    else merged.push({ ...ch });
  }
  return { changes: merged, caret: merged[0].from };
}

/**
 * Finds the innermost enclosing element of `[from, to]` in `doc` and whether it
 * holds another unit outside every deleted range in `deleted`, in O(1) via `windowed`.
 * @param {TextLike} doc @param {{ from: number, to: number }} range @param {{ from: number, to: number }[]} deleted @param {WordsConfig} config @param {WordView} view
 * @returns {{ name: string, others: boolean } | null}
 */
function enclosingParentIn(doc, range, deleted, config, view) {
  const blocks = view.blocks ?? [];
  const root = view.root ?? "body";
  const isTarget = (/** @type {string} */ name) => name === config.element || (!!config.punctuation && name === config.punctuation);
  const isDeleted = (/** @type {number} */ pos) => deleted.some((d) => pos >= d.from && pos < d.to);
  return windowed(doc, range.from, range.to, (text, base, partial) => {
    const from = range.from - base;
    const to = range.to - base;
    let depth = 0;
    let others = false;
    /** @type {{ from: number, to: number, name: string } | null} */
    let parent = null;
    const quiet = quietBefore(text, from, partial);
    for (let at = text.lastIndexOf("<", from - 1); at >= 0; at = at > 0 ? text.lastIndexOf("<", at - 1) : -1) {
      if (quiet && quiet.inside(at)) continue;
      if (quiet && at < quiet.unsure) return partial ? MORE : null;
      const tok = tagAt(text, at);
      if (!tok || tok.kind === "empty") continue;
      if (tok.kind === "end") depth++;
      else if (depth === 0) {
        parent = tok;
        break;
      } else {
        depth--;
        if (isTarget(tok.name) && !isDeleted(tok.from + base)) others = true;
      }
    }
    if (!parent) return partial ? MORE : null;
    if (blocks.includes(parent.name) || parent.name === root) return null;
    if (others) return { name: parent.name, others: true };
    depth = 0;
    for (const tok of scanRange(text, to, text.length)) {
      if (tok.kind === "start") {
        if (isTarget(tok.name) && !isDeleted(tok.from + base)) return { name: parent.name, others: true };
        depth++;
      } else if (tok.kind === "end" && depth-- === 0) {
        return { name: parent.name, others: false };
      }
    }
    return partial ? MORE : { name: parent.name, others: false };
  });
}

/** Shifts an Outcome from local slice coordinates back to document coordinates. @param {Outcome | null} outcome @param {number} base @returns {Outcome | null} */
function shiftOutcome(outcome, base) {
  if (!outcome || "refused" in outcome) return outcome;
  return {
    changes: outcome.changes.map((c) => ({ from: c.from + base, to: c.to + base, insert: c.insert })),
    ...(outcome.caret !== undefined ? { caret: outcome.caret + base } : {}),
    ...(outcome.note ? { note: outcome.note } : {}),
  };
}

/** Builds a local Model covering `[from, to]` of `doc`. @param {TextLike} doc @param {number} from @param {number} to @param {WordsConfig} config @param {WordView} view */
export function sliceModel(doc, from, to, config, view) {
  const slice = doc.sliceString(from, to);
  return wordModel(slice, scan(slice).tokens, config, view);
}

/** Windowed O(1) settle for edits inside a document. @param {TextLike} doc @param {Change[]} edits @param {WordsConfig} config @param {WordView} view @returns {Outcome} */
export function windowedSettle(doc, edits, config, view) {
  if (!edits.length) return { changes: [] };
  const tokensOf = (/** @type {string} */ s) => scan(s).tokens;
  // Process each edit (or edits in the same word) against its own local unit window.
  /** @type {Map<string, { u: Unit, edits: Change[] }>} */
  const groups = new Map();
  for (const e of edits) {
    const typed = e.insert.replace(/<[^>]*>/g, "");
    const u = unitAround(doc, e.from, config, view);
    if (u && e.to <= u.endFrom) {
      if (!u.word && typed) return { refused: t("words.noWord") };
      if (/[ \t\r\n]/.test(typed)) return { refused: t("words.space") };
      const key = `${u.from}:${u.to}`;
      const entry = groups.get(key);
      if (entry) entry.edits.push(e);
      else groups.set(key, { u, edits: [e] });
      continue;
    }
    const overlapping = unitsAround(doc, e.from, Math.max(e.to, e.from + 1), config, view);
    if (overlapping.some((x) => (e.to > e.from ? x.from < e.to && e.from < x.to : x.from < e.from && e.from < x.to))) return { refused: t("words.across") };
    if (typed.replace(/[ \t\r\n]/g, "")) return { refused: t("words.noWord") };
    if (e.insert) return { refused: t("words.space") };
  }
  /** @type {Change[]} */
  const extra = [];
  for (const { u, edits: list } of groups.values()) {
    const local = sliceModel(doc, u.from, u.to, config, view);
    const shifted = list.map((e) => ({ from: e.from - u.from, to: e.to - u.from, insert: e.insert }));
    const res = settle(local, shifted, tokensOf);
    if ("refused" in res) return res;
    for (const c of res.changes) extra.push({ from: c.from + u.from, to: c.to + u.from, insert: c.insert });
  }
  return { changes: extra };
}

/** The changes that keep the readings of a word in step with edits inside it (inStep). @param {TextLike} doc @param {Unit} unit @param {Change[]} edits @param {WordsConfig} config @param {WordView} view @returns {Change[]} */
export function windowedInStep(doc, unit, edits, config, view) {
  const local = sliceModel(doc, unit.from, unit.to, config, view);
  const own = local.units.find((u) => u.from === 0);
  if (!own) return [];
  return inStep(local, own, edits.map((e) => ({ ...e, from: e.from - unit.from, to: e.to - unit.from })), (s) => scan(s).tokens).map((c) => ({ ...c, from: c.from + unit.from, to: c.to + unit.from }));
}

/** Windowed O(1) split at `at` in `doc`. @param {TextLike} doc @param {number} at @param {string} separator @param {WordsConfig} config @param {WordView} view @param {ReservedRead} [reserved] @returns {Outcome} */
export function windowedSplit(doc, at, separator, config, view, reserved = { value: null, why: "" }) {
  const u = unitAround(doc, at, config, view);
  if (!u || !u.word) return { refused: t("words.noWord") };
  const tokensOf = (/** @type {string} */ s) => scan(s).tokens;
  const local = sliceModel(doc, u.from, u.to, config, view);
  const outcome = split(local, at - u.from, separator, tokensOf, reserved, {
    lineBreakBefore: (posInLocal) => lineBreakBeforeIn(doc, posInLocal + u.from, view.lineBreak)?.attrs ?? null,
    idsOf: () => idsOf(doc.sliceString(0, doc.length), tokensOf),
    fullText: () => doc.sliceString(0, doc.length),
  });
  return /** @type {Outcome} */ (shiftOutcome(outcome, u.from));
}

/**
 * Windowed O(1) join of the word at `unit` with its immediate neighbour on
 * `back` side.
 * @param {TextLike} doc @param {Unit} unit @param {boolean} back @param {WordsConfig} config @param {WordView} view
 * @param {(id: string) => string[]} [pointedFrom] the other files that point to an identifier
 * @returns {Outcome | null}
 */
export function windowedJoin(doc, unit, back, config, view, pointedFrom) {
  const isTarget = (/** @type {string} */ name) => name === config.element || (!!config.punctuation && name === config.punctuation);
  const root = view.root ?? "body";
  const other = windowed(doc, unit.from, unit.to, (text, base, partial) => {
    const uFrom = unit.from - base;
    const uTo = unit.to - base;
    if (back) {
      const quiet = quietBefore(text, uFrom, partial);
      for (let at = text.lastIndexOf("<", uFrom - 1); at >= 0; at = at > 0 ? text.lastIndexOf("<", at - 1) : -1) {
        if (quiet && quiet.inside(at)) continue;
        if (quiet && at < quiet.unsure) return partial ? MORE : null;
        const tok = tagAt(text, at);
        if (!tok) continue;
        if (tok.kind === "start" && tok.name === root) return null;
        if (view.blocks.includes(tok.name)) return null;
        if (tok.kind === "end" && isTarget(tok.name)) {
          const found = unitAroundIn(text, tok.from, config, view, partial, partial, false);
          if (found === MORE || found === MORE_BACK) return partial ? MORE : null;
          if (found && found.endFrom === tok.from) return shiftUnit(found, base);
        }
      }
      return partial ? MORE : null;
    }
    for (const tok of scanRange(text, uTo, text.length)) {
      if (tok.kind === "end" && tok.name === root) return null;
      if ((tok.kind === "start" || tok.kind === "end" || tok.kind === "empty") && view.blocks.includes(tok.name)) return null;
      if (tok.kind === "start" && isTarget(tok.name)) {
        const found = readUnitAt(text, tok.from, config);
        if (found === MORE) return partial ? MORE : null;
        if (found) return shiftUnit(found, base);
      }
    }
    return partial ? MORE : null;
  });
  if (!other) return null;
  const from = Math.min(unit.from, other.from);
  const to = Math.max(unit.to, other.to);
  const local = sliceModel(doc, from, to, config, view);
  const localUnit = local.units.find((x) => x.from === unit.from - from && x.to === unit.to - from);
  if (!localUnit) return null;
  const outcome = join(local, localUnit, back, (s) => scan(s).tokens, { hasPointer: (id) => hasPointerIn(doc, id), pointedFrom });
  return shiftOutcome(outcome, from);
}

/**
 * Windowed O(1) remove of all whole units selected in `[from, to)`.
 * @param {TextLike} doc @param {number} from @param {number} to @param {WordsConfig} config @param {WordView} view
 * @returns {Outcome | null}
 */
export function windowedRemove(doc, from, to, config, view) {
  const units = unitsAround(doc, from, to, config, view);
  if (!units.length) return null;
  const first = units[0];
  const last = /** @type {Unit} */ (units.at(-1));
  // Include leading/trailing whitespace around the outer units so remove() computes exact whitespace cleanup.
  let sliceFrom = first.from;
  while (sliceFrom > 0 && /[ \t\r\n]/.test(doc.sliceString(sliceFrom - 1, sliceFrom))) sliceFrom--;
  let sliceTo = last.to;
  while (sliceTo < doc.length && /[ \t]/.test(doc.sliceString(sliceTo, sliceTo + 1))) sliceTo++;
  // Preserve whether a line break follows trailing spaces without feeding a dangling "<" to scan().
  const after = doc.sliceString(sliceTo, sliceTo + 1);
  const tail = after === "" ? "" : after === "\r" || after === "\n" ? after : "x";
  const slice = doc.sliceString(sliceFrom, sliceTo) + tail;
  const local = wordModel(slice, scan(slice).tokens, config, view);
  const outcome = remove(local, from - sliceFrom, to - sliceFrom, {
    enclosingCheck: (u, _localDeletedFroms, localDeletedUnits) => {
      const docDeleted = localDeletedUnits.map((d) => ({ from: d.from + sliceFrom, to: d.to + sliceFrom }));
      return enclosingParentIn(doc, { from: u.from + sliceFrom, to: u.to + sliceFrom }, docDeleted, config, view);
    },
  });
  return shiftOutcome(outcome, sliceFrom);
}

/**
 * Windowed O(1) lineBreakPlace at `pos` in `doc`.
 * @param {TextLike} doc @param {number} pos @param {WordsConfig} config @param {WordView} view
 */
export function windowedLineBreakPlace(doc, pos, config, view) {
  const u = unitAround(doc, pos, config, view);
  if (!u || u.textFrom < 0) return null;
  const local = sliceModel(doc, u.from, u.to, config, view);
  const place = lineBreakPlace(local, pos - u.from);
  return place ? { at: place.at + u.from, edge: place.edge, unit: u } : null;
}

/**
 * Whether [from, to) lies between the tags of one word: letters of it, or all
 * of them without its tags.
 * @param {TextLike} doc @param {number} from @param {number} to @param {WordsConfig} config @param {WordView} view
 */
export function insideWord(doc, from, to, config, view) {
  const u = from < to ? unitAround(doc, from, config, view) : null;
  return !!u?.word && to <= u.endFrom;
}

/**
 * The span and the indentation of whole words or punctuation marks that stand on lines of their
 * own, for tags on lines of their own around them (writtenForm.block): white
 * space at the edges of [from, to) stays outside, only white space stands
 * before the span on its first line and after it on its last, and no text
 * stands in it outside a word or punctuation mark. null anywhere else.
 * @param {TextLike} doc with line breaks as \n @param {number} from @param {number} to a passage in which every element is complete
 * @param {WordsConfig} config @param {WordView} view
 * @returns {{ from: number, to: number, indent: string } | null}
 */
export function wordLines(doc, from, to, config, view) {
  const raw = doc.sliceString(from, to);
  const a = from + raw.length - raw.trimStart().length;
  const b = from + raw.trimEnd().length;
  if (a >= b || unitAround(doc, a, config, view)) return null;
  const indent = windowed(doc, a, a, (text, base, partial) => {
    const before = text.slice(0, a - base);
    const line = before.lastIndexOf("\n");
    return line < 0 ? (partial && base > 0 && !before.trim() ? MORE : null) : before.slice(line + 1);
  });
  const rest = windowed(doc, b, b, (text, base, partial) => {
    const line = text.indexOf("\n", b - base);
    return line < 0 ? (partial && !text.slice(b - base).trim() ? MORE : null) : text.slice(b - base, line);
  });
  if (indent === null || rest === null || /[^ \t]/.test(indent) || rest.trim()) return null;
  const local = sliceModel(doc, a, b, config, view);
  if (!local.units.length) return null;
  let at = 0;
  for (const tok of [...local.tokens, { from: b - a, to: b - a, kind: "" }]) {
    if (tok.from < at) continue;
    if (tok.kind === "cdata" || local.text.slice(at, tok.from).trim()) return null;
    at = local.units.find((u) => u.from === tok.from)?.to ?? tok.to;
  }
  return { from: a, to: b, indent };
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
