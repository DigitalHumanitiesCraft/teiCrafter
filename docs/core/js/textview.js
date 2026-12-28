// The text view: the same CodeMirror state as the XML view, with the markup
// hidden. One document, one undo history, byte-exact saving: nothing is
// converted, the view only decides what is drawn. Tags become invisible atomic
// ranges, structure becomes layout (blocks, line breaks, page dividers),
// marked passages become styled spans, and open spots stay visible as open,
// drawn in their meaning where the configuration names the text around their
// content (delimiters) or a badge for part of their marker.
// An edit updates a drawn view incrementally from checkpoints left after
// visible text where no mark, cell or header element is open, rescanning only
// from the checkpoint before the earliest change until converging on a mapped
// checkpoint in the same state (O(edit) per edit). Edits that cannot be placed
// incrementally fall back to a full build, which yields the same result.
// Edits that would cut or silently remove hidden markup are refused. The
// module knows TEI conventions through its configuration only, never an
// edition.
// What is markup, where the shown part begins and ends, where a mark's tags
// lie and where a reference ends come from the scanner of the library layer
// (TC-SEC-02). Every place an edit writes to is checked against its tokens
// after the view has moved it: it lies inside the shown part, in character
// data between tokens and outside a reference, so a comment, a CDATA section,
// a processing instruction or the document type declaration never moves the
// range that may be edited. A deletion or a replacement passes only where
// what the view draws changes afterwards, in the layout shown: its characters,
// its lines and its widgets; besides, it never removes an element the view
// draws nothing for, a comment, a CDATA section or a processing instruction.
// Source places drawn at the same spot are one place for the person: the
// caret rests on one of them, an arrow key always moves it on screen, and
// Backspace and Delete work on what is drawn beside it.

import { Decoration, defaultKeymap, EditorSelection, EditorState, EditorView, keymap, Prec, RangeSet, StateEffect, StateField, Transaction, WidgetType } from "../vendor/codemirror/codemirror.js";
import { decodeValue, escapeAttribute, escapeText, forbiddenAt, forbiddenCharacter } from "./lib/escape.js";
import { readAttribute, readTag, referenceEnd, scan } from "./lib/xmlscan.js";
import { formOf, insertForm, newIds, PLAIN_SIGN, readTyped, spotAt, withoutSign } from "./insert.js";
import { t } from "./labels.js";
import { countBreak, countingOf, declaresNamespace, listed, pageLabel, shownPart, valueAt } from "./manuscript.js";
import {
  attributesAt,
  hasPointerIn,
  insideWord,
  keptInUnits,
  lineAtIn,
  lineBreakBeforeIn,
  lineSpanIn,
  unitAround,
  unitsAround,
  windowedJoin,
  windowedLineBreakPlace,
  windowedRemove,
  windowedSettle,
  windowedSplit,
} from "./words.js";

export { shownPart };

/** The structural parts of TEI <text>, treated as blocks and never as marks when the text view shows the container. */
const SECTIONS = ["front", "body", "back"];
/** Whether an element is a structural part (front, body, back) of the shown container. @param {TextViewConfig} config @param {string} name */
const isSection = (config, name) => config.root === (config.container ?? "text") && SECTIONS.includes(name);
/** Whether an element stands as a block of the text view, including front, body and back when root is the container. @param {TextViewConfig} config @param {string} name */
const isBlock = (config, name) => config.blocks.includes(name) || isSection(config, name);
/** The block elements for the word model, including cells and any structural parts of the shown container. @param {TextViewConfig} config */
const wordBlocks = (config) => [...config.blocks, ...(config.cells ?? []), ...(config.root === (config.container ?? "text") ? SECTIONS : [])];
/** The line break element inside a word: bare where breakInside is true, else with its configured attribute. @param {string} element @param {true | { attribute: string, value: string }} inside */
const insideBreak = (element, inside) => (typeof inside === "object" ? withAttribute(element, inside.attribute, inside.value) : element);
/** An empty element with one more attribute at the end of its start tag. @param {string} element @param {string} name @param {string} value */
const withAttribute = (element, name, value) => element.replace(/\/?>(?:<\/[^<>]*>)?$/, (end) => ` ${name}="${escapeAttribute(value, '"')}"${end}`);

/** View context passed to the windowed helpers of js/words.js. @param {TextViewConfig} config @param {"lines" | "flow"} layout */
export const wordView = (config, layout) => ({
  lineBreak: config.lineBreak,
  blocks: wordBlocks(config),
  root: config.root,
  pageBreak: config.pageBreak,
  columnBreak: config.columnBreak,
  numbered: layout === "lines" && !!config.lineNumbers,
  marks: config.marks ? Object.fromEntries(Object.keys(config.marks).map((name) => [name, markName(config, name)])) : null,
  labels: config.labels,
  titleOf: config.titleOf,
});

/**
 * Whether an element is drawn as a mark. With `otherMarks` an element the
 * configuration names neither as a mark nor as structure is one as well, as
 * an element of the schema a person chose beside the edition's own. An entry
 * of `marks` may except values of an attribute; without `attrs`, the text of
 * the tag after the name, such an element counts as a mark.
 * @param {TextViewConfig} config @param {string} name @param {string} [attrs]
 */
export const isMark = (config, name, attrs) => canMark(config, name) && !(attrs !== undefined && isExcepted(config, name, attrs));
/** Whether the values an element has are all among those its entry in `marks` excepts. @param {TextViewConfig} config @param {string} name @param {string} attrs */
function isExcepted(config, name, attrs) {
  const entry = config.marks?.[name];
  if (typeof entry !== "object") return false;
  const values = attributeOf(attrs, entry.attribute).split(/\s+/).filter(Boolean);
  return values.length > 0 && values.every((v) => !!entry.except?.includes(v));
}
/** Whether elements of a name are drawn as marks. @param {TextViewConfig} config @param {string} name */
const canMark = (config, name) =>
  config.marks && !config.otherMarks ? Object.hasOwn(config.marks, name) : isInline(config, name);
/** Whether an element stands within a line of the text and is neither a word nor part of its layout. @param {TextViewConfig} config @param {string} name */
const isInline = (config, name) => name !== config.lineBreak && !isDivider(config, name) && !isBlock(config, name) && !isCell(config, name) && name !== config.root && !isWordElement(config, name);
/** Whether an element is the word or punctuation element of the word model, which the view draws as text and never as a mark. @param {TextViewConfig} config @param {string} name */
const isWordElement = (config, name) => !!config.words && (name === config.words.element || name === config.words.punctuation);
/** Whether an element is a page or column break, drawn as a divider on a line of its own. @param {TextViewConfig} config @param {string} name */
const isDivider = (config, name) => name === config.pageBreak || (!!config.columnBreak && name === config.columnBreak);
/** Whether an element is a cell of a table row. @param {TextViewConfig} config @param {string} name */
const isCell = (config, name) => !!config.cells?.includes(name);
/** Whether a token is a tag of a cell. @param {TextViewConfig} config @param {Token} t */
const cellTag = (config, t) => (t.kind === "start" || t.kind === "end" || t.kind === "empty") && isCell(config, t.name);

/**
 * Whether [from, to) of a text holds a tag of a cell, so that wrapping it
 * would reach across the border of a cell.
 * @param {string} text @param {number} from @param {number} to @param {TextViewConfig} config
 */
export function crossesCell(text, from, to, config) {
  if (!config.cells?.length) return false;
  return scan(text).tokens.some((t) => t.from < to && t.to > from && cellTag(config, t));
}
/** The attributes a drawn mark carries: its element, the registry entry that describes it and the value its entry in `marks` depends on. @param {TextViewConfig} config @param {string} name @param {string} attrs */
const markData = (config, name, attrs) => {
  const action = config.action?.(name, attrs);
  const entry = config.marks?.[name];
  return { "data-el": name, ...(action ? { "data-action": action } : {}), ...(typeof entry === "object" ? { "data-value": attributeOf(attrs, entry.attribute) } : {}) };
};
/** The name of a mark as the view says it. @param {TextViewConfig} config @param {string} name */
export const markName = (config, name) => {
  const entry = config.marks?.[name];
  return typeof entry === "object" ? entry.label : (entry ?? name);
};

/** Characters of source between two checkpoints of a scan, at least. */
const SPACING = 2048;
/** Minimum pause in milliseconds before reporting the same refusal twice in a row. */
const REFUSAL_PAUSE = 1000;
/** How far from a word the anchor of a passage that ends at it is looked for, in characters. */
const BESIDE = 1024;
/** The edits that type or delete single letters. */
const LETTER_EDITS = ["input.type", "delete.backward", "delete.forward"];
/** How many deleted words a note about passages of other files names one by one. */
const TIED_NAMED = 3;
/** Above how many places an edit reads the document once for all of them instead of once for each. */
const MANY = 20;
/** How far in milliseconds an inserted sign is dated back, more than the pause within which the history joins typing. */
const UNJOINED = 1000;
/** Sentinel outcomes for an incremental scan pass. */
const END = -1;
const MORE_TEXT = -2;
const ABORT = -3;

/**
 * @typedef {{
 *   root: string, lineBreak: string, pageBreak: string, blocks: string[], cells?: string[],
 *   marks?: Record<string, string | { label: string, attribute: string, except?: string[] }> | null, otherMarks?: boolean, missing?: (name: string, attrs: string) => boolean,
 *   action?: (name: string, attrs: string) => string, titleOf?: (name: string, attrs: string) => string, second?: (name: string, before: string) => boolean, labels?: Record<string, string>,
 *   badges: { pattern: string, text: string, tip: string }[],
 *   delimiters?: { key: string, open: string, close: string }[],
 *   container?: string, header?: string, corpus?: string, member?: string,
 *   columnBreak?: string, lineNumbers?: { restartAt?: ("page" | "column")[] },
 *   headerLine?: { element: string, attribute: string, value: string, label?: string },
 *   placeLabels?: { page?: string, column?: string },
 *   words?: import("./words.js").WordsConfig | null, writeEmpty?: "self-closing" | "as-file", enterWrites?: "line" | "element",
 *   reserved?: () => import("./words.js").ReservedRead, letters?: () => boolean,
 *   pointedFrom?: (id: string, side?: "start" | "end") => string[], passageAnchor?: string, imageAttribute?: string,
 *   insertions?: import("./insert.js").Insertions | null, writtenForm?: { attributeOrder?: import("./actions.js").AttributeOrder, block?: boolean } | null,
 * }} TextViewConfig `second` says whether an element right after another
 *   holds the second reading of a pair, which is drawn quieter, `letters` says whether an action stands inside a word, so
 *   that letters of a word can be selected beside whole words; `pointedFrom`
 *   names the other files that point to an identifier, with a side only those
 *   whose passage begins or ends there, `passageAnchor` the element at which
 *   their passages begin and end beside a word, and `imageAttribute` the
 *   attribute beside facs that ties a line break to its zone in the image
 * @typedef {{
 *   openWork: (text: string, state?: EditorState) => { from: number, to: number, key: string }[],
 *   refresh?: (tr: import("../vendor/codemirror/codemirror.js").Transaction) => boolean,
 *   onRefuse: (message: string) => void,
 *   onRefuseGone?: () => void,
 *   onNote?: (message: string, place?: { from: number, after: number, letters: boolean } | null) => void,
 *   onPage: (pos: number) => void,
 *   onMarkKey: (mark: Mark) => void,
 *   onChoose?: (entries: import("./insert.js").Entry[]) => void,
 * }} TextViewHooks `onNote` hears what an edit did that is to be known or checked, with the place it speaks of
 *   after the edit, as its start and the number of characters behind it, and whether the edit typed or deleted letters;
 *   "" says that an edit of words left nothing to say, so what was said before no longer holds
 * @typedef {{ name: string, attrs: string, openFrom: number, openTo: number, closeFrom: number, closeTo: number, second?: boolean }} Mark
 * @typedef {{ from: number, to: number, kind: "markup" | "reference" | "badge" | "cdata" | "delimiter", shows: string, element?: { from: number, to: number } }} Hidden
 * @typedef {{ from: number, to: number, tags: Token[], wall: boolean, end?: boolean }} Gap
 * @typedef {{ from: number, to: number, at: number }} EmptyLine
 * @typedef {{ from: number, to: number, closed: boolean }} Blocked
 * @typedef {import("./lib/xmlscan.js").Token} Token
 * @typedef {{ pos: number, count: number, column: number, page: string, word: number, joinStack: { name: string, after: boolean }[] }} Checkpoint
 * @typedef {{ oldFrom: number, oldTo: number, newFrom: number, newTo: number }} Region
 * @typedef {{
 *   id: number,
 *   deco: import("../vendor/codemirror/codemirror.js").DecorationSet,
 *   atomic: RangeSet<any>,
 *   hiddenSet: RangeSet<any>,
 *   tokenSet: RangeSet<any>,
 *   gapSet: RangeSet<any>,
 *   blockedSet: RangeSet<any>,
 *   startSet: RangeSet<any>,
 *   emptyLineSet: RangeSet<any>,
 *   cellSet: RangeSet<any>,
 *   marks: Mark[],
 *   root: { from: number, to: number } | null,
 *   hidden: Hidden[],
 *   tokens: Token[],
 *   blocked: Blocked[],
 *   starts: number[],
 *   gaps: Gap[],
 *   emptyLines: EmptyLine[],
 *   cells: { from: number, to: number }[],
 *   regions?: Region[] | null,
 *   prevId?: number | null,
 * }} Built
 * @typedef {{ built: Built, checkpoints: Checkpoint[], spots: boolean, spotsRef: { from: number, to: number, key: string }[], close: { from: number, to: number } | null, doc: EditorState["doc"] }} Value
 */

const TEXT = {
  get REFUSED() {
    return t("textview.refused");
  },
  get REFUSED_COMMAND() {
    return t("textview.refusedCommand");
  },
  get REFUSED_OUTSIDE() {
    return t("textview.refusedOutside");
  },
  get NO_TEXT() {
    return `${nothing("written")}: ${t("textview.noText")}${TEXT.SOURCE}`;
  },
  get UNWRITABLE() {
    return `${nothing("written")}: ${t("textview.unwritable")}${TEXT.SOURCE}`;
  },
  get EMPTY_NOTE() {
    return `${t("textview.emptyNote")}${TEXT.SOURCE}`;
  },
  get CDATA_TIP() {
    return `${t("textview.cdataTip")}${TEXT.SOURCE}`;
  },
  get SOURCE() {
    return ` ${t("textview.source")}`;
  },
  get INDENTATION() {
    return `${nothing("written")}: ${t("textview.indentation")}${TEXT.SOURCE}`;
  },
  get BETWEEN() {
    return `${nothing("written")}: ${t("textview.between")}`;
  },
  get FLOW_BREAK() {
    return t("textview.flowBreak");
  },
  get CELL_LINE() {
    return t("textview.cellLine");
  },
  get CELL_TIP() {
    return t("textview.cellTip");
  },
  get EMPTY_CELL_TIP() {
    return t("textview.emptyCellTip");
  },
  get CLOSED_CELL_TIP() {
    return t("textview.closedCellTip");
  },
  get UNDONE() {
    return t("textview.undone");
  },
  get REDONE() {
    return t("textview.redone");
  },
};
/** "Nothing written" and its kin, the start of every refusal. @param {"written" | "deleted" | "replaced" | "moved"} verb */
const nothing = (verb) => t(`textview.nothing.${verb}`);
/** The lookup of texts under another name, for places whose tokens are called t. */
const say = t;
const CHECKED_EDITS = ["input.type", "input.paste", "input.drop", "move.drop", "input.replace", "input.linebreak", "delete.backward", "delete.forward", "delete.selection", "delete.cut"];
/** @param {string} name the empty block where typing begins */
const emptyBlockNote = (name) => t("textview.emptyBlock", { name });
/** Why nothing is written at a place inside one of these. @param {"comment" | "pi" | "cdata" | "reference" | "badge" | "delimiter"} kind */
const inside = (kind) => `${nothing("written")}: ${t(`textview.inside.${kind}`)}${kind === "reference" || kind === "badge" ? "" : TEXT.SOURCE}`;
/** The constructs a deletion never removes unseen, as the refusal names them. @param {string} kind */
const quietName = (kind) => t(`textview.quiet.${kind}`);
/** The same beside the caret, with what the view does with them. @param {string} kind */
const besideName = (kind) => t(`textview.beside.${kind}`);
/** Markup the view does not show, at a place or in a selection; the card wording TEXT.REFUSED is kept for marks. @param {"written" | "deleted"} verb @param {string} tag */
const markupHere = (verb, tag) => `${nothing(verb)}: ${tag ? t("textview.markupHereTag", { tag }) : t("textview.markupHere")}${TEXT.SOURCE}`;
/** @param {"written" | "deleted"} verb */
const sourceHere = (verb) => `${nothing(verb)}: ${t("textview.sourceHere")}${TEXT.SOURCE}`;
/** @param {"written" | "deleted"} verb @param {string} name */
const elementLost = (verb, name) => `${nothing(verb)}: ${t("textview.elementLost", { name })}`;
/** @param {"written" | "deleted"} verb */
const cdataEnd = (verb) => `${nothing(verb)}: ${t("textview.cdataEnd")}`;
/** A deletion after which the view would draw the same. @param {"written" | "deleted"} verb @param {string} what */
const unchanged = (verb, what) => `${nothing(verb)}: ${t("textview.unchanged", { what })}${TEXT.SOURCE}`;
/** @param {string[]} items */
const dragRefused = (items) => `${nothing("moved")}: ${t("textview.dragRefused", { items: listed(items) })}${TEXT.SOURCE}`;
/** Replace all with `outside` of `all` hits outside the main text. @param {number} outside @param {number} all */
const hitsOutside = (outside, all) =>
  `${nothing("replaced")}: ${outside < all ? t("textview.someHitsOutside", { count: outside, all }) : t("textview.allHitsOutside", { count: all })}`;
/** Why nothing is written or removed at the border of two cells. @param {"written" | "deleted"} verb */
const cellBorder = (verb) => `${nothing(verb)}: ${t("textview.cellBorder")}`;
/** Why nothing is written beside a cell written as an empty element. @param {string} name */
const closedCell = (name) => `${nothing("written")}: ${t("textview.closedCell", { name })}`;

/** How the text an edit brings was given, for the refusal of a character. */
const GIVEN = /** @type {const} */ ([["input.paste", "pasted"], ["input.drop", "dropped"], ["move.drop", "dropped"]]);

// A line end of the source with the indentation after it is layout, not text;
// spaces before it or between it and the text are drawn, so that a typed space
// is seen. It runs on character data only, between scanner tokens.
const LAYOUT = /(?:\r?\n[ \t]*)+/g;
// Inside a word element, spaces and tabs before a line end are also layout, not visible spaces of the word.
const WORD_LAYOUT = /[ \t]*(?:\r?\n[ \t]*)+/g;
const NAMED = /** @type {Record<string, string>} */ ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" });
const HIDE = Decoration.replace({});

class Label extends WidgetType {
  /**
   * @param {string} text @param {string} cls @param {string} [tip]
   * @param {((pos: number) => void) | null} [onClick] receives the label's current document position at click time
   * @param {Record<string, string>} [data] attributes of the drawn element
   */
  constructor(text, cls, tip = "", onClick = null, data = {}) {
    super();
    this.text = text;
    this.cls = cls;
    this.tip = tip;
    this.onClick = onClick;
    this.data = data;
  }
  /** What the label puts on screen, as the comparison of drawn text reads it. */
  get shows() {
    if (this.cls === "tv-space" || this.cls === "tv-entity" || this.cls === "tv-cdata") return this.text;
    if (this.cls === "tv-break") return "\n";
    return `\uE000${this.text}\uE000`;
  }
  /** @param {Label} other */
  eq(other) {
    return this.onClick === other.onClick && other.text === this.text && other.cls === this.cls && other.tip === this.tip && JSON.stringify(other.data) === JSON.stringify(this.data);
  }
  /** @param {EditorView} view */
  toDOM(view) {
    const el = document.createElement("span");
    el.className = this.cls;
    el.textContent = this.text;
    if (this.tip) el.title = this.tip;
    for (const [name, value] of Object.entries(this.data)) el.setAttribute(name, value);
    if (this.onClick) {
      const run = this.onClick;
      el.addEventListener("mousedown", (e) => {
        e.preventDefault();
        run(view ? view.posAtDOM(el) : 0);
      });
    }
    return el;
  }
  /** @param {Event} e */
  ignoreEvent(e) {
    return !!this.onClick && e.type === "mousedown";
  }
}

const SPACE_WIDGET = new Label(" ", "tv-space");
const JOIN_WIDGET = new Label("", "tv-space");
const BREAK_WIDGET = new Label("", "tv-break");

