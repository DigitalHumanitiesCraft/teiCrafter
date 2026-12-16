// The text view: the same CodeMirror state as the XML view, with the markup
// hidden. One document, one undo history, byte-exact saving: nothing is
// converted, the view only decides what is drawn. Tags become invisible atomic
// ranges, structure becomes layout (blocks, line breaks, page dividers),
// marked passages become styled spans, and open spots stay visible as open,
// drawn in their meaning where the configuration names the text around their
// content (delimiters) or a badge for part of their marker.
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

import { Decoration, defaultKeymap, EditorSelection, EditorState, EditorView, keymap, Prec, RangeSet, StateField, WidgetType } from "../vendor/codemirror/codemirror.js";
import { decodeValue, escapeText, forbiddenAt, forbiddenCharacter } from "./lib/escape.js";
import { readAttribute, readTag, referenceEnd, scan } from "./lib/xmlscan.js";

/**
 * Whether an element is drawn as a mark. With `otherMarks` an element the
 * configuration names neither as a mark nor as structure is one as well, as
 * an element of the schema a person chose beside the edition's own.
 * @param {TextViewConfig} config @param {string} name
 */
export const isMark = (config, name) =>
  config.marks && !config.otherMarks ? Object.hasOwn(config.marks, name) : name !== config.lineBreak && name !== config.pageBreak && !config.blocks.includes(name) && !isCell(config, name) && name !== config.root;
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
/** The attributes a drawn mark carries: its element and the registry entry that describes it. @param {TextViewConfig} config @param {string} name @param {string} attrs */
const markData = (config, name, attrs) => {
  const action = config.action?.(name, attrs);
  return { "data-el": name, ...(action ? { "data-action": action } : {}) };
};
/** The name of a mark as the view says it. @param {TextViewConfig} config @param {string} name */
export const markName = (config, name) => config.marks?.[name] ?? name;

/**
 * @typedef {{
 *   root: string, lineBreak: string, pageBreak: string, blocks: string[], cells?: string[],
 *   marks?: Record<string, string> | null, otherMarks?: boolean, missing?: (name: string, attrs: string) => boolean,
 *   action?: (name: string, attrs: string) => string,
 *   badges: { pattern: string, text: string, tip: string }[],
 *   delimiters?: { key: string, open: string, close: string }[],
 *   container?: string, header?: string, corpus?: string, member?: string,
 * }} TextViewConfig the slot textView of the edition, which this module reads;
 * the shown root is a child of `container` in the root element or in a
 * `member` of a `corpus`, outside `header`; by default the TEI elements
 * text, TEI, teiCorpus and teiHeader. `marks` names the elements drawn as
 * marks with their names; without it every element that is no block, line
 * break or page break is one, named by its element name. `missing` says
 * whether a mark lacks a value its registry entry requires, which is drawn;
 * `action` names the id of that entry, which a mark carries as data-action,
 * so that the stylesheet of an edition can draw kinds of one element apart.
 * `cells` names the cells of a table row: the cells of a row stay on its
 * line, apart by a drawn border that typing and deleting do not cross.
 * @typedef {{
 *   openWork: (text: string, state: EditorState) => { from: number, to: number, key: string }[],
 *   refresh?: (tr: import("../vendor/codemirror/codemirror.js").Transaction) => boolean,
 *   onRefuse: (message: string) => void,
 *   onNote?: (message: string) => void,
 *   onPage: (pos: number) => void,
 *   onMarkKey: (mark: Mark) => void,
 * }} TextViewHooks how the view reaches the application; `refresh` says
 * whether a transaction that leaves the text as it is changes the open work;
 * `onNote` takes a calm note that is no refusal, and without it `onRefuse` does
 * @typedef {{ name: string, attrs: string, openFrom: number, openTo: number, closeFrom: number, closeTo: number }} Mark
 * A marked passage: the element, its attribute text and the positions of its tags.
 * @typedef {{ from: number, to: number, kind: "markup" | "reference" | "badge" | "cdata" | "delimiter", shows: string, element?: { from: number, to: number } }} Hidden a
 * range drawn hidden or as a widget; every kind but markup stands for text;
 * a delimiter is the text around the content of an open spot, drawn as
 * nothing like markup, which the keys pass as they pass a tag;
 * `shows` is what it puts on screen, "" where it is drawn as nothing;
 * `element` is set on the box of an empty mark and spans the whole element
 * @typedef {{ from: number, to: number, tags: Token[], wall: boolean, end?: boolean }} Gap a run of
 * hidden things between two pieces of visible text, or at the end of the shown
 * part; a wall holds a block or a page break, so that its inside lies in
 * elements without text of their own
 * @typedef {{ from: number, to: number, at: number }} EmptyLine a drawn empty
 * line of a line break inside a wall or at the end of the shown part, or in
 * the flowing text the place behind the last line break before one, where
 * text can stand at `at`
 * @typedef {{ from: number, to: number, closed: boolean }} Blocked an "&" that starts no
 * complete reference, up to the next ";" (closed) or white space or "<"
 * @typedef {import("./lib/xmlscan.js").Token} Token
 * @typedef {{ deco: import("../vendor/codemirror/codemirror.js").DecorationSet, atomic: RangeSet<any>, hidden: Hidden[], marks: Mark[], root: { from: number, to: number } | null, tokens: Token[], blocked: Blocked[], starts: number[], gaps: Gap[], emptyLines: EmptyLine[], cells: { from: number, to: number }[] }} Built
 * tokens is the markup inside the shown part as the scanner reads it; starts
 * are the places where a drawn line opens a block or a page, ascending; cells
 * are the contents of the cells, between their tags
 */

export const REFUSED = "Hier liegt eine Auszeichnung; zum Entfernen die Markierung öffnen.";
const REFUSED_COMMAND = "Dieser Befehl arbeitet auf Quelltextzeilen und steht nur in der XML-Ansicht zur Verfügung.";
// The edits the text view checks and lets through, by the user events the
// editor gives them (isUserEvent also matches a sub-event): input.type for
// typing, with input.type.compose for an input method; input.paste for
// pasting; input.drop for a drop from outside and move.drop for a drag inside
// the editor; input.replace for replace and input.replace.all for replace all
// of the search panel; input.linebreak for Enter of this view;
// delete.backward and delete.forward for Backspace and Delete and their word
// and line variants; delete.selection for either key on a selection;
// delete.cut for cutting. Every other event is refused, among them
// delete.dedent (Shift+Tab, Ctrl+[), input.indent (Tab, Ctrl+]), indent,
// delete.line (Ctrl+Shift+K), move.line, input.copyline, move.character,
// input.complete and the bare "input" of the line-splitting commands,
// because they work on source lines whose markup the view hides.
const CHECKED_EDITS = ["input.type", "input.paste", "input.drop", "move.drop", "input.replace", "input.linebreak", "delete.backward", "delete.forward", "delete.selection", "delete.cut"];
const REFUSED_OUTSIDE = "Außerhalb des Haupttexts lässt sich in der Textansicht nichts ändern. Die XML-Ansicht zeigt den ganzen Quelltext.";
const NO_TEXT = "Nichts geschrieben: Im Haupttext steht noch kein Text, hinter den sich schreiben ließe. Die XML-Ansicht zeigt den Quelltext.";
const UNWRITABLE = "Nichts geschrieben: Hier beginnt mit „&“ kein vollständiger Zeichenverweis, darum schreibt die Textansicht hier nichts. Die XML-Ansicht zeigt den Quelltext.";
const EMPTY_NOTE = "Der Haupttext enthält noch keinen Text. Die XML-Ansicht zeigt den Quelltext.";
/** @param {string} name the empty block where typing begins */
const emptyBlockNote = (name) => `Der Haupttext ist noch leer. Was du schreibst, steht im leeren Element <${name}>.`;
const CDATA_TIP = "CDATA-Abschnitt: Die Textansicht zeigt seinen Text, bearbeitet ihn aber nicht. Die XML-Ansicht zeigt den Quelltext.";
/** Why nothing is written at a place inside one of these. */
const INSIDE = {
  comment: "Nichts geschrieben: Die Stelle liegt in einem Kommentar, den die Textansicht nicht zeigt. Die XML-Ansicht zeigt den Quelltext.",
  pi: "Nichts geschrieben: Die Stelle liegt in einer Verarbeitungsanweisung, die die Textansicht nicht zeigt. Die XML-Ansicht zeigt den Quelltext.",
  cdata: "Nichts geschrieben: Die Stelle liegt in einem CDATA-Abschnitt, den die Textansicht zeigt, aber nicht bearbeitet. Die XML-Ansicht zeigt den Quelltext.",
  reference: "Nichts geschrieben: Die Stelle liegt in einem Zeichenverweis wie &amp;, den die Textansicht als ein Zeichen zeigt.",
  badge: "Nichts geschrieben: Die Stelle liegt in dem Zeichen einer offenen Stelle, das die Textansicht an Stelle ihres Markers zeigt.",
  delimiter: "Nichts geschrieben: Die Stelle liegt im Marker einer offenen Stelle, den die Textansicht nicht zeigt. Die XML-Ansicht zeigt den Quelltext.",
};
/** The constructs a deletion never removes unseen, as the refusal names them. */
const QUIET = { comment: "einen Kommentar", cdata: "einen CDATA-Abschnitt", pi: "eine Verarbeitungsanweisung" };
/** The same beside the caret, with what the view does with them. */
const BESIDE = {
  comment: "ein Kommentar, den die Textansicht nicht zeigt",
  pi: "eine Verarbeitungsanweisung, die die Textansicht nicht zeigt",
  cdata: "ein CDATA-Abschnitt, den die Textansicht zeigt, aber nicht bearbeitet",
};
const SOURCE = " Die XML-Ansicht zeigt den Quelltext.";
/** Markup the view does not show, at a place or in a selection; the card wording REFUSED is kept for marks. @param {string} verb @param {string} tag */
const markupHere = (verb, tag) => `Nichts ${verb}: Hier steht Auszeichnung, die die Textansicht nicht zeigt${tag ? ` (${tag})` : ""}.${SOURCE}`;
/** @param {string} verb */
const sourceHere = (verb) => `Nichts ${verb}: Hier steht Quelltext, den die Textansicht nicht zeigt.${SOURCE}`;
/** @param {string} verb @param {string} name */
const elementLost = (verb, name) => `Nichts ${verb}: Dabei ginge das Element <${name}> verloren, das die Textansicht nicht zeigt. Die XML-Ansicht zeigt es.`;
/** @param {string} verb */
const cdataEnd = (verb) => `Nichts ${verb}: Danach stünde im Text die Zeichenfolge „]]>“, die XML 1.0 außerhalb eines CDATA-Abschnitts nicht erlaubt.`;
/** A deletion after which the view would draw the same. @param {string} verb @param {string} what */
const unchanged = (verb, what) => `Nichts ${verb}: Dabei ginge ${what} verloren, und die Textansicht sähe danach genauso aus.${SOURCE}`;
/** @param {string[]} items */
const dragRefused = (items) => `Nichts verschoben: Die gezogene Passage enthält ${listed(items)}. Ziehen verschiebt in der Textansicht nur Text ohne Auszeichnung und ohne Zeichenverweise.${SOURCE}`;
/** Replace all with `outside` of `all` hits outside the main text. @param {number} outside @param {number} all */
const hitsOutside = (outside, all) => {
  const where = "außerhalb des Haupttexts, wo die Textansicht nichts ändert. Dort ersetzt die XML-Ansicht.";
  if (outside < all) return `Nichts ersetzt: ${outside} von ${all} Treffern ${outside === 1 ? "liegt" : "liegen"} ${where}`;
  return `Nichts ersetzt: ${all === 1 ? "Der Treffer liegt" : `Alle ${all} Treffer liegen`} ${where}`;
};
const INDENTATION = "Nichts geschrieben: Hier beginnt eine Zeile des Quelltexts, und Leerraum an ihrem Anfang wäre Einrückung, die die Textansicht nicht zeigt. Die XML-Ansicht zeigt den Quelltext.";
const BETWEEN = "Nichts geschrieben: Die Auswahl beginnt zwischen Absätzen oder Seiten, vor dem ersten oder hinter dem letzten Text, wo kein Text stehen kann. Einen markierten Seitenumbruch entfernen Rücktaste und Entf.";
const FLOW_BREAK ="Zeilenumbruch geschrieben. Im Fließtext ist er nicht zu sehen; die Ansicht „Zeilen“ zeigt ihn als neue Zeile.";
/** Why nothing is written or removed at the border of two cells. @param {string} verb */
const cellBorder = (verb) => `Nichts ${verb}: Hier grenzen zwei Zellen einer Tabellenzeile aneinander. Text steht in einer Zelle, und über die Grenze zwischen Zellen wird nichts geschrieben oder gelöscht. Zellen fügt die XML-Ansicht hinzu oder entfernt sie.`;
/** Why nothing is written beside a cell written as an empty element. @param {string} name */
const closedCell = (name) => `Nichts geschrieben: Diese leere Zelle steht als leeres Element <${name}/> im Quelltext und hat keinen Platz für Text. Die XML-Ansicht schreibt Text hinein, etwa als <${name}>Text</${name}>.`;
/** Why a selection across the border of a cell is not wrapped, as the action menu says it. */
export const CELL_SELECTION = "Nicht auszuzeichnen: Die Auswahl reicht über mehrere Tabellenzellen, und eine Auszeichnung steht immer ganz in einer Zelle. Bitte jede Zelle für sich markieren und auszeichnen.";
const CELL_LINE = "Kein Zeilenumbruch geschrieben: Eine Tabellenzeile bleibt in der Textansicht eine Zeile. Einen Umbruch in einer Zelle schreibt die XML-Ansicht.";
const CELL_TIP = "Grenze zwischen zwei Zellen. Tippen und Löschen gehen nicht über sie hinweg.";
const EMPTY_CELL_TIP = "Leere Zelle. Getippter Text kommt hinein.";
const CLOSED_CELL_TIP = "Leere Zelle, als leeres Element geschrieben. Text in diese Zelle schreibt die XML-Ansicht.";
const UNDONE = "Rückgängig gemacht: eine Änderung am Quelltext, die die Textansicht nicht zeigt. Die XML-Ansicht zeigt sie.";
const REDONE = "Wiederhergestellt: eine Änderung am Quelltext, die die Textansicht nicht zeigt. Die XML-Ansicht zeigt sie.";

