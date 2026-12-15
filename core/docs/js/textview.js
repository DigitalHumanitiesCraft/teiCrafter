// The text view: the same CodeMirror state as the XML view, with the markup
// hidden. One document, one undo history, byte-exact saving: nothing is
// converted, the view only decides what is drawn. Tags become invisible atomic
// ranges, structure becomes layout (blocks, line breaks, page dividers),
// marked passages become styled spans, and open spots stay visible as open.
// Edits that would cut hidden markup are refused. The module knows TEI
// conventions through its configuration only, never an edition.
// What is markup, where the shown part begins and ends, where a mark's tags
// lie and where a reference ends come from the scanner of the library layer
// (TC-SEC-02). Every place an edit writes to is checked against its tokens
// after the view has moved it: it lies inside the shown part, in character
// data between tokens and outside a reference, so a comment, a CDATA section,
// a processing instruction or the document type declaration never moves the
// range that may be edited.

import { Decoration, EditorSelection, EditorState, EditorView, keymap, Prec, RangeSet, StateField, WidgetType } from "../vendor/codemirror/codemirror.js";
import { decodeValue, escapeText, forbiddenAt, forbiddenCharacter } from "./lib/escape.js";
import { readAttribute, readTag, referenceEnd, scan } from "./lib/xmlscan.js";

/**
 * @typedef {{
 *   root: string, lineBreak: string, pageBreak: string, blocks: string[],
 *   marks: Record<string, string>, linked: string[],
 *   badges: { pattern: string, text: string, tip: string }[],
 *   container?: string, header?: string,
 * }} TextViewConfig the part of the source configuration this module reads;
 * the shown root stands inside `container` and outside `header`, by default
 * the TEI elements text and teiHeader
 * @typedef {{
 *   openWork: (text: string, state: EditorState) => { from: number, to: number, key: string }[],
 *   refresh?: (tr: import("../vendor/codemirror/codemirror.js").Transaction) => boolean,
 *   onRefuse: (message: string) => void,
 *   onPage: (pos: number) => void,
 *   onMarkKey: (mark: Mark) => void,
 * }} TextViewHooks how the view reaches the application; `refresh` says
 * whether a transaction that leaves the text as it is changes the open work
 * @typedef {{ name: string, attrs: string, openFrom: number, openTo: number, closeFrom: number, closeTo: number }} Mark
 * A marked passage: the element, its attribute text and the positions of its tags.
 * @typedef {{ from: number, to: number, kind: "markup" | "reference" | "badge" | "cdata" }} Hidden a
 * range drawn hidden or as a widget; every kind but markup stands for text
 * @typedef {{ from: number, to: number, closed: boolean }} Blocked an "&" that starts no
 * complete reference, up to the next ";" (closed) or white space or "<"
 * @typedef {import("./lib/xmlscan.js").Token} Token
 * @typedef {{ deco: import("../vendor/codemirror/codemirror.js").DecorationSet, atomic: RangeSet<any>, hidden: Hidden[], marks: Mark[], root: { from: number, to: number } | null, tokens: Token[], blocked: Blocked[] }} Built
 * tokens is the markup inside the shown part as the scanner reads it
 */