/** The character a complete reference stands for, or the reference itself where it names no predefined entity. @param {string} ref */
function decodeReference(ref) {
  if (ref[1] === "#") {
    const code = ref[2] === "x" ? Number.parseInt(ref.slice(3, -1), 16) : Number(ref.slice(2, -1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : ref;
  }
  const name = ref.slice(1, -1);
  return Object.hasOwn(NAMED, name) ? NAMED[name] : ref;
}

/** Character data with its complete references resolved through the library's reader. @param {string} text */
function resolveReferences(text) {
  let out = "";
  let at = 0;
  for (let i = text.indexOf("&"); i >= 0; i = text.indexOf("&", i + 1)) {
    const { to } = referenceEnd(text, i);
    if (to < 0) continue;
    out += text.slice(at, i) + decodeReference(text.slice(i, to));
    at = to;
    i = to - 1;
  }
  return out + text.slice(at);
}

/**
 * The value of an attribute in the attribute text of a tag as a parser reads
 * it, references resolved, or "".
 * @param {string} attrs @param {string} name
 */
export function attributeOf(attrs, name) {
  const tag = `<x${attrs}>`;
  const { attribute } = readAttribute(tag, 0, name);
  return attribute ? decodeValue(tag.slice(attribute.valueFrom, attribute.valueTo)) : "";
}

/** Whether the shown part of a text carries explicit line breaks, which decides the default layout. @param {string} text @param {TextViewConfig} config */
export function hasLineBreaks(text, config) {
  const s = scan(text);
  const part = shownPart(s, config);
  if (!("from" in part)) return false;
  return s.tokens.slice(part.first, part.last).some((t) => t.name === config.lineBreak && (t.kind === "start" || t.kind === "empty"));
}

/**
 * Windowed version of `hasLineBreaks` on a CodeMirror document (64 KiB
 * expanding), avoiding a full-document scan when a line break appears near
 * the start of the shown part.
 * @param {EditorState["doc"] | string} doc @param {TextViewConfig} config
 */
export function hasLineBreaksIn(doc, config) {
  if (typeof doc === "string") return hasLineBreaks(doc, config);
  if (doc.length <= 65536) return hasLineBreaks(doc.sliceString(0, doc.length), config);
  const { root, lineBreak } = config;
  const container = config.container ?? "text";
  const header = config.header ?? "teiHeader";
  const corpus = config.corpus ?? "teiCorpus";
  const member = config.member ?? "TEI";
  for (let size = 65536; ; size *= 4) {
    if (size >= doc.length) return hasLineBreaks(doc.sliceString(0, doc.length), config);
    const text = doc.sliceString(0, size);
    const s = scan(text);
    /** @type {{ name: string, ns: string }[]} */
    const open = [];
    /** @type {string | null} */
    let rootNs = null;
    let inRoot = false;
    let depth = 0;
    for (const tok of s.tokens) {
      if (tok.kind === "end") {
        const top = open.pop();
        if (!top || top.name !== tok.name) return hasLineBreaks(doc.sliceString(0, doc.length), config);
        if (inRoot && open.length === depth) return false;
        continue;
      }
      if (tok.kind !== "start" && tok.kind !== "empty") continue;
      if (inRoot && tok.name === lineBreak) return true;
      let ns = open.at(-1)?.ns ?? "";
      const colon = tok.name.indexOf(":");
      /** @type {string | null} */
      let prefixNs = null;
      if (declaresNamespace(text, tok)) {
        for (const a of readTag(text, tok.from).tag?.attributes ?? []) {
          const value = decodeValue(text.slice(a.valueFrom, a.valueTo));
          if (a.name === "xmlns") ns = value;
          else if (colon > 0 && a.name === `xmlns:${tok.name.slice(0, colon)}`) prefixNs = value;
        }
      }
      rootNs ??= colon > 0 ? (prefixNs ?? "") : ns;
      if (!inRoot && tok.name === root) {
        const names = open.map((o) => o.name);
        const parent = names.at(-1);
        const isContainer = root === container;
        const placed = isContainer
          ? names.length === 1 || (names.length === 2 && names[0] === corpus && names[1] === member)
          : parent === container && (names.length === 2 || (names.length === 3 && names[0] === corpus && names[1] === member));
        if (!names.includes(header) && placed && ns === rootNs) {
          if (tok.kind === "empty") return false;
          inRoot = true;
          depth = open.length;
        }
      }
      if (tok.kind === "start") open.push({ name: tok.name, ns });
    }
  }
}

/** Helper wrapping a metadata record in a RangeSet-compatible Decoration range. */
const markRange = (/** @type {number} */ from, /** @type {number} */ to, /** @type {any} */ data) =>
  (to > from ? Decoration.mark({ data }).range(from, to) : Decoration.widget({ data, side: -1 }).range(from));

/**
 * Shared context for building and incrementally updating one text view.
 * @typedef {{
 *   config: TextViewConfig, hooks: TextViewHooks, layout: "lines" | "flow",
 *   numbered: boolean, onPage: (pos: number) => void,
 *   restart: ("page" | "column")[], header: TextViewConfig["headerLine"] | undefined,
 *   headerLabel: string, joinMode: boolean,
 * }} BuildContext
 */

/** The end offset of an empty line break tag, including an immediate matching end tag. @param {{ tags: Token[] }} g @param {Token} tok */
function emptyBreakEnd(g, tok) {
  if (tok.kind !== "start") return tok.to;
  const next = g.tags[g.tags.indexOf(tok) + 1];
  return next && next.kind === "end" && next.name === tok.name && next.from === tok.to ? next.to : tok.to;
}

/**
 * Single-pass scanner over the shown part (full or from a checkpoint),
 * producing CodeMirror decorations and RangeSet-backed metadata.
 */
class Scan {
  /**
   * @param {string} text @param {number} base @param {number} docLength
   * @param {BuildContext} ctx @param {number} rootEnd in `text` (Infinity if unknown)
   */
  constructor(text, base, docLength, ctx, rootEnd) {
    this.text = text;
    this.base = base;
    this.docLength = docLength;
    this.tail = base + text.length >= docLength;
    this.ctx = ctx;
    this.rootEnd = rootEnd;
    this.update = false;
    /** @type {import("../vendor/codemirror/codemirror.js").Range<Decoration>[]} */
    this.decos = [];
    /** @type {import("../vendor/codemirror/codemirror.js").Range<any>[]} */
    this.atomicRanges = [];
    /** @type {import("../vendor/codemirror/codemirror.js").Range<any>[]} */
    this.hiddenRanges = [];
    /** @type {import("../vendor/codemirror/codemirror.js").Range<any>[]} */
    this.tokenRanges = [];
    /** @type {import("../vendor/codemirror/codemirror.js").Range<any>[]} */
    this.gapRanges = [];
    /** @type {import("../vendor/codemirror/codemirror.js").Range<any>[]} */
    this.blockedRanges = [];
    /** @type {import("../vendor/codemirror/codemirror.js").Range<any>[]} */
    this.startRanges = [];
    /** @type {import("../vendor/codemirror/codemirror.js").Range<any>[]} */
    this.emptyLineRanges = [];
    /** @type {import("../vendor/codemirror/codemirror.js").Range<any>[]} */
    this.cellRanges = [];
    /** @type {Mark[]} */
    this.marks = [];
    /** @type {Checkpoint[]} */
    this.checkpoints = [];
    /** @type {number[]} line number widget positions in document coordinates */
    this.numberAt = [];
    /** @type {{ from: number, to: number, tags: Token[], layout: boolean, wordBoundary: boolean, joined: boolean, newlines: number[], places: Map<number, string>, lines: Map<number, { text: string, header: boolean }> } | null} */
    this.gap = null;
    this.lastVisible = "";
    this.first = false;
    this.justWidget = false;
    this.blockedEnd = -1;
    /** @type {{ name: string, attrs: string, openFrom: number, openTo: number, drawn: boolean }[]} the open elements of the names in marks, also one whose value is excepted, so that each end tag closes its own */
    this.stack = [];
    /** @type {number[]} */
    this.openCells = [];
    /** @type {boolean[]} */
    this.headers = [];
    /** @type {{ name: string, after: boolean }[]} */
    this.joinStack = [];
    this.count = 0;
    this.column = -1;
    this.page = "";
    this.word = 0;
    this.amp = -1;
  }

  /** Restarts scanning at a saved checkpoint. @param {number} at in `text` @param {Checkpoint} cp */
  restart(at, cp) {
    this.gap = null;
    this.first = false;
    this.justWidget = false;
    this.blockedEnd = -1;
    this.lastVisible = at > 0 ? this.text.charAt(at - 1) : "";
    this.stack = [];
    this.openCells = [];
    this.headers = [];
    this.count = cp.count;
    this.column = cp.column;
    this.page = cp.page;
    this.word = cp.word;
    this.joinStack = cp.joinStack.map((x) => ({ ...x }));
  }

  /** Captures the current scan state as a checkpoint. @param {number} pos document offset */
  checkpoint(pos) {
    return {
      pos,
      count: this.count,
      column: this.column,
      page: this.page,
      word: this.word,
      joinStack: this.joinStack.map((x) => ({ ...x })),
    };
  }

  /**
   * @param {number} from @param {number} to @param {Label | null} [widget]
   * @param {Hidden["kind"]} [kind] @param {number} [elementLead]
   */
  hide(from, to, widget = null, kind = "markup", elementLead = -1) {
    if (to <= from && !widget) return;
    const b = this.base;
    this.decos.push((widget ? Decoration.replace({ widget }) : HIDE).range(from + b, to + b));
    if (to > from) {
      this.atomicRanges.push(HIDE.range(from + b, to + b));
      this.hiddenRanges.push(markRange(from + b, to + b, { kind, shows: widget ? widget.shows : "", ...(elementLead >= 0 ? { elementLead } : {}) }));
    }
  }

  /** @param {number} pos @param {string} cls */
  lineClass(pos, cls) {
    this.decos.push(Decoration.line({ class: cls }).range(pos + this.base));
  }

  /** @param {number} from @param {number} to @param {Token | null} tag @param {boolean} [layoutNewline] @param {boolean} [layoutSpace] */
  hidePiece(from, to, tag, layoutNewline = false, layoutSpace = false) {
    this.gap ??= { from, to, tags: [], layout: false, wordBoundary: false, joined: false, newlines: [], places: new Map(), lines: new Map() };
    this.gap.to = to;
    if (tag) this.gap.tags.push(tag);
    if (layoutNewline) {
      if (layoutSpace) this.gap.layout = true;
      for (let i = this.text.indexOf("\n", from); i >= 0 && i < to; i = this.text.indexOf("\n", i + 1)) this.gap.newlines.push(i);
    }
  }

  /** Next "&" at or after `from` in `this.text`. @param {number} from */
  ampFrom(from) {
    if (this.amp !== -2 && this.amp < from) this.amp = this.text.indexOf("&", from);
    if (this.amp === -1) this.amp = -2;
    return this.amp === -2 ? -1 : this.amp;
  }

  /**
   * Flushes the open gap before visible text (or at the end of the shown part).
   * @param {boolean} atStart @param {boolean} [atEnd] @param {string} [nextChar]
   */
  flush(atStart, atEnd = false, nextChar = "") {
    if (!this.gap) return;
    const g = this.gap;
    this.gap = null;
    const { config, layout, numbered, onPage } = this.ctx;
    const { text, base } = this;
    const { newlines } = g;
    const border = g.tags.some((t) => cellTag(config, t));
    const lay = this.openCells.length || border ? "flow" : layout;
    const pages = g.tags.filter((t) => isDivider(config, t.name) && t.kind !== "end");
    const breaks = lay === "lines" ? g.tags.filter((t) => t.name === config.lineBreak && t.kind !== "end") : [];
    // Under numbered manuscript lines, block tags mid-manuscript-line do not inject visual line breaks.
    const block = !atEnd && (atStart || (g.tags.some((t) => isBlock(config, t.name)) && (!numbered || pages.length > 0 || breaks.length > 0)));
    const blockStart = g.tags.filter((t) => t.kind === "end" && isBlock(config, t.name)).length > 1 ? "tv-block-start tv-group-start" : "tv-block-start";
    const lb = g.tags.some((t) => t.name === config.lineBreak && t.kind !== "end");
    /** @type {{ at: number, line: string }[]} */
    const keep = [];
    /** @type {{ from: number, to: number, widget: Label }[]} */
    const widgets = [];
    let cursor = g.from;
    const lines = (/** @type {{ t: Token, line: string }[]} */ anchors) => {
      for (const { t, line } of anchors) {
        const end = t.name === config.lineBreak ? emptyBreakEnd(g, t) : t.to;
        const before = newlines.filter((n) => n >= cursor && n < t.from).at(-1);
        if (before !== undefined) keep.push({ at: before, line });
        else widgets.push({ from: t.from, to: end, widget: BREAK_WIDGET });
        cursor = end;
      }
    };
    const lastBlock = g.tags.findLast((t) => isBlock(config, t.name));
    const beforeBlock = lastBlock && !pages.length && block ? breaks.filter((t) => t.from < lastBlock.from) : [];
    if (pages.length) {
      for (const pb of pages) {
        lines(breaks.filter((t) => t.from >= cursor && t.from < pb.from).map((t) => ({ t, line: "" })));
        const at = pb.from;
        const before = newlines.filter((n) => n >= cursor && n < at).at(-1);
        const page = pb.name === config.pageBreak;
        if (before !== undefined) keep.push({ at: before, line: page ? "tv-page-line" : "tv-column-line" });
        const label = g.places.get(at) ?? pageLabel(valueAt(text, at, "n"));
        widgets.push({ from: at, to: pb.to, widget: new Label(label, page ? "tv-page" : "tv-column", t(page ? "textview.pageTip" : "textview.columnTip"), onPage) });
        cursor = pb.to;
      }
      const following = breaks.filter((t) => t.from >= cursor);
      if (atEnd) lines(following.map((t) => ({ t, line: "" })));
      else if (following.length > 1) lines(following.map((t, i) => ({ t, line: i ? "" : blockStart })));
      else {
        const after = newlines.filter((n) => n >= cursor).at(-1);
        if (after !== undefined) keep.push({ at: after, line: blockStart });
      }
    } else if (atEnd) {
      lines(breaks.map((t) => ({ t, line: "" })));
    } else if (!block && border) {
      widgets.push({ from: g.from, to: g.to, widget: new Label("│", "tv-cell", TEXT.CELL_TIP) });
    } else if (beforeBlock.length || breaks.length > 1) {
      const after = breaks.filter((t) => !beforeBlock.includes(t));
      const anchor = after[0] ?? lastBlock;
      lines([
        ...beforeBlock.map((t) => ({ t, line: "" })),
        ...(block && anchor ? [{ t: anchor, line: blockStart }] : []),
        ...(block ? after.slice(1) : after).map((t) => ({ t, line: "" })),
      ]);
    } else if (block || (lb && lay === "lines")) {
      const last = newlines.at(-1);
      if (last !== undefined) keep.push({ at: last, line: block ? blockStart : "" });
      else {
        widgets.push({ from: g.from, to: g.to, widget: BREAK_WIDGET });
        if (block) this.startRanges.push(markRange(g.to + base, g.to + base, true));
      }
    } else if (lb || g.layout || (g.wordBoundary && nextChar !== "" && !/[ \t]/.test(this.lastVisible) && !/[ \t]/.test(nextChar))) {
      const joined = (lb && /[-¬]$/.test(this.lastVisible)) || g.joined;
      widgets.push({ from: g.from, to: g.to, widget: joined ? JOIN_WIDGET : SPACE_WIDGET });
    }
    const lead = atStart ? keep.reduce((/** @type {{ at: number, line: string } | null} */ m, k) => (!m || k.at < m.at ? k : m), null) : null;
    if (lead && !widgets.some((w) => w.from < lead.at)) {
      keep.splice(keep.indexOf(lead), 1);
      if (lead.line) {
        this.lineClass(g.from, lead.line);
        this.startRanges.push(markRange(g.from + base, g.from + base, true));
      }
    }
    const cuts = [...keep.map((k) => ({ from: k.at, to: k.at + 1, widget: null })), ...widgets].sort((a, b) => a.from - b.from);
    const wall = pages.length > 0 || g.tags.some((t) => isBlock(config, t.name));
    /** @type {Token[]} */
    const editable = [];
    if (lay === "lines" && (atStart || atEnd || wall)) {
      let inBlock = !atStart;
      for (const tok of g.tags) {
        if (isBlock(config, tok.name)) inBlock = tok.kind === "start";
        else if (inBlock && tok.name === config.lineBreak && tok.kind !== "end") editable.push(tok);
      }
      const last = editable.at(-1);
      if (!atEnd && last && !g.tags.some((tok) => (isDivider(config, tok.name) || isBlock(config, tok.name)) && tok.from > last.from)) editable.pop();
      for (const tok of editable) {
        const end = emptyBreakEnd(g, tok);
        const prevCut = cuts.findLast((c) => (!c.widget || c.widget.cls === "tv-break") && c.to <= end) ?? (atStart ? { to: g.from } : null);
        const nextCut = cuts.find((c) => c.from >= end);
        if (prevCut) {
          const ef = prevCut.to;
          const et = nextCut ? nextCut.from : g.to;
          this.emptyLineRanges.push(markRange(ef + base, et + base, { atDelta: end - ef }));
        }
      }
    } else if (lay === "flow" && !atStart && (atEnd || wall)) {
      const closing = g.tags.find((tok) => isDivider(config, tok.name) || isBlock(config, tok.name));
      const last = g.tags.findLast((tok) => tok.name === config.lineBreak && (tok.kind === "empty" || emptyBreakEnd(g, tok) > tok.to) && (!closing || tok.from < closing.from));
      if (last) {
        const end = emptyBreakEnd(g, last);
        editable.push(last);
        this.emptyLineRanges.push(markRange(end + base, end + base, { atDelta: 0 }));
      }
    }
    const splits = [
      ...cuts,
      ...editable.map((tok) => {
        const end = emptyBreakEnd(g, tok);
        return { from: end, to: end, widget: null };
      }),
    ].sort((a, b) => a.from - b.from || a.to - b.to);
    const numberedBreaks = numbered ? g.tags.filter((tok) => tok.name === config.lineBreak && tok.kind !== "end" && g.lines.has(tok.from)) : [];
    const lastBreak = numberedBreaks.at(-1);
    const textLine = !atEnd && lastBreak && !g.tags.some((tok) => (isDivider(config, tok.name) || isBlock(config, tok.name)) && tok.from > lastBreak.from) ? lastBreak : null;
    const points = numberedBreaks.map((tok) => (tok === textLine ? g.to : emptyBreakEnd(g, tok)));
    const hideAround = (/** @type {number} */ from, /** @type {number} */ to) => {
      const insidePoints = points.filter((p) => p > from && p < to);
      if (!insidePoints.length) return this.hide(from, to);
      this.atomicRanges.push(HIDE.range(from + base, to + base));
      this.hiddenRanges.push(markRange(from + base, to + base, { kind: "markup", shows: "" }));
      let a = from;
      for (const p of [...insidePoints, to]) {
        this.decos.push(HIDE.range(a + base, p + base));
        a = p;
      }
    };
    let at = g.from;
    for (const c of splits) {
      if (c.from > at) hideAround(at, c.from);
      if (c.widget) this.hide(c.from, c.to, c.widget);
      at = Math.max(at, c.to);
    }
    if (g.to > at) hideAround(at, g.to);
    for (let i = 0; i < numberedBreaks.length; i++) {
      const line = /** @type {{ text: string, header: boolean }} */ (g.lines.get(numberedBreaks[i].from));
      const pt = points[i] + base;
      this.numberAt.push(pt);
      this.decos.push(Decoration.widget({ widget: new Label(line.text, line.header ? "tv-line tv-line-header" : "tv-line", "", null, { "aria-hidden": "true" }), side: -1 }).range(pt));
    }
    if (!atStart && g.to > g.from) {
      this.gapRanges.push(markRange(g.from + base, g.to + base, { wall: atEnd || wall, ...(atEnd ? { end: true } : {}) }));
    }
    for (const k of keep) {
      if (!k.line) continue;
      this.lineClass(k.at + 1, k.line);
      this.startRanges.push(markRange(k.at + 1 + base, k.at + 1 + base, true));
    }
  }

  /** Visible character data: references show as their character, unclosed "&" is blocked. @param {number} from @param {number} to */
  visible(from, to) {
    this.flush(this.first, false, this.text.charAt(from));
    this.first = false;
    this.justWidget = false;
    const { text, base } = this;
    for (let i = this.ampFrom(from); i >= 0 && i < to; i = this.ampFrom(i + 1)) {
      const ref = referenceEnd(text, i).to;
      if (ref > 0 && ref <= to) {
        this.hide(i, ref, new Label(decodeReference(text.slice(i, ref)), "tv-entity"), "reference");
        i = ref - 1;
        continue;
      }
      let j = i + 1;
      while (j < to && !" \t\r\n;<".includes(text[j])) j++;
      const closed = text[j] === ";";
      const end = closed ? j + 1 : j;
      this.blockedRanges.push(markRange(i + base, end + base, { closed }));
      if (end > this.blockedEnd) this.blockedEnd = end;
    }
    this.lastVisible = text.slice(Math.max(from, to - 1), to);
  }

  /** Character data between two tokens: layout whitespace joins the gap, the rest is visible. @param {number} from @param {number} to */
  characters(from, to) {
    let at = from;
    const spaced = this.word === 0;
    const slice = this.text.slice(from, to);
    if (slice.includes("\n")) {
      for (const m of slice.matchAll(spaced ? LAYOUT : WORD_LAYOUT)) {
        const s = from + (m.index ?? 0);
        if (s > at) this.visible(at, s);
        this.hidePiece(s, s + m[0].length, null, true, spaced);
        at = s + m[0].length;
      }
    }
    if (to > at) this.visible(at, to);
  }

  /** Notes the places and line numbers a tag entering the current gap opens (js/manuscript.js). @param {Token} tok */
  trackLayout(tok) {
    const { place, line } = countBreak(this, tok, this.text, this.ctx, this.openCells.length > 0);
    if (place) this.gap?.places.set(tok.from, place);
    if (line) this.gap?.lines.set(tok.from, line);
  }

  /**
   * Processes a slice of scanner tokens from `startAt` up to `this.rootEnd`.
   * Calls `until(pos, this)` at candidate checkpoints (right before a tag when
   * after visible text with no open mark, cell or header).
   * @param {Token[]} tokens @param {number} startAt @param {{ from: number, to: number, key: string }[]} spots
   * @param {(pos: number, scan: Scan) => boolean} until
   * @returns {number} stopped document offset, END, MORE_TEXT or ABORT
   */
  processTokens(tokens, startAt, spots, until) {
    const { config } = this.ctx;
    const { text, base } = this;
    const betweenCells = (/** @type {number} */ i) => {
      let k = i - 1;
      while (tokens[k]?.kind === "comment" || tokens[k]?.kind === "pi") k--;
      let j = i;
      while (tokens[j]?.kind === "comment" || tokens[j]?.kind === "pi") j++;
      const before = tokens[k];
      const after = tokens[j];
      return (!!before && cellTag(config, before) && before.kind !== "start") || (!!after && cellTag(config, after) && after.kind !== "end");
    };
    let at = startAt;
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.from < at) continue;
      if (t.from >= this.rootEnd) {
        if (this.rootEnd > at) this.characters(at, this.rootEnd);
        return END;
      }
      if (t.to > this.rootEnd) return ABORT;
      if (!this.tail && t.to >= text.length) return MORE_TEXT;
      if (this.update && t.name === config.root && (t.kind === "start" || t.kind === "end" || t.kind === "empty")) return ABORT;
      if (t.from > at && !text.slice(at, t.from).trim() && betweenCells(i)) this.hidePiece(at, t.from, null, true, true);
      else if (t.from > at) this.characters(at, t.from);
      // Candidate checkpoint right before a tag, after visible text with no open mark, cell, header or unclosed "&".
      if (
        t.from > startAt &&
        !this.gap &&
        !this.justWidget &&
        this.lastVisible !== "" &&
        this.blockedEnd < t.from &&
        !this.stack.length &&
        !this.openCells.length &&
        !this.headers.length &&
        (t.kind === "start" || t.kind === "end" || t.kind === "empty") &&
        until(t.from + base, this)
      ) {
        return t.from + base;
      }
      this.tokenRanges.push(markRange(t.from + base, t.to + base, { kind: t.kind, name: t.name }));
      at = t.to;
      const next = tokens[i + 1];
      if (!this.tail && next && next.to >= text.length) return MORE_TEXT;
      if (t.kind === "start" && isCell(config, t.name) && next?.kind === "end" && next.name === t.name && next.from === t.to) {
        this.tokenRanges.push(markRange(next.from + base, next.to + base, { kind: next.kind, name: next.name }));
        this.hidePiece(t.from, t.to, t);
        this.flush(this.first);
        this.first = false;
        this.hide(next.from, next.to, new Label("", "tv-cell-empty", TEXT.EMPTY_CELL_TIP), "markup", next.from - t.from);
        this.cellRanges.push(markRange(t.to + base, next.from + base, true));
        this.lastVisible = "";
        this.justWidget = true;
        at = next.to;
        continue;
      }
      if (config.words && t.name === config.words.element && (t.kind === "empty" || (t.kind === "start" && next?.kind === "end" && next.name === t.name && next.from === t.to))) {
        const to = t.kind === "empty" ? t.to : next.to;
        if (t.kind === "start" && next) this.tokenRanges.push(markRange(next.from + base, next.to + base, { kind: next.kind, name: next.name }));
        this.flush(this.first);
        this.first = false;
        const tag = readTag(text, t.from).tag;
        const values = (tag?.attributes ?? []).filter((a) => a.name !== "xml:id").map((a) => `${a.name}=${decodeValue(text.slice(a.valueFrom, a.valueTo))}`).join(", ");
        this.hide(t.from, to, new Label("", "tv-wordpart", say("words.partTip", { values }), null, { "data-el": t.name }));
        this.justWidget = true;
        at = to;
        continue;
      }
      if (t.kind === "empty" && isCell(config, t.name)) {
        const joined = !this.gap;
        this.gap?.tags.push(t);
        this.flush(this.first);
        this.first = false;
        this.hide(t.from, t.to, new Label(joined ? "│" : "", joined ? "tv-cell tv-cell-closed" : "tv-cell-empty", TEXT.CLOSED_CELL_TIP));
        this.lastVisible = "";
        this.justWidget = true;
        continue;
      }
      if (t.kind === "start" && next?.kind === "end" && next.name === t.name && next.from === t.to && isMark(config, t.name, text.slice(t.from + 1 + t.name.length, t.to - 1))) {
        this.tokenRanges.push(markRange(next.from + base, next.to + base, { kind: next.kind, name: next.name }));
        this.hidePiece(t.from, t.to, t);
        this.flush(this.first);
        this.first = false;
        const attrs = text.slice(t.from + 1 + t.name.length, t.to - 1);
        const unlinked = !!config.missing?.(t.name, attrs);
        const open = spots.some((s) => s.from >= t.to + base && s.to <= next.from + base);
        const tip = say(open ? "textview.emptyMarkOpen" : "textview.emptyMark", { label: markName(config, t.name), name: t.name });
        const cls = `tv-empty tv-el-${t.name}${unlinked ? " tv-unlinked" : ""}${open ? " tv-open" : ""}`;
        this.hide(next.from, next.to, new Label("", cls, tip, null, markData(config, t.name, attrs)), "markup", next.from - t.from);
        this.marks.push({ name: t.name, attrs, openFrom: t.from + base, openTo: t.to + base, closeFrom: next.from + base, closeTo: next.to + base });
        this.lastVisible = "";
        this.justWidget = true;
        at = next.to;
        continue;
      }
      if (t.kind === "cdata") {
        this.flush(this.first);
        this.first = false;
        const content = text.slice(t.from + "<![CDATA[".length, t.to - "]]>".length);
        this.hide(t.from, t.to, new Label(content, "tv-cdata", TEXT.CDATA_TIP), "cdata");
        this.lastVisible = content.slice(-1);
        this.justWidget = true;
        continue;
      }
      const tag = t.kind === "start" || t.kind === "end" || t.kind === "empty";
      this.hidePiece(t.from, t.to, tag ? t : null);
      if (tag) {
        this.trackLayout(t);
        if (this.ctx.joinMode) {
          if (t.kind === "start") {
            const jv = valueAt(text, t.from, "join");
            if (jv === "left" || jv === "both" || jv === "overlap") {
              if (this.gap) this.gap.joined = true;
            }
            this.joinStack.push({ name: t.name, after: jv === "right" || jv === "both" || jv === "overlap" });
          } else if (t.kind === "end") {
            const idx = this.joinStack.findLastIndex((x) => x.name === t.name);
            if (idx >= 0) {
              const entry = this.joinStack.splice(idx)[0];
              if (entry.after && this.gap) this.gap.joined = true;
            }
          }
        }
        if (config.words && t.kind !== "empty") {
          if (t.name === config.words.element) {
            if (t.kind === "start") {
              if (this.word++ === 0 && this.gap) this.gap.wordBoundary = true;
            } else if (this.word > 0 && --this.word === 0 && this.gap) {
              this.gap.wordBoundary = true;
            }
          } else if (t.name === config.words.punctuation && this.word === 0 && this.gap) {
            this.gap.wordBoundary = true;
          }
        }
        if (isCell(config, t.name)) {
          if (t.kind === "start") this.openCells.push(t.to);
          else if (t.kind === "end" && this.openCells.length) {
            const openTo = /** @type {number} */ (this.openCells.pop());
            this.cellRanges.push(markRange(openTo + base, t.from + base, true));
          }
        }
        if (isMark(config, t.name)) {
          const attrs = t.kind === "start" ? text.slice(t.from + 1 + t.name.length, t.to - 1) : "";
          if (t.kind === "start") this.stack.push({ name: t.name, attrs, openFrom: t.from, openTo: t.to, drawn: isMark(config, t.name, attrs), second: !!config.second?.(t.name, tokens[i - 1]?.name ?? "") });
          else if (t.kind === "end") {
            const idx = this.stack.findLastIndex((m) => m.name === t.name);
            if (idx >= 0) {
              const open = this.stack.splice(idx)[0];
              if (open.drawn) this.marks.push({ name: open.name, attrs: open.attrs, openFrom: open.openFrom + base, openTo: open.openTo + base, closeFrom: t.from + base, closeTo: t.to + base, ...(open.second ? { second: true } : {}) });
            }
          }
        }
      }
    }
    if (!this.tail) return MORE_TEXT;
    if (this.rootEnd > at && this.rootEnd <= text.length) this.characters(at, this.rootEnd);
    return END;
  }

  /** Emits mark decorations for marks closed during this scan, split at any line number inside them. */
  emitMarks() {
    const { config } = this.ctx;
    const { numberAt } = this;
    for (const m of this.marks) {
      if (m.closeFrom <= m.openTo) continue;
      const unlinked = !!config.missing?.(m.name, m.attrs);
      const deco = Decoration.mark({ class: `tv-mark tv-el-${m.name}${unlinked ? " tv-unlinked" : ""}${m.second ? " tv-second" : ""}`, attributes: markData(config, m.name, m.attrs) });
      let a = m.openTo;
      let lo = 0;
      let hi = numberAt.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (numberAt[mid] <= a) lo = mid + 1;
        else hi = mid;
      }
      for (let i = lo; i < numberAt.length && numberAt[i] < m.closeFrom; i++) {
        this.decos.push(deco.range(a, numberAt[i]));
        a = numberAt[i];
      }
      this.decos.push(deco.range(a, m.closeFrom));
    }
  }
}