/** How the text an edit brings was given, for the refusal of a character. */
const GIVEN = /** @type {const} */ ([["input.paste", "eingefügte"], ["input.drop", "abgelegte"], ["move.drop", "abgelegte"]]);

// A line end of the source with the indentation after it is layout, not
// text; spaces before it or between it and the text are drawn, so that a
// typed space is seen. It runs on character data only, the text between the
// scanner's tokens.
const LAYOUT = /(?:\r?\n[ \t]*)+/g;
const NAMED = /** @type {Record<string, string>} */ ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" });

class Label extends WidgetType {
  /** @param {string} text @param {string} cls @param {string} [tip] @param {(() => void) | null} [onClick] @param {Record<string, string>} [data] attributes of the drawn element */
  constructor(text, cls, tip = "", onClick = null, data = {}) {
    super();
    this.text = text;
    this.cls = cls;
    this.tip = tip;
    this.onClick = onClick;
    this.data = data;
  }
  /** What the label puts on screen, as the comparison of drawn text reads it: text as text, a block line break as a line end, a label of its own kind framed. */
  get shows() {
    if (this.cls === "tv-space" || this.cls === "tv-entity" || this.cls === "tv-cdata") return this.text;
    if (this.cls === "tv-break") return "\n";
    return `\uE000${this.text}\uE000`;
  }
  /** A clickable label is never reused, since its handler holds the position of its own build. @param {Label} other */
  eq(other) {
    return !this.onClick && !other.onClick && other.text === this.text && other.cls === this.cls && other.tip === this.tip && JSON.stringify(other.data) === JSON.stringify(this.data);
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = this.cls;
    el.textContent = this.text;
    if (this.tip) el.title = this.tip;
    for (const [name, value] of Object.entries(this.data)) el.setAttribute(name, value);
    if (this.onClick) {
      const run = this.onClick;
      el.addEventListener("mousedown", (e) => {
        e.preventDefault();
        run();
      });
    }
    return el;
  }
  /** @param {Event} e */
  ignoreEvent(e) {
    return !!this.onClick && e.type === "mousedown";
  }
}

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
 * it, references resolved, or "". The dialogs get this value, so writing it
 * back unchanged does not escape a reference a second time. The scanner reads
 * the attributes in order, so name="…" inside another value is not taken for
 * the attribute.
 * @param {string} attrs @param {string} name
 */
export function attributeOf(attrs, name) {
  const tag = `<x${attrs}>`;
  const { attribute } = readAttribute(tag, 0, name);
  return attribute ? decodeValue(tag.slice(attribute.valueFrom, attribute.valueTo)) : "";
}

/** The line of an offset, counted from 1. @param {string} text @param {number} at */
const lineOf = (text, at) => {
  let line = 1;
  for (let i = text.indexOf("\n"); i >= 0 && i < at; i = text.indexOf("\n", i + 1)) line++;
  return line;
};

/** Whether a tag declares a namespace; the scan stays within the tag, so a document is read once. @param {string} text @param {Token} t */
function declaresNamespace(text, t) {
  for (let i = t.from; i + 5 <= t.to; i++) if (text.startsWith("xmlns", i)) return true;
  return false;
}

