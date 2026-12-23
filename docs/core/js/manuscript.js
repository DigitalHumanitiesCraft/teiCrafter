// The manuscript a document describes: which part of it is shown, and the
// page, the column and the line its breaks open. The text view draws its
// dividers and line numbers from here, and the check worker names the place
// of a finding from here, so both say the same. Free of the DOM and of the
// editor library, since a worker loads it.

import { list, t } from "./labels.js";
import { decodeValue } from "./lib/escape.js";
import { readAttribute, readTag, scan } from "./lib/xmlscan.js";

/**
 * @typedef {import("./lib/xmlscan.js").Token} Token
 * @typedef {Pick<import("./textview.js").TextViewConfig, "root" | "container" | "header" | "corpus" | "member" | "lineBreak" | "pageBreak" | "columnBreak" | "cells" | "lineNumbers" | "headerLine" | "placeLabels">} ManuscriptView
 *   the keys of the slot textView that bound the shown part and count its lines, data that a worker receives in a message
 * @typedef {{ numbered: boolean, restart: ("page" | "column")[], header: ManuscriptView["headerLine"] | undefined, headerLabel: string }} Counting
 * @typedef {{ page: string, column: number, count: number, headers: boolean[] }} Count
 *   the n attribute of the last page break, the index of the column in its page, the number of the last line, and whether each open header element holds a header line
 * @typedef {{ line: number, column: number }} Point a place of the file as a check names it, both counted from 1; a column of 1 or less says that only the line is known
 * @typedef {{ at: number }} Offset a place of the text by its offset
 */

/** The lookup of texts under another name, for places whose tokens are called t. */
const say = t;
/** Where a person sees what the text view does not show. */
const source = () => ` ${t("textview.source")}`;

/** The line of an offset, counted from 1. @param {string} text @param {number} at */
const lineOf = (text, at) => {
  let line = 1;
  for (let i = text.indexOf("\n"); i >= 0 && i < at; i = text.indexOf("\n", i + 1)) line++;
  return line;
};

/** Whether a tag declares a namespace; the scan stays within the tag. @param {string} text @param {Token} t */
export function declaresNamespace(text, t) {
  for (let i = t.from; i + 5 <= t.to; i++) if (text.startsWith("xmlns", i)) return true;
  return false;
}

/** "a", "a and b", "a, b and c", at most three and then "and more", in the language of the interface. @param {string[]} items */
export function listed(items) {
  return list(items.length > 3 ? [...items.slice(0, 3), t("textview.more")] : items);
}

/**
 * The part of a text the view shows: the content of the first element with
 * the configured name, written without prefix, that is a child of a container
 * which is itself a child of the root element or of a member of a corpus,
 * outside the header and in the default namespace that the document's root
 * element is in, with the indices of the tokens inside; or the sentence that
 * says what was found instead and why nothing is shown.
 * @param {import("./lib/xmlscan.js").Scan} s @param {ManuscriptView} config
 * @returns {{ from: number, to: number, first: number, last: number, closeTo: number } | { why: string }}
 */
