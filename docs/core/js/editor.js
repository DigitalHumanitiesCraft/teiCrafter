// The XML code editor: CodeMirror 6 from the vendored bundle, configured for
// TEI work. Diagnostics come from outside (well-formedness, schema), so the
// editor only displays them and never runs a check of its own.

import {
  ChangeSet,
  autocompletion,
  bracketMatching,
  Compartment,
  Decoration,
  completionKeymap,
  defaultKeymap,
  drawSelection,
  EditorState,
  EditorView,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSelectionMatches,
  highlightSpecialChars,
  history,
  historyKeymap,
  indentWithTab,
  keymap,
  lineNumbers,
  lintGutter,
  RangeSetBuilder,
  searchKeymap,
  setDiagnostics,
  StateField,
  syntaxHighlighting,
  tags,
  ViewPlugin,
  xml,
} from "../vendor/codemirror/codemirror.js";
import { foldedIds } from "./folds.js";
import { t } from "./labels.js";
import { lineEndings } from "./lib/lineends.js";
import { mapPageStarts, pageIndexAt, pageStarts } from "./tei.js";
import { sameDoc } from "./ui.js";

export { lineEndings };

/** Ctrl+Shift+Z repeats as Ctrl+Y does, as many programs have it; on macOS the history binds it already. */
export const redoAgain = { key: "Mod-Shift-z", run: /** @type {any} */ (historyKeymap.find((k) => k.key === "Mod-y")).run, preventDefault: true };

const highlight = HighlightStyle.define([
  { tag: tags.tagName, color: "var(--blue)", fontWeight: "600" },
  { tag: tags.angleBracket, color: "var(--hl-punct)" },
  { tag: tags.attributeName, color: "var(--orange)" },
  { tag: tags.attributeValue, color: "var(--hl-value)" },
  { tag: [tags.character, tags.special(tags.string)], color: "var(--orange)", fontWeight: "600" },
  { tag: [tags.comment, tags.blockComment], color: "var(--hl-comment)", fontStyle: "italic" },
  { tag: [tags.processingInstruction, tags.documentMeta], color: "var(--hl-comment)" },
]);

// CodeMirror injects its base styles unlayered, so they beat the app's layered
// CSS; colours inside the editor therefore come through its own theme.
/** The line under the marks of an element in the text view, which the action menu shows under the label of the action that writes it. @type {Record<string, Record<string, string>>} */
export const MARK_LINES = {
  persName: { textDecorationLine: "underline", textDecorationStyle: "solid", textDecorationColor: "var(--kind-person)", textDecorationThickness: "2px" },
  placeName: { textDecorationLine: "underline", textDecorationStyle: "double", textDecorationColor: "var(--kind-place)", textDecorationThickness: "1px" },
  // Organisations: a broad translucent underline, apart from persons by its shape.
  orgName: { textDecorationLine: "underline", textDecorationStyle: "solid", textDecorationColor: "color-mix(in oklch, var(--kind-organisation) 55%, transparent)", textDecorationThickness: "4px" },
  date: { textDecorationLine: "underline", textDecorationStyle: "solid", textDecorationColor: "var(--kind-date)", textDecorationThickness: "1px" },
  unclear: { textDecorationLine: "underline", textDecorationStyle: "dotted", textDecorationColor: "var(--text)", textDecorationThickness: "2px" },
};