export const REFUSED = "Hier liegt eine Auszeichnung; zum Entfernen die Markierung öffnen.";
const REFUSED_COMMAND = "Dieser Befehl arbeitet auf Quelltextzeilen und steht nur in der XML-Ansicht zur Verfügung.";
// The edits the text view checks and lets through; see the guard below.
const CHECKED_EDITS = ["input.type", "input.paste", "input.drop", "input.replace", "input.linebreak", "delete", "move.drop"];
const REFUSED_OUTSIDE = "Außerhalb des Haupttexts lässt sich in der Textansicht nichts ändern. Die XML-Ansicht zeigt den ganzen Quelltext.";
const NO_TEXT = "Nichts geschrieben: Im Haupttext steht noch kein Text, hinter den sich schreiben ließe. Die XML-Ansicht zeigt den Quelltext.";
const UNWRITABLE = "Nichts geschrieben: Hier beginnt mit „&“ kein vollständiger Zeichenverweis, darum schreibt die Textansicht hier nichts. Die XML-Ansicht zeigt den Quelltext.";
const CDATA_TIP = "CDATA-Abschnitt: Die Textansicht zeigt seinen Text, bearbeitet ihn aber nicht. Die XML-Ansicht zeigt den Quelltext.";
/** Why nothing is written at a place inside one of these. */
const INSIDE = {
  comment: "Nichts geschrieben: Die Stelle liegt in einem Kommentar, den die Textansicht nicht zeigt. Die XML-Ansicht zeigt den Quelltext.",
  pi: "Nichts geschrieben: Die Stelle liegt in einer Verarbeitungsanweisung, die die Textansicht nicht zeigt. Die XML-Ansicht zeigt den Quelltext.",
  cdata: "Nichts geschrieben: Die Stelle liegt in einem CDATA-Abschnitt, den die Textansicht zeigt, aber nicht bearbeitet. Die XML-Ansicht zeigt den Quelltext.",
  reference: "Nichts geschrieben: Die Stelle liegt in einem Zeichenverweis wie &amp;, den die Textansicht als ein Zeichen zeigt.",
  badge: "Nichts geschrieben: Die Stelle liegt in dem Zeichen einer offenen Stelle, das die Textansicht an Stelle ihres Markers zeigt.",
};
/** The constructs a deletion never removes unseen, as the refusal names them. */
const QUIET = { comment: "einen Kommentar", cdata: "einen CDATA-Abschnitt", pi: "eine Verarbeitungsanweisung" };

/** How the text an edit brings was given, for the refusal of a character. */
const GIVEN = /** @type {const} */ ([["input.paste", "eingefügte"], ["input.drop", "abgelegte"], ["move.drop", "abgelegte"]]);

// A whitespace run holding a line break is layout of the source, not text.
// It runs on character data only, the text between the scanner's tokens.
const LAYOUT = /[ \t\r\n]*\n[ \t\r\n]*/g;
const NAMED = /** @type {Record<string, string>} */ ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" });