/** "a", "a und b", "a, b und c", at most three and then "und weitere". @param {string[]} items */
function listed(items) {
  const shown = items.slice(0, 3);
  if (items.length > 3) return `${shown.join(", ")} und weitere`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} und ${shown.at(-1)}` : shown[0];
}

/**
 * The part of a text the view shows: the content of the first element with
 * the configured name, written without prefix, that is a child of a container
 * which is itself a child of the root element or of a member of a corpus,
 * outside the header and in the default namespace that the document's root
 * element is in, with the indices of the tokens inside; or the sentence that
 * says what was found instead and why nothing is shown. A body nested deeper,
 * such as in a floatingText or a group, is the text of an insertion, not the
 * main text.
 * @param {import("./lib/xmlscan.js").Scan} s @param {TextViewConfig} config
 * @returns {{ from: number, to: number, first: number, last: number } | { why: string }}
 */
function shownPart(s, config) {
  const { root } = config;
  const container = config.container ?? "text";
  const header = config.header ?? "teiHeader";
  const corpus = config.corpus ?? "teiCorpus";
  const member = config.member ?? "TEI";
  const { text, tokens } = s;
  const cannot = (/** @type {string} */ why) => ({ why: `Die Textansicht kann die Grenzen von <${root}> nicht bestimmen, weil ${why}. Die XML-Ansicht zeigt den Quelltext.` });
  /** @type {{ name: string, ns: string }[]} the open elements with the default namespace inside them */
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
      if (!top) return cannot(`in Zeile ${lineOf(text, t.from)} das End-Tag </${t.name}> kein offenes Element schließt`);
      if (top.name !== t.name) return cannot(`in Zeile ${lineOf(text, t.from)} das End-Tag </${t.name}> nicht zum offenen <${top.name}> passt`);
      if (found >= 0 && open.length === depth) return { from: tokens[found].to, to: t.from, first: found + 1, last: i };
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
    // A prefixed root element declares its prefix on itself, as documents write it.
    rootNs ??= colon > 0 ? (prefixNs ?? "") : ns;
    if (found < 0 && (t.name === root || t.name.endsWith(`:${root}`))) {
      const names = open.map((o) => o.name);
      const parent = names.at(-1);
      const placed = parent === container && (names.length === 2 || (names.length === 3 && names[0] === corpus && names[1] === member));
      const why =
        t.name !== root ? "mit Präfix"
        : names.includes(header) ? `im <${header}>`
        : !names.includes(container) ? `außerhalb von <${container}>`
        : !placed ? `in <${parent === container ? names.at(-2) : parent}>`
        : ns !== rootNs ? (ns ? `im Namensraum ${ns}` : "ohne Namensraum")
        : "";
      if (why) {
        if (!empty) passed.push(`ein <${t.name}> in Zeile ${lineOf(text, t.from)} ${why}`);
      } else if (empty) more = true;
      else if (t.kind === "empty") empty = t;
      else {
        found = i;
        depth = open.length;
      }
    }
    if (t.kind === "start") open.push({ name: t.name, ns });
  }
  if (empty) {
    const others = more ? ` Das Dokument hat weitere <${root}>, die Textansicht zeigt aber nur das erste.` : "";
    return { why: `Das erste <${root}> innerhalb von <${container}> (Zeile ${lineOf(text, empty.from)}) ist leer; die Textansicht hat nichts zu zeigen.${others} Die XML-Ansicht zeigt den Quelltext.` };
  }
  if (s.error) return cannot(`sich der Quelltext ab Zeile ${lineOf(text, s.error.at)} nicht lesen lässt (${s.error.reason})`);
  if (found >= 0) return cannot(`das <${root}> aus Zeile ${lineOf(text, tokens[found].from)} kein End-Tag hat`);
  if (passed.length) {
    return {
      why: `Die Textansicht zeigt nichts: Gefunden ${passed.length > 1 ? "sind" : "ist"} ${listed(passed)}. Sie zeigt nur ein <${root}> ohne Präfix, das unmittelbar in einem <${container}> des Wurzelelements oder eines <${member}> in <${corpus}> steht, außerhalb von <${header}> und im Namensraum des Wurzelelements. Die XML-Ansicht zeigt den Quelltext.`,
    };
  }
  return { why: `Kein <${root}> gefunden; die XML-Ansicht zeigt den Quelltext.` };
}

/** The decoded value of an attribute of the tag at `at`, or "". @param {string} text @param {number} at @param {string} name */
function valueAt(text, at, name) {
  const { attribute } = readAttribute(text, at, name);
  return attribute ? decodeValue(text.slice(attribute.valueFrom, attribute.valueTo)) : "";
}

/** Whether the shown part of a text carries explicit line breaks, which decides the default layout. @param {string} text @param {TextViewConfig} config */
export function hasLineBreaks(text, config) {
  const s = scan(text);
  const part = shownPart(s, config);
  if (!("from" in part)) return false;
  return s.tokens.slice(part.first, part.last).some((t) => t.name === config.lineBreak && (t.kind === "start" || t.kind === "empty"));
}

/**
 * Decorations, hidden ranges and marks of a document in a layout.
 * @param {EditorState} state @param {TextViewConfig} config @param {TextViewHooks} hooks @param {"lines" | "flow"} layout
 * @returns {Built}
 */
function build(state, config, hooks, layout) {
  const text = state.doc.toString();
  /** @type {import("../vendor/codemirror/codemirror.js").Range<Decoration>[]} */
  const decos = [];
  /** @type {Hidden[]} */
  const hidden = [];
  /** @type {Mark[]} */
  const marks = [];
  /** @type {Blocked[]} */
  const blocked = [];
  /** @type {number[]} */
  const starts = [];
  /** @type {Gap[]} */
  const gaps = [];
  /** @type {EmptyLine[]} */
  const emptyLines = [];
  /** @type {{ from: number, to: number }[]} */
  const cells = [];
  /** The open cells, by the end of their start tags. @type {number[]} */
  const openCells = [];
  const hide = (/** @type {number} */ from, /** @type {number} */ to, /** @type {Label | null} */ widget = null, /** @type {Hidden["kind"]} */ kind = "markup", /** @type {Hidden["element"]} */ element = undefined) => {
    if (to <= from && !widget) return;
    decos.push(Decoration.replace(widget ? { widget } : {}).range(from, to));
    hidden.push({ from, to, kind, shows: widget ? widget.shows : "", ...(element ? { element } : {}) });
  };
  const lineClass = (/** @type {number} */ pos, /** @type {string} */ cls) => decos.push(Decoration.line({ class: cls }).range(pos));

  const s = scan(text);
  const part = shownPart(s, config);
  if (!("from" in part)) {
    // Without bounds the scanner confirms, nothing is shown and every edit is refused.
    hide(0, text.length, new Label(part.why, "tv-head"));
    return finish(decos, hidden, marks, null, [], blocked, starts, gaps, emptyLines, cells);
  }
  const { from: start, to: end } = part;
  const tokens = s.tokens.slice(part.first, part.last);

  // The run of hidden things between two visible pieces of text. Only line
  // breaks of its character data count; one inside a tag, a comment or a
  // processing instruction is never a line of the view.
  /** @type {{ from: number, to: number, tags: Token[], layout: boolean, newlines: number[] } | null} */
  let gap = { from: 0, to: start, tags: [], layout: false, newlines: [] };
  let lastVisible = "";
  let first = true;
  /** @type {{ name: string, attrs: string, openFrom: number, openTo: number }[]} */
  const stack = [];

  /**
   * Keeps a source line break inside a gap; the rest of the gap is hidden.
   * The gap at the end of the shown part draws its pages and, in the lines
   * layout, its line breaks, but no line of a block, since no text follows.
   */
  const flush = (/** @type {boolean} */ atStart, atEnd = false) => {
    if (!gap) return;
    const g = gap;
    gap = null;
    const { newlines } = g;
    // Inside a cell and at its edges a line break is drawn as in the flowing text, so that the row stays one line.
    const border = g.tags.some((t) => cellTag(config, t));
    const lay = openCells.length || border ? "flow" : layout;
    const pages = g.tags.filter((t) => t.name === config.pageBreak && t.kind !== "end");
    const block = !atEnd && (atStart || g.tags.some((t) => config.blocks.includes(t.name)));
    const lb = g.tags.some((t) => t.name === config.lineBreak && t.kind !== "end");
    /** @type {{ at: number, line: string }[]} kept line breaks with the class of the line after them */
    const keep = [];
    /** @type {{ from: number, to: number, widget: Label }[]} */
    const widgets = [];
    // In the lines layout every line break element is a line of its own, so
    // two in a row draw an empty line; one at the start of a paragraph or page
    // shares the line that starts it, one before its end does not.
    const breaks = lay === "lines" ? g.tags.filter((t) => t.name === config.lineBreak && t.kind !== "end") : [];
    let cursor = g.from;
    /** One line for each anchor: the last source line end before it is kept, or a line widget stands on the anchor. @param {{ t: Token, line: string }[]} anchors */
    const lines = (anchors) => {
      for (const { t, line } of anchors) {
        const before = newlines.filter((n) => n >= cursor && n < t.from).at(-1);
        if (before !== undefined) keep.push({ at: before, line });
        else widgets.push({ from: t.from, to: t.to, widget: new Label("", "tv-break") });
        cursor = t.to;
      }
    };
    const lastBlock = g.tags.findLast((t) => config.blocks.includes(t.name));
    const beforeBlock = lastBlock && !pages.length ? breaks.filter((t) => t.from < lastBlock.from) : [];
    if (pages.length) {
      // A line break before the first page break is a line of its own.
      lines(breaks.filter((t) => t.from < pages[0].from).map((t) => ({ t, line: "" })));
      for (const pb of pages) {
        const at = pb.from;
        const before = newlines.filter((n) => n >= cursor && n < at).at(-1);
        if (before !== undefined) keep.push({ at: before, line: "tv-page-line" });
        const n = valueAt(text, at, "n");
        widgets.push({ from: at, to: pb.to, widget: new Label(n ? `Seite ${n}` : "Seite", "tv-page", "Seitenumbruch. Klick zeigt die Seite im Faksimile; die Attribute stehen in der XML-Ansicht.", () => hooks.onPage(at)) });
        cursor = pb.to;
      }
      const following = breaks.filter((t) => t.from >= cursor);
      if (atEnd) lines(following.map((t) => ({ t, line: "" })));
      else if (following.length > 1) lines(following.map((t, i) => ({ t, line: i ? "" : "tv-block-start" })));
      else {
        const after = newlines.filter((n) => n >= cursor).at(-1);
        if (after !== undefined) keep.push({ at: after, line: "tv-block-start" });
      }
    } else if (atEnd) {
      lines(breaks.map((t) => ({ t, line: "" })));
    } else if (!block && border) {
      // The border between two cells of a row; an empty cell written as one tag stands as its own box.
      widgets.push({ from: g.from, to: g.to, widget: new Label("│", "tv-cell", CELL_TIP) });
    } else if (beforeBlock.length || breaks.length > 1) {
      const after = breaks.filter((t) => !beforeBlock.includes(t));
      const anchor = after[0] ?? lastBlock;
      lines([
        ...beforeBlock.map((t) => ({ t, line: "" })),
        ...(block && anchor ? [{ t: anchor, line: "tv-block-start" }] : []),
        ...(block ? after.slice(1) : after).map((t) => ({ t, line: "" })),
      ]);
    } else if (block || (lb && lay === "lines")) {
      const last = newlines.at(-1);
      if (last !== undefined) keep.push({ at: last, line: block ? "tv-block-start" : "" });
      else {
        widgets.push({ from: g.from, to: g.to, widget: new Label("", "tv-break") });
        if (block) starts.push(g.to);
      }
    } else if (lb || g.layout) {
      // A word divided at the line end keeps its hyphen and joins the next line.
      widgets.push({ from: g.from, to: g.to, widget: new Label(lb && /[-¬]$/.test(lastVisible) ? "" : " ", "tv-space") });
    }
    // Nothing is drawn before the main text, so the line its first kept break
    // would end stays empty: the break is hidden with the header, and the
    // first drawn line takes its class.
    const lead = atStart ? keep.reduce((/** @type {{ at: number, line: string } | null} */ m, k) => (!m || k.at < m.at ? k : m), null) : null;
    if (lead && !widgets.some((w) => w.from < lead.at)) {
      keep.splice(keep.indexOf(lead), 1);
      if (lead.line) {
        lineClass(g.from, lead.line);
        starts.push(g.from);
      }
    }
    // Hide everything in the gap except the kept breaks, with widgets in their place.
    const cuts = [...keep.map((k) => ({ from: k.at, to: k.at + 1, widget: null })), ...widgets].sort((a, b) => a.from - b.from);
    const wall = pages.length > 0 || g.tags.some((t) => config.blocks.includes(t.name));
    /** @type {Token[]} */
    const editable = [];
    if (lay === "lines" && (atStart || atEnd || wall)) {
      let inBlock = !atStart;
      for (const t of g.tags) {
        if (config.blocks.includes(t.name)) inBlock = t.kind === "start";
        else if (inBlock && t.name === config.lineBreak && t.kind !== "end") editable.push(t);
      }
      // The last line break before visible text without a block or page tag after it starts that text's line, not an empty one.
      const last = editable.at(-1);
      if (!atEnd && last && !g.tags.some((t) => (t.name === config.pageBreak || config.blocks.includes(t.name)) && t.from > last.from)) editable.pop();
      for (const t of editable) {
        const prevCut = cuts.findLast((c) => (!c.widget || c.widget.cls === "tv-break") && c.to <= t.to) ?? (atStart ? { to: g.from } : null);
        const nextCut = cuts.find((c) => c.from >= t.to);
        if (prevCut) emptyLines.push({ from: prevCut.to, to: nextCut ? nextCut.from : g.to, at: t.to });
      }
    } else if (lay === "flow" && !atStart && (atEnd || wall)) {
      // The flowing text draws no line break that ends a block, a page or the
      // text, but the place behind it stays, so that text typed after Enter
      // stands behind the break it wrote.
      const closing = g.tags.find((t) => t.name === config.pageBreak || config.blocks.includes(t.name));
      const last = g.tags.findLast((t) => t.name === config.lineBreak && t.kind === "empty" && (!closing || t.from < closing.from));
      if (last) {
        editable.push(last);
        emptyLines.push({ from: last.to, to: last.to, at: last.to });
      }
    }
    const splits = [...cuts, ...editable.map((t) => ({ from: t.to, to: t.to, widget: null }))].sort((a, b) => a.from - b.from || a.to - b.to);
    let at = g.from;
    for (const c of splits) {
      if (c.from > at) hide(at, c.from);
      if (c.widget) hide(c.from, c.to, c.widget);
      at = Math.max(at, c.to);
    }
    if (g.to > at) hide(at, g.to);
    if (!atStart) gaps.push({ from: g.from, to: g.to, tags: g.tags, wall: atEnd || wall, ...(atEnd ? { end: true } : {}) });
    for (const k of keep) {
      if (!k.line) continue;
      lineClass(k.at + 1, k.line);
      starts.push(k.at + 1);
    }
  };

  // The next "&" of the text, kept across pieces: a search from each piece
  // would run to the end of a text without one, once per piece.
  let amp = -1;
  const ampFrom = (/** @type {number} */ from) => {
    if (amp !== -2 && amp < from) amp = text.indexOf("&", from);
    if (amp === -1) amp = -2;
    return amp === -2 ? -1 : amp;
  };
  /** Visible character data: a complete reference shows as its character, an "&" that starts none is blocked. @param {number} from @param {number} to */
  const visible = (from, to) => {
    flush(first);
    first = false;
    for (let i = ampFrom(from); i >= 0 && i < to; i = ampFrom(i + 1)) {
      const ref = referenceEnd(text, i).to;
      if (ref > 0 && ref <= to) {
        hide(i, ref, new Label(decodeReference(text.slice(i, ref)), "tv-entity"), "reference");
        i = ref - 1;
        continue;
      }
      let j = i + 1;
      while (j < to && !" \t\r\n;<".includes(text[j])) j++;
      const closed = text[j] === ";";
      blocked.push({ from: i, to: closed ? j + 1 : j, closed });
    }
    lastVisible = text.slice(Math.max(from, to - 1), to);
  };
  /** @param {number} from @param {number} to @param {Token | null} tag */
  const hidePiece = (from, to, tag, layoutSpace = false) => {
    gap ??= { from, to, tags: [], layout: false, newlines: [] };
    gap.to = to;
    if (tag) gap.tags.push(tag);
    if (layoutSpace) {
      gap.layout = true;
      for (let i = text.indexOf("\n", from); i >= 0 && i < to; i = text.indexOf("\n", i + 1)) gap.newlines.push(i);
    }
  };
  /** Character data between two tokens: layout whitespace joins the gap, the rest is visible. @param {number} from @param {number} to */
  const characters = (from, to) => {
    let at = from;
    for (const m of text.slice(from, to).matchAll(LAYOUT)) {
      const s = from + (m.index ?? 0);
      if (s > at) visible(at, s);
      hidePiece(s, s + m[0].length, null, true);
      at = s + m[0].length;
    }
    if (to > at) visible(at, to);
  };

  /** Whether the character data before token `i` lies beside a cell border, comments and processing instructions passed. @param {number} i */
  const betweenCells = (i) => {
    let k = i - 1;
    while (tokens[k]?.kind === "comment" || tokens[k]?.kind === "pi") k--;
    let j = i;
    while (tokens[j]?.kind === "comment" || tokens[j]?.kind === "pi") j++;
    const before = tokens[k];
    const after = tokens[j];
    return (!!before && cellTag(config, before) && before.kind !== "start") || (!!after && cellTag(config, after) && after.kind !== "end");
  };
  const spots = hooks.openWork(text, state);
  let at = start;
  for (const [i, t] of tokens.entries()) {
    // The end tag of an empty mark was drawn with its start tag.
    if (t.from < at) continue;
    // White space between two cells, or before the first and behind the last of a row, is layout like a source line end.
    if (t.from > at && !text.slice(at, t.from).trim() && betweenCells(i)) hidePiece(at, t.from, null, true);
    else if (t.from > at) characters(at, t.from);
    at = t.to;
    const next = tokens[i + 1];
    if (t.kind === "start" && isCell(config, t.name) && next?.kind === "end" && next.name === t.name && next.from === t.to) {
      // An empty cell is a box the caret stands in, so that typed text fills it.
      hidePiece(t.from, t.to, t);
      flush(first);
      first = false;
      hide(next.from, next.to, new Label("", "tv-cell-empty", EMPTY_CELL_TIP), "markup", { from: t.from, to: next.to });
      cells.push({ from: t.to, to: next.from });
      lastVisible = "";
      at = next.to;
      continue;
    }
    if (t.kind === "empty" && isCell(config, t.name)) {
      // A cell written as an empty element holds no place for text; it is seen and left to the XML view.
      // It counts in the gap before it, so that a border stands there; right behind another empty cell
      // no gap stands open, and the box carries the border itself.
      const joined = !gap;
      gap?.tags.push(t);
      flush(first);
      first = false;
      hide(t.from, t.to, new Label(joined ? "│" : "", joined ? "tv-cell tv-cell-closed" : "tv-cell-empty", CLOSED_CELL_TIP));
      lastVisible = "";
      continue;
    }
    if (t.kind === "start" && isMark(config, t.name) && next?.kind === "end" && next.name === t.name && next.from === t.to) {
      // An empty mark is drawn as a narrow box in its colour in place of its
      // end tag, so that it is seen and the caret before the box stands in it.
      hidePiece(t.from, t.to, t);
      flush(first);
      first = false;
      const attrs = text.slice(t.from + 1 + t.name.length, t.to - 1);
      const unlinked = !!config.missing?.(t.name, attrs);
      const open = spots.some((s) => s.from >= t.to && s.to <= next.from);
      const tip = `Leere Auszeichnung „${markName(config, t.name)}“ (<${t.name}>) ohne Text${open ? ", noch offen" : ""}. Getippter Text kommt hinein; Rücktaste oder Entf entfernt sie.`;
      const cls = `tv-empty tv-el-${t.name}${unlinked ? " tv-unlinked" : ""}${open ? " tv-open" : ""}`;
      hide(next.from, next.to, new Label("", cls, tip, null, markData(config, t.name, attrs)), "markup", { from: t.from, to: next.to });
      marks.push({ name: t.name, attrs, openFrom: t.from, openTo: t.to, closeFrom: next.from, closeTo: next.to });
      lastVisible = "";
      at = next.to;
      continue;
    }
    if (t.kind === "cdata") {
      // Its text is text a parser reads, so it is shown where it stands, as a passage this view does not edit.
      flush(first);
      first = false;
      const content = text.slice(t.from + "<![CDATA[".length, t.to - "]]>".length);
      hide(t.from, t.to, new Label(content, "tv-cdata", CDATA_TIP), "cdata");
      lastVisible = content.slice(-1);
      continue;
    }
    const tag = t.kind === "start" || t.kind === "end" || t.kind === "empty";
    // Comments and processing instructions are hidden like tags but carry no layout.
    hidePiece(t.from, t.to, tag ? t : null);
    if (tag && isCell(config, t.name)) {
      if (t.kind === "start") openCells.push(t.to);
      else if (t.kind === "end" && openCells.length) cells.push({ from: /** @type {number} */ (openCells.pop()), to: t.from });
    }
    if (!tag || !isMark(config, t.name)) continue;
    if (t.kind === "start") stack.push({ name: t.name, attrs: text.slice(t.from + 1 + t.name.length, t.to - 1), openFrom: t.from, openTo: t.to });
    else if (t.kind === "end") {
      const i = stack.findLastIndex((m) => m.name === t.name);
      if (i >= 0) {
        const open = stack.splice(i)[0];
        marks.push({ ...open, closeFrom: t.from, closeTo: t.to });
      }
    }
  }
  if (end > at) characters(at, end);
  // The end of the shown part to the end of the document; where nothing was
  // shown at all, the note says that the main text holds no text yet.
  if (gap && !first) {
    gap.to = end;
    flush(false, true);
    hide(end, text.length);
  } else if (gap) {
    gap.to = text.length;
    const g = gap;
    gap = null;
    // A main text without text that holds an empty block, as a new document
    // does, gets one place inside that block where writing begins, behind the
    // line breaks Enter wrote there.
    let lines = 0;
    const i = tokens.findIndex((t, k) => {
      if (t.kind !== "start" || !config.blocks.includes(t.name)) return false;
      for (lines = 0; tokens[k + 1 + lines]?.kind === "empty" && tokens[k + 1 + lines].name === config.lineBreak; lines++);
      const close = tokens[k + 1 + lines];
      return close?.kind === "end" && close.name === t.name && (lines > 0 || close.from === t.to);
    });
    if (i >= 0) {
      const at = tokens[i + lines].to;
      hide(g.from, at);
      hide(at, g.to, new Label(emptyBlockNote(tokens[i].name), "tv-head"));
      emptyLines.push({ from: at, to: at, at });
    } else hide(g.from, g.to, new Label(EMPTY_NOTE, "tv-head"));
  } else hide(end, text.length);

  for (const m of marks) {
    if (m.closeFrom <= m.openTo) continue;
    const unlinked = !!config.missing?.(m.name, m.attrs);
    decos.push(Decoration.mark({ class: `tv-mark tv-el-${m.name}${unlinked ? " tv-unlinked" : ""}`, attributes: markData(config, m.name, m.attrs) }).range(m.openTo, m.closeFrom));
  }
  // Open spots: orange, with their delimiters hidden and badges in place of
  // their marker where configured. The patterns and delimiters come from the
  // edition and only decide what is drawn; both stand for text, so they never
  // move an edit, and an edit that breaks a marker shows its text again.
  const badges = config.badges.map((b) => ({ ...b, re: new RegExp(b.pattern, "g") }));
  const delimiters = config.delimiters ?? [];
  const isHidden = (/** @type {number} */ a, /** @type {number} */ b) => hidden.some((h) => h.from < b && h.to > a);
  for (const spot of spots) {
    // A spot over an element whose text was deleted is empty and has nothing
    // to colour; CodeMirror refuses an empty mark, and the view would fail.
    if (spot.from < start || spot.to > end || spot.to <= spot.from) continue;
    const marked = badges.flatMap((b) => [...text.slice(spot.from, spot.to).matchAll(b.re)].map((m) => ({ b, from: spot.from + (m.index ?? 0), to: spot.from + (m.index ?? 0) + m[0].length })));
    // A word that carries a badge stays on one line with it: the mark holds the
    // badge at its end and does not wrap, so the badge never stands alone.
    const unbroken = marked.some((m) => m.from > spot.from) && !/\s/.test(text.slice(spot.from, spot.to));
    decos.push(Decoration.mark({ class: `tv-open tv-open-${spot.key}${unbroken ? " tv-unbroken" : ""}`, inclusiveEnd: unbroken }).range(spot.from, spot.to));
    const d = delimiters.find((x) => x.key === spot.key);
    const inner = d ? [spot.from + d.open.length, spot.to - d.close.length] : null;
    if (d && inner && inner[0] < inner[1] && text.startsWith(d.open, spot.from) && text.startsWith(d.close, inner[1]) && !isHidden(spot.from, inner[0]) && !isHidden(inner[1], spot.to)) {
      hide(spot.from, inner[0], null, "delimiter");
      hide(inner[1], spot.to, null, "delimiter");
      // The content in its meaning, inside the open spot, so that its look and the open underline are drawn apart.
      decos.push(Decoration.mark({ class: `tv-meaning tv-meaning-${spot.key}` }).range(inner[0], inner[1]));
    }
    for (const { b, from, to } of marked) if (!isHidden(from, to)) hide(from, to, new Label(b.text, "tv-badge", b.tip), "badge");
  }
  return finish(decos, hidden, marks, { from: start, to: end }, tokens, blocked, starts, gaps, emptyLines, cells);
}

/** @param {any[]} decos @param {Hidden[]} hidden @param {Mark[]} marks @param {{ from: number, to: number } | null} root @param {Token[]} tokens @param {Blocked[]} blocked @param {number[]} starts @param {Gap[]} gaps @param {EmptyLine[]} emptyLines @param {{ from: number, to: number }[]} cells */
function finish(decos, hidden, marks, root, tokens, blocked, starts, gaps, emptyLines, cells) {
  const replaced = hidden.filter((h) => h.to > h.from).sort((a, b) => a.from - b.from);
  return {
    deco: Decoration.set(decos, true),
    atomic: RangeSet.of(replaced.map((h) => Decoration.replace({}).range(h.from, h.to)), true),
    hidden: replaced,
    marks,
    root,
    tokens,
    blocked,
    starts,
    gaps,
    emptyLines,
    cells: cells.sort((a, b) => a.from - b.from),
  };
}

// Tokens and hidden ranges are sorted and do not overlap, so a binary search finds them.
/** The index of the first range that ends after `p`. @param {{ from: number, to: number }[]} list @param {number} p */
function firstEndingAfter(list, p) {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].to <= p) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
/** The range that holds `p` strictly inside. @template {{ from: number, to: number }} R @param {R[]} list @param {number} p */
const around = (list, p) => {
  const r = list[firstEndingAfter(list, p)];
  return r && r.from < p ? r : null;
};
/** @template {{ from: number, to: number }} R @param {R[]} list @param {number} p */
const startingAt = (list, p) => {
  const r = list[firstEndingAfter(list, p)];
  return r && r.from === p ? r : null;
};
/** @template {{ from: number, to: number }} R @param {R[]} list @param {number} p */
const endingAt = (list, p) => {
  const r = list[firstEndingAfter(list, p) - 1];
  return r && r.to === p ? r : null;
};

/** The place behind the hidden markup that starts at `p`. @param {Built} built @param {number} p */
function behindMarkup(built, p) {
  let at = p;
  for (let h = startingAt(built.hidden, at); h?.kind === "markup"; h = startingAt(built.hidden, at)) at = h.to;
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
    // Where the shown part holds no text at all, one hidden range runs over it.
    const h = startingAt(built.hidden, at) ?? around(built.hidden, at);
    if (h?.kind === "markup" && !h.element) at = h.to;
    else if (!h && at < root.to && doc.sliceString(at, at + 1) === "\n") at++;
    else break;
  }
  return at < root.to ? at : -1;
}

/**
 * The end of the last visible text, before the hidden markup and kept line
 * breaks that close the shown part, or -1 where it has none.
 * @param {Built} built @param {EditorState["doc"]} doc
 */
function lastText(built, doc) {
  const root = /** @type {{ from: number, to: number }} */ (built.root);
  let at = root.to;
  for (;;) {
    const h = endingAt(built.hidden, at) ?? around(built.hidden, at);
    if (h?.kind === "markup" && !h.element) at = h.from;
    else if (h?.element) return h.from;
    else if (!h && at > root.from && doc.sliceString(at - 1, at) === "\n") at--;
    else break;
  }
  return at > root.from ? at : -1;
}

/**
 * Whether [from, to) holds anything the view draws as text: a character
 * outside hidden markup and delimiters, a reference, a badge or a CDATA section.
 * @param {Built} built @param {number} from @param {number} to
 */
function visibleIn(built, from, to) {
  let hiddenLength = 0;
  for (let i = firstEndingAfter(built.hidden, from); i < built.hidden.length && built.hidden[i].from < to; i++) {
    const h = built.hidden[i];
    // What is drawn as a space, a line or a box is seen.
    if ((h.kind === "markup" || h.kind === "delimiter") && !h.shows) hiddenLength += Math.min(h.to, to) - Math.max(h.from, from);
  }
  return hiddenLength < to - from;
}

/** What the view draws for [a, b), as drawnText reads it. @param {Built} built @param {EditorState["doc"]} doc @param {number} a @param {number} b */
function drawnBetween(built, doc, a, b) {
  let out = "";
  let at = a;
  for (let i = firstEndingAfter(built.hidden, a); i < built.hidden.length && built.hidden[i].from < b; i++) {
    const h = built.hidden[i];
    if (h.from > at) out += doc.sliceString(at, h.from);
    out += h.shows;
    at = Math.max(at, h.to);
  }
  return b > at ? out + doc.sliceString(at, b) : out;
}

/**
 * Where text can stand for a place `p` inside a wall, the run between two
 * paragraphs or around a page break, whose inside lies in elements without
 * text of their own: on the line of the text before the wall, its end; on a
 * line the wall draws, the text next to it in reading direction, after the
 * wall or for `dir` < 0 before it. -1 where `p` lies in no wall.
 * @param {Built} built @param {EditorState["doc"]} doc @param {number} p @param {number} dir
 */
function wallPlace(built, doc, p, dir) {
  const g = around(built.gaps, p);
  if (!g?.wall) return -1;
  if (dir < 0 || !/[\n]/.test(drawnBetween(built, doc, g.from, p))) return g.from;
  return g.to;
}

/** A tag as it is named in a refusal. @param {Token} t */
const tagName = (t) => (t.kind === "end" ? `</${t.name}>` : t.kind === "empty" ? `<${t.name}/>` : `<${t.name}>`);

/** @type {WeakMap<Built, string>} */
const drawnCache = new WeakMap();
/**
 * What the view draws of a document, as one string: the characters outside
 * hidden ranges and what each widget shows. Two documents the view draws the
 * same give the same string, whatever their source; spacing of blocks and
 * marks of a passage are not part of it, so a change that only they would
 * show counts as unseen.
 * @param {Built} built @param {EditorState["doc"]} doc
 */
function drawnText(built, doc) {
  let drawn = drawnCache.get(built);
  if (drawn === undefined) {
    const parts = [];
    let at = 0;
    for (const h of built.hidden) {
      parts.push(doc.sliceString(at, h.from), h.shows);
      at = h.to;
    }
    parts.push(doc.sliceString(at));
    drawn = parts.join("");
    drawnCache.set(built, drawn);
  }
  return drawn;
}

/**
 * The source places drawn at the same spot as `p`: the run [a, b] that hidden
 * ranges drawn as nothing join, such as tags and source indentation.
 * @param {Built} built @param {number} p
 */
function spotAround(built, p) {
  let a = p;
  let b = p;
  for (let h = endingAt(built.hidden, a); h && !h.shows; h = endingAt(built.hidden, a)) a = h.from;
  for (let h = startingAt(built.hidden, b); h && !h.shows; h = startingAt(built.hidden, b)) b = h.to;
  return { a, b };
}

/** Whether a drawn line starts at `a`, behind a kept line break or a block break. @param {Built} built @param {EditorState["doc"]} doc @param {number} a */
function opensLine(built, doc, a) {
  const h = endingAt(built.hidden, a);
  return h ? h.shows === "\n" : doc.sliceString(a - 1, a) === "\n";
}

/** Whether `p` lies in the content of a cell, its tags excluded. @param {Built} built @param {number} p */
const inCell = (built, p) => built.cells.some((c) => p >= c.from && p <= c.to);

/** The drawn empty line that contains `p`, or null. @param {Built} built @param {number} p */
const emptyLineAt = (built, p) => built.emptyLines.find((e) => p >= e.from && p <= e.to) ?? null;

/** The first place where text can stand: a leading empty line before the first visible text, else the first visible text. @param {Built} built @param {EditorState["doc"]} doc */
function startPos(built, doc) {
  const first = firstText(built, doc, /** @type {{ from: number, to: number }} */ (built.root).from);
  // Without text the place in an empty block is the only one, where there is one.
  if (first < 0) return built.emptyLines[0]?.at ?? -1;
  const leading = built.emptyLines[0];
  return leading && leading.at < first ? leading.at : first;
}

/** The last place where text can stand: the end of the last visible text, or a trailing empty line behind it. @param {Built} built @param {EditorState["doc"]} doc */
function endPos(built, doc) {
  const last = lastText(built, doc);
  const trailing = built.emptyLines.at(-1);
  return trailing && trailing.at > last ? trailing.at : last;
}

/**
 * The one place the caret rests on for the spot of `p`: at the first visible
 * text anywhere before it and at the end of the last one anywhere behind it;
 * behind the hidden markup at the start of a drawn line, where typing starts
 * the line and Backspace takes its line break; in front of it everywhere
 * else, where Backspace takes the character drawn before. Inside a wall it
 * rests where text can stand (wallPlace), on a drawn empty line right behind
 * its line break, and before the box of an empty mark inside the mark.
 * @param {Built} built @param {EditorState["doc"]} doc @param {number} p @param {number} [dir]
 */
function restPlace(built, doc, p, dir = 1) {
  const root = built.root;
  if (!root) return p;
  const first = startPos(built, doc);
  if (first < 0) return p;
  const empty = emptyLineAt(built, p);
  if (empty) return empty.at;
  if (p <= first) return first;
  const last = endPos(built, doc);
  if (p >= last) return last;
  const wall = wallPlace(built, doc, p, dir);
  if (wall >= 0) return wall;
  const h = around(built.hidden, p);
  const { a, b } = spotAround(built, h ? (h.shows ? h.to : h.from) : p);
  if (startingAt(built.hidden, b)?.element) return b;
  if (a === b || !opensLine(built, doc, a)) return a;
  // At the start of a line behind the markup, but in front of the delimiter of an open spot, so typed text stays outside it.
  let at = a;
  for (let h = startingAt(built.hidden, at); h && at < b && h.kind === "markup"; h = startingAt(built.hidden, at)) at = h.to;
  return at;
}

/** Whether the units at `i - 1` and `i` are the two halves of one character. @param {EditorState["doc"]} doc @param {number} i */
const pairAt = (doc, i) => /^[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test(doc.sliceString(i - 1, i + 1));

/**
 * The place an arrow key reaches from the spot of `pos` in direction `dir`:
 * past the one drawn thing beside the spot, or the end of the text it stands at.
 * @param {Built} built @param {EditorState["doc"]} doc @param {number} pos @param {number} dir
 */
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
    // A wall is passed in one step, from the text after it to the text before it.
    const wall = around(built.gaps, q);
    if (wall?.wall) return wall.from;
    const h = around(built.hidden, q);
    return restPlace(built, doc, h ? h.from : q, dir);
  }
  if (b >= last) return last;
  const q = pairAt(doc, b + 1) ? b + 2 : b + 1;
  const empty = emptyLineAt(built, q);
  if (empty) return empty.at;
  const wall = around(built.gaps, q);
  if (wall?.wall) return wall.end ? last : wall.to;
  const h = around(built.hidden, q);
  return restPlace(built, doc, h ? h.to : q, dir);
}

/** Whether the spot of `p` opens a paragraph, a block or a page on screen. @param {Built} built @param {number} p */
function opensBlock(built, p) {
  const { a } = spotAround(built, p);
  const { starts } = built;
  let lo = 0;
  let hi = starts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] < a) lo = mid + 1;
    else hi = mid;
  }
  return starts[lo] === a;
}

/**
 * The source of a drawn line break around [from, to): the line break elements
 * of the hidden run it stands in, each with the source line end and
 * indentation directly before it, or null where the run has none, as between
 * two blocks.
 * @param {Built} built @param {TextViewConfig} config @param {EditorState["doc"]} doc @param {number} from @param {number} to
 */
function lineBreakAt(built, config, doc, from, to) {
  const start = spotAround(built, from).a;
  const end = spotAround(built, to).b;
  const found = [];
  for (let i = firstEndingAfter(built.tokens, start); i < built.tokens.length && built.tokens[i].from < end; i++) {
    const t = built.tokens[i];
    if (t.kind !== "empty" || t.name !== config.lineBreak || t.from < start || t.to > end) continue;
    // With the source line end before it, so that no drawn space after it turns into indentation.
    const before = /(?:\r?\n[ \t]*)+$/.exec(doc.sliceString(Math.max(start, t.from - 200), t.from))?.[0] ?? "";
    found.push({ from: t.from - before.length, to: t.to });
  }
  return found.length ? found : null;
}

/**
 * The source a key removes for a space or a line drawn for the gap around
 * `x` between two pieces of text: its line ends, indentation and line break
 * elements, with any other tag in it kept, so that the two pieces join; in
 * the lines layout with several line breaks, the one beside the caret with
 * the white space before it. In a wall, where a paragraph or page starts,
 * only the line break beside the caret with the line end before it, and
 * null where it holds none there.
 * @param {Built} built @param {TextViewConfig} config @param {EditorState["doc"]} doc @param {number} x @param {number} head @param {boolean} back @param {"lines" | "flow"} layout
 */
function breakSource(built, config, doc, x, head, back, layout) {
  const g = built.gaps[firstEndingAfter(built.gaps, x)];
  if (!g || g.from > x) return null;
  const breaks = g.tags.filter((t) => t.name === config.lineBreak && t.kind !== "end");
  if (g.wall) {
    // Beside a paragraph or a page the line break next to the caret goes, with the source line end before it, never across a block or page tag.
    const t = back ? breaks.findLast((b) => b.to <= head) : breaks.find((b) => b.from >= head);
    if (!t) return null;
    const lo = back ? t.to : head;
    const hi = back ? head : t.from;
    if (g.tags.some((tag) => (tag.name === config.pageBreak || config.blocks.includes(tag.name)) && tag.from >= lo && tag.to <= hi)) return null;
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

/**
 * The thing drawn beside the caret at `head` on the side Backspace (`back`)
 * or Delete works on, past the hidden source of its spot, and the source a
 * key removes for it: a character, a widget with its source, an empty mark
 * whole, or for a drawn line break or space the source it stands for
 * (breakSource), none where it has none.
 * @param {Built} built @param {TextViewConfig} config @param {EditorState["doc"]} doc @param {number} head @param {boolean} back @param {"lines" | "flow"} layout
 * @returns {{ lineBreak: boolean, ranges: { from: number, to: number }[] | null }}
 */
function drawnBeside(built, config, doc, head, back, layout) {
  // In the box of an empty mark both keys remove the mark.
  const box = startingAt(built.hidden, head);
  if (box?.element) return { lineBreak: true, ranges: [box.element] };
  const { a, b } = spotAround(built, head);
  const p = back ? a : b;
  const h = back ? endingAt(built.hidden, p) : startingAt(built.hidden, p);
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

/** What a dragged passage [from, to) holds besides text, as a refusal names it. @param {Built} built @param {TextViewConfig} config @param {EditorState["doc"]} doc @param {number} from @param {number} to */
function heldIn(built, config, doc, from, to) {
  /** @type {{ at: number, item: string }[]} */
  const found = [];
  /** @type {string[]} */
  const opened = [];
  for (let i = firstEndingAfter(built.tokens, from); i < built.tokens.length && built.tokens[i].from < to; i++) {
    const t = built.tokens[i];
    if (t.kind === "end" && opened.includes(t.name)) continue;
    if (t.kind === "start") opened.push(t.name);
    const item =
      t.kind === "comment" || t.kind === "cdata" || t.kind === "pi" ? QUIET[t.kind]
      : t.name === config.lineBreak ? `einen Zeilenumbruch (${tagName(t)})`
      : t.name === config.pageBreak ? `einen Seitenumbruch (${tagName(t)})`
      : `Auszeichnung (${tagName(t)})`;
    found.push({ at: t.from, item });
  }
  for (let i = firstEndingAfter(built.hidden, from); i < built.hidden.length && built.hidden[i].from < to; i++) {
    const h = built.hidden[i];
    if (h.kind === "reference") found.push({ at: h.from, item: `einen Zeichenverweis (${doc.sliceString(h.from, h.to)})` });
  }
  return [...new Set(found.sort((x, y) => x.at - y.at).map((f) => f.item))];
}

/** What a deletion of `ranges` takes from the source, as a refusal names it. @param {Built} built @param {{ from: number, to: number }[]} ranges */
function removedSource(built, ranges) {
  /** @type {string[]} */
  const names = [];
  for (const { from, to } of ranges) {
    for (let i = firstEndingAfter(built.tokens, from); i < built.tokens.length && built.tokens[i].from < to; i++) {
      const t = built.tokens[i];
      if (t.kind !== "end" && t.from >= from && t.to <= to && !names.includes(tagName(t))) names.push(tagName(t));
    }
  }
  if (!names.length) return "nur Leerraum des Quelltexts";
  return names.length === 1 ? `das Element ${names[0]}` : `die Elemente ${listed(names)}`;
}

/**
 * Where the view writes an insertion asked for at `p`, or the reason it
 * writes none. Anywhere before the first visible text it goes to that text
 * and anywhere behind the last one to its end; at the start of a line it goes
 * behind the hidden markup, where the person sees the caret; at the visual
 * end of a line it goes before hidden markup that closes the line, to the
 * line it is seen on. The caller checks the place it gets.
 * @param {Built} built @param {EditorState["doc"]} doc @param {number} p
 * @returns {number | string}
 */
function placeFor(built, doc, p) {
  const root = built.root;
  if (!root) return p;
  const first = startPos(built, doc);
  if (first < 0) return NO_TEXT;
  if (p < root.from) return p;
  const empty = emptyLineAt(built, p);
  if (empty) return empty.at;
  const last = endPos(built, doc);
  // An insertion never goes into an element that holds no text of its own.
  const wall = wallPlace(built, doc, p, 1);
  if (wall >= 0) return wall;
  let at = p;
  if (doc.lineAt(p).from === p) at = behindMarkup(built, p);
  else if (doc.sliceString(p, p + 1) === "\n") {
    const h = endingAt(built.hidden, p);
    // Not on a line the hidden markup fills alone, such as an empty line of an <lb/>.
    if (h?.kind === "markup" && doc.lineAt(p).from < h.from) at = h.from;
  }
  return Math.min(Math.max(at, first), last);
}

/** Whether text can stand at `p`: between the first and last text and not inside a wall except on a drawn empty line. @param {Built} built @param {EditorState["doc"]} doc @param {number} p */
function canWriteAt(built, doc, p) {
  const root = built.root;
  if (!root) return false;
  const first = startPos(built, doc);
  if (first < 0) return false;
  if (p < first || p > endPos(built, doc)) return false;
  if (emptyLineAt(built, p)) return true;
  return wallPlace(built, doc, p, 1) < 0;
}

/**
 * Why nothing may be written at `p`, or "": the place lies outside the shown
 * part, inside a token of the scanner, inside a hidden range or inside an
 * "&" that starts no complete reference. The card wording stands only in the
 * tag of a mark, whose card can be opened.
 * @param {Built} built @param {TextViewConfig} config @param {number} p
 */
function placeProblem(built, config, p) {
  const root = built.root;
  if (!root || p < root.from || p > root.to) return REFUSED_OUTSIDE;
  const t = around(built.tokens, p);
  if (t) {
    if (t.kind === "comment" || t.kind === "pi" || t.kind === "cdata") return INSIDE[t.kind];
    return isMark(config, t.name) ? REFUSED : markupHere("geschrieben", tagName(t));
  }
  // Between two cells, before the first or behind the last of a row, text would stand in the row and in no cell.
  // Comments and processing instructions between the place and a tag do not count.
  const quiet = (/** @type {Token | undefined} */ t) => t?.kind === "comment" || t?.kind === "pi";
  let i = firstEndingAfter(built.tokens, p);
  let k = i - 1;
  while (quiet(built.tokens[k])) k--;
  while (quiet(built.tokens[i])) i++;
  const prev = built.tokens[k];
  const next = built.tokens[i];
  // The box of a cell written as an empty element is where the person meant to write.
  const closed = [prev, next].find((t) => t?.kind === "empty" && cellTag(config, t));
  if (closed) return closedCell(closed.name);
  if ((prev && cellTag(config, prev) && prev.kind !== "start") || (next && cellTag(config, next) && next.kind !== "end")) return cellBorder("geschrieben");
  const h = around(built.hidden, p);
  if (h) return h.kind === "markup" ? sourceHere("geschrieben") : INSIDE[h.kind];
  if (built.blocked.some((b) => b.from < p && (p < b.to || (p === b.to && !b.closed)))) return UNWRITABLE;
  return "";
}

/**
 * Why [from, to) may not be removed, or "". Nothing is removed that the
 * person cannot see go: an end inside a hidden range, a cut tag, a comment,
 * a CDATA section or a processing instruction, an element the view draws
 * nothing for, and a range of hidden source alone are refused. An element
 * the view draws may go: a line break, a page break, and an element with
 * visible text that is selected whole. `back` says on which side of the
 * caret a keystroke removes, and is null for a selection.
 * @param {Built} built @param {TextViewConfig} config @param {EditorState["doc"]} doc
 * @param {number} from @param {number} to @param {"gelöscht" | "geschrieben"} verb @param {boolean | null} back
 */
function rangeProblem(built, config, doc, from, to, verb, back, own = false) {
  const root = built.root;
  if (!root || from < root.from || to > root.to) return REFUSED_OUTSIDE;
  // What a keystroke beside the caret says, and whether the arrow key passes it there.
  const side = back ? "Vor" : "Hinter";
  const passes = back ? firstText(built, doc, root.from) < from : lastText(built, doc) > to;
  const arrow = passes ? ` Die Pfeiltaste nach ${back ? "links" : "rechts"} geht darüber hinweg.` : "";
  const beside = (/** @type {string} */ what) => `Nichts gelöscht: ${side} der Einfügemarke steht ${what}.${arrow}${SOURCE}`;

  /** @type {Token[]} */
  const quiet = [];
  /** @type {Token[]} */
  const unmatched = [];
  /** @type {{ start: Token, end: Token }[]} */
  const elements = [];
  /** @type {Token[]} */
  const stack = [];
  for (let i = firstEndingAfter(built.tokens, from); i < built.tokens.length && built.tokens[i].from < to; i++) {
    const t = built.tokens[i];
    if (t.kind === "comment" || t.kind === "cdata" || t.kind === "pi") quiet.push(t);
    else if (t.from < from || t.to > to) unmatched.push(t);
    else if (t.kind === "start") stack.push(t);
    else if (t.kind === "empty") elements.push({ start: t, end: t });
    else if (t.kind === "end") {
      if (stack.at(-1)?.name === t.name) elements.push({ start: /** @type {Token} */ (stack.pop()), end: t });
      else unmatched.push(t);
    }
  }
  unmatched.push(...stack);
  // The one nearest the caret is named.
  const nearest = (/** @type {Token[]} */ list) => [...list].sort((a, b) => (back ? b.from - a.from : a.from - b.from))[0];
  // A cell is neither cut nor removed here, so a row keeps its cells.
  for (let i = firstEndingAfter(built.tokens, from); i < built.tokens.length && built.tokens[i].from < to; i++) {
    if (cellTag(config, built.tokens[i])) return cellBorder(verb);
  }
  if (quiet.length) {
    if (back === null) {
      const names = [...new Set(quiet.map((t) => QUIET[/** @type {keyof typeof QUIET} */ (t.kind)]))];
      return `Nichts ${verb}: Die Auswahl enthält ${listed(names)}, und die Textansicht entfernt so etwas nicht.${SOURCE}`;
    }
    return beside(BESIDE[/** @type {keyof typeof BESIDE} */ (nearest(quiet).kind)]);
  }
  if (unmatched.length) {
    const t = nearest(unmatched);
    if (isMark(config, t.name)) return REFUSED;
    return back === null ? markupHere(verb, tagName(t)) : beside(`Auszeichnung, die die Textansicht nicht zeigt (${tagName(t)})`);
  }
  // An end in hidden source that is no tag: indentation, a reference, a badge.
  // The view's own reading of a key (`own`) ends where its white space ends
  // and never cuts a reference or badge, so it is exempt.
  if (!own && (around(built.hidden, from) || around(built.hidden, to))) {
    return back === null ? `Nichts ${verb}: Die Auswahl endet in Quelltext, den die Textansicht nicht zeigt.${SOURCE}` : sourceHere(verb);
  }
  const drawn = (/** @type {{ start: Token, end: Token }} */ e) =>
    e.start.name === config.lineBreak ||
    e.start.name === config.pageBreak ||
    (e.start !== e.end && (visibleIn(built, e.start.to, e.end.from) || (e.start.to === e.end.from && isMark(config, e.start.name))));
  const unseen = elements.find((e) => !drawn(e));
  if (unseen) return elementLost(verb, unseen.start.name);
  if (!elements.length && !visibleIn(built, from, to)) {
    return back === null ? `Nichts ${verb}: Die Auswahl enthält nur Quelltext, den die Textansicht nicht zeigt.${SOURCE}` : beside("nur Leerraum des Quelltexts, den die Textansicht nicht zeigt");
  }
  return "";
}

/** The offset of the first character XML forbids that is not half of a pair; halves are judged on the text that results. @param {string} value */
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
 * The state fields of the text views made so far, one per layout switch, so
 * that drawnQuote finds the one a state holds without a reference to it.
 * @type {Set<StateField<Built>>}
 */
const fields = new Set();

/**
 * What the text view of a state draws for [from, to), as the action menu
 * quotes a selection: text and the characters of references, without badges
 * and page labels, white space as one space; null where the state has no
 * text view, so the XML view quotes the source.
 * @param {EditorState} state @param {number} from @param {number} to
 */
export function drawnQuote(state, from, to) {
  for (const f of fields) {
    const built = state.field(f, false);
    if (built) return drawnBetween(built, state.doc, from, to).replace(/\uE000[^\uE000]*\uE000/g, "").replace(/\s+/g, " ").trim();
  }
  return null;
}

/**
 * The text view as an editor extension in one layout, with the functions the
 * application needs to work with it.
 * @param {TextViewConfig} config @param {TextViewHooks} hooks @param {"lines" | "flow"} layout
 */
export function textView(config, hooks, layout) {
  const field = StateField.define({
    create: (state) => build(state, config, hooks, layout),
    update: (value, tr) => (tr.docChanged || hooks.refresh?.(tr) ? build(tr.state, config, hooks, layout) : value),
    provide: (f) => [EditorView.decorations.from(f, (v) => v.deco), EditorView.atomicRanges.of((view) => view.state.field(f).atomic)],
  });
  fields.add(field);

  const info = (/** @type {EditorState} */ state) => state.field(field, false) ?? null;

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

  // The arrow keys of the editor, run so that the guard knows a move comes
  // from one and has to show: a move that stays on the same spot goes on.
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

  /** A selection that moves without changing the text: its head goes to the place of its spot, and on past the spot an arrow key started from. @param {import("../vendor/codemirror/codemirror.js").Transaction} tr @param {Built} built */
  const placed = (tr, built) => {
    if (!tr.selection || tr.selection.ranges.length !== 1) return tr;
    const sel = tr.selection.main;
    const start = tr.startState.selection.main;
    if (!sel.empty && !arrow) return tr;
    const { doc } = tr.startState;
    const dir = arrow < 0 ? -1 : 1;
    let head = restPlace(built, doc, sel.head, dir);
    if (arrow && (start.empty || !sel.empty) && sel.head !== start.head && head === restPlace(built, doc, start.head, dir)) head = beyond(built, doc, start.head, arrow);
    if (head === sel.head) return tr;
    return [tr, { selection: sel.empty ? EditorSelection.cursor(head) : EditorSelection.range(sel.anchor, head), sequential: true }];
  };

  /**
   * Whether a list of changes may be written, and as what. Each place written
   * to is checked against the scanner's tokens after the view has moved it;
   * a deletion or replacement passes only where what the view draws changes.
   * `back` is the side of the caret a keystroke removes on, null otherwise;
   * `caret` is set where the list is the view's own reading of a keystroke.
   * @param {import("../vendor/codemirror/codemirror.js").Transaction} tr @param {Built} built
   * @param {{ from: number, to: number, raw: string }[]} list @param {boolean | null} back @param {number | null} caret
   * @returns {{ refusal: string } | { out: any }}
   */
  const examine = (tr, built, list, back, caret) => {
    const { doc } = tr.startState;
    const given = GIVEN.find(([event]) => tr.isUserEvent(event))?.[1] ?? "eingegebene";
    const insertions = list.filter((c) => c.raw).length;
    /** Why a character at `index` of the `nth` insertion is refused. @param {string} raw @param {number} index @param {number} nth @param {string} code */
    const forbidden = (raw, index, nth, code) =>
      `Nichts geschrieben: Der ${given} Text enthält ${insertions > 1 ? `an der ${nth}. von ${insertions} Stellen ` : ""}als ${[...raw.slice(0, index)].length + 1}. Zeichen ${code}, und XML 1.0 erlaubt dieses Zeichen nicht.`;
    let refusal = "";
    /** @type {{ from: number, to: number, insert: string, raw: string, nth: number }[]} */
    const changes = [];
    let rewritten = caret !== null;
    let nth = 0;
    for (const { from: fromA, to: toA, raw } of list) {
      if (raw) nth++;
      // A character XML forbids would leave a document no parser reads; the whole edit is refused.
      const bad = forbiddenBesideHalves(raw);
      if (bad >= 0) {
        refusal = forbidden(raw, bad, nth, forbiddenCharacter(raw.slice(bad)));
        break;
      }
      let at = fromA;
      if (fromA === toA) {
        const place = placeFor(built, doc, fromA);
        if (typeof place === "string") {
          refusal = place;
          break;
        }
        at = place;
      } else {
        if (raw && built.root && fromA >= built.root.from && toA <= built.root.to && !canWriteAt(built, doc, fromA)) {
          refusal = BETWEEN;
          break;
        }
        refusal = rangeProblem(built, config, doc, fromA, toA, raw ? "geschrieben" : "gelöscht", back, caret !== null);
        if (refusal) break;
      }
      // Every place written to is checked after it was moved, against the tokens of the scanner.
      if (raw) refusal = placeProblem(built, config, at);
      // White space written right behind a line end of the source would be its indentation, which is not drawn.
      if (!refusal && /^[ \t]/.test(raw) && !tr.isUserEvent("input.linebreak") && /\n[ \t]*$/.test(doc.sliceString(Math.max(0, at - 200), at))) refusal = INDENTATION;
      if (refusal) break;
      let safe = tr.isUserEvent("input.linebreak") ? raw : escapeText(raw);
      // A line break in pasted or dropped text is in the lines layout what Enter
      // writes; in the flowing text it stays a line end of the source, a space.
      if (layout === "lines" && (tr.isUserEvent("input.paste") || tr.isUserEvent("input.drop")) && safe.includes("\n") && !inCell(built, at)) {
        const indent = /^[ \t]*/.exec(doc.lineAt(at).text)?.[0] ?? "";
        safe = safe.replace(/\r?\n/g, `${tr.startState.lineBreak}${indent}<${config.lineBreak}/>`);
      }
      if (safe !== raw || at !== fromA) rewritten = true;
      changes.push({ from: at, to: at === fromA ? toA : at, insert: safe, raw, nth });
    }
    if (!refusal) {
      // The text that results around each change holds no half of a character
      // and no "]]>", which character data may not hold; the inserted text is
      // escaped, but such a run can form with the text beside it.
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
          // Inserted text is escaped only in &, < and >, so an offset inside it is an offset of the raw text.
          refusal = i >= a && i < b && c.insert === c.raw ? forbidden(c.raw, i - a, c.nth, code) : `Nichts ${c.raw ? "geschrieben" : "gelöscht"}: Danach stünde im Text die Hälfte ${code} eines Zeichens ohne die andere, und XML 1.0 erlaubt das nicht.`;
        }
        if (refusal) break;
        // Every change lies in character data, so a run that reaches into it stands there.
        const lo = Math.max(0, a - 2);
        const window = next.sliceString(lo, Math.min(next.length, Math.max(a, b) + 2));
        for (let k = window.indexOf("]]>"); k >= 0 && !refusal; k = window.indexOf("]]>", k + 1)) {
          const s = lo + k;
          if (s < Math.max(a + 1, b) && s + 3 > a) refusal = cdataEnd(c.raw ? "geschrieben" : "gelöscht");
        }
        if (refusal) break;
      }
    }
    if (refusal) return { refusal };
    const specs = changes.map(({ from, to, insert }) => ({ from, to, insert }));
    // A deletion or replacement passes only where what the view draws changes.
    // The state the transaction leads to is the one the editor goes on with, so
    // its build is not done twice.
    if (changes.some((c) => c.to > c.from)) {
      const next = rewritten ? tr.startState.update({ changes: specs, filter: false }).state : tr.state;
      const after = info(next);
      if (after && !next.doc.eq(doc) && drawnText(after, next.doc) === drawnText(built, doc)) {
        return { refusal: unchanged(insertions ? "geschrieben" : "gelöscht", removedSource(built, changes)) };
      }
    }
    if (!rewritten) return { out: tr };
    const set = tr.startState.changes(specs);
    if (caret !== null) return { out: { changes: set, selection: EditorSelection.cursor(set.mapPos(caret, -1)), userEvent: back ? "delete.backward" : "delete.forward", scrollIntoView: true } };
    // The caret goes after the last insertion, counted in the new document.
    const last = /** @type {{ from: number, to: number, insert: string }} */ (changes.at(-1));
    return { out: { changes: set, selection: EditorSelection.cursor(set.mapPos(last.to, 1)), userEvent: "input.type", scrollIntoView: true } };
  };

  // Only edits on an allow-list reach the document: the application's own
  // edits (user event "app") pass unchanged, and undo and redo never come
  // here, since the editor applies them without filters; typing, pasting,
  // dropping, replacing and deleting are checked, so they insert text, never
  // markup, cut no hidden markup and remove nothing unseen. Every other
  // command, such as commenting out or copying a source line, is refused,
  // because it works on source lines whose markup the view hides.
  const guard = EditorState.transactionFilter.of((tr) => {
    const built = info(tr.startState);
    if (!built) return tr;
    if (!tr.docChanged) return placed(tr, built);
    if (tr.isUserEvent("app")) return tr;
    const { doc } = tr.startState;
    const refuse = (/** @type {string} */ message) => {
      queueMicrotask(() => hooks.onRefuse(message));
      return [];
    };
    if (!CHECKED_EDITS.some((e) => tr.isUserEvent(e))) return refuse(REFUSED_COMMAND);
    /** @type {{ from: number, to: number, raw: string }[]} */
    const asked = [];
    tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => asked.push({ from: fromA, to: toA, raw: inserted.toString() }));
    const root = built.root;
    // Replace all is one step: with hits outside the main text it writes none.
    if (tr.isUserEvent("input.replace.all")) {
      const outside = asked.filter((c) => !root || c.from < root.from || c.to > root.to).length;
      if (outside) return refuse(hitsOutside(outside, asked.length));
    }
    // A drag inside the editor carries the passage as plain text, so a passage with markup or references stays.
    if (tr.isUserEvent("move.drop")) {
      const gone = asked.find((c) => c.to > c.from);
      const held = gone ? heldIn(built, config, doc, gone.from, gone.to) : [];
      if (held.length) return refuse(dragRefused(held));
    }
    const sel = tr.startState.selection;
    const back = tr.isUserEvent("delete.backward");
    const keyed = sel.ranges.length === 1 && sel.main.empty && (back || tr.isUserEvent("delete.forward"));
    const head = sel.main.head;
    // A key that removes from the caret on, as Backspace, Delete and their variants do.
    const atCaret = keyed && asked.length === 1 && !asked[0].raw && (back ? asked[0].to === head : asked[0].from === head);
    if (atCaret && root) {
      // At the two ends of the main text the keys do nothing, as in any editor.
      const first = startPos(built, doc);
      if (first >= 0 && (back ? head <= first : head >= endPos(built, doc))) return [];
    }
    // A key works on what is drawn beside the caret. Beside a drawn line break
    // or space it removes the source that stands for it, line break elements and
    // source line ends together (drawnBeside), so that the two sides join and no
    // indentation turns into text; beside the box of an empty mark the mark.
    // Elsewhere it removes what the editor chose, and where that is hidden
    // source that may not go, the thing drawn beside the caret instead.
    const beside = atCaret ? drawnBeside(built, config, doc, head, back, layout) : null;
    const instead = beside?.ranges ? () => examine(tr, built, /** @type {{ from: number, to: number }[]} */ (beside.ranges).map((r) => ({ ...r, raw: "" })), back, head) : null;
    const asAsked = () => examine(tr, built, asked, keyed ? back : null, null);
    let result;
    if (beside?.lineBreak && instead) {
      // Where the break may not go, the refusal names what the editor met first, such as the end tag of a paragraph.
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
    if ("refusal" in result) return atCaret && back && opensBlock(built, head) ? [] : refuse(result.refusal);
    // In the flowing text a line break is drawn as a space, so an Enter that
    // changes nothing on screen says what it wrote and where it is seen.
    if (layout === "flow" && tr.isUserEvent("input.linebreak")) {
      const next = result.out === tr ? tr.state : tr.startState.update({ ...result.out, filter: false }).state;
      const after = info(next);
      if (after && drawnText(after, next.doc) === drawnText(built, doc)) queueMicrotask(() => (hooks.onNote ?? hooks.onRefuse)(FLOW_BREAK));
    }
    return result.out;
  });

  // Undo and redo stay possible in the view. One that changes only source the
  // view does not show, such as an attribute added in the XML view, says so,
  // so that nothing changes unnoticed.
  const unseen = EditorView.updateListener.of((u) => {
    if (!u.docChanged) return;
    const undo = u.transactions.some((tr) => tr.isUserEvent("undo"));
    if (!undo && !u.transactions.some((tr) => tr.isUserEvent("redo"))) return;
    const before = info(u.startState);
    const after = info(u.state);
    if (before && after && drawnText(before, u.startState.doc) === drawnText(after, u.state.doc)) (hooks.onNote ?? hooks.onRefuse)(undo ? UNDONE : REDONE);
  });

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
      hooks.onRefuse(CELL_LINE);
      return true;
    }
    const line = state.doc.lineAt(sel.from);
    const indent = /^[ \t]*/.exec(line.text)?.[0] ?? "";
    const one = `${state.lineBreak}${indent}<${config.lineBreak}/>`;
    let double = false;
    if (layout === "lines" && sel.empty && built && opensBlock(built, sel.from)) {
      const prevWall = built.tokens.findLast((t) => (t.name === config.pageBreak || config.blocks.includes(t.name)) && t.to <= sel.from);
      if (prevWall && !built.tokens.some((t) => t.name === config.lineBreak && t.kind !== "end" && t.from >= prevWall.to && t.to <= sel.from)) double = true;
    }
    const insert = double ? `${one}${one}` : one;
    const inserted = state.toText(insert);
    view.dispatch({ changes: { from: sel.from, to: sel.to, insert: inserted }, selection: { anchor: sel.from + inserted.length }, userEvent: "input.linebreak", scrollIntoView: true });
    return true;
  };

  return {
    extension: [
      field,
      guard,
      unseen,
      Prec.high(keymap.of([
        { key: "Enter", run: enter },
        { key: "Shift-Enter", run: enter },
        ...arrows,
      ])),
      EditorView.lineWrapping,
      // Copying gives the text as read, without tags and source indentation.
      EditorView.clipboardOutputFilter.of((text) => plainText(text)),
      EditorView.editorAttributes.of({ class: `cm-textview cm-textview-${layout}` }),
      EditorView.contentAttributes.of({ "aria-label": "Text ohne Auszeichnungen" }),
    ],
    info,
    markAt,
    outerMark,
    /** What the view draws of a state as one string, as the guard compares it before and after a deletion. @param {EditorState} state */
    drawn(state) {
      const built = info(state);
      return built ? drawnText(built, state.doc) : state.doc.toString();
    },
    /** The place the caret rests on for `pos`: the one place of its spot, within the visible text. @param {EditorState} state @param {number} pos */
    visiblePos(state, pos) {
      const built = info(state);
      return built ? restPlace(built, state.doc, pos) : pos;
    },
  };
}

/**
 * A source slice as plain text for the clipboard: markup dropped, the text
 * of CDATA sections kept, references resolved, source indentation gone. It
 * reads the slice with the scanner; what follows a construct the scanner
 * cannot read stays as written.
 * @param {string} text
 */
export function plainText(text) {
  const { tokens, error } = scan(text);
  let out = "";
  let at = 0;
  for (const t of tokens) {
    out += text.slice(at, t.from);
    // The "&" of a CDATA section is text, so it is written as a reference that resolving gives back.
    if (t.kind === "cdata") out += text.slice(t.from + "<![CDATA[".length, t.to - "]]>".length).replaceAll("&", "&amp;");
    at = t.to;
  }
  out += text.slice(at);
  return resolveReferences(error ? out : out.replace(LAYOUT, "\n")).trim();
}