const chrome = EditorView.theme({
  "&": { color: "var(--text)", backgroundColor: "var(--surface)" },
  ".cm-scroller": { fontFamily: "var(--font-code)", lineHeight: "1.5" },
  ".cm-gutters": { backgroundColor: "var(--surface)", color: "var(--muted)", borderRight: "1px solid var(--line)" },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "color-mix(in oklch, var(--blue) 9%, transparent)" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--text)" },
  // The drawn selection layer carries the colour; its selector matches the base
  // theme's specificity, which would otherwise keep its own lavender. The native
  // selection stays invisible, so the text keeps its highlighting colours.
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionLayer .cm-selectionBackground": {
    backgroundColor: "color-mix(in oklch, var(--blue) 38%, transparent)",
    borderRadius: "2px",
  },
  ".cm-line ::selection, .cm-line::selection": { backgroundColor: "transparent", color: "inherit" },
  ".cm-selectionMatch": { backgroundColor: "color-mix(in oklch, var(--orange) 22%, transparent)" },
  ".cm-matchingBracket": { backgroundColor: "color-mix(in oklch, var(--blue) 20%, transparent)", outline: "none" },
  ".cm-tooltip, .cm-panels": { backgroundColor: "var(--surface)", color: "var(--text)", border: "1px solid var(--line)" },
  ".cm-tooltip-autocomplete ul li[aria-selected]": { backgroundColor: "var(--blue)", color: "var(--bg)" },
  // The search panel draws its buttons on a light gradient of its own, which
  // left the light text of the dark scheme unreadable.
  ".cm-panels input, .cm-panels button": { color: "var(--text)", backgroundImage: "none" },

  // The text view (js/textview.js): a reading measure in a text face, markup
  // drawn as underlines and badges. Line decorations use padding, because
  // CodeMirror measures line heights without margins.
  "&.cm-textview .cm-content": {
    fontFamily: "var(--font-text)",
    fontSize: "1.12em",
    lineHeight: "1.6",
    maxWidth: "70ch",
    marginInline: "auto",
    paddingBlock: "1.25rem 3rem",
    paddingInline: "1.25rem",
  },
  "&.cm-textview .cm-line": { paddingInline: "0" },
  ".tv-block-start": { paddingTop: "0.75em" },
  ".tv-group-start": { paddingTop: "1.75em" },
  // Widgets stay inline: CodeMirror puts buffers beside a widget, which would
  // add an empty line after a block. The page line draws its own hairline.
  ".tv-page-line": {
    paddingTop: "0.9em",
    paddingBottom: "0.2em",
    textAlign: "center",
    background: "linear-gradient(var(--line), var(--line)) no-repeat 0 calc(50% + 0.35em) / 100% 1px",
  },
  ".tv-page": {
    display: "inline-block",
    boxSizing: "border-box",
    minWidth: "24px",
    minHeight: "24px",
    lineHeight: "24px",
    verticalAlign: "middle",
    paddingInline: "0.75em",
    fontFamily: "var(--font-ui)",
    fontSize: "0.78rem",
    color: "var(--muted)",
    backgroundColor: "var(--surface)",
    cursor: "pointer",
  },
  // A column break opens its column with a quiet label on a line of its own.
  ".tv-column-line": { paddingTop: "0.6em" },
  ".tv-column": {
    display: "inline-block",
    boxSizing: "border-box",
    minWidth: "24px",
    minHeight: "24px",
    lineHeight: "24px",
    fontFamily: "var(--font-ui)",
    fontSize: "0.78rem",
    fontStyle: "italic",
    color: "var(--muted)",
    cursor: "pointer",
  },
  // Line numbers and the header label stand in a margin of the numbered lines layout, outside the text.
  "&.cm-textview-numbered .cm-content": { paddingLeft: "5.5rem" },
  ".tv-line": {
    display: "inline-block",
    boxSizing: "border-box",
    width: "5rem",
    minWidth: "24px",
    minHeight: "24px",
    lineHeight: "24px",
    marginLeft: "-5.5rem",
    marginRight: "0.5rem",
    paddingRight: "0.25rem",
    textAlign: "right",
    fontFamily: "var(--font-ui)",
    fontSize: "0.72rem",
    fontVariantNumeric: "tabular-nums",
    color: "var(--muted)",
    userSelect: "none",
    cursor: "pointer",
    borderRadius: "3px",
  },
  ".tv-line:hover": { color: "var(--text)", backgroundColor: "color-mix(in oklch, var(--blue) 9%, transparent)" },
  ".tv-line-header": { fontStyle: "italic" },
  ".tv-head": { fontFamily: "var(--font-ui)", fontSize: "0.8rem", fontStyle: "italic", color: "var(--muted)" },
  ".tv-break": { display: "block" },
  // A mark of an element without a look of its own, such as measure, rs or
  // seg: a thin grey dotted underline, quieter than the kinds below and apart
  // from the orange of open work. Each kind below sets every part of its line.
  ".tv-mark": { textUnderlineOffset: "0.22em", textDecorationLine: "underline", textDecorationStyle: "dotted", textDecorationColor: "var(--muted)", textDecorationThickness: "1px" },
  ...Object.fromEntries(Object.entries(MARK_LINES).map(([element, line]) => [`.tv-el-${element}`, line])),
  ".tv-el-del": { textDecorationLine: "line-through", textDecorationStyle: "solid", textDecorationColor: "currentColor", textDecorationThickness: "1px" },
  ".tv-el-add": { textDecorationLine: "none", position: "relative", top: "-0.45em", fontSize: "0.85em" },
  // The second reading of a pair, as an expansion: a note beside the text that the manuscript has, so grey, slanted and between two thin lines.
  ".tv-second": { color: "var(--muted)", fontStyle: "italic", fontSize: "0.9em", borderInline: "1px solid var(--muted)", paddingInline: "2px", marginInline: "1px" },
  // Not yet linked: wavy in the colour of its kind. It follows the kinds, so that its line wins over theirs.
  ".tv-unlinked": { textDecorationStyle: "wavy", textDecorationThickness: "1px", textDecorationColor: "var(--kind, var(--muted))" },
  // Orange means a reading still open in the text view.
  ".tv-open": {
    textDecorationLine: "underline",
    textDecorationStyle: "dashed",
    textDecorationColor: "var(--orange)",
    textDecorationThickness: "2px",
    textUnderlineOffset: "0.22em",
    backgroundColor: "color-mix(in oklch, var(--orange) 10%, transparent)",
  },
  // A name that is open only because it is not linked keeps the colour of its
  // kind: its wavy line and a light ground say that something is still to do.
  ".tv-open:has(> .tv-unlinked)": { textDecorationLine: "none", backgroundColor: "transparent" },
  ".tv-open > .tv-unlinked": { backgroundColor: "color-mix(in oklch, var(--kind, var(--muted)) 11%, transparent)" },
  ".tv-open-remark": { fontStyle: "italic" },
  // A word with a badge, whose line may not break beside the badge or at a
  // hidden delimiter: CodeMirror sets an empty image there for the caret,
  // which a line would otherwise break at.
  ".tv-unbroken": { whiteSpace: "nowrap" },
  // An open deletion or insertion is drawn in its meaning, struck through or
  // raised as its accepted mark is, with the orange dashed underline that
  // keeps it apart as open. The insertion raises the open spot itself, so
  // that its underline and background move up with its text.
  ".tv-meaning-del": { textDecorationLine: "line-through", textDecorationStyle: "solid", textDecorationColor: "var(--text)", textDecorationThickness: "1px" },
  ".tv-open-add": { position: "relative", top: "-0.45em", fontSize: "0.85em" },
  // An empty mark: a narrow empty box in the colour of its mark, so that it is
  // seen; dashed while not linked, orange while a reading in it is open.
  ".tv-empty": {
    display: "inline-block",
    width: "0.55em",
    height: "1.05em",
    verticalAlign: "-0.2em",
    marginInline: "1px",
    border: "2px solid var(--kind, var(--muted))",
    borderRadius: "2px",
    textDecorationLine: "none",
    position: "static",
  },
  // An empty word, a part of a contraction: a small grey box beside the word it belongs to.
  ".tv-wordpart": { display: "inline-block", width: "0.4em", height: "0.7em", marginInline: "1px", border: "1px solid var(--muted)", borderRadius: "2px", verticalAlign: "0" },
  ".tv-empty.tv-el-del, .tv-empty.tv-el-add, .tv-empty.tv-el-unclear": { borderColor: "var(--text)" },
  ".tv-empty.tv-unlinked": { borderStyle: "dashed", backgroundColor: "color-mix(in oklch, var(--kind, var(--muted)) 11%, transparent)" },
  ".tv-empty.tv-open:not(.tv-unlinked)": { borderColor: "var(--orange)", backgroundColor: "color-mix(in oklch, var(--orange) 10%, transparent)" },
  // The border between two cells of a table row, and an empty cell as a dotted
  // box of a cell's width, so that the columns of a row can be counted. The
  // border is a box with a background colour: the glyph it stands for keeps
  // its place in the text the view reads, unseen, because a glyph with
  // subpixel smoothing draws coloured fringes at a pixel ratio of 1.
  ".tv-cell": {
    display: "inline-block",
    width: "1px",
    height: "1.1em",
    marginInline: "0.45em",
    verticalAlign: "-0.2em",
    backgroundColor: "var(--muted)",
    color: "transparent",
    overflow: "hidden",
  },
  // A closed empty cell after a border draws its box beside the line, inside the room its margin keeps.
  ".tv-cell.tv-cell-closed": { position: "relative", overflow: "visible", marginInlineEnd: "calc(0.9em + 1.6em + 2px)" },
  ".tv-cell-empty": {
    display: "inline-block",
    width: "1.6em",
    height: "1.05em",
    verticalAlign: "-0.2em",
    border: "1px dotted var(--muted)",
    borderRadius: "2px",
  },
  ".tv-cell-closed::after": {
    content: '""',
    position: "absolute",
    insetInlineStart: "calc(1px + 0.45em)",
    insetBlockStart: "0.025em",
    width: "1.6em",
    height: "1.05em",
    border: "1px dotted var(--muted)",
    borderRadius: "2px",
  },
  // A proposal of an outside producer, not yet decided (js/proposals.js):
  // a dashed frame in both views says that it is proposed, and the colour says
  // which kind it would be. A part of the letter holds other proposals, so it
  // has a grey frame without a ground.
  ".cm-proposal": {
    "--kind": "var(--muted)",
    outline: "1px dashed var(--kind)",
    outlineOffset: "1px",
    borderRadius: "2px",
    backgroundColor: "color-mix(in oklch, var(--kind) 13%, transparent)",
    cursor: "pointer",
  },
  ".cm-proposal-persName, .tv-el-persName": { "--kind": "var(--kind-person)" },
  ".cm-proposal-placeName, .tv-el-placeName": { "--kind": "var(--kind-place)" },
  ".cm-proposal-orgName, .tv-el-orgName": { "--kind": "var(--kind-organisation)" },
  ".cm-proposal-date, .tv-el-date": { "--kind": "var(--kind-date)" },
  ".cm-proposal-part": { backgroundColor: "transparent", outlineOffset: "3px" },
  ".tv-badge": {
    display: "inline-block",
    marginInline: "0.15em",
    paddingInline: "0.35em",
    borderRadius: "999px",
    border: "1px solid var(--orange)",
    color: "var(--orange)",
    fontFamily: "var(--font-ui)",
    fontSize: "0.75em",
    fontWeight: "600",
    lineHeight: "1.4",
    verticalAlign: "0.1em",
  },
  // Text of a CDATA section: shown where it stands, framed as not editable
  // here, with its line breaks as written, so it reads as text without colour.
  ".tv-cdata": {
    whiteSpace: "pre-wrap",
    borderBottom: "1px dotted var(--muted)",
    backgroundColor: "color-mix(in oklch, var(--muted) 10%, transparent)",
    cursor: "not-allowed",
  },
});