export function shownPart(s, config) {
  const { root } = config;
  const container = config.container ?? "text";
  const header = config.header ?? "teiHeader";
  const corpus = config.corpus ?? "teiCorpus";
  const member = config.member ?? "TEI";
  const { text, tokens } = s;
  const cannot = (/** @type {string} */ why) => ({ why: `${t("textview.cannotBound", { root, why })}${source()}` });
  /** @type {{ name: string, ns: string }[]} */
  const open = [];
  /** @type {string | null} */
  let rootNs = null;
  /** @type {string[]} */
  const passed = [];
  /** @type {Token | null} */
  let empty = null;
  let more = false;
  let found = -1;
  let depth = 0;
  for (let i = 0; i < tokens.length && !more; i++) {
    const t = tokens[i];
    if (t.kind === "end") {
      const top = open.pop();
      if (!top) return cannot(say("textview.whyEndUnopened", { line: lineOf(text, t.from), name: t.name }));
      if (top.name !== t.name) return cannot(say("textview.whyEndMismatch", { line: lineOf(text, t.from), name: t.name, open: top.name }));
      if (found >= 0 && open.length === depth) return { from: tokens[found].to, to: t.from, first: found + 1, last: i, closeTo: t.to };
      continue;
    }
    if (t.kind !== "start" && t.kind !== "empty") continue;
    let ns = open.at(-1)?.ns ?? "";
    const colon = t.name.indexOf(":");
    /** @type {string | null} */
    let prefixNs = null;
    if (declaresNamespace(text, t)) {
      for (const a of readTag(text, t.from).tag?.attributes ?? []) {
        const value = decodeValue(text.slice(a.valueFrom, a.valueTo));
        if (a.name === "xmlns") ns = value;
        else if (colon > 0 && a.name === `xmlns:${t.name.slice(0, colon)}`) prefixNs = value;
      }
    }
    rootNs ??= colon > 0 ? (prefixNs ?? "") : ns;
    if (found < 0 && (t.name === root || t.name.endsWith(`:${root}`))) {
      const names = open.map((o) => o.name);
      const parent = names.at(-1);
      const isContainer = root === container;
      const placed = isContainer
        ? names.length === 1 || (names.length === 2 && names[0] === corpus && names[1] === member)
        : parent === container && (names.length === 2 || (names.length === 3 && names[0] === corpus && names[1] === member));
      const why =
        t.name !== root ? say("textview.whyPrefixed")
        : names.includes(header) ? say("textview.whyInHeader", { name: header })
        : !isContainer && !names.includes(container) ? say("textview.whyOutside", { name: container })
        : isContainer && !names.length ? say("textview.whyOutside", { name: member })
        : !placed ? say("textview.whyIn", { name: parent === container ? (names.at(-2) ?? "") : (parent ?? "") })
        : ns !== rootNs ? (ns ? say("textview.whyNamespace", { ns }) : say("textview.whyNoNamespace"))
        : "";
      if (why) {
        if (!empty) passed.push(say("textview.passed", { name: t.name, line: lineOf(text, t.from), why }));
      } else if (empty) more = true;
      else if (t.kind === "empty") empty = t;
      else {
        found = i;
        depth = open.length;
      }
    }
    if (t.kind === "start") open.push({ name: t.name, ns });
  }
  const enclosing = root === container ? member : container;
  if (empty) {
    const others = more ? ` ${t("textview.moreRoots", { root })}` : "";
    return { why: `${t("textview.emptyRoot", { root, container: enclosing, line: lineOf(text, empty.from) })}${others}${source()}` };
  }
  if (s.error) return cannot(t("textview.whyUnreadable", { line: lineOf(text, s.error.at), reason: s.error.reason }));
  if (found >= 0) return cannot(t("textview.whyNoEnd", { root, line: lineOf(text, tokens[found].from) }));
  if (passed.length) {
    return {
      why: `${t("textview.nothingShown", { found: listed(passed), count: passed.length, root, container: enclosing, member, corpus, header })}${source()}`,
    };
  }
  return { why: t("textview.noRoot", { root }) };
}

/** The decoded value of an attribute of the tag at `at`, or "". @param {string} text @param {number} at @param {string} name */
export function valueAt(text, at, name) {
  const { attribute } = readAttribute(text, at, name);
  return attribute ? decodeValue(text.slice(attribute.valueFrom, attribute.valueTo)) : "";
}

/** The core's label of a page break with its n attribute. @param {string} n */
export const pageLabel = (n) => (n ? t("facsimile.page", { label: n }) : t("textview.page"));

/** A template of placeLabels filled with its places; runs of white space close up. @param {string} template @param {Record<string, string>} places */
const fillPlaces = (template, places) => template.replace(/\{(\w+)\}/g, (_, name) => places[name] ?? "").replace(/\s+/g, " ").trim();

/** What the breaks are counted by. @param {ManuscriptView} config @param {boolean} numbered whether line breaks carry a number @returns {Counting} */
export const countingOf = (config, numbered) => ({
  numbered,
  restart: config.lineNumbers?.restartAt ?? [],
  header: numbered ? config.headerLine : undefined,
  headerLabel: config.headerLine?.label ?? t("textview.headerLine"),
});

/** What a tag that opens nothing gives. @type {{ place: string, line: { text: string, header: boolean } | null }} */
const NOTHING = { place: "", line: null };