/** Monotonic id for Built instances so incremental updates avoid retaining prior Built objects. */
let nextBuiltId = 1;

/**
 * Wraps the RangeSet collections into a Built object with lazy array getters
 * for backward compatibility with callers and unit tests that inspect arrays.
 * @param {{
 *   deco: import("../vendor/codemirror/codemirror.js").DecorationSet,
 *   atomic: RangeSet<any>, hiddenSet: RangeSet<any>, tokenSet: RangeSet<any>,
 *   gapSet: RangeSet<any>, blockedSet: RangeSet<any>, startSet: RangeSet<any>,
 *   emptyLineSet: RangeSet<any>, cellSet: RangeSet<any>,
 *   marks: Mark[], root: { from: number, to: number } | null,
 *   regions?: Region[] | null, prevId?: number | null,
 * }} parts
 * @returns {Built}
 */
function makeBuilt(parts) {
  /** @type {Hidden[] | null} */ let _hidden = null;
  /** @type {Token[] | null} */ let _tokens = null;
  /** @type {Blocked[] | null} */ let _blocked = null;
  /** @type {number[] | null} */ let _starts = null;
  /** @type {Gap[] | null} */ let _gaps = null;
  /** @type {EmptyLine[] | null} */ let _emptyLines = null;
  /** @type {{ from: number, to: number }[] | null} */ let _cells = null;
  const built = {
    id: nextBuiltId++,
    ...parts,
    get hidden() {
      if (!_hidden) {
        _hidden = [];
        for (const it = parts.hiddenSet.iter(0); it.value; it.next()) {
          const d = it.value.spec.data;
          _hidden.push({ from: it.from, to: it.to, kind: d.kind, shows: d.shows, ...(d.elementLead !== undefined ? { element: { from: it.from - d.elementLead, to: it.to } } : {}) });
        }
      }
      return _hidden;
    },
    get tokens() {
      if (!_tokens) {
        _tokens = [];
        for (const it = parts.tokenSet.iter(0); it.value; it.next()) {
          const d = it.value.spec.data;
          _tokens.push({ kind: d.kind, name: d.name, from: it.from, to: it.to });
        }
      }
      return _tokens;
    },
    get blocked() {
      if (!_blocked) {
        _blocked = [];
        for (const it = parts.blockedSet.iter(0); it.value; it.next()) {
          _blocked.push({ from: it.from, to: it.to, closed: it.value.spec.data.closed });
        }
      }
      return _blocked;
    },
    get starts() {
      if (!_starts) {
        _starts = [];
        for (const it = parts.startSet.iter(0); it.value; it.next()) _starts.push(it.from);
      }
      return _starts;
    },
    get gaps() {
      if (!_gaps) {
        _gaps = [];
        for (const it = parts.gapSet.iter(0); it.value; it.next()) {
          const d = it.value.spec.data;
          const tags = tokensIn(built, it.from, it.to).filter((tok) => tok.kind === "start" || tok.kind === "end" || tok.kind === "empty");
          _gaps.push({ from: it.from, to: it.to, tags, wall: d.wall, ...(d.end ? { end: true } : {}) });
        }
      }
      return _gaps;
    },
    get emptyLines() {
      if (!_emptyLines) {
        _emptyLines = [];
        for (const it = parts.emptyLineSet.iter(0); it.value; it.next()) {
          _emptyLines.push({ from: it.from, to: it.to, at: it.from + it.value.spec.data.atDelta });
        }
      }
      return _emptyLines;
    },
    get cells() {
      if (!_cells) {
        _cells = [];
        for (const it = parts.cellSet.iter(0); it.value; it.next()) _cells.push({ from: it.from, to: it.to });
      }
      return _cells;
    },
  };
  return built;
}

/**
 * Full build of a document in one layout, recording checkpoints every SPACING chars.
 * @param {EditorState["doc"]} doc @param {BuildContext} ctx
 * @param {{ from: number, to: number, key: string }[]} spots
 * @returns {Value}
 */
function buildDoc(doc, ctx, spots) {
  const text = doc.toString();
  const { config } = ctx;
  const s = scan(text);
  const part = shownPart(s, config);
  if (!("from" in part)) {
    const sc = new Scan(text, 0, text.length, ctx, 0);
    sc.hide(0, text.length, new Label(part.why, "tv-head"));
    const built = makeBuilt({
      deco: Decoration.set(sc.decos, true),
      atomic: RangeSet.of(sc.atomicRanges, true),
      hiddenSet: RangeSet.of(sc.hiddenRanges, true),
      tokenSet: RangeSet.empty,
      gapSet: RangeSet.empty,
      blockedSet: RangeSet.empty,
      startSet: RangeSet.empty,
      emptyLineSet: RangeSet.empty,
      cellSet: RangeSet.empty,
      marks: [],
      root: null,
    });
    return { built, checkpoints: [], spots: false, spotsRef: spots, close: null, doc };
  }
  const { from: start, to: end, closeTo } = part;
  const tokens = s.tokens.slice(part.first, part.last);
  const sc = new Scan(text, 0, text.length, ctx, end);
  sc.gap = { from: 0, to: start, tags: [], layout: false, wordBoundary: false, joined: false, newlines: [], places: new Map(), lines: new Map() };
  sc.first = true;
  let lastCp = -Infinity;
  sc.processTokens(tokens, start, spots, (pos, scanObj) => {
    if (pos - lastCp >= SPACING) {
      scanObj.checkpoints.push(scanObj.checkpoint(pos));
      lastCp = pos;
    }
    return false;
  });
  if (sc.gap && !sc.first) {
    sc.gap.to = end;
    sc.flush(false, true);
    sc.hide(end, text.length);
  } else if (sc.gap) {
    sc.gap.to = text.length;
    const g = sc.gap;
    sc.gap = null;
    let lines = 0;
    const i = tokens.findIndex((tok, k) => {
      if (tok.kind !== "start" || !config.blocks.includes(tok.name)) return false;
      for (lines = 0; tokens[k + 1 + lines]?.kind === "empty" && tokens[k + 1 + lines].name === config.lineBreak; lines++);
      const close = tokens[k + 1 + lines];
      return close?.kind === "end" && close.name === tok.name && (lines > 0 || close.from === tok.to);
    });
    if (i >= 0) {
      const at = tokens[i + lines].to;
      sc.hide(g.from, at);
      sc.hide(at, g.to, new Label(emptyBlockNote(tokens[i].name), "tv-head"));
      sc.emptyLineRanges.push(markRange(at, at, { atDelta: 0 }));
    } else {
      sc.hide(g.from, g.to, new Label(TEXT.EMPTY_NOTE, "tv-head"));
    }
  } else {
    sc.hide(end, text.length);
  }
  sc.emitMarks();
  // Open spots: orange, with delimiters hidden and badges in place of their marker.
  const badges = config.badges.map((b) => ({ ...b, re: new RegExp(b.pattern, "g") }));
  const delimiters = config.delimiters ?? [];
  const hiddenNow = RangeSet.of(sc.hiddenRanges, true);
  /** @type {[number, number][]} */
  const spotHidden = [];
  const isHidden = (/** @type {number} */ a, /** @type {number} */ b) => {
    if (spotHidden.some(([f, t]) => f < b && t > a)) return true;
    let hit = false;
    hiddenNow.between(a, b, (from, to) => {
      if (from < b && to > a) {
        hit = true;
        return false;
      }
    });
    return hit;
  };
  for (const spot of spots) {
    if (spot.from < start || spot.to > end || spot.to <= spot.from) continue;
    const marked = badges.flatMap((b) => [...text.slice(spot.from, spot.to).matchAll(b.re)].map((m) => ({ b, from: spot.from + (m.index ?? 0), to: spot.from + (m.index ?? 0) + m[0].length })));
    const unbroken = marked.some((m) => m.from > spot.from) && !/\s/.test(text.slice(spot.from, spot.to));
    sc.decos.push(Decoration.mark({ class: `tv-open tv-open-${spot.key}${unbroken ? " tv-unbroken" : ""}`, inclusiveEnd: unbroken }).range(spot.from, spot.to));
    const d = delimiters.find((x) => x.key === spot.key);
    const inner = d ? [spot.from + d.open.length, spot.to - d.close.length] : null;
    if (d && inner && inner[0] < inner[1] && text.startsWith(d.open, spot.from) && text.startsWith(d.close, inner[1]) && !isHidden(spot.from, inner[0]) && !isHidden(inner[1], spot.to)) {
      sc.hide(spot.from, inner[0], null, "delimiter");
      sc.hide(inner[1], spot.to, null, "delimiter");
      spotHidden.push([spot.from, inner[0]], [inner[1], spot.to]);
      sc.decos.push(Decoration.mark({ class: `tv-meaning tv-meaning-${spot.key}` }).range(inner[0], inner[1]));
    }
    for (const { b, from, to } of marked) {
      if (!isHidden(from, to)) {
        sc.hide(from, to, new Label(b.text, "tv-badge", b.tip), "badge");
        spotHidden.push([from, to]);
      }
    }
  }
  const built = makeBuilt({
    deco: Decoration.set(sc.decos, true),
    atomic: RangeSet.of(sc.atomicRanges, true),
    hiddenSet: RangeSet.of(sc.hiddenRanges, true),
    tokenSet: RangeSet.of(sc.tokenRanges, true),
    gapSet: RangeSet.of(sc.gapRanges, true),
    blockedSet: RangeSet.of(sc.blockedRanges, true),
    startSet: RangeSet.of(sc.startRanges, true),
    emptyLineSet: RangeSet.of(sc.emptyLineRanges, true),
    cellSet: RangeSet.of(sc.cellRanges, true),
    marks: sc.marks,
    root: { from: start, to: end },
  });
  return { built, checkpoints: sc.checkpoints, spots: spots.length > 0, spotsRef: spots, close: { from: end, to: closeTo }, doc };
}

/** Whether two scan states match at a checkpoint so the remainder is unchanged. @param {Checkpoint} cp @param {Scan} sc @param {BuildContext} ctx */
function sameState(cp, sc, ctx) {
  if (cp.word !== sc.word) return false;
  if (ctx.numbered && cp.count !== sc.count) return false;
  if ((ctx.numbered || ctx.config.columnBreak || ctx.config.placeLabels) && (cp.column !== sc.column || cp.page !== sc.page)) return false;
  if (ctx.joinMode) {
    if (cp.joinStack.length !== sc.joinStack.length) return false;
    for (let i = 0; i < cp.joinStack.length; i++) {
      if (cp.joinStack[i].name !== sc.joinStack[i].name || cp.joinStack[i].after !== sc.joinStack[i].after) return false;
    }
  }
  return true;
}

/** Index of the last checkpoint strictly before `pos`, or -1. @param {Checkpoint[]} cps @param {number} pos */
function lastBefore(cps, pos) {
  let lo = 0;
  let hi = cps.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cps[mid].pos < pos) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/**
 * Incrementally updates a built view from checkpoints across `changes`.
 * Returns null where the update cannot be placed incrementally (forcing a full build).
 * @param {Value} prev @param {import("../vendor/codemirror/codemirror.js").ChangeSet} changes
 * @param {EditorState["doc"]} oldDoc @param {EditorState["doc"]} doc @param {BuildContext} ctx
 * @returns {Value | null}
 */
function updateDoc(prev, changes, oldDoc, doc, ctx) {
  const { built, checkpoints: cps, close } = prev;
  if (!built.root || !cps.length || !close) return null;
  /** @type {{ fromA: number, toA: number, fromB: number, toB: number }[]} */
  const list = [];
  changes.iterChanges((fromA, toA, fromB, toB) => list.push({ fromA, toA, fromB, toB }));
  if (!list.length) return { ...prev, doc };
  // Edits touching the root start/end tags or before the first checkpoint fall back to full build.
  if (list[0].fromA < built.root.from) return null;
  if (list.some((c) => c.fromA < close.to && c.toA > close.from)) return null;
  const end = changes.mapPos(close.from, 1);
  const closeTo = end + (close.to - close.from);
  if (closeTo > doc.length || doc.sliceString(end, closeTo) !== oldDoc.sliceString(close.from, close.to)) return null;

  /** @type {Region[]} */
  const regions = [];
  /** @type {Scan[]} */
  const scans = [];
  let passed = 0;
  let delta = 0;
  while (passed < list.length) {
    const at = lastBefore(cps, list[passed].fromA);
    if (at < 0) return null;
    const oldFrom = cps[at].pos;
    const newFrom = oldFrom + delta;
    if (newFrom <= 0) return null;
    for (let size = 4 * SPACING + Math.max(0, list[passed].toB - newFrom); ; size *= 4) {
      const base = newFrom - 1;
      const read = doc.sliceString(base, Math.min(doc.length, base + size));
      // A part that ends inside a tag has an error of its own, so it ends at the last whole tag.
      const slice = base + read.length < doc.length ? read.slice(0, read.lastIndexOf(">") + 1) : read;
      const sc = new Scan(slice, base, doc.length, ctx, end - base);
      sc.update = true;
      sc.restart(1, cps[at]);
      const scannedSlice = scan(slice);
      if (scannedSlice.error) {
        const truncated = !sc.tail && (/is not closed$/.test(scannedSlice.error.reason) || scannedSlice.error.at >= slice.length - 1);
        if (truncated) continue;
        return null;
      }
      let k = passed;
      let d = delta;
      let dirty = -1;
      let lastCp = newFrom;
      /** @type {{ oldTo: number, newTo: number } | null} */
      let back = null;
      const stop = sc.processTokens(scannedSlice.tokens, 1, [], (pos, scanObj) => {
        while (k < list.length && list[k].fromB <= pos) {
          const c = list[k++];
          dirty = Math.max(dirty, c.toB);
          d += c.toB - c.fromB - (c.toA - c.fromA);
        }
        if (k > passed && pos > dirty) {
          const i = lastBefore(cps, pos - d + 1);
          if (i >= 0 && cps[i].pos === pos - d && sameState(cps[i], scanObj, ctx)) {
            back = { oldTo: pos - d, newTo: pos };
            return true;
          }
        }
        if (pos - lastCp >= SPACING) {
          scanObj.checkpoints.push(scanObj.checkpoint(pos));
          lastCp = pos;
        }
        return false;
      });
      if (stop === MORE_TEXT) continue;
      if (stop === ABORT) return null;
      if (stop === END) {
        if (sc.stack.length || sc.openCells.length || sc.headers.length) return null;
        if (sc.gap) {
          sc.gap.to = end - base;
          sc.flush(false, true);
          sc.hide(end - base, doc.length - base);
        } else {
          sc.hide(end - base, doc.length - base);
        }
        sc.emitMarks();
        scans.push(sc);
        regions.push({ oldFrom, oldTo: oldDoc.length, newFrom, newTo: doc.length });
        passed = list.length;
      } else {
        sc.emitMarks();
        scans.push(sc);
        const found = /** @type {{ oldTo: number, newTo: number }} */ (back);
        regions.push({ oldFrom, oldTo: found.oldTo, newFrom, newTo: found.newTo });
        passed = k;
        delta = d;
      }
      break;
    }
  }
  // The scan of a stretch draws no open spots, so one that lay in it falls back to full build.
  if (prev.spots && prev.spotsRef.some((s) => regions.some((r) => s.from <= r.oldTo && s.to >= r.oldFrom))) return null;
  // If any old stretch held a root tag, fall back to full build.
  const rootNeedle = ctx.config.root;
  for (const r of regions) {
    let hasRoot = false;
    built.tokenSet.between(r.oldFrom, Math.min(r.oldTo, close.from), (from, _to, v) => {
      if (from >= r.oldFrom && from < r.oldTo && v.spec.data.name === rootNeedle) {
        hasRoot = true;
        return false;
      }
    });
    if (hasRoot) return null;
  }

  const inNew = (/** @type {number} */ pos) => regions.some((r) => pos >= r.newFrom && pos < r.newTo);
  const filterFrom = regions[0].newFrom;
  const filterTo = regions[regions.length - 1].newTo;
  const splice = (/** @type {RangeSet<any>} */ set, /** @type {import("../vendor/codemirror/codemirror.js").Range<any>[]} */ add) =>
    set.map(changes).update({ sort: true, filter: (from) => !inNew(from), filterFrom, filterTo, add });

  const deco = splice(built.deco, scans.flatMap((s) => s.decos));
  const atomic = splice(built.atomic, scans.flatMap((s) => s.atomicRanges));
  const hiddenSet = splice(built.hiddenSet, scans.flatMap((s) => s.hiddenRanges));
  const tokenSet = splice(built.tokenSet, scans.flatMap((s) => s.tokenRanges));
  const gapSet = splice(built.gapSet, scans.flatMap((s) => s.gapRanges));
  const blockedSet = splice(built.blockedSet, scans.flatMap((s) => s.blockedRanges));
  const startSet = splice(built.startSet, scans.flatMap((s) => s.startRanges));
  const emptyLineSet = splice(built.emptyLineSet, scans.flatMap((s) => s.emptyLineRanges));
  const cellSet = splice(built.cellSet, scans.flatMap((s) => s.cellRanges));

  const before = list[0].fromA;
  const markScanned = (/** @type {number} */ pos) => regions.some((r) => pos >= r.oldFrom && pos < r.oldTo);
  const pointScanned = (/** @type {number} */ pos) => regions.some((r) => pos > r.oldFrom && pos < r.oldTo);
  /** @type {Mark[]} */
  const marks = [];
  for (const m of built.marks) {
    if (markScanned(m.openFrom)) continue;
    marks.push(
      m.closeTo <= before
        ? m
        : { ...m, openFrom: changes.mapPos(m.openFrom), openTo: changes.mapPos(m.openTo), closeFrom: changes.mapPos(m.closeFrom), closeTo: changes.mapPos(m.closeTo) },
    );
  }
  for (const s of scans) marks.push(...s.marks);
  marks.sort((a, b) => a.closeFrom - b.closeFrom);

  /** @type {Checkpoint[]} */
  const checkpoints = [];
  for (const cp of cps) {
    if (pointScanned(cp.pos)) continue;
    checkpoints.push(cp.pos < before ? cp : { ...cp, pos: changes.mapPos(cp.pos) });
  }
  for (const s of scans) checkpoints.push(...s.checkpoints);
  checkpoints.sort((a, b) => a.pos - b.pos);

  const nextBuilt = makeBuilt({
    deco,
    atomic,
    hiddenSet,
    tokenSet,
    gapSet,
    blockedSet,
    startSet,
    emptyLineSet,
    cellSet,
    marks,
    root: { from: built.root.from, to: end },
    regions,
    prevId: built.id,
  });
  const spotsRef = prev.spots ? prev.spotsRef.map((s) => ({ ...s, from: changes.mapPos(s.from, 1), to: changes.mapPos(s.to, -1) })) : prev.spotsRef;
  return { built: nextBuilt, checkpoints, spots: prev.spots, spotsRef, close: { from: end, to: closeTo }, doc };
}