class Label extends WidgetType {
  /** @param {string} text @param {string} cls @param {string} [tip] @param {(() => void) | null} [onClick] */
  constructor(text, cls, tip = "", onClick = null) {
    super();
    this.text = text;
    this.cls = cls;
    this.tip = tip;
    this.onClick = onClick;
  }
  /** A clickable label is never reused, since its handler holds the position of its own build. @param {Label} other */
  eq(other) {
    return !this.onClick && !other.onClick && other.text === this.text && other.cls === this.cls && other.tip === this.tip;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = this.cls;
    el.textContent = this.text;
    if (this.tip) el.title = this.tip;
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
 * the configured name, written without prefix, inside the container, outside
 * the header and in the default namespace that the document's root element
 * is in, with the indices of the tokens inside; or the sentence that says
 * what was found instead and why nothing is shown.
 * @param {import("./lib/xmlscan.js").Scan} s @param {TextViewConfig} config
 * @returns {{ from: number, to: number, first: number, last: number } | { why: string }}
 */
function shownPart(s, config) {
  const { root } = config;
  const container = config.container ?? "text";
  const header = config.header ?? "teiHeader";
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
      const why =
        t.name !== root ? "mit Präfix"
        : names.includes(header) ? `im <${header}>`
        : !names.includes(container) ? `außerhalb von <${container}>`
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
      why: `Die Textansicht zeigt nichts: Gefunden ${passed.length > 1 ? "sind" : "ist"} ${listed(passed)}. Sie zeigt nur ein <${root}> ohne Präfix innerhalb von <${container}>, außerhalb von <${header}> und im Namensraum des Wurzelelements. Die XML-Ansicht zeigt den Quelltext.`,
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
  const hide = (/** @type {number} */ from, /** @type {number} */ to, /** @type {WidgetType | null} */ widget = null, /** @type {Hidden["kind"]} */ kind = "markup") => {
    if (to <= from && !widget) return;
    decos.push(Decoration.replace(widget ? { widget } : {}).range(from, to));
    hidden.push({ from, to, kind });
  };
  const lineClass = (/** @type {number} */ pos, /** @type {string} */ cls) => decos.push(Decoration.line({ class: cls }).range(pos));

  const s = scan(text);
  const part = shownPart(s, config);
  if (!("from" in part)) {
    // Without bounds the scanner confirms, nothing is shown and every edit is refused.
    hide(0, text.length, new Label(part.why, "tv-head"));
    return finish(decos, hidden, marks, null, [], blocked);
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

  /** Keeps a source line break inside a gap; the rest of the gap is hidden. */
  const flush = (/** @type {boolean} */ atStart) => {
    if (!gap) return;
    const g = gap;
    gap = null;
    const { newlines } = g;
    const pages = g.tags.filter((t) => t.name === config.pageBreak && t.kind !== "end");
    const block = atStart || g.tags.some((t) => config.blocks.includes(t.name));
    const lb = g.tags.some((t) => t.name === config.lineBreak && t.kind !== "end");
    /** @type {{ at: number, line: string }[]} kept line breaks with the class of the line after them */
    const keep = [];
    /** @type {{ from: number, to: number, widget: WidgetType }[]} */
    const widgets = [];
    if (pages.length) {
      let cursor = g.from;
      for (const pb of pages) {
        const at = pb.from;
        const before = newlines.filter((n) => n >= cursor && n < at).at(-1);
        if (before !== undefined) keep.push({ at: before, line: "tv-page-line" });
        const n = valueAt(text, at, "n");
        widgets.push({ from: at, to: pb.to, widget: new Label(n ? `Seite ${n}` : "Seite", "tv-page", "Seitenumbruch. Klick zeigt die Seite im Faksimile; die Attribute stehen in der XML-Ansicht.", () => hooks.onPage(at)) });
        cursor = pb.to;
      }
      const after = newlines.filter((n) => n >= cursor).at(-1);
      if (after !== undefined) keep.push({ at: after, line: "tv-block-start" });
    } else if (block || (lb && layout === "lines")) {
      const last = newlines.at(-1);
      if (last !== undefined) keep.push({ at: last, line: block ? "tv-block-start" : "" });
      else widgets.push({ from: g.from, to: g.to, widget: new Label("", "tv-break") });
    } else if (lb || g.layout) {
      // A word divided at the line end keeps its hyphen and joins the next line.
      widgets.push({ from: g.from, to: g.to, widget: new Label(lb && /[-¬]$/.test(lastVisible) ? "" : " ", "tv-space") });
    }
    if (atStart && g.to > g.from) {
      // The header gives way to a quiet note on its own line.
      const first = keep[0]?.at ?? g.to;
      widgets.unshift({ from: 0, to: Math.min(first, start), widget: new Label("Kopfdaten und Faksimile-Liste stehen in der XML-Ansicht.", "tv-head") });
    }
    // Hide everything in the gap except the kept breaks, with widgets in their place.
    const cuts = [...keep.map((k) => ({ from: k.at, to: k.at + 1, widget: null })), ...widgets].sort((a, b) => a.from - b.from);
    let at = g.from;
    for (const c of cuts) {
      if (c.from > at) hide(at, c.from);
      if (c.widget) hide(c.from, c.to, c.widget);
      at = Math.max(at, c.to);
    }
    if (g.to > at) hide(at, g.to);
    for (const k of keep) if (k.line) lineClass(k.at + 1, k.line);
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

  let at = start;
  for (const t of tokens) {
    if (t.from > at) characters(at, t.from);
    at = t.to;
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
    if (!tag || !Object.hasOwn(config.marks, t.name)) continue;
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
  // The end of the shown part to the end of the document.
  if (gap) {
    gap.to = text.length;
    const g = gap;
    gap = null;
    hide(g.from, g.to);
  } else hide(end, text.length);

  for (const m of marks) {
    if (m.closeFrom <= m.openTo) continue;
    const unlinked = config.linked.includes(m.name) && !attributeOf(m.attrs, "ref");
    decos.push(Decoration.mark({ class: `tv-mark tv-el-${m.name}${unlinked ? " tv-unlinked" : ""}`, attributes: { "data-el": m.name } }).range(m.openTo, m.closeFrom));
  }
  // Open spots: orange, with badges in place of their marker where configured.
  // The patterns come from the edition and only decide what is drawn; the
  // badge stands for text, so it never moves an edit.
  const badges = config.badges.map((b) => ({ ...b, re: new RegExp(b.pattern, "g") }));
  const isHidden = (/** @type {number} */ a, /** @type {number} */ b) => hidden.some((h) => h.from < b && h.to > a);
  for (const spot of hooks.openWork(text, state)) {
    if (spot.from < start || spot.to > end) continue;
    decos.push(Decoration.mark({ class: `tv-open tv-open-${spot.key}` }).range(spot.from, spot.to));
    for (const b of badges) {
      for (const m of text.slice(spot.from, spot.to).matchAll(b.re)) {
        const a = spot.from + (m.index ?? 0);
        if (!isHidden(a, a + m[0].length)) hide(a, a + m[0].length, new Label(b.text, "tv-badge", b.tip), "badge");
      }
    }
  }
  return finish(decos, hidden, marks, { from: start, to: end }, tokens, blocked);
}

/** @param {any[]} decos @param {Hidden[]} hidden @param {Mark[]} marks @param {{ from: number, to: number } | null} root @param {Token[]} tokens @param {Blocked[]} blocked */
function finish(decos, hidden, marks, root, tokens, blocked) {
  const replaced = hidden.filter((h) => h.to > h.from).sort((a, b) => a.from - b.from);
  return {
    deco: Decoration.set(decos, true),
    atomic: RangeSet.of(replaced.map((h) => Decoration.replace({}).range(h.from, h.to)), true),
    hidden: replaced,
    marks,
    root,
    tokens,
    blocked,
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
    if (h?.kind === "markup") at = h.to;
    else if (!h && at < root.to && doc.sliceString(at, at + 1) === "\n") at++;
    else break;
  }
  return at < root.to ? at : -1;
}

/**
 * Where the view writes an insertion asked for at `p`, or the reason it
 * writes none. Anywhere before the first visible text it goes to that text,
 * and at the start of a line behind the hidden markup, where the person sees
 * the caret; at the
 * visual end of a line it goes before hidden markup that closes the line,
 * to the line it is seen on. The caller checks the place it gets.
 * @param {Built} built @param {EditorState["doc"]} doc @param {number} p
 * @returns {number | string}
 */
function placeFor(built, doc, p) {
  const root = built.root;
  if (!root || p < root.from) return p;
  let at = p;
  if (doc.lineAt(p).from === p) at = behindMarkup(built, p);
  else if (doc.sliceString(p, p + 1) === "\n") {
    const h = endingAt(built.hidden, p);
    if (h?.kind === "markup") at = h.from;
  }
  if (at < root.to) {
    // Before the first visible text there is nothing the person sees to write behind.
    const text = firstText(built, doc, root.from);
    if (text < 0) return NO_TEXT;
    if (at < text) return text;
  }
  return at;
}

/**
 * Why nothing may be written at `p`, or "": the place lies outside the shown
 * part, inside a token of the scanner, inside a hidden range or inside an
 * "&" that starts no complete reference.
 * @param {Built} built @param {number} p
 */
function placeProblem(built, p) {
  const root = built.root;
  if (!root || p < root.from || p > root.to) return REFUSED_OUTSIDE;
  const t = around(built.tokens, p);
  if (t) return t.kind === "comment" || t.kind === "pi" || t.kind === "cdata" ? INSIDE[t.kind] : REFUSED;
  const h = around(built.hidden, p);
  if (h) return h.kind === "markup" ? REFUSED : INSIDE[h.kind];
  if (built.blocked.some((b) => b.from < p && (p < b.to || (p === b.to && !b.closed)))) return UNWRITABLE;
  return "";
}

/**
 * Why [from, to) may not be removed, or "": it reaches outside the shown
 * part, cuts a tag or a reference, holds tags that form no complete
 * elements, or holds or cuts a comment, a CDATA section or a processing
 * instruction, which this view never removes unseen.
 * @param {Built} built @param {number} from @param {number} to @param {"gelöscht" | "geschrieben"} verb
 */
function rangeProblem(built, from, to, verb) {
  const root = built.root;
  if (!root || from < root.from || to > root.to) return REFUSED_OUTSIDE;
  /** @type {string[]} */
  const quiet = [];
  const stack = [];
  for (let i = firstEndingAfter(built.tokens, from); i < built.tokens.length && built.tokens[i].from < to; i++) {
    const t = built.tokens[i];
    if (t.kind === "comment" || t.kind === "cdata" || t.kind === "pi") {
      if (!quiet.includes(QUIET[t.kind])) quiet.push(QUIET[t.kind]);
      continue;
    }
    if (t.from < from || t.to > to) return REFUSED;
    if (t.kind === "start") stack.push(t.name);
    else if (t.kind === "end" && stack.pop() !== t.name) return REFUSED;
  }
  if (quiet.length) return `Nichts ${verb}: Die Auswahl enthält ${listed(quiet)}, und die Textansicht entfernt so etwas nicht. Die XML-Ansicht zeigt den Quelltext.`;
  if (stack.length) return REFUSED;
  for (const p of [from, to]) {
    const h = around(built.hidden, p);
    if (h && h.kind !== "markup") return REFUSED;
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

  const info = (/** @type {EditorState} */ state) => state.field(field, false) ?? null;

  /** The innermost marked passage around a position. @param {EditorState} state @param {number} pos */
  const markAt = (state, pos) => {
    const built = info(state);
    if (!built) return null;
    return built.marks.filter((m) => m.openTo <= pos && pos <= m.closeFrom).sort((a, b) => b.openTo - a.openTo)[0] ?? null;
  };

  /** Where a caret at `pos` stands for the person: behind hidden markup at a line start, and at the first visible text anywhere before it. @param {Built} built @param {EditorState} state @param {number} pos */
  const caretPlace = (built, state, pos) => {
    if (built.root && pos < built.root.to) {
      const text = firstText(built, state.doc, built.root.from);
      if (text >= 0 && pos < text) return text;
    }
    return state.doc.lineAt(pos).from === pos ? behindMarkup(built, pos) : pos;
  };

  // Only edits on an allow-list reach the document: the application's own
  // edits (user event "app"), undo and redo pass unchanged; typing, pasting,
  // dropping, replacing and deleting are checked, so they insert text, never
  // markup, and cut no hidden markup. Every other command, such as commenting
  // out or copying a source line, is refused, because it works on source lines
  // whose markup the view hides.
  const guard = EditorState.transactionFilter.of((tr) => {
    const built = info(tr.startState);
    if (!built) return tr;
    const { doc } = tr.startState;
    if (!tr.docChanged) {
      if (!tr.selection || tr.selection.ranges.length !== 1 || !tr.selection.main.empty) return tr;
      const pos = tr.selection.main.head;
      const target = caretPlace(built, tr.startState, pos);
      return target !== pos ? [tr, { selection: EditorSelection.cursor(target), sequential: true }] : tr;
    }
    if (tr.isUserEvent("app") || tr.isUserEvent("undo") || tr.isUserEvent("redo")) return tr;
    if (!CHECKED_EDITS.some((e) => tr.isUserEvent(e))) {
      queueMicrotask(() => hooks.onRefuse(REFUSED_COMMAND));
      return [];
    }
    const given = GIVEN.find(([event]) => tr.isUserEvent(event))?.[1] ?? "eingegebene";
    let insertions = 0;
    tr.changes.iterChanges((_fromA, _toA, _fromB, _toB, inserted) => {
      if (inserted.length) insertions++;
    });
    /** Why a character at `index` of the `nth` insertion is refused. @param {string} raw @param {number} index @param {number} nth @param {string} code */
    const forbidden = (raw, index, nth, code) =>
      `Nichts geschrieben: Der ${given} Text enthält ${insertions > 1 ? `an der ${nth}. von ${insertions} Stellen ` : ""}als ${[...raw.slice(0, index)].length + 1}. Zeichen ${code}, und XML 1.0 erlaubt dieses Zeichen nicht.`;

    let refusal = "";
    /** @type {{ from: number, to: number, insert: string, raw: string, nth: number }[]} */
    const changes = [];
    let rewritten = false;
    let nth = 0;
    tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
      if (refusal) return;
      const raw = inserted.toString();
      if (raw) nth++;
      // A character XML forbids would leave a document no parser reads; the whole edit is refused.
      const bad = forbiddenBesideHalves(raw);
      if (bad >= 0) {
        refusal = forbidden(raw, bad, nth, forbiddenCharacter(raw.slice(bad)));
        return;
      }
      let at = fromA;
      if (fromA === toA) {
        const place = placeFor(built, doc, fromA);
        if (typeof place === "string") {
          refusal = place;
          return;
        }
        at = place;
      } else {
        refusal = rangeProblem(built, fromA, toA, raw ? "geschrieben" : "gelöscht");
        if (refusal) return;
      }
      // Every place written to is checked after it was moved, against the tokens of the scanner.
      if (raw) refusal = placeProblem(built, at);
      if (refusal) return;
      // Dragging a passage with its markup would turn the tags into text.
      if (tr.isUserEvent("move.drop") && /[<>&]/.test(raw)) {
        refusal = REFUSED;
        return;
      }
      const safe = tr.isUserEvent("input.linebreak") ? raw : escapeText(raw);
      if (safe !== raw || at !== fromA) rewritten = true;
      changes.push({ from: at, to: at === fromA ? toA : at, insert: safe, raw, nth });
    });
    if (!refusal) {
      // The text that results around each change holds no half of a character.
      changes.sort((a, b) => a.from - b.from);
      const next = tr.startState.changes(changes.map(({ from, to, insert }) => ({ from, to, insert }))).apply(doc);
      let shift = 0;
      for (const c of changes) {
        const a = c.from + shift;
        const b = a + c.insert.length;
        shift += c.insert.length - (c.to - c.from);
        for (let i = Math.max(0, a - 1); i < Math.min(next.length, b + 1) && !refusal; i++) {
          if (!loneHalf(next, i)) continue;
          const code = codeOf(next.sliceString(i, i + 1).charCodeAt(0));
          // Inserted text is escaped only in &, < and >, so an offset inside it is an offset of the raw text.
          refusal = i >= a && i < b && c.insert === c.raw ? forbidden(c.raw, i - a, c.nth, code) : `Nichts ${c.raw ? "geschrieben" : "gelöscht"}: Danach stünde im Text die Hälfte ${code} eines Zeichens ohne die andere, und XML 1.0 erlaubt das nicht.`;
        }
        if (refusal) break;
      }
    }
    if (refusal) {
      queueMicrotask(() => hooks.onRefuse(refusal));
      return [];
    }
    if (!rewritten) return tr;
    // The caret goes after the last insertion, counted in the new document.
    let shift = 0;
    for (const c of changes.slice(0, -1)) shift += c.insert.length - (c.to - c.from);
    const last = /** @type {{ from: number, to: number, insert: string }} */ (changes.at(-1));
    return { changes: changes.map(({ from, to, insert }) => ({ from, to, insert })), selection: EditorSelection.cursor(last.from + shift + last.insert.length), userEvent: "input.type", scrollIntoView: true };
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
    const line = state.doc.lineAt(sel.from);
    const indent = /^[ \t]*/.exec(line.text)?.[0] ?? "";
    const insert = `${state.lineBreak}${indent}<${config.lineBreak}/>`;
    view.dispatch({ changes: { from: sel.from, to: sel.to, insert }, selection: { anchor: sel.from + insert.length }, userEvent: "input.linebreak", scrollIntoView: true });
    return true;
  };

  return {
    extension: [
      field,
      guard,
      Prec.high(keymap.of([
        { key: "Enter", run: enter },
        { key: "Shift-Enter", run: enter },
      ])),
      EditorView.lineWrapping,
      // Copying gives the text as read, without tags and source indentation.
      EditorView.clipboardOutputFilter.of((text) => plainText(text)),
      EditorView.editorAttributes.of({ class: `cm-textview cm-textview-${layout}` }),
      EditorView.contentAttributes.of({ "aria-label": "Text ohne Auszeichnungen" }),
    ],
    info,
    markAt,
    /** The place a caret at `pos` stands for: behind a hidden range around it, and at the first visible text from the start of the shown part back. @param {EditorState} state @param {number} pos */
    visiblePos(state, pos) {
      const built = info(state);
      if (!built) return pos;
      const h = around(built.hidden, pos);
      return caretPlace(built, state, h ? h.to : pos);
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