// Wrapped continuation lines hang two columns under the start of their own
// line's content, so nested markup keeps its shape when a long line wraps.
// The first visual line keeps its place (padding and negative indent cancel).
const lineIndent = new Map();
/** @param {number} columns */
function indentDecoration(columns) {
  if (!lineIndent.has(columns)) {
    const hang = columns + 2;
    lineIndent.set(columns, Decoration.line({ attributes: { style: `padding-left: calc(${hang}ch + 6px); text-indent: -${hang}ch` } }));
  }
  return lineIndent.get(columns);
}
/** @param {EditorView} view */
function hangingDecorations(view) {
  const builder = new RangeSetBuilder();
  const tab = view.state.tabSize;
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = view.state.doc.lineAt(pos);
      const lead = /^[ 	]*/.exec(line.text)[0];
      const columns = [...lead].reduce((n, c) => n + (c === "	" ? tab : 1), 0);
      builder.add(line.from, line.from, indentDecoration(columns));
      pos = line.to + 1;
    }
  }
  return builder.finish();
}
const hangingIndent = ViewPlugin.fromClass(
  class {
    /** @param {EditorView} view */
    constructor(view) {
      this.decorations = hangingDecorations(view);
    }
    /** @param {import("../vendor/codemirror/codemirror.js").ViewUpdate} u */
    update(u) {
      if (u.docChanged || u.viewportChanged) this.decorations = hangingDecorations(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

/** The phrases of CodeMirror for search, folding and diagnostics, with the key of the text each takes. */
const PHRASES = {
  Find: "codemirror.find",
  Replace: "codemirror.replace",
  next: "codemirror.next",
  previous: "codemirror.previous",
  all: "codemirror.all",
  "match case": "codemirror.matchCase",
  "by word": "codemirror.byWord",
  regexp: "codemirror.regexp",
  replace: "codemirror.replaceOne",
  "replace all": "codemirror.replaceAll",
  close: "codemirror.close",
  "current match": "codemirror.currentMatch",
  "on line": "codemirror.onLine",
  "replaced match on line $": "codemirror.replacedOnLine",
  "replaced $ matches": "codemirror.replacedMatches",
  "Go to line": "codemirror.goToLine",
  go: "codemirror.go",
  "Folded lines": "codemirror.foldedLines",
  "Unfold line": "codemirror.unfoldLine",
  "Fold line": "codemirror.foldLine",
  Diagnostics: "codemirror.diagnostics",
  "No diagnostics": "codemirror.noDiagnostics",
};
/** The phrases in the language of the interface. */
const phrases = () => EditorState.phrases.of(Object.fromEntries(Object.entries(PHRASES).map(([phrase, key]) => [phrase, t(key)])));

/** The user event of edits the application makes, as opposed to typing or editor commands. */
export const APP_EDIT = "app.edit";

const ZOOM_STEPS = [70, 80, 90, 100, 110, 125, 140, 160, 180, 200];

// CodeMirror splits inserted text only at the configured separator, so an LF
// pasted into a CRLF document, or a CR into an LF one, would stay inside a line
// as a bare character and be saved that way. Inserted line breaks therefore
// take the document's separator. Undo and redo restore earlier text as it was,
// including the line ends of a file opened with mixed endings.
export const sameLineBreaks = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || tr.isUserEvent("undo") || tr.isUserEvent("redo")) return tr;
  const separator = tr.startState.lineBreak;
  /** @type {{ from: number, to: number, insert: string }[]} */
  const fixes = [];
  tr.changes.iterChanges((_fromA, _toA, fromB, _toB, inserted) => {
    const lines = [...inserted.iterLines()];
    let pos = fromB;
    lines.forEach((line, i) => {
      for (const m of line.matchAll(/\r\n|\r|\n/g)) {
        const at = pos + (m.index ?? 0);
        // In an LF document a CR before a real break is the rest of a CRLF, in a CR document an LF after one.
        const rest =
          (separator === "\n" && m[0] === "\r" && at + 1 === pos + line.length && i < lines.length - 1) ||
          (separator === "\r" && m[0] === "\n" && at === pos && i > 0);
        fixes.push({ from: at, to: at + m[0].length, insert: rest ? "" : separator });
      }
      pos += line.length + 1;
    });
  });
  return fixes.length ? [tr, { changes: fixes, sequential: true }] : tr;
});

/**
 * Characters that take no room on screen are drawn as a marked placeholder
 * that names their code point, in both views: control characters, the format
 * characters of Unicode, among them the zero-width and the bidirectional
 * controls, and the line and paragraph separators. A line break of the
 * minority kind in a mixed file stays inside a line and is one of them.
 */
const invisibleCharacters = highlightSpecialChars({
  addSpecialChars: /\p{Cf}/gu,
  render(code, _description, placeholder) {
    const span = document.createElement("span");
    span.className = "cm-specialChar";
    span.textContent = placeholder;
    const point = `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
    span.title = code === 10 ? t("editor.lineEndInLine", { kind: "LF", point }) : code === 13 ? t("editor.lineEndInLine", { kind: "CR", point }) : t("editor.invisible", { point });
    span.setAttribute("aria-label", span.title);
    return span;
  },
});

/** Whether text, not only markup, follows a position on its line. @param {EditorState} state @param {number} pos */
const textFollows = (state, pos) => /\S/.test(state.sliceDoc(pos, state.doc.lineAt(pos).to).replace(/<[^>]*>/g, ""));

/**
 * The input handler of the XML package that completes end tags, which the
 * bundle does not export. It is the one part of the support that is shared by
 * every call with completion on and is missing without it; the other parts are
 * made anew on each call. Should a later package change that, the editor does
 * not start, rather than complete tags in some other way.
 */
const packageEndTags = (() => {
  const on = /** @type {any[]} */ (xml({ autoCloseTags: true }).support);
  const again = new Set(/** @type {any[]} */ (xml({ autoCloseTags: true }).support));
  const off = new Set(/** @type {any[]} */ (xml({ autoCloseTags: false }).support));
  const found = on.filter((part) => again.has(part) && !off.has(part));
  if (found.length !== 1) throw new Error("The end tag completion of @codemirror/lang-xml was not found.");
  return found[0];
})();

const END_TAG = /^<\/[^\s<>/]+>$/;

/**
 * The end tags the editor completed, as their positions follow the edits;
 * `slash` marks one completed for a typed "</", whose "</" the person typed.
 * An end tag the person typed whole is never among them.
 */
const completedEndTags = StateField.define({
  create: () => /** @type {{ from: number, to: number, slash?: boolean }[]} */ ([]),
  update(tags, tr) {
    if (!tr.docChanged) return tags;
    const kept = tags
      .map((t) => ({ ...t, from: tr.changes.mapPos(t.from, 1), to: tr.changes.mapPos(t.to, -1) }))
      .filter((t) => END_TAG.test(tr.newDoc.sliceString(t.from, t.to)));
    if (tr.isUserEvent("input.complete")) {
      tr.changes.iterChanges((_fromA, _toA, from, to, inserted) => {
        if (END_TAG.test(inserted.toString())) kept.push({ from, to });
        else if (END_TAG.test(tr.newDoc.sliceString(from - 2, to))) kept.push({ from: from - 2, to, slash: true });
      });
    }
    return kept;
  },
});

// A person who types by hand the end tag the editor completed right after the
// caret steps over it, as over a closing bracket: the ">" that ends the typed
// end tag takes the typed characters back and puts the caret behind the
// completed one, so the text holds it once. A person who goes on typing a name
// and ">" right behind the end tag completed for a typed "</" typed the end tag
// key by key: the typed name takes the place of the completed one, so the text
// holds the end tag as typed. Another end tag is written as typed.
const stepOverEndTag = EditorView.inputHandler.of((view, from, to, text) => {
  const { state } = view;
  if (text !== ">" || from !== to || state.selection.ranges.length > 1) return false;
  const after = state.field(completedEndTags).find((t) => t.slash && t.to < from && /^[^\s<>/]+$/.test(state.sliceDoc(t.to, from)));
  if (after) {
    const name = state.sliceDoc(after.to, from);
    const start = after.from + 2;
    view.dispatch({ changes: { from: start, to: from, insert: `${name}>` }, selection: { anchor: start + name.length + 1 }, userEvent: "input.type", scrollIntoView: true });
    return true;
  }
  const tag = state.field(completedEndTags).find((t) => t.from === from);
  const typed = tag && /<\/([^\s<>/]+)\s*$/.exec(state.sliceDoc(state.doc.lineAt(from).from, from));
  if (!tag || !typed || state.sliceDoc(tag.from, tag.to) !== `</${typed[1]}>`) return false;
  view.dispatch({ changes: { from: from - typed[0].length, to: from }, selection: { anchor: tag.to - typed[0].length }, userEvent: "input.type", scrollIntoView: true });
  return true;
});

// A typed ">" that ends a start tag, or a typed "</", is completed by the end
// tag of the element, but only where no text follows on the line: there the
// person may mean to enclose that text, and an end tag before it would leave
// it outside. The package adds the end tag as a transaction of its own, which
// history keeps as an undo step of its own. Paste and text inserted as one
// block never reach it, since it answers single characters only. It belongs
// to the XML view alone; the text view has no tags to type.
const endTags = [
  completedEndTags,
  stepOverEndTag,
  EditorView.inputHandler.of((view, _from, _to, text, insert) => {
    if (text !== ">" && text !== "/") return false;
    if (!view.state.selection.ranges.some((r) => textFollows(view.state, r.to))) return false;
    view.dispatch(insert());
    return true;
  }),
  packageEndTags,
];

/** What the XML view shows besides the text: gutters, the active line, the hanging indent and syntax colours. */
const xmlGutters = [lineNumbers(), foldGutter(), lintGutter(), highlightActiveLineGutter(), highlightActiveLine(), hangingIndent, syntaxHighlighting(highlight)];

/**
 * @typedef {{ message: string, line: number, column: number, severity?: "error" | "warning" }} Problem
 * @param {HTMLElement} parent
 * @param {{ elements: any[], keys: { key: string, run: () => boolean }[], onChange: (changes: import("../vendor/codemirror/codemirror.js").ChangeSet, before: import("../vendor/codemirror/codemirror.js").Text, stepped: boolean) => void, onCaret: (offset: number) => void, onZoom: (percent: number) => void, onScroll: () => void, onPointerSelect: () => void, completeEndTags?: boolean, fold?: string[] | null, foldExtraTargets?: any, onFoldRefuse?: (message: string) => void, pageBreak?: string, extensions?: any[] }} options
 *   `onChange` is told the changes, the text before them and whether an undo or redo made them;
 *   `completeEndTags` false makes the XML view write exactly the typed characters, without the end tags of endTags;
 *   `fold` names the attributes the XML view folds into a marker on their element;
 *   `onFoldRefuse` hears why an edit that would remove a folded attribute was refused;
 *   `pageBreak` names the page-break element tracked incrementally for page lookup
 */
export function createEditor(parent, { elements, keys, onChange, onCaret, onZoom, onScroll, onPointerSelect, completeEndTags = true, fold = null, foldExtraTargets = undefined, onFoldRefuse = () => {}, pageBreak = "pb", extensions = [] }) {
  // What the XML view shows and does besides the text, set once by the edition.
  const folds = fold?.length ? foldedIds(fold, onFoldRefuse, t("view.idsRefused"), { extraTargets: foldExtraTargets }) : null;
  const xmlChrome = [...(completeEndTags ? [endTags] : []), xmlGutters, ...(folds ? [folds.extension] : [])];
  const pages = StateField.define({
    create: (state) => pageStarts(state.doc.toString(), pageBreak),
    update: (starts, tr) => (tr.docChanged ? mapPageStarts(starts, tr.changes, tr.newDoc, pageBreak) : starts),
  });
  const wrapping = new Compartment();
  const fontSize = new Compartment();
  const undoing = new Compartment();
  // XML chrome or the text view; both work on the same state and history.
  const presentation = new Compartment();
  /** @type {any} */
  let shown = xmlChrome;
  let zoom = 100;
  // Letters are prose, so long lines wrap by default and nothing hides at the right edge.
  let wrapped = true;
  // Whether editor lines match XML lines 1:1 (no mixed endings and no bare CR).
  let sameLines = true;
  /** Number of underlined diagnostics currently displayed in the state. */
  let underlined = 0;

  const sizeTheme = (/** @type {number} */ percent) =>
    EditorView.theme({ "&": { fontSize: `${(0.9 * percent) / 100}rem` } });

  /** The turn of the event loop after which a released pointer opens the menu. */
  let released = 0;

  /**
   * A fresh state per document, so undo history and diagnostics never reach
   * across documents; the view settings carry over.
   * @param {string} doc @param {string} separator
   */
  const stateFor = (doc, separator) =>
    EditorState.create({
      doc,
      extensions: [
        undoing.of(history()),
        drawSelection(),
        bracketMatching(),
        // Typing writes the typed characters, and in the XML view the end tag of a
        // new element where no text follows (endTags) unless the edition switches
        // that off; no extension closes a bracket
        // or reindents a line. The list of suggestions opens with no entry chosen,
        // so Enter stays a line break until the person picks one.
        autocompletion({ selectOnOpen: false }),
        highlightSelectionMatches(),
        pages,
        chrome,
        phrases(),
        xml({ elements, autoCloseTags: false }),
        EditorState.tabSize.of(2),
        // The document keeps the line endings of the opened file, so saving changes
        // no byte the user did not edit, whatever platform the file came from.
        EditorState.lineSeparator.of(separator),
        sameLineBreaks,
        invisibleCharacters,
        wrapping.of(wrapped ? EditorView.lineWrapping : []),
        fontSize.of(sizeTheme(zoom)),
        // Application commands first, so they win over defaults with the same key.
        keymap.of(keys),
        presentation.of(shown),
        extensions,
        keymap.of([
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          redoAgain,
          ...foldKeymap,
          ...completionKeymap,
          indentWithTab,
        ]),
        EditorView.contentAttributes.of({ "aria-label": t("view.source"), spellcheck: "false" }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) onChange(u.changes, u.startState.doc, u.transactions.some((tr) => tr.isUserEvent("undo") || tr.isUserEvent("redo")));
          if (u.selectionSet || u.docChanged) onCaret(u.state.selection.main.head);
        }),
        // Ctrl + mouse wheel zooms the code only, not the page.
        EditorView.domEventHandlers({
          // The action menu follows a selection made with the pointer, not
          // every selection change (search, undo, keyboard movement).
          mouseup() {
            clearTimeout(released);
            released = setTimeout(onPointerSelect, 0);
            return false;
          },
          wheel(event) {
            if (!event.ctrlKey) return false;
            event.preventDefault();
            api.zoomBy(event.deltaY < 0 ? 1 : -1);
            return true;
          },
        }),
      ],
    });

  const view = new EditorView({ parent, state: stateFor("", "\n") });

  // A key pressed at once after the click can be handled before the timer. The selection then
  // belongs to the key, as when F8 leads to a proposal, and no menu may open on it.
  window.addEventListener("keydown", (e) => {
    if (!["Control", "Shift", "Alt", "Meta"].includes(e.key)) clearTimeout(released);
  }, true);

  // Scroll events do not bubble, so they are taken from the scroll container.
  view.scrollDOM.addEventListener("scroll", onScroll, { passive: true });

  // What opens below the text takes room from it; a caret that was in view stays in view.
  let height = view.scrollDOM.clientHeight;
  new ResizeObserver(() => {
    const before = height;
    height = view.scrollDOM.clientHeight;
    if (!before || height >= before) return;
    const { head } = view.state.selection.main;
    const caret = view.coordsAtPos(head);
    const { top } = view.scrollDOM.getBoundingClientRect();
    if (caret && caret.top >= top && caret.bottom <= top + before && caret.bottom > top + height) view.dispatch({ effects: EditorView.scrollIntoView(head, { y: "end", yMargin: view.defaultLineHeight }) });
  }).observe(view.scrollDOM);

  /**
   * Maps the line and column of a parser or the conflict scan to a document
   * position. Both count CRLF, CR and LF each as one break, while a break of
   * the minority kind in a mixed file sits inside an editor line, so lines are
   * counted in the text rather than taken from the editor.
   * @param {number} line @param {number} column @param {number[]} [starts] from lineStarts()
   */
  const posOf = (line, column, starts) => {
    if (sameLines && !starts) {
      const l = view.state.doc.line(Math.min(Math.max(line, 1), view.state.doc.lines));
      return Math.min(l.to, l.from + Math.max(column - 1, 0));
    }
    const list = starts ?? lineStarts();
    const i = Math.min(Math.max(line, 1), list.length) - 1;
    const end = i + 1 < list.length ? list[i + 1] : view.state.doc.length;
    const text = view.state.doc.sliceString(list[i], end);
    const breakLength = /(\r\n|\r|\n)$/.exec(text)?.[0].length ?? 0;
    return Math.min(end - breakLength, list[i] + Math.max(column - 1, 0));
  };
  /** Document positions where each line begins, counted as XML counts lines. */
  const lineStarts = () => {
    const starts = [0];
    for (const m of view.state.doc.toString().matchAll(/\r\n|\r|\n/g)) starts.push((m.index ?? 0) + m[0].length);
    return starts;
  };

  /**
   * The line and column of document positions as posOf reads them, the
   * inverse of posOf for a whole list.
   * @param {number[]} positions
   */
  const placesOf = (positions) => {
    if (sameLines) {
      return positions.map((pos) => {
        const l = view.state.doc.lineAt(pos);
        return { line: l.number, column: pos - l.from + 1 };
      });
    }
    const starts = positions.length ? lineStarts() : [];
    return positions.map((pos) => {
      let lo = 0;
      let hi = starts.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (starts[mid] <= pos) lo = mid + 1;
        else hi = mid;
      }
      return { line: lo, column: pos - starts[lo - 1] + 1 };
    });
  };

  const api = {
    view,
    placesOf,
    // The text as saved: sliceDoc joins lines with the configured separator,
    // where doc.toString() would always use LF.
    get text() {
      return view.state.sliceDoc();
    },
    /**
     * A part of the document with LF breaks, so string offsets in it are
     * document positions, in which a line break counts as one character
     * whatever the separator. Inserted text gets the separator back from
     * sameLineBreaks.
     * @param {number} from @param {number} to
     */
    slice(from, to) {
      return view.state.doc.sliceString(from, to);
    },
    /** The text with LF breaks, whose string offsets equal document positions. */
    docText() {
      return view.state.doc.toString();
    },
    /** @param {number} from @param {number} to */
    select(from, to) {
      // The head sits at the start, so the start of the selection is what scrolls into view.
      view.dispatch({ selection: { anchor: to, head: from }, effects: EditorView.scrollIntoView(from, { y: "center", x: "nearest", xMargin: 48 }) });
      view.focus();
    },
    /** Screen rectangle of the selection start, or null when it is scrolled out of the editor or the window. */
    selectionCoords() {
      const { from, to } = view.state.selection.main;
      const start = view.coordsAtPos(from);
      const end = view.coordsAtPos(to) ?? start;
      const box = view.scrollDOM.getBoundingClientRect();
      if (!start || start.bottom < Math.max(box.top, 0) || start.top > Math.min(box.bottom, window.innerHeight)) return null;
      return { left: start.left, top: start.top, bottom: end.bottom };
    },
    /** Scrolls the start of the selection into view, the editor and the page around it, without moving the selection. */
    revealSelection() {
      view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.from, { y: "center" }) });
    },
    /** Puts the caret at a position and scrolls it to the top, without taking the focus. @param {number} pos */
    showPage(pos) {
      view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: "start", yMargin: 0 }) });
    },
    /**
     * Shows another document in a fresh state: undo cannot bring back the
     * previous document under the new one's name. The separator is the
     * majority line ending, and every line ending stays as it is in the text.
     * @param {string} text
     * @returns {ReturnType<typeof lineEndings>}
     */
    setText(text) {
      const endings = lineEndings(text);
      sameLines = !endings.mixed && !endings.cr;
      view.setState(stateFor(text, endings.separator));
      underlined = 0;
      view.scrollDOM.scrollTop = 0;
      return endings;
    },
    /** @param {Problem[]} problems */
    setProblems(problems) {
      const placed = problems.filter((p) => p.line > 0);
      if (!placed.length && !underlined) return;
      const starts = placed.length && !sameLines ? lineStarts() : undefined;
      const diagnostics = placed.map((p) => {
        const at = posOf(p.line, p.column, starts);
        const line = view.state.doc.lineAt(at);
        // A position after the last character of its line has nothing to
        // underline there, so the mark takes that character.
        const from = at === line.to && line.length ? at - 1 : at;
        // Underline to the end of the line when the position is a point.
        const to = from < line.to ? line.to : Math.min(from + 1, view.state.doc.length);
        return { from, to, severity: p.severity ?? "error", message: p.message };
      });
      view.dispatch(setDiagnostics(view.state, diagnostics));
      underlined = diagnostics.length;
    },
    /** @param {number} line @param {number} column */
    jumpTo(line, column) {
      const pos = posOf(line, column);
      view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: "center" }) });
      view.focus();
    },
    selection() {
      const { from, to } = view.state.selection.main;
      return { from, to, text: view.state.doc.sliceString(from, to) };
    },
    /**
     * An edit of the application, such as an annotation. The caret goes after
     * the inserted text, counted in the new document, where a line break is one
     * position whatever the separator.
     * @param {number} from @param {number} to @param {string} insert
     */
    replace(from, to, insert) {
      api.apply([{ from, to, insert }]);
    },
    /**
     * Point changes of the application to the same starting state, as one
     * undo step, with the caret after the last of them.
     * @param {{ from: number, to: number, insert: string }[]} list
     * @param {readonly import("../vendor/codemirror/codemirror.js").StateEffect<any>[]} [effects] carried by the same transaction, such as the proposal it decides
     */
    apply(list, effects = []) {
      const changes = view.state.changes(list);
      view.dispatch({ changes, effects, selection: { anchor: changes.mapPos(Math.max(...list.map((c) => c.to)), 1) }, userEvent: APP_EDIT });
      view.focus();
    },
    /**
     * The text an application edit would leave, as saving would write it,
     * without applying it, and the step that applies exactly that edit as one
     * undo step. Applying fails only when the text changed in between; a
     * selection or focus change between planning and applying does not
     * count, and the person's selection is kept, mapped through the edit.
     * @param {{ from: number, to: number, insert: string }[]} list
     * @param {readonly import("../vendor/codemirror/codemirror.js").StateEffect<any>[]} [effects] carried by the same transaction, such as the proposal it decides
     */
    plan(list, effects = []) {
      const start = view.state;
      const tr = start.update({ changes: list, effects, userEvent: APP_EDIT });
      return {
        text: tr.state.sliceDoc(),
        apply() {
          if (view.state === start) view.dispatch(tr);
          else if (sameDoc(view.state.doc, start.doc)) view.dispatch({ changes: tr.changes, effects, userEvent: APP_EDIT });
          else throw new Error(t("editor.changedBefore"));
        },
      };
    },
    /** A text of the editor with changes, as the saved one after a step wrote the file. @param {any} doc @param {{ from: number, to: number, insert: string }[]} list */
    changedDoc: (doc, list) => ChangeSet.of(list, doc.length).apply(doc),
    /** Lets the undo history begin anew, where an earlier step would bring back what the files no longer hold. */
    forgetHistory() {
      view.dispatch({ effects: undoing.reconfigure([]) });
      view.dispatch({ effects: undoing.reconfigure(history()) });
    },
    /** @param {number} direction +1 larger, -1 smaller, 0 reset */
    zoomBy(direction) {
      const i = ZOOM_STEPS.indexOf(zoom);
      zoom = direction === 0 ? 100 : ZOOM_STEPS[Math.min(Math.max(i + direction, 0), ZOOM_STEPS.length - 1)];
      view.dispatch({ effects: fontSize.reconfigure(sizeTheme(zoom)) });
      onZoom(zoom);
    },
    get state() {
      return view.state;
    },
    get doc() {
      return view.state.doc;
    },
    /** Page-break start offsets tracked incrementally in the state. */
    pageStarts() {
      return view.state.field(pages);
    },
    /** 0-based page index at a document offset. @param {number} offset */
    pageAt(offset) {
      return pageIndexAt(view.state.field(pages), offset);
    },
    /**
     * Shows the XML chrome (null) or another presentation such as the text
     * view, on the same state: text, selection and undo history stay. With
     * `reveal`, scrolls (and optionally updates selection) in the same dispatch.
     * @param {any} extension
     * @param {number | { pos?: number, selection?: { anchor: number, head?: number } }} [reveal]
     */
    present(extension, reveal) {
      shown = extension ?? xmlChrome;
      /** @type {import("../vendor/codemirror/codemirror.js").StateEffect<any>[]} */
      const effects = [presentation.reconfigure(shown)];
      /** @type {import("../vendor/codemirror/codemirror.js").TransactionSpec} */
      const spec = { effects };
      if (typeof reveal === "number") {
        effects.push(EditorView.scrollIntoView(reveal, { y: "center" }));
      } else if (reveal && typeof reveal === "object") {
        if (reveal.selection) spec.selection = reveal.selection;
        const at = reveal.pos ?? reveal.selection?.head ?? reveal.selection?.anchor;
        if (typeof at === "number") effects.push(EditorView.scrollIntoView(at, { y: "center" }));
      }
      view.dispatch(spec);
    },
    /**
     * A transaction of the application; one that changes the text counts as an
     * application edit, which the text view lets pass.
     * @param {import("../vendor/codemirror/codemirror.js").TransactionSpec} spec
     */
    dispatch(spec) {
      view.dispatch(spec.changes && !spec.userEvent ? { ...spec, userEvent: APP_EDIT } : spec);
    },
    /** The document position at the top of the visible text. */
    topPos() {
      const box = view.scrollDOM.getBoundingClientRect();
      return view.posAtCoords({ x: box.left + box.width / 2, y: box.top + 8 }, false);
    },
    /** Scrolls the caret to the middle of the pane. */
    reveal() {
      view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: "center" }) });
    },
    /** @param {number} pos */
    coordsAt(pos) {
      return view.coordsAtPos(pos);
    },
    /** Whether the XML view folds attributes at all. */
    get folds() {
      return !!folds;
    },
    /** Shows or folds the folded attributes, and says whether they show now. */
    toggleIds() {
      if (!folds) return false;
      folds.show(view, !folds.shown);
      return folds.shown;
    },
    toggleWrap() {
      wrapped = !wrapped;
      view.dispatch({ effects: wrapping.reconfigure(wrapped ? EditorView.lineWrapping : []) });
      return wrapped;
    },
    focus() {
      view.focus();
    },
  };
  return api;
}

/** How the XML source looks, for a view of another file beside the editor, such as a companion document. */
export const sourceLook = () => [syntaxHighlighting(highlight), chrome, invisibleCharacters, phrases()];