// O(log n) RangeSet query helpers on Built.
/** @param {Built} built @param {number} p @returns {Hidden | null} */
function aroundHidden(built, p) {
  /** @type {Hidden | null} */
  let found = null;
  built.hiddenSet.between(p, p, (from, to, v) => {
    if (from < p && p < to) {
      const d = v.spec.data;
      found = { from, to, kind: d.kind, shows: d.shows, ...(d.elementLead !== undefined ? { element: { from: from - d.elementLead, to } } : {}) };
      return false;
    }
  });
  return found;
}
/** @param {Built} built @param {number} p @returns {Hidden | null} */
function startingHidden(built, p) {
  /** @type {Hidden | null} */
  let found = null;
  built.hiddenSet.between(p, p, (from, to, v) => {
    if (from === p && to > p) {
      const d = v.spec.data;
      found = { from, to, kind: d.kind, shows: d.shows, ...(d.elementLead !== undefined ? { element: { from: from - d.elementLead, to } } : {}) };
      return false;
    }
  });
  return found;
}
/** @param {Built} built @param {number} p @returns {Hidden | null} */
function endingHidden(built, p) {
  /** @type {Hidden | null} */
  let found = null;
  built.hiddenSet.between(p, p, (from, to, v) => {
    if (to === p && from < p) {
      const d = v.spec.data;
      found = { from, to, kind: d.kind, shows: d.shows, ...(d.elementLead !== undefined ? { element: { from: from - d.elementLead, to } } : {}) };
      return false;
    }
  });
  return found;
}
/** @param {Built} built @param {number} p @returns {Token | null} */
function aroundToken(built, p) {
  /** @type {Token | null} */
  let found = null;
  built.tokenSet.between(p, p, (from, to, v) => {
    if (from < p && p < to) {
      found = { kind: v.spec.data.kind, name: v.spec.data.name, from, to };
      return false;
    }
  });
  return found;
}
/** All tokens intersecting [from, to). @param {Built} built @param {number} from @param {number} to @returns {Token[]} */
function tokensIn(built, from, to) {
  /** @type {Token[]} */
  const out = [];
  if (to <= from) return out;
  built.tokenSet.between(from, to, (f, t, v) => {
    if (t > from && f < to) out.push({ kind: v.spec.data.kind, name: v.spec.data.name, from: f, to: t });
  });
  return out;
}
/** Last non-quiet token ending at or before `p`, and first non-quiet token starting at or after `p`. @param {Built} built @param {number} p */
function neighborTokens(built, p) {
  const quiet = (/** @type {string} */ k) => k === "comment" || k === "pi";
  /** @type {Token | null} */
  let prev = null;
  const lo = Math.max(0, p - 4096);
  built.tokenSet.between(lo, p, (f, t, v) => {
    if (t <= p && !quiet(v.spec.data.kind)) prev = { kind: v.spec.data.kind, name: v.spec.data.name, from: f, to: t };
  });
  if (!prev && lo > 0) {
    built.tokenSet.between(0, lo, (f, t, v) => {
      if (t <= p && !quiet(v.spec.data.kind)) prev = { kind: v.spec.data.kind, name: v.spec.data.name, from: f, to: t };
    });
  }
  /** @type {Token | null} */
  let next = null;
  for (const it = built.tokenSet.iter(p); it.value; it.next()) {
    if (it.from >= p && !quiet(it.value.spec.data.kind)) {
      next = { kind: it.value.spec.data.kind, name: it.value.spec.data.name, from: it.from, to: it.to };
      break;
    }
  }
  return { prev, next };
}
/** Gap strictly containing `p`, or null. @param {Built} built @param {number} p @returns {{ from: number, to: number, wall: boolean, end?: boolean } | null} */
function aroundGap(built, p) {
  /** @type {{ from: number, to: number, wall: boolean, end?: boolean } | null} */
  let found = null;
  built.gapSet.between(p, p, (from, to, v) => {
    if (from < p && p < to) {
      found = { from, to, wall: v.spec.data.wall, end: v.spec.data.end };
      return false;
    }
  });
  return found;
}
/** Gap containing `x` (from <= x < to), with its tags. @param {Built} built @param {number} x @returns {Gap | null} */
function gapAt(built, x) {
  /** @type {{ from: number, to: number, wall: boolean, end?: boolean } | null} */
  let found = null;
  built.gapSet.between(x, x, (from, to, v) => {
    if (from <= x && x < to) {
      found = { from, to, wall: v.spec.data.wall, end: v.spec.data.end };
      return false;
    }
  });
  if (!found) return null;
  const g = /** @type {{ from: number, to: number, wall: boolean, end?: boolean }} */ (found);
  const tags = tokensIn(built, g.from, g.to).filter((tok) => tok.kind === "start" || tok.kind === "end" || tok.kind === "empty");
  return { ...g, tags };
}

/** The place behind the hidden markup that starts at `p`. @param {Built} built @param {number} p */
function behindMarkup(built, p) {
  let at = p;
  for (let h = startingHidden(built, at); h?.kind === "markup"; h = startingHidden(built, at)) at = h.to;
  return at;
}

/**
 * The start of the first visible text at or after `p`, behind hidden markup
 * and kept line breaks, or -1 where the shown part has none.
 * @param {Built} built @param {EditorState["doc"]} doc @param {number} p
 */
function firstText(built, doc, p) {
  const root = /** @type {{ from: number, to: number }} */ (built.root);
  let at = p;
  for (;;) {
    const h = startingHidden(built, at) ?? aroundHidden(built, at);
    if (h?.kind === "markup" && !h.element) at = h.to;
    else if (!h && at < root.to && doc.sliceString(at, at + 1) === "\n") at++;
    else break;
  }
  return at < root.to ? at : -1;
}

/**
 * The end of the last visible text, before hidden markup and kept line breaks
 * that close the shown part, or -1 where it has none.
 * @param {Built} built @param {EditorState["doc"]} doc
 */
function lastText(built, doc) {
  const root = /** @type {{ from: number, to: number }} */ (built.root);
  let at = root.to;
  for (;;) {
    const h = endingHidden(built, at) ?? aroundHidden(built, at);
    if (h?.kind === "markup" && !h.element) at = h.from;
    else if (h?.element) return h.from;
    else if (!h && at > root.from && doc.sliceString(at - 1, at) === "\n") at--;
    else break;
  }
  return at > root.from ? at : -1;
}

/** Whether [from, to) holds anything the view draws as text. @param {Built} built @param {number} from @param {number} to */
function visibleIn(built, from, to) {
  let hiddenLength = 0;
  built.hiddenSet.between(from, to, (f, t, v) => {
    const d = v.spec.data;
    if (t > from && f < to && (d.kind === "markup" || d.kind === "delimiter") && !d.shows) {
      hiddenLength += Math.min(t, to) - Math.max(f, from);
    }
  });
  return hiddenLength < to - from;
}

/** What the view draws for [a, b), as drawnText reads it. @param {Built} built @param {EditorState["doc"]} doc @param {number} a @param {number} b */
function drawnBetween(built, doc, a, b) {
  let out = "";
  let at = a;
  for (const it = built.hiddenSet.iter(a); it.value && it.from < b; it.next()) {
    if (it.to <= a) continue;
    if (it.from > at) out += doc.sliceString(at, it.from);
    out += it.value.spec.data.shows;
    at = Math.max(at, it.to);
  }
  return b > at ? out + doc.sliceString(at, b) : out;
}

/** Where text can stand for a place `p` inside a wall, or -1. @param {Built} built @param {EditorState["doc"]} doc @param {number} p @param {number} dir */
function wallPlace(built, doc, p, dir) {
  const g = aroundGap(built, p);
  if (!g?.wall) return -1;
  // A mid-manuscript-line block boundary under numbered lines draws a space rather than a line break or divider.
  if (!/[\n\uE000]/.test(drawnBetween(built, doc, g.from, g.to))) return -1;
  if (dir < 0 || !/[\n\uE000]/.test(drawnBetween(built, doc, g.from, p))) return g.from;
  return g.to;
}

/** A tag as it is named in a non-word refusal. @param {Token} t */
const tagName = (t) => (t.kind === "end" ? `</${t.name}>` : t.kind === "empty" ? `<${t.name}/>` : `<${t.name}>`);

/** @type {WeakMap<Built, string>} */
const drawnCache = new WeakMap();
/** What the view draws of a document, as one string. @param {Built} built @param {EditorState["doc"]} doc */
function drawnText(built, doc) {
  let drawn = drawnCache.get(built);
  if (drawn === undefined) {
    const parts = [];
    let at = 0;
    for (const it = built.hiddenSet.iter(0); it.value; it.next()) {
      if (it.from < at) continue;
      parts.push(doc.sliceString(at, it.from), it.value.spec.data.shows);
      at = it.to;
    }
    parts.push(doc.sliceString(at));
    drawn = parts.join("");
    drawnCache.set(built, drawn);
  }
  return drawn;
}

/**
 * Whether what the view draws changed between `before` and `after`.
 * When `after` came from an incremental update of `before`, compares only the
 * rescanned regions in O(edit) instead of building two full-document strings.
 * @param {Built} before @param {EditorState["doc"]} beforeDoc @param {Built} after @param {EditorState["doc"]} afterDoc
 */
function drawnChanged(before, beforeDoc, after, afterDoc) {
  if (after.prevId === before.id && after.regions) {
    return after.regions.some((r) => drawnBetween(before, beforeDoc, r.oldFrom, r.oldTo) !== drawnBetween(after, afterDoc, r.newFrom, r.newTo));
  }
  return drawnText(before, beforeDoc) !== drawnText(after, afterDoc);
}

/** The source places drawn at the same spot as `p`. @param {Built} built @param {number} p */
function spotAround(built, p) {
  let a = p;
  let b = p;
  for (let h = endingHidden(built, a); h && !h.shows; h = endingHidden(built, a)) a = h.from;
  for (let h = startingHidden(built, b); h && !h.shows; h = startingHidden(built, b)) b = h.to;
  return { a, b };
}

/** Whether a drawn line starts at `a`, behind a kept line break or a block break. @param {Built} built @param {EditorState["doc"]} doc @param {number} a */
function opensLine(built, doc, a) {
  const h = endingHidden(built, a);
  return h ? h.shows === "\n" : doc.sliceString(a - 1, a) === "\n";
}

/** Whether `p` lies in the content of a cell, its tags excluded. @param {Built} built @param {number} p */
function inCell(built, p) {
  let hit = false;
  built.cellSet.between(p, p, (from, to) => {
    if (p >= from && p <= to) {
      hit = true;
      return false;
    }
  });
  return hit;
}

/** The drawn empty line that contains `p`, or null. @param {Built} built @param {number} p @returns {EmptyLine | null} */
function emptyLineAt(built, p) {
  /** @type {EmptyLine | null} */
  let found = null;
  built.emptyLineSet.between(p, p, (from, to, v) => {
    if (p >= from && p <= to) {
      found = { from, to, at: from + v.spec.data.atDelta };
      return false;
    }
  });
  return found;
}

/** First drawn empty line, or null. @param {Built} built @returns {EmptyLine | null} */
function firstEmptyLine(built) {
  const it = built.emptyLineSet.iter(0);
  return it.value ? { from: it.from, to: it.to, at: it.from + it.value.spec.data.atDelta } : null;
}

/** Last drawn empty line, or null. @param {Built} built @returns {EmptyLine | null} */
function lastEmptyLine(built) {
  if (!built.emptyLineSet.size) return null;
  /** @type {EmptyLine | null} */
  let last = null;
  built.emptyLineSet.between(0, 1e12, (from, to, v) => {
    last = { from, to, at: from + v.spec.data.atDelta };
  });
  return last;
}

/** The first place where text can stand. @param {Built} built @param {EditorState["doc"]} doc */
function startPos(built, doc) {
  const first = firstText(built, doc, /** @type {{ from: number, to: number }} */ (built.root).from);
  if (first < 0) return firstEmptyLine(built)?.at ?? -1;
  const leading = firstEmptyLine(built);
  return leading && leading.at < first ? leading.at : first;
}

/** The last place where text can stand. @param {Built} built @param {EditorState["doc"]} doc */
function endPos(built, doc) {
  const last = lastText(built, doc);
  const trailing = lastEmptyLine(built);
  return trailing && trailing.at > last ? trailing.at : last;
}

/**
 * The one place the caret rests on for the spot of `p`.
 * With `allowBeforeFirst` (under `config.words`), a position strictly before
 * the first visible spot (such as ArrowUp onto a page/column divider or
 * Ctrl+Home before one) rests outside any word instead of clamping into the
 * first word, while Home on the first line (`spotAround(built, p).b === first`)
 * still clamps cleanly to `first`.
 * @param {Built} built @param {EditorState["doc"]} doc @param {number} p @param {number} [dir] @param {boolean} [allowBeforeFirst]
 */
function restPlace(built, doc, p, dir = 1, allowBeforeFirst = false) {
  const root = built.root;
  if (!root) return p;
  const first = startPos(built, doc);
  if (first < 0) return p;
  const empty = emptyLineAt(built, p);
  if (empty) return empty.at;
  if (p < first) {
    if (allowBeforeFirst && drawnBetween(built, doc, p, first).includes("\uE000")) return p;
    return first;
  }
  if (p === first) return first;
  const last = endPos(built, doc);
  if (p >= last) return last;
  const wall = wallPlace(built, doc, p, dir);
  if (wall >= 0) return wall;
  const h = aroundHidden(built, p);
  const { a, b } = spotAround(built, h ? (h.shows ? h.to : h.from) : p);
  if (startingHidden(built, b)?.element) return b;
  if (a === b || !opensLine(built, doc, a)) return a;
  let at = a;
  for (let cur = startingHidden(built, at); cur && at < b && cur.kind === "markup"; cur = startingHidden(built, at)) at = cur.to;
  return at;
}

/**
 * Where text typed at `p` goes under the word model: into the word or
 * punctuation mark whose content holds `p`, else into the one whose text
 * begins behind the hidden markup at `p`.
 * @param {Built} built @param {TextViewConfig} config @param {"lines" | "flow"} layout @param {EditorState["doc"]} doc @param {number} p
 */
function wordPlace(built, config, layout, doc, p) {
  const view = wordView(config, layout);
  const wc = /** @type {import("./words.js").WordsConfig} */ (config.words);
  if (unitAround(doc, p, wc, view)) return p;
  const q = behindMarkup(built, p);
  const u = unitAround(doc, q, wc, view);
  return u && q <= u.textFrom ? q : p;
}

/**
 * An empty element as the view writes it: self-closing, or with `writeEmpty`
 * "as-file" in the form the shown part writes that element in.
 * @param {TextViewConfig} config @param {Built | null} built @param {string} name
 */
function emptyElement(config, built, name) {
  if (config.writeEmpty === "as-file" && built) {
    for (const it = built.tokenSet.iter(0); it.value; it.next()) {
      const d = it.value.spec.data;
      if (d.name !== name || (d.kind !== "start" && d.kind !== "empty")) continue;
      if (d.kind === "empty") break;
      const openTo = it.to;
      it.next();
      if (it.value && it.value.spec.data.kind === "end" && it.value.spec.data.name === name && it.from === openTo) {
        return `<${name}></${name}>`;
      }
      break;
    }
  }
  return `<${name}/>`;
}