/**
 * Counts one tag of the shown part and gives what it opens: the label of a
 * page or column divider, or the number or label of a manuscript line. A line
 * break inside a cell opens no manuscript line.
 * @param {Count} state changed in place @param {Token} tok @param {string} text
 * @param {Counting & { config: ManuscriptView }} ctx @param {boolean} inCell
 */
export function countBreak(state, tok, text, { config, numbered, restart, header, headerLabel }, inCell) {
  if (tok.kind !== "start" && tok.kind !== "end" && tok.kind !== "empty") return NOTHING;
  let place = "";
  if (tok.kind !== "end" && tok.name === config.pageBreak) {
    state.page = valueAt(text, tok.from, "n");
    state.column = -1;
    if (restart.includes("page")) state.count = 0;
    const template = config.placeLabels?.page;
    place = (template && fillPlaces(template, { n: state.page, page: state.page, column: "" })) || pageLabel(state.page);
  } else if (tok.kind !== "end" && config.columnBreak && tok.name === config.columnBreak) {
    const letter = ++state.column < 26 ? String.fromCharCode(97 + state.column) : String(state.column + 1);
    if (restart.includes("column")) state.count = 0;
    const template = config.placeLabels?.column;
    place = (template && fillPlaces(template, { n: valueAt(text, tok.from, "n"), page: state.page, column: letter })) || t("textview.column", { column: letter });
  }
  if (header && tok.name === header.element && tok.kind !== "empty") {
    if (tok.kind === "start") state.headers.push(valueAt(text, tok.from, header.attribute).split(/\s+/).includes(header.value));
    else state.headers.pop();
  }
  if (numbered && tok.kind !== "end" && tok.name === config.lineBreak && !inCell) {
    return { place, line: state.headers.includes(true) ? { text: headerLabel, header: true } : { text: String(++state.count), header: false } };
  }
  return place ? { place, line: null } : NOTHING;
}

/**
 * A place of the manuscript: the labels of its page, its column and its line,
 * "" for one that no break has opened, and its rank in the order of the text.
 * @typedef {{ page: string, column: string, line: string, rank: number }} Place
 */

/** The offsets at which the lines of a text begin, counted as XML counts lines. @param {string} text */
function lineStarts(text) {
  const starts = [0];
  for (const m of text.matchAll(/\r\n|\r|\n/g)) starts.push(m.index + m[0].length);
  return starts;
}

/** No stretch. @type {any[]} */
const NONE = [];

/**
 * The place of each point in the manuscript, as the text view labels it, or
 * "" for a point outside the shown part, before its first page or in a text
 * whose shown part cannot be bounded. An element stands where its content
 * begins, so a paragraph written on the line before its first line break
 * stands in the manuscript line that break opens. A point without a column
 * stands for the elements whose start tags end on its line of the file, and
 * where they stand in several manuscript lines the first and the last are
 * named. One pass over the text answers all points.
 * @param {string} text @param {ManuscriptView} config @param {(Point | Offset)[]} points
 * @returns {string[]}
 */
export function manuscriptPlaces(text, config, points) {
  const out = points.map(() => "");
  if (!points.length) return out;
  const s = scan(text);
  const part = shownPart(s, config);
  if (!("from" in part)) return out;
  const starts = lineStarts(text);
  /**
   * A stretch of the text that is asked for: one offset, or a line of the
   * file. `first` and `last` are the places of the elements found on it, and
   * `begin` is the place at which it begins, for one without any.
   * @typedef {{ from: number, to: number, begin: Place | null, first: Place | null, last: Place | null }} Asked
   */
  /** @type {Map<number, Asked>} */
  const offsets = new Map();
  /** @type {Map<number, Asked>} */
  const lines = new Map();
  const answers = points.map((point) => {
    const byLine = "line" in point;
    if (byLine && (!(point.line >= 1) || point.line > starts.length)) return null;
    const lineTo = byLine && point.line < starts.length ? starts[point.line] : text.length;
    const exact = !byLine || point.column > 1;
    const from = byLine ? starts[point.line - 1] + (exact ? point.column - 1 : 0) : point.at;
    const to = exact ? from + 1 : lineTo;
    if (from < part.from || to > part.to || from >= lineTo) return null;
    const asked = exact ? offsets : lines;
    const one = asked.get(from) ?? { from, to, begin: null, first: null, last: null };
    asked.set(from, one);
    return one;
  });
  // The stretches of one kind never overlap, so each kind is passed once, in the order of the text.
  const kinds = [offsets, lines].map((asked) => ({ list: [...asked.values()].sort((a, b) => a.from - b.from), next: 0 }));
  /** The stretches of a kind that [from, to) meets; the pass never goes back before `from`. @param {number} kind @param {number} from @param {number} to */
  const meeting = (kind, from, to) => {
    const k = kinds[kind];
    while (k.next < k.list.length && k.list[k.next].to <= from) k.next++;
    let end = k.next;
    while (end < k.list.length && k.list[end].from < to) end++;
    return end > k.next ? k.list.slice(k.next, end) : NONE;
  };

  const ctx = { config, ...countingOf(config, true) };
  /** @type {Count} */
  const count = { page: "", column: -1, count: 0, headers: [] };
  /** @type {Place} */
  let here = { page: "", column: "", line: "", rank: 0 };
  let cells = 0;
  let depth = 0;
  /** The elements asked for whose content has not begun. @type {{ depth: number, at: Place, asked: Asked[] }[]} */
  let waiting = [];
  const stands = (/** @type {Asked[]} */ asked, /** @type {Place} */ place) => {
    for (const a of asked) {
      if (!a.first || place.rank < a.first.rank) a.first = place;
      if (!a.last || place.rank > a.last.rank) a.last = place;
    }
  };
  const begins = () => {
    for (const w of waiting) stands(w.asked, here);
    waiting = [];
  };
  let at = part.from;
  /** Passes the text up to the next tag, at which the elements that wait begin. @param {number} to */
  const characters = (to) => {
    if (to <= at) return;
    if (waiting.length && /\S/.test(text.slice(at, to))) begins();
    stands(meeting(0, at, to), here);
    for (const a of meeting(1, at, to)) a.begin ??= here;
  };
  for (let i = part.first; i < part.last; i++) {
    const tok = s.tokens[i];
    characters(tok.from);
    at = tok.to;
    const onLines = meeting(1, tok.from, tok.to);
    for (const a of onLines) a.begin ??= here;
    // A parser gives an element the line on which its start tag ends.
    const element = tok.kind === "start" || tok.kind === "empty" ? onLines.filter((a) => tok.to <= a.to) : NONE;
    const inside = meeting(0, tok.from, tok.to);
    const asked = element.length ? [...inside, ...element] : inside;
    if (tok.kind === "cdata") begins();
    const { place, line } = countBreak(count, tok, text, ctx, cells > 0);
    if (place) here = tok.name === config.pageBreak ? { page: place, column: "", line: "", rank: here.rank + 1 } : { ...here, column: place, line: "", rank: here.rank + 1 };
    if (line) {
      here = { ...here, line: line.header ? line.text : t("manuscript.line", { line: line.text }), rank: here.rank + 1 };
      begins();
    }
    const isCell = !!config.cells?.includes(tok.name);
    if (tok.kind === "end") {
      if (isCell && cells > 0) cells--;
      depth--;
      // An element that ends before any content stands where it is written.
      for (let w = waiting.at(-1); w && w.depth > depth; w = waiting.at(-1)) {
        stands(w.asked, w.at);
        waiting.pop();
      }
    } else if (tok.kind === "start") {
      if (isCell) cells++;
      depth++;
    }
    if (!asked.length) continue;
    if (tok.kind === "start" && !place && !line) waiting.push({ depth, at: here, asked });
    else stands(asked, here);
  }
  characters(part.to);

  const carriesPage = !!config.placeLabels?.column?.includes("{page}");
  const label = (/** @type {Place} */ p) => [p.column && carriesPage ? "" : p.page, p.column, p.line].filter(Boolean).join(", ");
  answers.forEach((a, i) => {
    const first = a?.first ?? a?.begin;
    const last = a?.last ?? first;
    if (!first || !last) return;
    const from = label(first);
    const to = first.page === last.page && first.column === last.column ? last.line : label(last);
    out[i] = first.rank === last.rank || !from || !to ? from || label(last) : t("manuscript.span", { from, to });
  });
  return out;
}