/** Whether the units at `i - 1` and `i` are the two halves of one character. @param {EditorState["doc"]} doc @param {number} i */
const pairAt = (doc, i) => /^[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test(doc.sliceString(i - 1, i + 1));

/** The place an arrow key reaches from the spot of `pos` in direction `dir`. @param {Built} built @param {EditorState["doc"]} doc @param {number} pos @param {number} dir */
function beyond(built, doc, pos, dir) {
  const root = built.root;
  if (!root) return pos;
  const first = startPos(built, doc);
  if (first < 0) return pos;
  const last = endPos(built, doc);
  const { a, b } = spotAround(built, pos);
  if (dir < 0) {
    if (a <= first) return first;
    const q = pairAt(doc, a - 1) ? a - 2 : a - 1;
    const empty = emptyLineAt(built, q);
    if (empty) return empty.at;
    const wall = aroundGap(built, q);
    if (wall?.wall) return wall.from;
    const h = aroundHidden(built, q);
    return restPlace(built, doc, h ? h.from : q, dir);
  }
  if (b >= last) return last;
  const q = pairAt(doc, b + 1) ? b + 2 : b + 1;
  const empty = emptyLineAt(built, q);
  if (empty) return empty.at;
  const wall = aroundGap(built, q);
  if (wall?.wall) return wall.end ? last : wall.to;
  const h = aroundHidden(built, q);
  return restPlace(built, doc, h ? h.to : q, dir);
}

const clusters = new Intl.Segmenter(undefined, { granularity: "grapheme" });
/**
 * The letter that follows `pos` in direction `dir` within [lo, hi], with the
 * signs that combine with it, behind hidden markup and white space, or null.
 * A reference or another replaced piece counts as one letter.
 * @param {Built} built @param {EditorState["doc"]} doc @param {number} pos @param {number} dir @param {number} lo @param {number} hi
 * @returns {{ from: number, to: number } | null}
 */
function letterBeside(built, doc, pos, dir, lo, hi) {
  let at = pos;
  while (dir > 0 ? at < hi : at > lo) {
    const h = aroundHidden(built, at) ?? (dir > 0 ? startingHidden(built, at) : endingHidden(built, at));
    if (h) {
      if (h.kind !== "markup") return { from: h.from, to: h.to };
      at = dir > 0 ? h.to : h.from;
      continue;
    }
    // The run of drawn text up to the next hidden piece, at most a line's worth.
    let from = dir > 0 ? at : Math.max(lo, at - 64);
    let to = dir > 0 ? Math.min(hi, at + 64) : at;
    built.hiddenSet.between(from, to, (f, t) => {
      if (dir > 0 && f > at) to = Math.min(to, f);
      if (dir < 0 && t < at) from = Math.max(from, t);
    });
    const parts = [...clusters.segment(doc.sliceString(from, to))];
    const part = dir > 0 ? parts[0] : parts[parts.length - 1];
    const letter = { from: from + part.index, to: from + part.index + part.segment.length };
    if (part.segment.trim()) return letter;
    at = dir > 0 ? letter.to : letter.from;
  }
  return null;
}

/** Whether the spot of `p` opens a paragraph, a block or a page on screen. @param {Built} built @param {number} p */
function opensBlock(built, p) {
  const { a } = spotAround(built, p);
  let hit = false;
  built.startSet.between(a, a, (from) => {
    if (from === a) {
      hit = true;
      return false;
    }
  });
  return hit;
}

/** The source of a drawn line break around [from, to), or null. @param {Built} built @param {TextViewConfig} config @param {EditorState["doc"]} doc @param {number} from @param {number} to */
function lineBreakAt(built, config, doc, from, to) {
  const start = spotAround(built, from).a;
  const end = spotAround(built, to).b;
  const found = [];
  for (const tok of tokensIn(built, start, end)) {
    if (tok.kind !== "empty" || tok.name !== config.lineBreak || tok.from < start || tok.to > end) continue;
    const before = /(?:\r?\n[ \t]*)+$/.exec(doc.sliceString(Math.max(start, tok.from - 200), tok.from))?.[0] ?? "";
    found.push({ from: tok.from - before.length, to: tok.to });
  }
  return found.length ? found : null;
}

/** The source a key removes for a space or a line drawn for the gap around `x`. @param {Built} built @param {TextViewConfig} config @param {EditorState["doc"]} doc @param {number} x @param {number} head @param {boolean} back @param {"lines" | "flow"} layout */
function breakSource(built, config, doc, x, head, back, layout) {
  const g = gapAt(built, x);
  if (!g) return null;
  const breaks = g.tags.filter((t) => t.name === config.lineBreak && t.kind !== "end");
  if (g.wall) {
    const t = back ? breaks.findLast((b) => b.to <= head) : breaks.find((b) => b.from >= head);
    if (!t) return null;
    const lo = back ? t.to : head;
    const hi = back ? head : t.from;
    if (g.tags.some((tag) => (isDivider(config, tag.name) || isBlock(config, tag.name)) && tag.from >= lo && tag.to <= hi)) return null;
    const before = /(?:\r?\n[ \t]*)+$/.exec(doc.sliceString(Math.max(g.from, t.from - 200), t.from))?.[0] ?? "";
    return [{ from: t.from - before.length, to: t.to }];
  }
  let from = g.from;
  let to = g.to;
  if (layout === "lines" && breaks.length > 1) {
    let i = back ? breaks.findLastIndex((t) => t.to <= head) : breaks.findIndex((t) => t.from >= head);
    if (i < 0) i = back ? 0 : breaks.length - 1;
    from = i > 0 ? breaks[i - 1].to : g.from;
    to = breaks[i].to;
  }
  const ranges = [];
  let at = from;
  for (const t of g.tags) {
    if (t.name === config.lineBreak || t.from < from || t.to > to) continue;
    if (t.from > at) ranges.push({ from: at, to: t.from });
    at = t.to;
  }
  if (to > at) ranges.push({ from: at, to });
  return ranges;
}

/** The thing drawn beside the caret at `head` on the side Backspace or Delete works on. @param {Built} built @param {TextViewConfig} config @param {EditorState["doc"]} doc @param {number} head @param {boolean} back @param {"lines" | "flow"} layout */
function drawnBeside(built, config, doc, head, back, layout) {
  const box = startingHidden(built, head);
  if (box?.element) return { lineBreak: true, ranges: [box.element] };
  const { a, b } = spotAround(built, head);
  const p = back ? a : b;
  const h = back ? endingHidden(built, p) : startingHidden(built, p);
  if (h?.element) return { lineBreak: true, ranges: [h.element] };
  if (h && h.kind === "markup" && (h.shows === "\n" || h.shows === " ")) {
    return { lineBreak: true, ranges: breakSource(built, config, doc, h.from, head, back, layout) ?? (h.shows === "\n" ? lineBreakAt(built, config, doc, h.from, h.to) : [{ from: h.from, to: h.to }]) };
  }
  if (h) return { lineBreak: false, ranges: [{ from: h.from, to: h.to }] };
  if (back ? p <= 0 : p >= doc.length) return { lineBreak: false, ranges: null };
  const at = back ? p - 1 : p;
  if (doc.sliceString(at, at + 1) === "\n") return { lineBreak: true, ranges: breakSource(built, config, doc, at, head, back, layout) ?? lineBreakAt(built, config, doc, at, at + 1) };
  return { lineBreak: false, ranges: [back ? { from: pairAt(doc, p - 1) ? p - 2 : p - 1, to: p } : { from: p, to: pairAt(doc, p + 1) ? p + 2 : p + 1 }] };
}

/** Whether a tag belongs to a mark the view draws, which for an entry with excepted values only the marks drawn can tell. @param {Built} built @param {TextViewConfig} config @param {Token} tok */
const drawnAsMark = (built, config, tok) => isMark(config, tok.name) && (typeof config.marks?.[tok.name] !== "object" || built.marks.some((m) => m.openFrom === tok.from || m.closeFrom === tok.from));

/** What a dragged passage [from, to) holds besides text, in plain human labels (never raw tags). @param {Built} built @param {TextViewConfig} config @param {EditorState["doc"]} doc @param {number} from @param {number} to */
function heldIn(built, config, doc, from, to) {
  /** @type {{ at: number, item: string }[]} */
  const found = [];
  /** @type {string[]} */
  const opened = [];
  for (const tok of tokensIn(built, from, to)) {
    if (tok.kind === "end" && opened.includes(tok.name)) continue;
    if (tok.kind === "start") opened.push(tok.name);
    const item =
      tok.kind === "comment" || tok.kind === "cdata" || tok.kind === "pi" ? quietName(tok.kind)
      : tok.name === config.lineBreak ? say("textview.heldLineBreak")
      : tok.name === config.pageBreak ? say("textview.heldPageBreak")
      : isDivider(config, tok.name) ? say("textview.heldColumnBreak")
      : isWordElement(config, tok.name) ? say("textview.heldWord")
      : config.marks?.[tok.name] && drawnAsMark(built, config, tok) ? say("textview.heldMark", { label: markName(config, tok.name) })
      : say("textview.heldMarkup");
    found.push({ at: tok.from, item });
  }
  built.hiddenSet.between(from, to, (f, t, v) => {
    if (t > from && f < to && v.spec.data.kind === "reference") {
      found.push({ at: f, item: say("textview.heldReference", { reference: doc.sliceString(f, t) }) });
    }
  });
  return [...new Set(found.sort((x, y) => x.at - y.at).map((f) => f.item))];
}

/** The line, page and column breaks in [from, to), each with an end tag right behind it. @param {Built} built @param {TextViewConfig} config @param {number} from @param {number} to @returns {Token[]} */
function breaksIn(built, config, from, to) {
  const tokens = tokensIn(built, from, to);
  return tokens.flatMap((tok, i) => {
    if (tok.kind === "end" || (tok.name !== config.lineBreak && !isDivider(config, tok.name))) return [];
    const next = tokens[i + 1] ?? tokensIn(built, tok.to, tok.to + 1)[0];
    return [tok.kind === "start" && next?.kind === "end" && next.name === tok.name && next.from === tok.to ? { ...tok, to: next.to } : tok];
  });
}

/**
 * Whether a pointer of the document or of another file names an identifier.
 * @param {TextViewConfig} config @param {EditorState["doc"]} doc @param {string | undefined} id
 * @param {Set<string> | null} [named] every identifier that stands behind a # in the document, where many are asked about
 */
const isPointedTo = (config, doc, id, named = null) => !!id && (((!named || named.has(id)) && hasPointerIn(doc, id)) || !!config.pointedFrom?.(id).length);
/** The identifiers behind a # in the document, for more than a few questions to `isPointedTo`. @param {EditorState["doc"]} doc @param {number} count of the questions */
const namedIn = (doc, count) => (count > MANY ? new Set(Array.from(doc.toString().matchAll(/#([^\s"'<>&]+)/g), (m) => m[1])) : null);

/**
 * Whether a break is tied to the image, or to a pointer of the document or
 * of another file, so that nobody could make it again in the text view.
 * @param {TextViewConfig} config @param {EditorState["doc"]} doc @param {Token} tok
 * @param {Set<string> | null} [named] as for `isPointedTo`
 */
function isTied(config, doc, tok, named = null) {
  const attrs = attributesAt(doc.sliceString(tok.from, tok.to), 0) ?? [];
  if (attrs.some((a) => (a.name === "facs" || a.name === config.imageAttribute) && a.value.trim())) return true;
  return isPointedTo(config, doc, attrs.find((a) => a.name === "xml:id")?.value, named);
}

/** The key part that tells a line, a page and a column break apart. @param {TextViewConfig} config @param {Token} tok */
const breakKind = (config, tok) => (tok.name === config.lineBreak ? "line" : tok.name === config.pageBreak ? "page" : "column");

/**
 * The deletions of an edit without the tied breaks they reach over, whose
 * letters and spaces go while the break and its line in the file stay. A
 * page or column break is drawn, so a selection over it means it, except
 * among words, whose deletion leaves what stands between them. With letters
 * inside a word the word model guards the break.
 * @template {{ from: number, to: number, raw: string, moved?: boolean }} C
 * @param {Built} built @param {TextViewConfig} config @param {EditorState["doc"]} doc @param {C[]} list @param {"lines" | "flow"} layout
 * @returns {{ list: C[], kept: Token[] }}
 */
function sparing(built, config, doc, list, layout) {
  /** @type {Token[]} */
  const kept = [];
  const out = list.flatMap((c) => {
    if (c.from === c.to) return [c];
    const letters = !!drawnBetween(built, doc, c.from, c.to).replace(/\uE000[^\uE000]*\uE000/g, "").trim();
    if (letters && config.words && insideWord(doc, c.from, c.to, config.words, wordView(config, layout))) return [c];
    const all = breaksIn(built, config, c.from, c.to);
    const named = namedIn(doc, all.length);
    const tied = all.filter((b) => (b.name === config.lineBreak || (letters && config.words)) && isTied(config, doc, b, named));
    if (!tied.length) return [c];
    /** @type {{ from: number, to: number }[]} */
    const parts = [];
    let from = c.from;
    for (const b of [...tied, null]) {
      let to = b ? b.from : c.to;
      // The line end of the source beside the break is its layout and stays with it.
      if (b) to -= /(?:\r?\n[ \t]*)*$/.exec(doc.sliceString(from, to))?.[0].length ?? 0;
      if (from > c.from) from += /^(?:[ \t]*\r?\n)*[ \t]*(?=<)|^(?:[ \t]*\r?\n[ \t]*)*/.exec(doc.sliceString(from, to))?.[0].length ?? 0;
      if (b) {
        // Tags before the break stay, a drawn break among them that is not tied goes.
        const edge = aroundHidden(built, to)?.from ?? to;
        to = Math.max(edge, breaksIn(built, config, edge, to).at(-1)?.to ?? edge);
      }
      if (from > c.from) from = aroundHidden(built, from)?.to ?? from;
      if (from < to && visibleIn(built, from, to)) parts.push({ from, to });
      if (b) from = b.to;
    }
    // Writing over several words is refused as a whole, by the reason the word model has for it.
    if (c.raw && config.words && parts.length > 1) return [c];
    kept.push(...tied);
    return parts.map((p, i) => ({ ...c, ...p, raw: i ? "" : c.raw, moved: true }));
  });
  return { list: out, kept };
}

/** Whether an entry of `marks` excepts values, so that some of its elements stand undrawn in the text. @param {TextViewConfig} config */
const hasUndrawn = (config) => Object.values(config.marks ?? {}).some((entry) => typeof entry === "object" && !!entry.except?.length);

/**
 * The elements around each change whose values an entry of `marks` excepts, so
 * that nothing on the page shows them, up to the block it stands in, the
 * innermost first. One change reads from the start of its block, several
 * read the shown text once.
 * @param {Built} built @param {TextViewConfig} config @param {EditorState["doc"]} doc @param {{ from: number, to: number }[]} changes in their order
 * @returns {Mark[][]} for each change
 */
function undrawnAround(built, config, doc, changes) {
  if (!hasUndrawn(config) || !built.root || !changes.length) return changes.map(() => []);
  let start = built.root.from;
  let depth = 0;
  search: for (let at = changes[0].from, size = 2048; changes.length === 1 && at > built.root.from; size *= 4) {
    const lo = Math.max(built.root.from, at - size);
    for (const tok of tokensIn(built, lo, at).reverse()) {
      // A tag the window cuts is read with the next one.
      if (tok.to > at || tok.from < lo) continue;
      if (tok.kind === "end") depth++;
      else if (tok.kind === "start" && depth) depth--;
      else if (tok.kind === "start" && isBlock(config, tok.name)) {
        start = tok.from;
        break search;
      }
    }
    at = aroundToken(built, lo)?.to ?? lo;
  }
  /** @type {(Mark & { block: boolean })[]} */
  const open = [];
  /** @type {Mark[][]} */
  const around = [];
  const reach = (/** @type {number} */ p) => {
    while (around.length < changes.length && changes[around.length].from < p) {
      around.push(open.slice(open.findLastIndex((m) => m.block) + 1).filter((m) => m.name).reverse());
    }
  };
  for (const it = built.tokenSet.iter(start); it.value; it.next()) {
    const { kind, name } = it.value.spec.data;
    if (it.from < start || (kind !== "start" && kind !== "end")) continue;
    reach(it.to);
    if (kind === "end") {
      const m = open.pop();
      if (m) [m.closeFrom, m.closeTo] = [it.from, it.to];
    } else {
      const marked = typeof config.marks?.[name] === "object";
      const attrs = marked ? doc.sliceString(it.from + 1 + name.length, it.to - 1) : "";
      open.push({ name: marked && isExcepted(config, name, attrs) ? name : "", attrs, openFrom: it.from, openTo: it.to, closeFrom: 0, closeTo: 0, block: isBlock(config, name) });
    }
    if (around.length === changes.length && around.every((list) => list.every((m) => m.closeTo))) break;
  }
  reach(Infinity);
  return around.map((list, i) => list.filter((m) => m.closeFrom >= changes[i].to));
}

/** A place at the edge of a mark that is not drawn, moved out of it, since what is typed there is none of its letters. @param {Built} built @param {TextViewConfig} config @param {EditorState["doc"]} doc @param {number} p */
function outOfUndrawn(built, config, doc, p) {
  // White space the page draws as a space parts the place from the edge, and so does the tag of a word.
  const bare = (/** @type {number} */ from, /** @type {number} */ to) => from === to || (!doc.sliceString(from, to).trim() && !visibleIn(built, from, to));
  for (const m of undrawnAround(built, config, doc, [{ from: p, to: p }])[0]) {
    if (bare(p, m.closeFrom)) p = m.closeTo;
    else if (bare(m.openTo, p)) p = m.openFrom;
    else break;
  }
  return p;
}

/** What a deletion of `ranges` takes from the source, as a refusal names it. @param {Built} built @param {{ from: number, to: number }[]} ranges */
function removedSource(built, ranges) {
  /** @type {string[]} */
  const names = [];
  for (const { from, to } of ranges) {
    for (const tok of tokensIn(built, from, to)) {
      if (tok.kind !== "end" && tok.from >= from && tok.to <= to && !names.includes(tagName(tok))) names.push(tagName(tok));
    }
  }
  if (!names.length) return t("textview.onlySpace");
  return names.length === 1 ? t("textview.theElement", { name: names[0] }) : t("textview.theElements", { names: listed(names) });
}

/** Where the view writes an insertion asked for at `p`, or the reason it writes none. @param {Built} built @param {EditorState["doc"]} doc @param {number} p */
function placeFor(built, doc, p) {
  const root = built.root;
  if (!root) return p;
  const first = startPos(built, doc);
  if (first < 0) return TEXT.NO_TEXT;
  if (p < root.from) return p;
  const empty = emptyLineAt(built, p);
  if (empty) return empty.at;
  const last = endPos(built, doc);
  const wall = wallPlace(built, doc, p, 1);
  if (wall >= 0) return wall;
  let at = p;
  if (doc.lineAt(p).from === p) at = behindMarkup(built, p);
  else if (doc.sliceString(p, p + 1) === "\n") {
    const h = endingHidden(built, p);
    if (h?.kind === "markup" && doc.lineAt(p).from < h.from) at = h.from;
  }
  return Math.min(Math.max(at, first), last);
}

/** Whether text can stand at `p`. @param {Built} built @param {EditorState["doc"]} doc @param {number} p */
function canWriteAt(built, doc, p) {
  const root = built.root;
  if (!root) return false;
  const first = startPos(built, doc);
  if (first < 0) return false;
  if (p < first || p > endPos(built, doc)) return false;
  if (emptyLineAt(built, p)) return true;
  return wallPlace(built, doc, p, 1) < 0;
}

/** Why nothing may be written at `p`, or "". @param {Built} built @param {TextViewConfig} config @param {number} p */
function placeProblem(built, config, p) {
  const root = built.root;
  if (!root || p < root.from || p > root.to) return TEXT.REFUSED_OUTSIDE;
  const tok = aroundToken(built, p);
  if (tok) {
    if (tok.kind === "comment" || tok.kind === "pi" || tok.kind === "cdata") return inside(tok.kind);
    return drawnAsMark(built, config, tok) ? TEXT.REFUSED : markupHere("written", tagName(tok));
  }
  const { prev, next } = neighborTokens(built, p);
  const closed = [prev, next].find((t) => t?.kind === "empty" && cellTag(config, t));
  if (closed) return closedCell(closed.name);
  if ((prev && cellTag(config, prev) && prev.kind !== "start") || (next && cellTag(config, next) && next.kind !== "end")) return cellBorder("written");
  const h = aroundHidden(built, p);
  if (h) return h.kind === "markup" ? sourceHere("written") : inside(h.kind);
  let blockedHit = false;
  built.blockedSet.between(p, p, (from, to, v) => {
    if (from < p && (p < to || (p === to && !v.spec.data.closed))) {
      blockedHit = true;
      return false;
    }
  });
  if (blockedHit) return TEXT.UNWRITABLE;
  return "";
}

/** Why [from, to) may not be removed, or "". @param {Built} built @param {TextViewConfig} config @param {EditorState["doc"]} doc @param {number} from @param {number} to @param {"deleted" | "written"} verb @param {boolean | null} back @param {boolean} [own] */
function rangeProblem(built, config, doc, from, to, verb, back, own = false) {
  const root = built.root;
  if (!root || from < root.from || to > root.to) return TEXT.REFUSED_OUTSIDE;
  const passes = back ? firstText(built, doc, root.from) < from : lastText(built, doc) > to;
  const arrow = passes ? ` ${t(back ? "textview.arrowLeft" : "textview.arrowRight")}` : "";
  const beside = (/** @type {string} */ what) => `${nothing("deleted")}: ${t(back ? "textview.before" : "textview.after", { what })}${arrow}${TEXT.SOURCE}`;

  /** @type {Token[]} */
  const quiet = [];
  /** @type {Token[]} */
  const unmatched = [];
  /** @type {{ start: Token, end: Token }[]} */
  const elements = [];
  /** @type {Token[]} */
  const stack = [];
  const insideTokens = tokensIn(built, from, to);
  for (const tok of insideTokens) {
    if (cellTag(config, tok)) return cellBorder(verb);
    if (tok.kind === "comment" || tok.kind === "cdata" || tok.kind === "pi") quiet.push(tok);
    else if (tok.from < from || tok.to > to) unmatched.push(tok);
    else if (tok.kind === "start") stack.push(tok);
    else if (tok.kind === "empty") elements.push({ start: tok, end: tok });
    else if (tok.kind === "end") {
      if (stack.at(-1)?.name === tok.name) elements.push({ start: /** @type {Token} */ (stack.pop()), end: tok });
      else unmatched.push(tok);
    }
  }
  unmatched.push(...stack);
  const nearest = (/** @type {Token[]} */ items) => [...items].sort((a, b) => (back ? b.from - a.from : a.from - b.from))[0];
  if (quiet.length) {
    if (back === null) {
      const names = [...new Set(quiet.map((q) => quietName(q.kind)))];
      return `${nothing(verb)}: ${t("textview.selectionHolds", { names: listed(names) })}${TEXT.SOURCE}`;
    }
    return beside(besideName(nearest(quiet).kind));
  }
  if (unmatched.length) {
    const near = nearest(unmatched);
    if (drawnAsMark(built, config, near)) return TEXT.REFUSED;
    return back === null ? markupHere(verb, tagName(near)) : beside(t("textview.besideMarkup", { tag: tagName(near) }));
  }
  if (!own && (aroundHidden(built, from) || aroundHidden(built, to))) {
    return back === null ? `${nothing(verb)}: ${t("textview.selectionEndsHidden")}${TEXT.SOURCE}` : sourceHere(verb);
  }
  const drawn = (/** @type {{ start: Token, end: Token }} */ e) =>
    e.start.name === config.lineBreak ||
    isDivider(config, e.start.name) ||
    (e.start !== e.end && (visibleIn(built, e.start.to, e.end.from) || (e.start.to === e.end.from && drawnAsMark(built, config, e.start))));
  const unseen = elements.find((e) => !drawn(e));
  if (unseen) return elementLost(verb, unseen.start.name);
  if (!elements.length && !visibleIn(built, from, to)) {
    return back === null ? `${nothing(verb)}: ${t("textview.selectionOnlyHidden")}${TEXT.SOURCE}` : beside(t("textview.besideSpace"));
  }
  return "";
}

/** The keys that select letters of a word, as the overview of shortcuts names them. */
export const LETTER_KEYS = ["Shift-Alt-ArrowLeft", "Shift-Alt-ArrowRight"];

/** The offset of the first character XML forbids that is not half of a pair. @param {string} value */
const forbiddenBesideHalves = (value) => forbiddenAt(value.replace(/[\uD800-\uDFFF]/g, "a"));

/** The code point of a UTF-16 unit as "U+XXXX". @param {number} code */
const codeOf = (code) => `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;

/** Whether the unit at `i` is half of a pair without its other half. @param {EditorState["doc"]} doc @param {number} i */
function loneHalf(doc, i) {
  const around = doc.sliceString(Math.max(0, i - 1), i + 2);
  const k = i === 0 ? 0 : 1;
  const c = around.charCodeAt(k);
  if (c >= 0xd800 && c <= 0xdbff) {
    const next = around.charCodeAt(k + 1);
    return !(next >= 0xdc00 && next <= 0xdfff);
  }
  if (c >= 0xdc00 && c <= 0xdfff) {
    const prev = k ? around.charCodeAt(0) : NaN;
    return !(prev >= 0xd800 && prev <= 0xdbff);
  }
  return false;
}

/**
 * The state fields of the text views made so far, so that drawnQuote finds the
 * one a state holds without a reference to it.
 * @type {Set<StateField<Value>>}
 */
const fields = new Set();

/**
 * What the text view of a state draws for [from, to), as the action menu
 * quotes a selection; null where the state has no text view.
 * @param {EditorState} state @param {number} from @param {number} to
 */
export function drawnQuote(state, from, to) {
  for (const f of fields) {
    const val = state.field(f, false);
    if (val) return drawnBetween(val.built, state.doc, from, to).replace(/\uE000[^\uE000]*\uE000/g, "").replace(/\s+/g, " ").trim();
  }
  return null;
}

/**
 * The text view as an editor extension in one layout, with `prepare` and
 * `follow` for caching across XML/text switches and O(edit) updates.
 * @param {TextViewConfig} config @param {TextViewHooks} hooks @param {"lines" | "flow"} layout
 */
export function textView(config, hooks, layout) {
  const numbered = layout === "lines" && !!config.lineNumbers;
  /** @type {BuildContext} */
  const ctx = {
    config,
    hooks,
    layout,
    numbered,
    onPage: (pos) => hooks.onPage(pos),
    ...countingOf(config, numbered),
    joinMode: !!config.words?.join,
  };
  const viewCtx = wordView(config, layout);

  /** Reads open spots without turning a large doc into a string unless `hooks.openWork` needs it. @param {EditorState["doc"]} doc @param {EditorState | null} state */
  const getSpots = (doc, state) => {
    if (hooks.refresh) return state ? hooks.openWork("", state) : [];
    if (hooks.openWork.length === 0) return hooks.openWork("");
    return hooks.openWork(doc.toString(), state ?? undefined);
  };

  /** Whether two lists of open spots draw the same. @param {readonly any[]} a @param {readonly any[]} b */
  const sameSpots = (a, b) => a === b || (a.length === b.length && a.every((s, i) => s.from === b[i].from && s.to === b[i].to && s.key === b[i].key));

  /** Cached latest Value for `prepare`, `follow` and `StateField.create`. @type {Value | null} */
  let kept = null;

  /** Pre-builds the view for `doc` so switching views can reuse it immediately. @param {EditorState["doc"]} doc @param {EditorState | null} [state] */
  const prepare = (doc, state = null) => {
    const spots = hooks.refresh ? (state ? hooks.openWork("", state) : []) : hooks.openWork.length === 0 ? hooks.openWork("") : null;
    if (kept && kept.doc === doc && (spots ? sameSpots(kept.spotsRef, spots) : true)) return kept;
    kept = buildDoc(doc, ctx, spots ?? getSpots(doc, state));
    return kept;
  };

  /** Incrementally advances a cached text view when edits happen in the XML view. @param {import("../vendor/codemirror/codemirror.js").ChangeSet} changes @param {EditorState["doc"]} beforeDoc @param {EditorState["doc"]} doc */
  const follow = (changes, beforeDoc, doc) => {
    if (!kept || kept.doc !== beforeDoc) {
      kept = null;
      return;
    }
    const next = updateDoc(kept, changes, beforeDoc, doc, ctx);
    kept = next ?? null;
  };

  const field = StateField.define({
    create: (state) => {
      const spots = hooks.refresh ? hooks.openWork("", state) : hooks.openWork.length === 0 ? hooks.openWork("") : null;
      if (kept && kept.doc === state.doc && (spots ? sameSpots(kept.spotsRef, spots) : true)) return kept;
      kept = buildDoc(state.doc, ctx, spots ?? getSpots(state.doc, state));
      return kept;
    },
    update: (value, tr) => {
      if (!tr.docChanged && !hooks.refresh?.(tr)) return value;
      const next = tr.docChanged ? updateDoc(value, tr.changes, tr.startState.doc, tr.state.doc, ctx) : value;
      if (hooks.refresh?.(tr)) {
        const spots = hooks.openWork("", tr.state);
        kept = next && sameSpots(next.spotsRef, spots) ? next : buildDoc(tr.state.doc, ctx, spots);
        return kept;
      }
      if (next) {
        if (!hooks.refresh && hooks.openWork.length > 0 && next.built.regions?.some((r) => hooks.openWork(tr.state.doc.sliceString(r.newFrom, r.newTo), tr.state).length > 0)) {
          kept = buildDoc(tr.state.doc, ctx, getSpots(tr.state.doc, tr.state));
          return kept;
        }
        kept = next;
        return kept;
      }
      kept = buildDoc(tr.state.doc, ctx, getSpots(tr.state.doc, tr.state));
      return kept;
    },
    provide: (f) => [EditorView.decorations.from(f, (v) => v.built.deco), EditorView.atomicRanges.of((view) => view.state.field(f).built.atomic)],
  });
  fields.add(field);

  const info = (/** @type {EditorState} */ state) => state.field(field, false)?.built ?? null;
  /** Marks the line break Enter places beside a word, which the word model placed already. */
  const wordEnter = StateEffect.define();
  /** Marks a selection as letters of one word, which stays as it is instead of covering the word. */
  const asLetters = StateEffect.define();
  const lettersField = StateField.define({
    create: () => false,
    update: (value, tr) => (tr.effects.some((e) => e.is(asLetters)) ? true : tr.docChanged || tr.selection ? false : value),
  });
  const lettersOn = () => !!config.words && !!config.letters?.();
  /** Whether the pointer selects letters: the Alt key is held while it drags. */
  let altDrag = false;

  // Throttle identical consecutive refusals within REFUSAL_PAUSE ms; cleared on any accepted edit.
  let lastRefusal = { message: "", at: -Infinity };
  let shownRefusal = "";
  const sayRefusal = (/** @type {string} */ message) => {
    const now = Date.now();
    const stillShown = typeof document === "undefined" || (document.getElementById("xml-status")?.textContent?.trim() ?? "") === message;
    if (message === lastRefusal.message && now - lastRefusal.at < REFUSAL_PAUSE && stillShown) return;
    lastRefusal = { message, at: now };
    shownRefusal = message;
    hooks.onRefuse(message);
  };
  const clearRefusal = () => {
    lastRefusal = { message: "", at: -Infinity };
    if (!shownRefusal) return;
    const message = shownRefusal;
    shownRefusal = "";
    hooks.onRefuseGone?.(message);
  };

  /** The innermost marked passage around a position. @param {EditorState} state @param {number} pos */
  const markAt = (state, pos) => {
    const built = info(state);
    if (!built) return null;
    return built.marks.filter((m) => m.openTo <= pos && pos <= m.closeFrom).sort((a, b) => b.openTo - a.openTo)[0] ?? null;
  };
  /** The mark that directly encloses a mark, or null. @param {EditorState} state @param {Mark} mark */
  const outerMark = (state, mark) => {
    const built = info(state);
    if (!built) return null;
    return built.marks.filter((m) => m !== mark && m.openFrom <= mark.openFrom && mark.closeTo <= m.closeTo && !(m.openFrom === mark.openFrom && m.closeTo === mark.closeTo && m.openTo >= mark.openTo)).sort((a, b) => b.openTo - a.openTo)[0] ?? null;
  };

  let arrow = 0;
  /** @param {((view: EditorView) => boolean) | undefined} run @param {number} dir */
  const stepping = (run, dir) =>
    run &&
    ((/** @type {EditorView} */ view) => {
      arrow = dir;
      try {
        return run(view);
      } finally {
        arrow = 0;
      }
    });
  const DIRECTION = /** @type {Record<string, number>} */ ({ ArrowLeft: -1, ArrowRight: 1, "Mod-ArrowLeft": -1, "Mod-ArrowRight": 1 });
  const arrows = defaultKeymap.filter((b) => b.key && Object.hasOwn(DIRECTION, b.key)).map((b) => ({ ...b, run: stepping(b.run, DIRECTION[/** @type {string} */ (b.key)]), shift: stepping(b.shift, DIRECTION[/** @type {string} */ (b.key)]) }));

  /** The letters between two places where they lie in one word, else null. @param {EditorState["doc"]} doc @param {number} anchor @param {number} head */
  const letterRange = (doc, anchor, head) => {
    const from = Math.min(anchor, head);
    const to = Math.max(anchor, head);
    const wc = /** @type {import("./words.js").WordsConfig} */ (config.words);
    const met = unitsAround(doc, from, to, wc, viewCtx).filter((u) => u.textFrom < to && from < u.textTo);
    if (met.length !== 1 || !met[0].word) return null;
    const a = Math.max(from, met[0].textFrom);
    const b = Math.min(to, met[0].textTo);
    return head < anchor ? EditorSelection.range(b, a) : EditorSelection.range(a, b);
  };

  /**
   * Selects one letter more, or less, of the word at the caret, and nothing
   * beyond that word. From a word selected whole the selection shrinks to its
   * letters.
   * @param {EditorView} view @param {number} dir
   */
  const selectLetters = (view, dir) => {
    const { state } = view;
    const built = info(state);
    if (!lettersOn() || !built?.root || state.selection.ranges.length !== 1) return false;
    const { doc } = state;
    const wc = /** @type {import("./words.js").WordsConfig} */ (config.words);
    let { anchor, head } = state.selection.main;
    if (anchor === head) {
      const letter = letterBeside(built, doc, head, dir, built.root.from, built.root.to);
      const u = letter && unitAround(doc, letter.from, wc, viewCtx);
      if (!letter || !u?.word) return true;
      [anchor, head] = dir > 0 ? [letter.from, letter.to] : [letter.to, letter.from];
    } else {
      const lo = Math.min(anchor, head);
      const hi = Math.max(anchor, head);
      const [u, more] = unitsAround(doc, lo, hi, wc, viewCtx).filter((x) => x.textFrom >= 0 && x.textFrom < hi && lo < x.textTo);
      if (!u?.word || more) return false;
      const within = (/** @type {number} */ p) => Math.max(u.textFrom, Math.min(u.textTo, p));
      anchor = within(anchor);
      head = within(head);
      const letter = letterBeside(built, doc, head, dir, u.textFrom, u.textTo);
      if (letter) head = dir > 0 ? letter.to : letter.from;
    }
    view.dispatch({ selection: EditorSelection.range(anchor, head), effects: asLetters.of(null), userEvent: "select.letters", scrollIntoView: true });
    return true;
  };

  /**
   * Snaps pointer or keyboard selections to whole words under the word model.
   * On backward pointer drags (`head < anchor`), snaps `anchor` inside
   * `[u.from, u.to]` (including `u.textFrom`) to `u.to` and `head` to `u.from`,
   * preserving backward direction across multi-step moves.
   * @param {import("../vendor/codemirror/codemirror.js").Transaction} tr
   * @param {import("../vendor/codemirror/codemirror.js").SelectionRange} sel
   * @param {import("../vendor/codemirror/codemirror.js").SelectionRange} start
   */
  const snapped = (tr, sel, start) => {
    const { doc } = tr.startState;
    const wc = /** @type {import("./words.js").WordsConfig} */ (config.words);
    if (lettersOn() && ((altDrag && tr.isUserEvent("select.pointer")) || tr.isUserEvent("select.pointer.letters"))) {
      const letters = letterRange(doc, sel.anchor, sel.head);
      if (letters) return [tr, { selection: letters, effects: asLetters.of(null), sequential: true }];
    }
    const within = unitAround(doc, sel.from, wc, viewCtx, { includeTags: true });
    if (
      within &&
      within.from < sel.from &&
      sel.to < within.to &&
      within.textFrom >= 0 &&
      ((sel.from >= within.textTo && sel.to <= within.endFrom) || (sel.from >= within.startTo && sel.to <= within.textFrom))
    ) {
      return tr;
    }
    const { anchor, head } = sel;
    const forward = head > anchor;
    const pointer = tr.isUserEvent("select.pointer");
    let nextAnchor = anchor;
    let nextHead = head;
    if (pointer && !forward) {
      // Backward pointer drag: preserve an anchor already snapped to a word end on multi-step drags.
      const continuing = !start.empty && start.head < start.anchor && anchor === start.anchor;
      if (!continuing) {
        const ua = unitAround(doc, anchor, wc, viewCtx, { includeTags: true });
        if (ua && ua.textFrom >= 0 && anchor >= ua.from && anchor <= ua.to) nextAnchor = ua.to;
      }
      const uh = unitAround(doc, head, wc, viewCtx, { includeTags: true });
      if (uh && uh.textFrom >= 0 && head >= uh.from && head < uh.to) nextHead = uh.from;
    } else {
      const onward = pointer || head === start.head ? forward : head > start.head;
      const edge = (/** @type {number} */ pos, /** @type {boolean} */ opens) => {
        const u = unitAround(doc, pos, wc, viewCtx, { includeTags: true });
        if (!u || u.textFrom < 0) return pos;
        return opens ? (pos < u.textTo ? u.from : u.to) : pos > u.textFrom ? u.to : u.from;
      };
      const byKey = (/** @type {number} */ pos) => {
        const u = unitAround(doc, pos, wc, viewCtx, { includeTags: true });
        return !u || u.textFrom < 0 || pos <= u.from || pos >= u.to ? pos : onward ? u.to : u.from;
      };
      nextAnchor = edge(anchor, forward);
      nextHead = pointer ? edge(head, !onward) : byKey(head);
    }
    if (nextAnchor === anchor && nextHead === head) return tr;
    return [tr, { selection: EditorSelection.range(nextAnchor, nextHead), sequential: true }];
  };

  /** The word or mark whose text begins behind the hidden markup at `p`, also where it opens with a block, as a note at its start. @param {Built} built @param {EditorState["doc"]} doc @param {number} p */
  const unitBehind = (built, doc, p) => {
    const wc = /** @type {import("./words.js").WordsConfig} */ (config.words);
    const behind = unitAround(doc, behindMarkup(built, p), wc, viewCtx);
    if (behind) return behind;
    const u = unitAround(doc, p, wc, viewCtx, { includeTags: true });
    return u?.from === p ? u : null;
  };

  /** Places cursor/selection on non-document-changing transactions. @param {import("../vendor/codemirror/codemirror.js").Transaction} tr @param {Built} built */
  const placed = (tr, built) => {
    if (!tr.selection || tr.selection.ranges.length !== 1 || tr.effects.some((e) => e.is(asLetters))) return tr;
    const sel = tr.selection.main;
    const start = tr.startState.selection.main;
    if (config.words && !sel.empty && tr.isUserEvent("select") && !tr.isUserEvent("select.search") && !tr.isUserEvent("select.line")) return snapped(tr, sel, start);
    if (!sel.empty && !arrow) return tr;
    const { doc } = tr.startState;
    const dir = arrow < 0 ? -1 : 1;
    const allowOutside = !!config.words && !arrow;
    let head = restPlace(built, doc, sel.head, dir, allowOutside);
    if (arrow && (start.empty || !sel.empty) && sel.head !== start.head && head === restPlace(built, doc, start.head, dir)) head = beyond(built, doc, start.head, arrow);
    if (head === sel.head) return tr;
    return [tr, { selection: sel.empty ? EditorSelection.cursor(head) : EditorSelection.range(sel.anchor, head), sequential: true }];
  };

  /**
   * Validates and rewrites a list of changes against scanner tokens and drawn output.
   * @param {import("../vendor/codemirror/codemirror.js").Transaction} tr @param {Built} built
   * @param {{ from: number, to: number, raw: string, moved?: boolean }[]} list @param {boolean | null} back @param {number | null} caret
   * @returns {{ refusal: string } | { out: any }}
   */
  const examine = (tr, built, list, back, caret) => {
    const { doc } = tr.startState;
    const given = GIVEN.find(([event]) => tr.isUserEvent(event))?.[1] ?? "typed";
    const insertions = list.filter((c) => c.raw).length;
    const forbidden = (/** @type {string} */ raw, /** @type {number} */ index, /** @type {number} */ nth, /** @type {string} */ code) =>
      `${nothing("written")}: ${t(insertions > 1 ? `textview.forbiddenAt.${given}` : `textview.forbidden.${given}`, { nth, insertions, position: [...raw.slice(0, index)].length + 1, code })}`;
    let refusal = "";
    const breaks = lineBreaks(tr.startState);
    /** @type {{ from: number, to: number, insert: string, raw: string, nth: number }[]} */
    const changes = [];
    let rewritten = caret !== null;
    let nth = 0;
    const first = config.words && built.root ? startPos(built, doc) : -1;
    for (const { from: fromA, to: toA, raw, moved } of list) {
      if (raw) nth++;
      const bad = forbiddenBesideHalves(raw);
      if (bad >= 0) {
        refusal = forbidden(raw, bad, nth, forbiddenCharacter(raw.slice(bad)));
        break;
      }
      let at = fromA;
      if (fromA === toA) {
        if (config.words && first >= 0 && fromA < first && drawnBetween(built, doc, fromA, first).includes("\uE000")) {
          refusal = t("words.noWord");
          break;
        }
        const place = placeFor(built, doc, fromA);
        if (typeof place === "string") {
          refusal = place;
          break;
        }
        if (config.words && !tr.isUserEvent("input.linebreak") && emptyLineAt(built, place)) {
          refusal = t("words.noWord");
          break;
        }
        at = config.words ? wordPlace(built, config, layout, doc, place) : place;
      } else {
        if (raw && built.root && fromA >= built.root.from && toA <= built.root.to && !canWriteAt(built, doc, fromA)) {
          refusal = TEXT.BETWEEN;
          break;
        }
        refusal = rangeProblem(built, config, doc, fromA, toA, raw ? "written" : "deleted", back, caret !== null);
        if (refusal) break;
      }
      if (raw) refusal = placeProblem(built, config, at);
      if (fromA === toA && !refusal && !tr.isUserEvent("input.linebreak")) at = outOfUndrawn(built, config, doc, at);
      if (!refusal && /^[ \t]/.test(raw) && !tr.isUserEvent("input.linebreak") && /\n[ \t]*$/.test(doc.sliceString(Math.max(0, at - 200), at))) refusal = TEXT.INDENTATION;
      if (refusal) break;
      let safe = tr.isUserEvent("input.linebreak") ? raw : escapeText(raw);
      if (layout === "lines" && (tr.isUserEvent("input.paste") || tr.isUserEvent("input.drop")) && safe.includes("\n") && !inCell(built, at)) {
        const indent = /^[ \t]*/.exec(doc.lineAt(at).text)?.[0] ?? "";
        let lb = emptyElement(config, built, config.lineBreak);
        const place = config.words && config.enterWrites === "element" ? windowedLineBreakPlace(doc, at, config.words, viewCtx) : null;
        if (place?.edge === "break") {
          refusal = t("words.enterBreak");
          break;
        }
        if (place?.edge === "inside") {
          const insideCfg = config.words?.breakInside;
          if (!insideCfg) {
            refusal = t("words.enterInside");
            break;
          }
          lb = insideBreak(lb, insideCfg);
        }
        safe = safe.replace(/\r?\n/g, () => (config.enterWrites === "element" ? breaks.next(lb, at) : `${tr.startState.lineBreak}${indent}${breaks.next(lb, at)}`));
        if (breaks.problem()) {
          refusal = breaks.problem();
          break;
        }
      }
      if (safe !== raw || at !== fromA || moved) rewritten = true;
      changes.push({ from: at, to: at === fromA ? toA : at, insert: safe, raw, nth });
    }
    if (!refusal) {
      changes.sort((a, b) => a.from - b.from);
      const next = tr.startState.changes(changes.map(({ from, to, insert }) => ({ from, to, insert }))).apply(doc);
      let shift = 0;
      for (const c of changes) {
        const len = tr.startState.toText(c.insert).length;
        const a = c.from + shift;
        const b = a + len;
        shift += len - (c.to - c.from);
        for (let i = Math.max(0, a - 1); i < Math.min(next.length, b + 1) && !refusal; i++) {
          if (!loneHalf(next, i)) continue;
          const code = codeOf(next.sliceString(i, i + 1).charCodeAt(0));
          refusal = i >= a && i < b && c.insert === c.raw ? forbidden(c.raw, i - a, c.nth, code) : `${nothing(c.raw ? "written" : "deleted")}: ${t("textview.loneHalf", { code })}`;
        }
        if (refusal) break;
        const lo = Math.max(0, a - 2);
        const window = next.sliceString(lo, Math.min(next.length, Math.max(a, b) + 2));
        for (let k = window.indexOf("]]>"); k >= 0 && !refusal; k = window.indexOf("]]>", k + 1)) {
          const s = lo + k;
          if (s < Math.max(a + 1, b) && s + 3 > a) refusal = cdataEnd(c.raw ? "written" : "deleted");
        }
        if (refusal) break;
      }
    }
    if (refusal) return { refusal };
    const specs = changes.map(({ from, to, insert }) => ({ from, to, insert }));
    if (changes.some((c) => c.to > c.from)) {
      const next = rewritten ? tr.startState.update({ changes: specs, filter: false }).state : tr.state;
      const after = info(next);
      if (after && !next.doc.eq(doc) && !drawnChanged(built, doc, after, next.doc)) {
        return { refusal: unchanged(insertions ? "written" : "deleted", removedSource(built, changes)) };
      }
    }
    if (!rewritten) return { out: tr };
    const set = tr.startState.changes(specs);
    if (caret !== null) return { out: { changes: set, selection: EditorSelection.cursor(set.mapPos(caret, -1)), userEvent: back ? "delete.backward" : "delete.forward", scrollIntoView: true } };
    // Behind what was typed, also where parts of the selection behind a kept break went as well.
    const last = /** @type {{ from: number, to: number, insert: string }} */ (changes.findLast((c) => c.insert) ?? changes.at(-1));
    return { out: { changes: set, selection: EditorSelection.cursor(set.mapPos(last.to, 1)), userEvent: tr.isUserEvent("input.replace") ? "input.replace" : "input.type", scrollIntoView: true } };
  };

  /**
   * Says a note on an edit once the edit is done, with the words it touches as its place.
   * @param {string} note @param {EditorState} [state] before the edit @param {{ from: number, to: number }[]} [changes] @param {boolean} [letters]
   */
  const sayNote = (note, state, changes, letters = false) => {
    if (!note) return;
    let place = null;
    if (state && changes?.length) {
      const all = [...changes, ...touchedUnits(state, changes)];
      // What stands behind the words is as long after the edit as before.
      place = { from: Math.min(...all.map((c) => c.from)), after: state.doc.length - Math.max(...all.map((c) => c.to)), letters };
    }
    queueMicrotask(() => (hooks.onNote ?? hooks.onRefuse)(note, place));
  };

  /**
   * The tags of the marks nothing on the page shows whose letters an edit
   * changes, to be removed with it, since such a mark was set for the letters
   * it had, and what the status says of them. One an identifier of which
   * something points to stays, and the status says that instead.
   * @param {EditorState} state before the edit @param {{ from: number, to: number, insert: string }[]} changes
   */
  const parted = (state, changes) => {
    const built = info(state);
    const { doc } = state;
    /** @type {Map<number, Mark & { gone: boolean, stays: boolean }>} */
    const marks = new Map();
    const around = built ? undrawnAround(built, config, doc, changes) : [];
    for (const [i, c] of (built ? changes : []).entries()) {
      const typed = c.insert.replace(/<[^>]*>/g, "").trim();
      if (!typed && !drawnBetween(/** @type {Built} */ (built), doc, c.from, c.to).trim()) continue;
      for (const m of around[i]) {
        const rest = drawnBetween(/** @type {Built} */ (built), doc, m.openTo, c.from) + typed + drawnBetween(/** @type {Built} */ (built), doc, c.to, m.closeFrom);
        marks.set(m.openFrom, { ...m, gone: !rest.trim(), stays: isPointedTo(config, doc, attributeOf(m.attrs, "xml:id")) });
      }
    }
    const all = [...marks.values()];
    // Where all its letters went, the mark went with them.
    const said = all.filter((m) => m.stays || !m.gone).map((m) => t(m.stays ? "textview.markStays" : "textview.markParted", undrawnNamed(/** @type {Built} */ (built), doc, m)));
    return {
      changes: all.filter((m) => !m.stays).flatMap((m) => [{ from: m.openFrom, to: m.openTo, insert: "" }, { from: m.closeFrom, to: m.closeTo, insert: "" }]),
      note: said.length > TIED_NAMED ? [...said.slice(0, TIED_NAMED), t("textview.marksMore", { count: said.length - TIED_NAMED })].join(" ") : said.join(" "),
    };
  };

  /** How the status names a mark that is not drawn. @param {Built} built @param {EditorState["doc"]} doc @param {Mark} m */
  const undrawnNamed = (built, doc, m) => {
    const entry = config.marks?.[m.name];
    return { text: drawnBetween(built, doc, m.openTo, m.closeFrom).trim(), label: config.titleOf?.(m.name, m.attrs) || markName(config, m.name), value: typeof entry === "object" ? attributeOf(m.attrs, entry.attribute) : "" };
  };

  /**
   * The breaks an edit takes away, or why it is refused: it would take a line
   * break tied to the image or to a pointer, or, with its tags, a mark that
   * is not drawn and that a pointer names. Every deletion by key or selection
   * and all typing over text passes here.
   * @param {EditorState} state before the edit @param {{ from: number, to: number, insert?: string }[]} changes
   * @returns {Token[] | string}
   */
  const takenBreaks = (state, changes) => {
    const built = info(state);
    if (!built) return [];
    const { doc } = state;
    // A change that writes a tag again only moves it.
    const taken = (/** @type {{ from: number, to: number, insert?: string }} */ c, /** @type {Token} */ tok) => c.from <= tok.from && tok.to <= c.to && !c.insert?.includes(doc.sliceString(tok.from, tok.to));
    const gone = changes.flatMap((c) => breaksIn(built, config, c.from, c.to).filter((b) => taken(c, b)));
    const named = namedIn(doc, gone.length);
    const tied = gone.find((b) => b.name === config.lineBreak && isTied(config, doc, b, named));
    if (tied) return breakStays([tied], false);
    for (const c of hasUndrawn(config) ? changes : []) {
      for (const tok of tokensIn(built, c.from, c.to)) {
        if (tok.kind !== "start" || typeof config.marks?.[tok.name] !== "object" || !taken(c, tok)) continue;
        const attrs = doc.sliceString(tok.from + 1 + tok.name.length, tok.to - 1);
        if (!isExcepted(config, tok.name, attrs) || !isPointedTo(config, doc, attributeOf(attrs, "xml:id"))) continue;
        const [m] = undrawnAround(built, config, doc, [{ from: tok.to, to: tok.to }])[0];
        return t("textview.markRefused", undrawnNamed(built, doc, m));
      }
    }
    return gone;
  };

  /** That tied breaks stay, for one of them. @param {Token[]} kept @param {boolean} deleted whether letters went */
  const breakStays = (kept, deleted) => t(deleted ? "textview.breakStays" : "textview.breakRefused", { what: t(`textview.stays.${breakKind(config, kept[0])}`) });
  /** That breaks went, each kind once. @param {Token[]} gone */
  const breakGone = (gone) => [...new Set(gone.map((b) => t(`textview.breakGone.${breakKind(config, b)}`)))].join(" ");

  /** The words an edit touches. @param {EditorState} state before the edit @param {{ from: number, to: number }[]} changes */
  const touchedUnits = ({ doc }, changes) => {
    /** @type {Map<number, import("./words.js").Unit>} */
    const units = new Map();
    if (config.words) {
      for (const c of changes) {
        const touched = c.from < c.to ? unitsAround(doc, c.from, c.to, config.words, viewCtx) : [unitAround(doc, c.from, config.words, viewCtx)];
        for (const u of touched) if (u) units.set(u.from, u);
      }
    }
    return [...units.values()];
  };

  /** Where the last edit left the caret if it typed or deleted letters, -1 after any other edit. */
  const typedAt = StateField.define({
    create: () => -1,
    update: (at, tr) => (!tr.docChanged ? at : LETTER_EDITS.some((e) => tr.isUserEvent(e)) ? tr.newSelection.main.head : -1),
  });

  /** What Enter wrote since the text was shown, a line break with its layout, and the white space it stands for. */
  const entered = StateField.define({
    create: () => /** @type {{ from: number, to: number, was: string }[]} */ ([]),
    update: (list, tr) => {
      if (!tr.docChanged) return list;
      const next = list.map((e) => ({ ...e, from: tr.changes.mapPos(e.from, 1), to: tr.changes.mapPos(e.to, -1) })).filter((e) => e.from < e.to);
      if (tr.isUserEvent("input.linebreak")) tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
        const was = tr.startState.doc.sliceString(fromA, toA);
        if (inserted.toString().includes("<")) next.push({ from: fromB, to: toB, was: was.trim() ? "" : was });
      });
      return next;
    },
  });

  /** The word or sign past the tags and comments at a place, or null where text, white space or a drawn break comes first. @param {Built} built @param {EditorState["doc"]} doc @param {number} at @param {boolean} back @returns {Token | null} */
  const besideTags = (built, doc, at, back) => {
    const tokens = back ? tokensIn(built, Math.max(0, at - BESIDE), at).reverse() : tokensIn(built, at, Math.min(doc.length, at + BESIDE));
    for (const tok of tokens) {
      if ((back ? tok.to : tok.from) !== at || isBlock(config, tok.name) || isDivider(config, tok.name)) return null;
      if (tok.name === config.words?.element || tok.name === config.words?.punctuation) return tok;
      at = back ? tok.from : tok.to;
    }
    return null;
  };

  /**
   * The removal of an untied line break that stands between two words or
   * signs, or null for any other break. One that Enter wrote gives back what
   * it stands for. Any other leaves a space between its words where the file
   * has none left, unless its @break or the @join of a word says they are one.
   * @param {EditorState} state @param {Token} tok
   * @returns {import("./words.js").Outcome | null}
   */
  const withoutBreak = (state, tok) => {
    const { doc } = state;
    const wc = config.words;
    const built = info(state);
    if (!built || !wc || tok.name !== config.lineBreak || isTied(config, doc, tok) || unitAround(doc, tok.from, wc, viewCtx)) return null;
    const note = breakGone([tok]);
    const made = state.field(entered, false)?.find((e) => e.from <= tok.from && tok.to <= e.to);
    if (made && doc.sliceString(made.from, made.to).trim() === doc.sliceString(tok.from, tok.to)) return { changes: [{ from: made.from, to: made.to, insert: made.was }], caret: made.from, note };
    const from = tok.from - (/(?:\r?\n[ \t]*)*$/.exec(doc.sliceString(Math.max(0, tok.from - 200), tok.from))?.[0].length ?? 0);
    const before = besideTags(built, doc, from, true);
    const after = besideTags(built, doc, tok.to, false);
    const valueOf = (/** @type {number} */ at, /** @type {string} */ name) => attributesAt(doc.sliceString(at, Math.min(doc.length, at + BESIDE)), 0)?.find((a) => a.name === name)?.value ?? "";
    const joined = !before || after?.name !== wc.element || valueOf(tok.from, "break") === "no" || ["left", "both", "overlap"].includes(valueOf(after.from, "join")) || ["right", "both", "overlap"].includes(valueOf(unitAround(doc, before.from, wc, viewCtx, { includeTags: true })?.from ?? before.from, "join"));
    return { changes: [{ from, to: tok.to, insert: joined ? "" : " " }], caret: from, note };
  };

  /** The line break Enter wrote right beside a word, which the key takes back before it joins the words. @param {EditorState} state @param {import("./words.js").Unit} u @param {boolean} back */
  const enteredBeside = (state, u, back) => {
    const built = info(state);
    const made = state.field(entered, false) ?? [];
    if (!built || !made.length) return null;
    const near = back ? breaksIn(built, config, Math.max(0, u.from - BESIDE), u.from).at(-1) : breaksIn(built, config, u.to, Math.min(state.doc.length, u.to + BESIDE))[0];
    if (!near || !made.some((e) => e.from <= near.from && near.to <= e.to) || state.doc.sliceString(back ? near.to : u.to, back ? u.from : near.from).trim()) return null;
    return withoutBreak(state, near);
  };

  /**
   * What an edit of words says about passages of other files that begin or
   * end at them, since those files stay as they are: the words that carry an
   * identifier another file points to, or right before which such a passage
   * begins or behind which it ends, with no text and no border of a block
   * between, each with the files. "" for none and for letters typed on in the
   * word the last edit typed in, which the note of that edit names.
   * @param {EditorState} state before the edit @param {{ from: number, to: number }[]} changes @param {boolean} [letters] whether the edit types or deletes letters
   */
  const tiedNote = (state, changes, letters = false) => {
    const wc = config.words;
    const built = info(state);
    if (!wc || !built || !config.pointedFrom) return "";
    const { doc } = state;
    const units = touchedUnits(state, changes);
    const isGone = (/** @type {{ from: number, to: number }} */ u) => changes.some((c) => c.from <= u.from && c.to >= u.to);
    const last = state.field(typedAt, false) ?? -1;
    if (letters && units.length === 1 && units[0].from < last && last < units[0].to && !isGone(units[0])) return "";
    const idOf = (/** @type {Token} */ tok) => attributeOf(doc.sliceString(tok.from + 1 + tok.name.length, tok.to - 1), "xml:id");
    /** The files whose passage begins at an anchor before a word or ends at one behind it, up to the next text or word. @param {Token[]} tokens in their order away from the word @param {number} at @param {boolean} back */
    const beside = (tokens, at, back) => {
      /** @type {string[]} */
      const files = [];
      for (const tok of tokens) {
        if (doc.sliceString(back ? tok.to : at, back ? at : tok.from).trim() || tok.kind === "cdata" || tok.name === wc.element || tok.name === wc.punctuation || viewCtx.blocks.includes(tok.name)) break;
        const id = tok.name === config.passageAnchor && tok.kind !== "end" ? idOf(tok) : "";
        if (id) files.push(...(config.pointedFrom?.(id, back ? "start" : "end") ?? []));
        at = back ? tok.from : tok.to;
      }
      return files;
    };
    const said = [];
    for (const u of units) {
      const ids = tokensIn(built, u.from, u.to).filter((tok) => tok.kind === "start" || tok.kind === "empty").map(idOf);
      const found = ids.filter(Boolean).flatMap((id) => config.pointedFrom?.(id) ?? []);
      if (config.passageAnchor) {
        found.push(...beside(tokensIn(built, Math.max(0, u.from - BESIDE), u.from).reverse(), u.from, true));
        found.push(...beside(tokensIn(built, u.to, Math.min(doc.length, u.to + BESIDE)), u.to, false));
      }
      const files = [...new Set(found)];
      if (!files.length) continue;
      said.push(t(isGone(u) ? "words.tiedDeleted" : "words.tiedChanged", { word: doc.sliceString(u.textFrom, u.textTo).replace(/<[^>]*>/g, ""), files: files.join(", ") }));
    }
    return said.length > TIED_NAMED ? [...said.slice(0, TIED_NAMED), t("words.tiedMore", { count: said.length - TIED_NAMED })].join(" ") : said.join(" ");
  };

  /** Wraps a word command outcome as one transaction. @param {EditorState} state @param {import("./words.js").Outcome} outcome @param {string} userEvent */
  const wordSpec = (state, outcome, userEvent) => {
    if ("refused" in outcome) return outcome.refused;
    const taken = takenBreaks(state, outcome.changes);
    if (typeof taken === "string") return taken;
    // A deleted word takes letters from a mark around it, a joined or divided one leaves them.
    const ends = userEvent === "edit.delete" ? parted(state, outcome.changes.map((c) => ({ insert: "", ...c }))) : { changes: [], note: "" };
    const said = [outcome.note, ends.note, tiedNote(state, outcome.changes)].filter(Boolean).join(" ");
    if (said) sayNote(said, state, outcome.changes);
    else if (hooks.onNote) queueMicrotask(() => hooks.onNote?.(""));
    const set = state.changes([...outcome.changes, ...ends.changes]);
    const caret = outcome.caret ?? outcome.changes[0]?.from ?? state.selection.main.head;
    return { changes: set, selection: EditorSelection.cursor(set.mapPos(caret, 1)), userEvent, scrollIntoView: true };
  };

  /**
   * Word model commands (split, join, delete, punctuation empty delete) using
   * O(1) windowed helpers from js/words.js.
   * @param {import("../vendor/codemirror/codemirror.js").Transaction} tr @param {Built} built
   * @param {{ from: number, to: number, raw: string }[]} asked @param {boolean} atCaret @param {boolean} back
   */
  const wordCommand = (tr, built, asked, atCaret, back) => {
    const state = tr.startState;
    const { doc } = state;
    const wc = /** @type {import("./words.js").WordsConfig} */ (config.words);
    const sel = state.selection.main;
    if (tr.isUserEvent("input.type") && asked.length === 1 && asked[0].raw === " " && asked[0].from === asked[0].to) {
      const first = built.root ? startPos(built, doc) : -1;
      if (first >= 0 && asked[0].from < first && drawnBetween(built, doc, asked[0].from, first).includes("\uE000")) return t("words.noWord");
      const place = placeFor(built, doc, asked[0].from);
      if (typeof place === "string") return null;
      if (emptyLineAt(built, place)) return t("words.noWord");
      const at = wordPlace(built, config, layout, doc, place);
      const u = unitAround(doc, at, wc, viewCtx);
      if (!u?.word) return null;
      const problem = placeProblem(built, config, at);
      if (problem) return problem;
      const line = doc.lineAt(u.from);
      const indent = doc.sliceString(line.from, u.from);
      const separator = /^[ \t]*$/.test(indent) && line.from > 0 ? `${state.lineBreak}${indent}` : " ";
      return wordSpec(state, windowedSplit(doc, at, separator, wc, viewCtx, config.reserved?.()), "edit.split");
    }
    if (asked.length !== 1 || asked[0].raw) return null;
    const { from, to } = asked[0];
    if (sel.empty && (tr.isUserEvent("delete.backward") || tr.isUserEvent("delete.forward"))) {
      const head = sel.head;
      const here = unitAround(doc, head, wc, viewCtx, { includeTags: true }) ?? unitAround(doc, behindMarkup(built, head), wc, viewCtx);
      const other = back ? unitAround(doc, from, wc, viewCtx) : to > from ? unitAround(doc, to - 1, wc, viewCtx) : null;
      const crossesWord = other && (!here || other.from !== here.from) && (back ? from < other.textTo : to > other.textFrom);
      if (crossesWord) return t("words.groupDelete");
    }
    if (atCaret) {
      const head = sel.head;
      const here = unitAround(doc, head, wc, viewCtx);
      if (here && here.textTo >= 0 && (back ? head > here.textTo : head >= here.textTo) && head <= here.endFrom) {
        const part = tokensIn(built, here.textTo, here.endFrom).find((tok) => tok.name === wc.element && tok.kind !== "end" && (back ? tok.from < head : tok.from >= head));
        if (part) return t("words.partStays", { word: t("words.quoted", { word: doc.sliceString(here.textFrom, here.textTo) }) });
      }
      const within = here && (back ? head > here.textFrom : head < here.textTo);
      const u = within ? null : back ? (here ?? unitBehind(built, doc, head)) : here;
      if (u?.word) {
        const joined = enteredBeside(state, u, back) ?? windowedJoin(doc, u, back, wc, viewCtx, config.pointedFrom);
        return joined ? wordSpec(state, joined, "edit.join") : null;
      }
      const pc = unitAround(doc, from, wc, viewCtx);
      if (pc && !pc.word && to <= pc.endFrom && from <= pc.textFrom && to >= pc.textTo) {
        const res = windowedRemove(doc, pc.from, pc.to, wc, viewCtx);
        return res ? wordSpec(state, res, "edit.delete") : null;
      }
      return null;
    }
    if (sel.empty || !(tr.isUserEvent("delete.selection") || tr.isUserEvent("delete.cut") || tr.isUserEvent("delete.backward") || tr.isUserEvent("delete.forward"))) return null;
    // CodeMirror expands selection deletions across adjacent atomic tv-space ranges; keep the actual word selection bounds when contained in the change.
    const delFrom = from <= sel.from && sel.to <= to ? sel.from : from;
    const delTo = from <= sel.from && sel.to <= to ? sel.to : to;
    const insideUnit = unitAround(doc, delFrom, wc, viewCtx);
    if (insideUnit && delTo <= insideUnit.endFrom && (delFrom > insideUnit.textFrom || delTo < insideUnit.textTo)) return null;
    const removed = windowedRemove(doc, delFrom, delTo, wc, viewCtx);
    if (!removed || "refused" in removed) return removed && removed.refused;
    const { kept } = sparing(built, config, doc, [{ from: delFrom, to: delTo, raw: "" }], layout);
    return wordSpec(state, kept.length ? { ...removed, note: [removed.note, breakStays(kept, true)].filter(Boolean).join(" ") } : removed, "edit.delete");
  };

  const signs = config.insertions ?? null;
  /** @type {() => import("./insert.js").Context} */
  const insertContext = () => ({
    words: config.words,
    view: viewCtx,
    forms: signs?.forms,
    leaves: (name) => isInline(config, name) && !signs?.within?.includes(name),
    order: config.writtenForm?.attributeOrder,
    block: !!config.writtenForm?.block && !!config.words,
    reserved: config.reserved?.(),
  });

  /** Where a new element for the caret at `pos` goes, or why it does not. @param {EditorState} state @param {number} pos @returns {number | string} */
  const insertPlace = (state, pos) => {
    const built = info(state);
    if (!built) return TEXT.REFUSED_OUTSIDE;
    const place = placeFor(built, state.doc, pos);
    if (typeof place === "string") return place;
    const at = config.words ? wordPlace(built, config, layout, state.doc, place) : place;
    return placeProblem(built, config, at) || at;
  };

  /**
   * One transaction that writes a text in a form at `pos` (js/insert.js) and
   * says so, or why it is not written.
   * @param {EditorState} state @param {number} pos @param {import("./insert.js").Form} form @param {string} text @param {Record<string, string>} [attrs]
   */
  const insertSpec = (state, pos, form, text, attrs) => {
    const at = insertPlace(state, pos);
    if (typeof at === "string") return at;
    const done = insertForm(state.doc, at, form, text, insertContext(), attrs);
    if ("refused" in done) return done.refused;
    queueMicrotask(clearRefusal);
    const ends = parted(state, done.changes);
    const inWord = touchedUnits(state, done.changes).some((u) => done.changes.some((c) => c.from > u.from && c.from < u.to));
    // The note names undo, which takes the sign only as long as nothing follows it, so it has no place and any edit ends it.
    sayNote([t("insert.written", { text: text.trim(), label: form.label }), done.note, ends.note, inWord && tiedNote(state, done.changes)].filter(Boolean).join(" "));
    // The history joins typing to an edit just before it, and undo must take the sign alone.
    const head = done.head - ends.changes.reduce((n, c) => (c.to <= at ? n + c.to - c.from : n), 0);
    return { changes: [...done.changes, ...ends.changes], selection: EditorSelection.cursor(head), userEvent: "app.insert", annotations: Transaction.time.of(Date.now() - UNJOINED), scrollIntoView: true };
  };

  /** Typed text the edition has a form for (insertions): written in it, offered as a choice or refused, never a letter of a word. @param {import("../vendor/codemirror/codemirror.js").Transaction} tr @param {{ from: number, to: number, raw: string }[]} asked */
  const signCommand = (tr, asked) => {
    if (!signs || tr.isUserEvent("input.linebreak") || tr.isUserEvent(PLAIN_SIGN)) return null;
    const state = tr.startState;
    for (const { from, to, raw } of asked) {
      if (!raw) continue;
      const at = insertPlace(state, from);
      const read = readTyped(state.doc, typeof at === "string" ? from : at, raw, state.sliceDoc(from, to), asked.length > 1, signs, insertContext());
      if (!read) continue;
      if ("refused" in read) return read.refused;
      if (typeof at === "string") return at;
      if ("entry" in read) return insertSpec(state, from, formOf(signs, read.entry), raw);
      if (!hooks.onChoose) return t("insert.choose", { sign: raw });
      const { choose } = read;
      queueMicrotask(() => hooks.onChoose?.(choose));
      return [];
    }
    return null;
  };

  /**
   * Keeps reading attributes in step via windowed settle in the same
   * transaction, and ends the marks nothing shows whose letters it changes.
   * @param {import("../vendor/codemirror/codemirror.js").Transaction} tr @param {any} out
   * @returns {string | { out: any, note: string, gone: Token[] }} the reason nothing is written, or the edit with what is to be said of it and the breaks it removes
   */
  const settleWords = (tr, out) => {
    const state = tr.startState;
    const wc = config.words;
    const set = out === tr ? tr.changes : out.changes;
    /** @type {{ from: number, to: number, insert: string }[]} */
    const edits = [];
    set.iterChanges((/** @type {number} */ fromA, /** @type {number} */ toA, /** @type {number} */ _fromB, /** @type {number} */ _toB, /** @type {any} */ inserted) => edits.push({ from: fromA, to: toA, insert: inserted.toString() }));
    const gone = takenBreaks(state, edits);
    if (typeof gone === "string") return gone;
    const enter = tr.isUserEvent("input.linebreak");
    const result = wc && !enter ? windowedSettle(state.doc, edits, wc, viewCtx) : { changes: [] };
    if ("refused" in result) return result.refused;
    const ends = parted(state, edits);
    const more = [
      ...result.changes.map((c) => ({ from: set.mapPos(c.from, -1), to: set.mapPos(c.to, 1), insert: c.insert })),
      ...ends.changes.map((c) => ({ from: set.mapPos(c.from, 1), to: set.mapPos(c.to, -1), insert: "" })),
    ];
    return { out: more.length ? [out, { changes: more, sequential: true }] : out, note: ends.note, gone: enter ? [] : gone };
  };

  /** Whether a search replace-all change lies entirely inside hidden markup (tags, attributes or layout whitespace). @param {Built} built @param {number} from @param {number} to */
  const isHiddenMarkupMatch = (built, from, to) => {
    let hit = false;
    built.hiddenSet.between(from, to, (f, t, v) => {
      if (v.spec.data.kind === "markup" && f <= from && to <= t) {
        hit = true;
        return false;
      }
    });
    return hit;
  };

  /**
   * What a person typed over the selection [from, to). A browser reports the
   * change of the drawn text, which can begin after the first tag and end
   * behind the space and the tags that follow, and the editor component cuts
   * it to its smallest difference, so letters the typed text shares with the
   * selected one at either end are missing from it.
   * @param {Built} built @param {EditorState["doc"]} doc @param {{ from: number, to: number }} selected @param {{ from: number, to: number, raw: string }} change
   * @returns {string} "" where the change deletes the selection or changes drawn text outside it
   */
  const typedOver = (built, doc, { from, to }, { from: a, to: b, raw }) => {
    // The space a view draws for the layout between two words belongs to neither.
    const drawn = (/** @type {number} */ x, /** @type {number} */ y) => (x < y ? drawnBetween(built, doc, x, y).trim() : "");
    // A deletion between equal letters reads the same one letter further on, so the reported one may reach into the next word.
    if (!raw) while (b > to && a > from && drawn(to, b) && doc.sliceString(a - 1, a) === doc.sliceString(b - 1, b)) a--, b--;
    if (a > to || b < from || drawn(a, from) || drawn(to, b)) return "";
    // A tag the change cuts is gone, so what stands of it beside the change is a typed bracket.
    const cut = (/** @type {number} */ p) => tokensIn(built, p, p + 1).find((tok) => tok.from < p);
    const head = cut(a);
    const tail = cut(b);
    const before = drawn(from, head ? head.from : a) + (head ? doc.sliceString(head.from, a) : "");
    const after = (tail ? doc.sliceString(b, tail.to) : "") + drawn(tail ? tail.to : b, to);
    return before + raw + after;
  };

  const guard = EditorState.transactionFilter.of((tr) => {
    const built = info(tr.startState);
    if (!built) return tr;
    if (!tr.docChanged) return placed(tr, built);
    if (tr.isUserEvent("app") || tr.effects.some((e) => e.is(wordEnter))) {
      queueMicrotask(clearRefusal);
      return tr;
    }
    const { doc } = tr.startState;
    const refuse = (/** @type {string} */ message) => {
      queueMicrotask(() => sayRefusal(message));
      return [];
    };
    if (!CHECKED_EDITS.some((e) => tr.isUserEvent(e))) return refuse(TEXT.REFUSED_COMMAND);
    /** @type {{ from: number, to: number, raw: string, moved?: boolean }[]} */
    let asked = [];
    tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => asked.push({ from: fromA, to: toA, raw: inserted.toString() }));
    const root = built.root;
    let skippedHidden = 0;
    if (tr.isUserEvent("input.replace.all")) {
      const outside = asked.filter((c) => !root || c.from < root.from || c.to > root.to).length;
      if (outside) return refuse(hitsOutside(outside, asked.length));
      const visibleHits = asked.filter((c) => !isHiddenMarkupMatch(built, c.from, c.to));
      if (!visibleHits.length) return refuse(t("textview.replaceHiddenOnly"));
      skippedHidden = asked.length - visibleHits.length;
      if (skippedHidden > 0) {
        asked = visibleHits.map((c, idx) => (idx === 0 ? { ...c, moved: true } : c));
      }
    }
    if (tr.isUserEvent("move.drop")) {
      const gone = asked.find((c) => c.to > c.from);
      const held = gone ? heldIn(built, config, doc, gone.from, gone.to) : [];
      if (held.length) return refuse(dragRefused(held));
    }
    const sel = tr.startState.selection;
    const back = tr.isUserEvent("delete.backward");
    const keyed = sel.ranges.length === 1 && sel.main.empty && (back || tr.isUserEvent("delete.forward"));
    const head = sel.main.head;
    const atCaret = keyed && asked.length === 1 && !asked[0].raw && (back ? asked[0].to === head : asked[0].from === head);
    if (atCaret && root) {
      const first = startPos(built, doc);
      if (first >= 0 && (back ? head <= first : head >= endPos(built, doc))) return [];
    }
    if (config.words && asked.length === 1 && !sel.main.empty && tr.isUserEvent("input.type")) {
      const { from, to } = sel.main;
      const raw = typedOver(built, doc, sel.main, asked[0]);
      if (raw && (asked[0].from !== from || asked[0].to !== to)) asked = [{ from, to, raw, moved: true }];
    }
    if (root) {
      const sign = signCommand(tr, asked);
      if (typeof sign === "string") return refuse(sign);
      if (sign) return sign;
      const [only] = asked;
      const gone = signs && asked.length === 1 && !only.raw && (atCaret || !keyed) ? withoutSign(doc, only, atCaret ? (back ? -1 : 1) : 0, signs, insertContext()) : null;
      if (gone) {
        queueMicrotask(clearRefusal);
        return wordSpec(tr.startState, { changes: gone, caret: gone[0].from }, "edit.delete");
      }
    }
    if (config.words && root) {
      const command = wordCommand(tr, built, asked, atCaret, back);
      if (typeof command === "string") return refuse(command);
      if (command) {
        queueMicrotask(clearRefusal);
        return command;
      }
    }
    const beside = atCaret ? drawnBeside(built, config, doc, head, back, layout) : null;
    // A key beside a break works on what the break stands for, any other edit on what it asks.
    const silent = atCaret && back && opensBlock(built, head);
    const onBreak = beside?.lineBreak ? beside.ranges : null;
    const spared = root ? sparing(built, config, doc, onBreak?.map((c) => ({ ...c, raw: "" })) ?? asked, layout) : { list: asked, kept: [] };
    if (spared.kept.length && !spared.list.length) return silent ? [] : refuse(breakStays(spared.kept, false));
    if (beside && onBreak && root) {
      beside.ranges = spared.list;
      const [near] = spared.list.flatMap((c) => breaksIn(built, config, c.from, c.to));
      const untied = near && !silent ? withoutBreak(tr.startState, near) : null;
      if (untied) {
        queueMicrotask(clearRefusal);
        return wordSpec(tr.startState, untied, "edit.delete");
      }
    } else asked = spared.list;
    if (config.words && root) {
      const wc = config.words;
      for (const [k, c] of asked.entries()) {
        if (!c.raw) continue;
        const kept = c.to > c.from ? keptInUnits(doc, c.from, c.to, wc, viewCtx) : "";
        if (kept) return refuse(kept);
        const u = unitAround(doc, c.from, wc, viewCtx, { includeTags: true });
        if (u && u.from === c.from && u.to === c.to && u.textFrom >= 0 && tokensIn(built, u.startTo, u.endFrom).length === 0) {
          asked[k] = { from: u.textFrom, to: u.textTo, raw: c.raw, moved: true };
        }
      }
    }
    const instead = beside?.ranges ? () => examine(tr, built, /** @type {{ from: number, to: number }[]} */ (beside.ranges).map((r) => ({ ...r, raw: "" })), back, head) : null;
    const asAsked = () => examine(tr, built, asked, keyed ? back : null, null);
    let result;
    if (beside?.lineBreak && instead) {
      result = instead();
      if ("refusal" in result) {
        const plain = asAsked();
        if ("refusal" in plain) result = plain;
      }
    } else {
      result = asAsked();
      if ("refusal" in result && instead) {
        const second = instead();
        if (!("refusal" in second)) result = second;
      }
    }
    if ("refusal" in result) return silent ? [] : refuse(onBreak && spared.kept.length ? breakStays(spared.kept, false) : result.refusal);
    const settled = settleWords(tr, result.out);
    if (typeof settled === "string") return silent ? [] : refuse(settled);
    result = { out: settled.out };
    queueMicrotask(clearRefusal);
    const letters = LETTER_EDITS.some((e) => tr.isUserEvent(e));
    const notes = [settled.note, config.words ? tiedNote(tr.startState, asked, letters) : ""];
    const kept = onBreak ? [] : spared.kept;
    if (settled.gone.length && kept.length) notes.unshift(t("textview.breakSome"));
    else if (kept.length) notes.unshift(breakStays(kept, true));
    else if (settled.gone.length && hooks.onNote) notes.unshift(breakGone(settled.gone));
    if (skippedHidden > 0) notes.push(t("textview.replaceHiddenLeft", { count: skippedHidden }));
    if (layout === "flow" && tr.isUserEvent("input.linebreak")) {
      const next = result.out === tr ? tr.state : tr.startState.update({ ...result.out, filter: false }).state;
      const after = info(next);
      if (after && !drawnChanged(built, doc, after, next.doc)) notes.push(TEXT.FLOW_BREAK);
    }
    // Replacements all over the text have no one place, so any further edit ends their note.
    sayNote(notes.filter(Boolean).join(" "), tr.startState, asked.length === 1 ? asked : [], letters);
    return result.out;
  });

  // Clears standing refusal on any accepted doc change and notes invisible undo/redo.
  const unseen = EditorView.updateListener.of((u) => {
    if (!u.docChanged) return;
    clearRefusal();
    const undo = u.transactions.some((tr) => tr.isUserEvent("undo"));
    if (!undo && !u.transactions.some((tr) => tr.isUserEvent("redo"))) return;
    const before = info(u.startState);
    const after = info(u.state);
    // Said once every listener has heard the step, since the step ends the note before it.
    if (before && after && !drawnChanged(before, u.startState.doc, after, u.state.doc)) sayNote(undo ? TEXT.UNDONE : TEXT.REDONE);
  });

  /** Single-step Backspace/Delete keymap handler under the word model. @param {boolean} back */
  const wordErase = (back) => (/** @type {EditorView} */ view) => {
    if (!config.words) return false;
    const { state } = view;
    const sel = state.selection.main;
    if (!sel.empty) return false;
    const built = info(state);
    if (!built?.root) return false;
    const { doc } = state;
    const head = sel.head;
    const first = startPos(built, doc);
    if (first >= 0 && (back ? head <= first : head >= endPos(built, doc))) return true;
    const wc = config.words;
    const here = unitAround(doc, head, wc, viewCtx);
    const within = here && (back ? head > here.textFrom : head < here.textTo);
    if (within) return false;
    const u = back ? (here ?? unitBehind(built, doc, head)) : here;
    if (u?.word) {
      if (u.textTo >= 0 && (back ? head > u.textTo : head >= u.textTo) && head <= u.endFrom) {
        const part = tokensIn(built, u.textTo, u.endFrom).find((tok) => tok.name === wc.element && tok.kind !== "end" && (back ? tok.from < head : tok.from >= head));
        if (part) {
          sayRefusal(t("words.partStays", { word: t("words.quoted", { word: doc.sliceString(u.textFrom, u.textTo) }) }));
          return true;
        }
      }
      const joined = enteredBeside(state, u, back) ?? windowedJoin(doc, u, back, wc, viewCtx, config.pointedFrom);
      if (!joined) {
        if (back && opensBlock(built, head)) return true;
        return false;
      }
      const res = wordSpec(state, joined, "edit.join");
      if (typeof res === "string") {
        sayRefusal(res);
        return true;
      }
      view.dispatch({ ...res, effects: wordEnter.of(null) });
      return true;
    }
    return false;
  };

  /** Word-wise deletion (Mod-Backspace / Mod-Delete) under the word model. @param {boolean} back */
  const wordGroupErase = (back) => (/** @type {EditorView} */ view) => {
    if (!config.words) return false;
    const { state } = view;
    const sel = state.selection.main;
    if (!sel.empty) return false;
    const built = info(state);
    if (!built?.root) return false;
    const { doc } = state;
    const head = sel.head;
    const wc = config.words;
    const u = unitAround(doc, head, wc, viewCtx);
    if (!u || u.textFrom < 0) {
      sayRefusal(t("words.groupDelete"));
      return true;
    }
    if (back) {
      if (head <= u.textFrom || head >= u.textTo || tokensIn(built, u.textFrom, head).length > 0) {
        sayRefusal(t("words.groupDelete"));
        return true;
      }
      view.dispatch({ changes: { from: u.textFrom, to: head }, selection: EditorSelection.cursor(u.textFrom), userEvent: "delete.backward", scrollIntoView: true });
      return true;
    }
    if (head >= u.textTo || head <= u.textFrom || tokensIn(built, head, u.textTo).length > 0) {
      sayRefusal(t("words.groupDelete"));
      return true;
    }
    view.dispatch({ changes: { from: head, to: u.textTo }, selection: EditorSelection.cursor(head), userEvent: "delete.forward", scrollIntoView: true });
    return true;
  };

  /**
   * The line breaks one edit writes, each with an identifier of its own where
   * the edition gives one (words.newBreakId). `problem` says why none may be
   * written.
   * @param {EditorState} state
   */
  const lineBreaks = (state) => {
    const make = config.words?.newBreakId;
    const ids = newIds(state.doc, null, 0, insertContext(), make);
    /** The line break written last, which stands before the next one unless the file has another between them. @type {{ at: number, attrs: Record<string, string> } | null} */
    let last = null;
    return {
      next: (/** @type {string} */ element, /** @type {number} */ at) => {
        if (!make) return element;
        const old = lineBreakBeforeIn(state.doc, at, config.lineBreak);
        const id = ids.next(at, last && last.at <= at && (!old || old.from < last.at) ? last.attrs : (old?.attrs ?? null));
        const written = id ? withAttribute(element, "xml:id", id) : element;
        last = { at, attrs: Object.fromEntries((attributesAt(written, 0) ?? []).map((a) => [a.name, a.value])) };
        return written;
      },
      problem: () => ids.refused,
    };
  };

  /** Enter on a marked passage opens its card; elsewhere it starts a new line of the transcription. */
  const enter = (/** @type {EditorView} */ view) => {
    const { state } = view;
    const sel = state.selection.main;
    const mark = sel.empty ? markAt(state, sel.head) : null;
    if (mark) {
      hooks.onMarkKey(mark);
      return true;
    }
    const built = info(state);
    if (built && inCell(built, sel.from)) {
      sayRefusal(TEXT.CELL_LINE);
      return true;
    }
    const element = emptyElement(config, built, config.lineBreak);
    if (config.words && built?.root) {
      if (!sel.empty) {
        sayRefusal(t("words.enterSelection"));
        return true;
      }
      const wc = config.words;
      const p = wordPlace(built, config, layout, state.doc, sel.head);
      const place = windowedLineBreakPlace(state.doc, p, wc, viewCtx);
      if (place?.edge === "break") {
        sayRefusal(t("words.enterBreak"));
        return true;
      }
      if (place?.edge === "inside") {
        const insideCfg = wc.breakInside;
        if (!insideCfg) {
          sayRefusal(t("words.enterInside"));
          return true;
        }
        const problem = placeProblem(built, config, place.at);
        if (problem) {
          sayRefusal(problem);
          return true;
        }
        const breaks = lineBreaks(state);
        const marked = breaks.next(insideBreak(element, insideCfg), place.at);
        if (breaks.problem()) {
          sayRefusal(breaks.problem());
          return true;
        }
        view.dispatch({ changes: { from: place.at, insert: marked }, selection: EditorSelection.cursor(place.at + marked.length), userEvent: "input.linebreak", effects: wordEnter.of(null), scrollIntoView: true });
        if (layout === "flow") (hooks.onNote ?? hooks.onRefuse)(TEXT.FLOW_BREAK);
        return true;
      }
      if (place) {
        const u = place.unit;
        const breaks = lineBreaks(state);
        const written = breaks.next(element, place.at);
        if (breaks.problem()) {
          sayRefusal(breaks.problem());
          return true;
        }
        const line = state.doc.lineAt(u.from);
        const indent = /^[ \t]*/.exec(line.text)?.[0] ?? "";
        const alone = place.edge === "before" && line.from + indent.length === u.from;
        const insert = config.enterWrites === "element" ? written : alone ? `${written}${state.lineBreak}${indent}` : `${state.lineBreak}${indent}${written}`;
        let from = place.at;
        let to = place.at;
        if (place.edge === "before" && !alone) {
          const prefix = state.doc.sliceString(line.from, from);
          const trailing = /[ \t]+$/.exec(prefix)?.[0].length ?? 0;
          from -= trailing;
        }
        if (place.edge === "after") {
          const suffix = state.doc.sliceString(to, line.to);
          const leading = /^[ \t]+/.exec(suffix)?.[0].length ?? 0;
          if (to + leading < line.to) to += leading;
        }
        if (config.enterWrites === "element") from = to = place.at;
        const set = state.changes({ from, to, insert: state.toText(insert) });
        view.dispatch({ changes: set, selection: EditorSelection.cursor(set.mapPos(place.edge === "before" ? p : place.at, 1)), userEvent: "input.linebreak", effects: wordEnter.of(null), scrollIntoView: true });
        const after = info(view.state);
        if (layout === "flow" && built && after && !drawnChanged(built, state.doc, after, view.state.doc)) (hooks.onNote ?? hooks.onRefuse)(TEXT.FLOW_BREAK);
        return true;
      }
    }
    const line = state.doc.lineAt(sel.from);
    const indent = /^[ \t]*/.exec(line.text)?.[0] ?? "";
    const breaks = lineBreaks(state);
    const one = () => (config.enterWrites === "element" ? breaks.next(element, sel.from) : `${state.lineBreak}${indent}${breaks.next(element, sel.from)}`);
    let double = false;
    if (layout === "lines" && sel.empty && built && opensBlock(built, sel.from)) {
      /** @type {Token | null} */
      let prevWall = null;
      const wallStart = Math.max(built.root?.from ?? 0, sel.from - 4096);
      for (const tok of tokensIn(built, wallStart, sel.from)) {
        if ((isDivider(config, tok.name) || isBlock(config, tok.name)) && tok.to <= sel.from) prevWall = tok;
      }
      if (prevWall && !tokensIn(built, prevWall.to, sel.from).some((tok) => tok.name === config.lineBreak && tok.kind !== "end")) double = true;
    }
    const insert = double ? `${one()}${one()}` : one();
    if (breaks.problem()) {
      sayRefusal(breaks.problem());
      return true;
    }
    const inserted = state.toText(insert);
    view.dispatch({ changes: { from: sel.from, to: sel.to, insert: inserted }, selection: { anchor: sel.from + inserted.length }, userEvent: "input.linebreak", scrollIntoView: true });
    return true;
  };

  /**
   * The end of the manuscript line starting at `from` for non-word-model
   * documents, ignoring block boundaries when `numbered` is true.
   * @param {Built} built @param {EditorState} state @param {number} from
   */
  const lineFrom = (built, state, from) => {
    let to = built.root?.to ?? from;
    for (const it = built.tokenSet.iter(from); it.value; it.next()) {
      if (it.from < from) continue;
      const d = it.value.spec.data;
      if ((d.name === config.lineBreak && d.kind !== "end") || isDivider(config, d.name) || (!numbered && isBlock(config, d.name) && d.kind === "end")) {
        to = it.from;
        break;
      }
    }
    while (to > from && /\s/.test(state.doc.sliceString(to - 1, to))) to--;
    return to;
  };

  /**
   * Shift+Home and Shift+End select the manuscript line the caret stands in.
   * Under `config.words`, resolves the word at `head` first so a word spanning
   * `<lb>` belongs to the line where it starts, and returns the token span.
   * @param {boolean} toEnd @returns {(view: EditorView) => boolean}
   */
  const selectLine = (toEnd) => (view) => {
    const built = layout === "lines" && config.lineNumbers ? info(view.state) : null;
    const head = view.state.selection.main.head;
    if (!built?.root || head < built.root.from || head > built.root.to) return false;
    if (config.words) {
      const lb = lineAtIn(view.state.doc, head, config.words, viewCtx);
      if (!lb) return false;
      const span = lineSpanIn(view.state.doc, lb.from, config.words, viewCtx);
      if (!span || span.to <= span.from) return false;
      view.dispatch({ selection: toEnd ? EditorSelection.range(span.from, span.to) : EditorSelection.range(span.to, span.from), userEvent: "select.line", scrollIntoView: true });
      return true;
    }
    /** @type {Token | null} */
    let before = null;
    built.tokenSet.between(built.root.from, head, (from, to, v) => {
      if (to > head) return;
      const d = v.spec.data;
      if ((d.name === config.lineBreak && d.kind !== "end") || isDivider(config, d.name) || (!numbered && isBlock(config, d.name) && d.kind === "start")) {
        before = { kind: d.kind, name: d.name, from, to };
      }
    });
    let from = before ? /** @type {Token} */ (before).to : built.root.from;
    while (from < head && /\s/.test(view.state.doc.sliceString(from, from + 1))) from++;
    const to = lineFrom(built, view.state, from);
    if (to <= from) return false;
    view.dispatch({ selection: toEnd ? EditorSelection.range(from, to) : EditorSelection.range(to, from), userEvent: "select.line", scrollIntoView: true });
    return true;
  };

  /** Selects the line clicked on its `.tv-line` margin widget. @param {EditorView} view @param {number} from */
  const selectLineFromWidget = (view, from) => {
    const built = info(view.state);
    if (!built) return;
    if (config.words) {
      const lb = lineBreakBeforeIn(view.state.doc, from, config.lineBreak);
      if (!lb) return;
      const span = lineSpanIn(view.state.doc, lb.from, config.words, viewCtx);
      if (span && span.to > span.from) view.dispatch({ selection: EditorSelection.range(span.from, span.to), userEvent: "select.line", scrollIntoView: true });
      return;
    }
    const to = lineFrom(built, view.state, from);
    if (to > from) view.dispatch({ selection: EditorSelection.range(from, to), userEvent: "select.line", scrollIntoView: true });
  };

  const wordKeys = config.words
    ? [
        { key: "Backspace", run: wordErase(true) },
        { key: "Delete", run: wordErase(false) },
        { key: "Mod-Backspace", mac: "Alt-Backspace", run: wordGroupErase(true) },
        { mac: "Mod-Backspace", run: wordGroupErase(true) },
        { key: "Mod-Delete", mac: "Alt-Delete", run: wordGroupErase(false) },
        { mac: "Mod-Delete", run: wordGroupErase(false) },
        {
          key: "Tab",
          run: () => {
            sayRefusal(t("words.tab"));
            return true;
          },
          shift: () => {
            sayRefusal(t("words.tab"));
            return true;
          },
        },
      ]
    : [{ key: "Tab", run: () => true }];

  return {
    extension: [
      field,
      lettersField,
      typedAt,
      entered,
      guard,
      unseen,
      Prec.high(keymap.of([
        { key: "Shift-Home", run: selectLine(false) },
        { key: "Shift-End", run: selectLine(true) },
        ...wordKeys,
        { key: LETTER_KEYS[0], run: (/** @type {EditorView} */ view) => selectLetters(view, -1) },
        { key: LETTER_KEYS[1], run: (/** @type {EditorView} */ view) => selectLetters(view, 1) },
        { key: "Enter", run: enter },
        { key: "Shift-Enter", run: enter },
        ...arrows,
      ])),
      EditorView.lineWrapping,
      EditorView.domEventHandlers({
        mousedown(event, view) {
          const number = /** @type {HTMLElement | null} */ (event.target instanceof Element ? event.target.closest(".tv-line") : null);
          const built = number && info(view.state);
          altDrag = event.altKey && event.button === 0;
          if (!number || !built) {
            // A drag that starts in a selection would move its text, so the letters start from a caret.
            const at = altDrag && lettersOn() && !view.state.selection.main.empty ? view.posAtCoords({ x: event.clientX, y: event.clientY }) : null;
            if (at !== null) view.dispatch({ selection: { anchor: at } });
            return false;
          }
          event.preventDefault();
          selectLineFromWidget(view, view.posAtDOM(number));
          view.focus();
          return true;
        },
        // An input method composes in the text node the selection stands in, and the drawing keeps that node only between the tags of the word, so its letters are selected instead of the word.
        compositionstart(_event, view) {
          const { from, to, empty } = view.state.selection.main;
          const built = config.words && !empty ? info(view.state) : null;
          const u = built && unitAround(view.state.doc, from, config.words, viewCtx, { includeTags: true });
          if (u && u.from === from && u.to === to && u.textFrom >= 0 && !tokensIn(built, u.startTo, u.endFrom).length) view.dispatch({ selection: EditorSelection.range(u.textFrom, u.textTo), filter: false });
          return false;
        },
        // The key may be pressed or let go while the pointer drags.
        mousemove(event) {
          if (event.buttons) altDrag = event.altKey;
          return false;
        },
      }),
      EditorView.clipboardOutputFilter.of((text) => plainText(text)),
      EditorView.editorAttributes.of({ class: `cm-textview cm-textview-${layout}${numbered ? " cm-textview-numbered" : ""}` }),
      EditorView.contentAttributes.of({ "aria-label": t("textview.label") }),
    ],
    info,
    markAt,
    outerMark,
    prepare,
    follow,
    selectLetters,
    insertSpec,
    /** Where the caret at `pos` stands for a new element, or null where none is written. @param {EditorState} state @param {number} pos */
    spotAt(state, pos) {
      const at = insertPlace(state, pos);
      return typeof at === "string" ? null : spotAt(state.doc, at, insertContext());
    },
    /**
     * A selection without the borders of blocks at its edges, as a triple click
     * takes them along up to the first text of the next paragraph. Only white
     * space and tags are passed, so a selection that reaches into the text of
     * another block stays as it is.
     * @param {EditorState} state @param {number} from @param {number} to
     */
    withinBlocks(state, from, to) {
      const built = info(state);
      if (!built?.root) return { from, to };
      const isBorder = (/** @type {Token} */ tok) => isBlock(config, tok.name) || isCell(config, tok.name);
      const isSpace = (/** @type {number} */ p) => /[ \t\r\n]/.test(state.doc.sliceString(p, p + 1));
      const tokens = tokensIn(built, from, to);
      let start = from;
      let end = to;
      let at = from;
      for (const tok of tokens) {
        while (at < tok.from && isSpace(at)) at++;
        if (tok.from !== at || (tok.kind === "start" && !isBorder(tok))) break;
        at = tok.to;
        if (isBorder(tok)) start = at;
      }
      at = to;
      for (const tok of tokens.reverse()) {
        while (at > tok.to && isSpace(at - 1)) at--;
        if (tok.to !== at || (tok.kind === "end" && !isBorder(tok))) break;
        at = tok.from;
        if (!isBorder(tok)) continue;
        while (at > from && isSpace(at - 1)) at--;
        end = at;
      }
      return start < end ? { from: start, to: end } : { from, to };
    },
    /** Whether the selection is letters of a word chosen as such. @param {EditorState} state */
    letters: (state) => state.field(lettersField, false) ?? false,
    /** Releases the field registration and cached state when this view instance is discarded. */
    dispose() {
      fields.delete(field);
      kept = null;
    },
    /** What the view draws of a state as one string. @param {EditorState} state */
    drawn(state) {
      const built = info(state);
      return built ? drawnText(built, state.doc) : state.doc.toString();
    },
    /** The place the caret rests on for `pos`, within the visible text. @param {EditorState} state @param {number} pos */
    visiblePos(state, pos) {
      const built = info(state) ?? (kept && kept.doc === state.doc ? kept.built : null);
      return built ? restPlace(built, state.doc, pos) : pos;
    },
  };
}

/**
 * A source slice as plain text for the clipboard: markup dropped, the text
 * of CDATA sections kept, references resolved, source indentation gone.
 * @param {string} text
 */
export function plainText(text) {
  const { tokens, error } = scan(text);
  let out = "";
  let at = 0;
  for (const t of tokens) {
    out += text.slice(at, t.from);
    if (t.kind === "cdata") out += text.slice(t.from + "<![CDATA[".length, t.to - "]]>".length).replaceAll("&", "&amp;");
    at = t.to;
  }
  out += text.slice(at);
  return resolveReferences(error ? out : out.replace(LAYOUT, "\n")).trim();
}
