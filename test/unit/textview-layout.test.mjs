// The manuscript layout of the text view: line numbers that restart at page
// and column breaks and skip header lines, the label of a header line, the
// divider of a column break and place labels from attributes, all set by
// keys of the slot textView. Numbers and labels are not text of the
// document, so the caret and the guard work as without them.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkEdition, withDefaults } from "../../docs/core/js/edition-check.js";
import { textView } from "../../docs/core/js/textview.js";
import { EditorSelection, EditorState, keymap } from "../../docs/core/vendor/codemirror/codemirror.js";
import manuscript from "../editions/manuscript/edition/edition.js";
import images from "../editions/images/edition/edition.js";

const SCHEMA = JSON.parse(readFileSync(new URL("../../docs/core/edition.schema.json", import.meta.url), "utf8"));
const KODEX = readFileSync(new URL("../editions/manuscript/data/kodex.tei.xml", import.meta.url), "utf8");
const hooks = { openWork: () => [], onRefuse: () => {}, onPage: () => {}, onMarkKey: () => {} };

/** @param {any} edition @param {"lines" | "flow"} layout */
function stateWith(edition, layout = "lines", doc = KODEX) {
  const tv = textView(withDefaults(edition).textView, hooks, layout);
  return { tv, state: EditorState.create({ doc, extensions: [tv.extension] }) };
}

/** The widgets the view draws, in document order, with their class, text and position. @param {EditorState} state @param {ReturnType<typeof textView>} tv */
function widgets(state, tv) {
  /** @type {{ cls: string, text: string, at: number, point: boolean }[]} */
  const out = [];
  /** @type {any} */ (tv.info(state)).deco.between(0, state.doc.length, (/** @type {number} */ from, /** @type {number} */ to, /** @type {any} */ d) => {
    const w = d.spec.widget;
    if (w) out.push({ cls: w.cls, text: w.text, at: from, point: from === to });
  });
  return out;
}

/** The labels in the margin, by the text of the line they stand before. @param {EditorState} state @param {ReturnType<typeof textView>} tv */
function margin(state, tv) {
  return widgets(state, tv)
    .filter((w) => w.cls.startsWith("tv-line"))
    .map((w) => `${w.text}|${state.doc.sliceString(w.at, state.doc.lineAt(w.at).to).replace(/<[^>]*>/g, "").trim()}`);
}

test("the manuscript edition passes the slot check, and a place label with an unknown place is named", () => {
  assert.deepEqual(checkEdition(manuscript, SCHEMA), []);
  const wrong = checkEdition({ ...manuscript, textView: { ...manuscript.textView, placeLabels: { page: "fol. {folio}" } } }, SCHEMA);
  assert.deepEqual(wrong.map((p) => p.slot), ["textView.placeLabels.page"]);
  const restart = checkEdition({ ...manuscript, textView: { ...manuscript.textView, lineNumbers: { restartAt: ["chapter"] } } }, SCHEMA);
  assert.deepEqual(restart.map((p) => p.slot), ["textView.lineNumbers.restartAt[0]"]);
});

test("line numbers restart at every page and column break, and a header line carries its label instead of a number", () => {
  const { state, tv } = stateWith(manuscript);
  assert.deepEqual(margin(state, tv), [
    "Kopfzeile|VORREDE",
    "1|Hier hebt die erste Zeile an",
    "2|und hier steht die zweite",
    "3|bis zum Ende der Spalte",
    "1|wo die zweite Spalte beginnt",
    "2|und neu gezählt wird.",
    "1|Auf der Rückseite zählt",
    "2|es wieder von eins.",
  ]);
  const header = widgets(state, tv).find((w) => w.text === "Kopfzeile");
  assert.equal(header?.cls, "tv-line tv-line-header");
});

test("page and column breaks are labelled from their attributes and the sequence of columns within a page", () => {
  const { state, tv } = stateWith(manuscript);
  const places = widgets(state, tv).filter((w) => w.cls === "tv-page" || w.cls === "tv-column").map((w) => `${w.cls} ${w.text}`);
  assert.deepEqual(places, ["tv-page fol. 1r", "tv-column fol. 1r a", "tv-column fol. 1r b", "tv-page fol. 1v", "tv-column fol. 1v a"]);
});

test("the numbering runs through the document without restart points, and counts header lines without a header test", () => {
  const through = { ...manuscript, textView: { columnBreak: "cb", lineNumbers: {} } };
  const { state, tv } = stateWith(through);
  assert.deepEqual(
    margin(state, tv).map((m) => m.split("|")[0]),
    ["1", "2", "3", "4", "5", "6", "7", "8"],
  );
  const pages = { ...manuscript, textView: { ...manuscript.textView, lineNumbers: { restartAt: ["page"] } } };
  const paged = stateWith(pages);
  assert.deepEqual(margin(paged.state, paged.tv).map((m) => m.split("|")[0]), ["Kopfzeile", "1", "2", "3", "4", "5", "1", "2"]);
});

test("the flowing layout draws no line numbers, and the column divider stands as the page divider does", () => {
  const { state, tv } = stateWith(manuscript, "flow");
  const all = widgets(state, tv);
  assert.equal(all.filter((w) => w.cls.startsWith("tv-line")).length, 0);
  assert.equal(all.filter((w) => w.cls === "tv-column").length, 3);
});

test("without the keys the view draws no numbers, no column labels and the page labels of the core", () => {
  for (const layout of /** @type {const} */ (["lines", "flow"])) {
    const { state, tv } = stateWith(images, layout);
    const all = widgets(state, tv);
    assert.equal(all.filter((w) => w.cls.startsWith("tv-line") || w.cls === "tv-column").length, 0, layout);
    assert.deepEqual(all.filter((w) => w.cls === "tv-page").map((w) => w.text), ["Seite 1r", "Seite 1v"], layout);
  }
});

test("numbers and labels are not text: the drawn text holds no number, and typing at the start of a numbered line writes before its first character", () => {
  const { state, tv } = stateWith(manuscript);
  const drawn = tv.drawn(state);
  assert.ok(!/\b[123]\b/.test(drawn.replace(/[^]*/g, "")), "no line number is drawn text");
  assert.ok(!drawn.includes("Kopfzeile"));
  const at = KODEX.indexOf("und hier steht");
  // A click in the margin of the line lands on the hidden markup before the text; the caret rests at the text.
  const lineStart = state.doc.lineAt(at).from;
  const placed = state.update({ selection: EditorSelection.cursor(lineStart), userEvent: "select" }).state;
  assert.equal(placed.selection.main.head, at);
  const typed = placed.update({ changes: { from: at, insert: "X" }, selection: EditorSelection.cursor(at + 1), userEvent: "input.type" }).state;
  assert.ok(typed.doc.toString().includes("<lb/>Xund hier steht"));
  // Deleting the line break before a numbered line joins it to the line before, and the numbers follow.
  const back = typed.update({ changes: { from: at - "<lb/>".length - "\n        ".length, to: at }, userEvent: "delete.backward" }).state;
  assert.ok(back.doc.toString().includes("Zeile anXund hier steht"));
  assert.deepEqual(margin(back, tv).slice(1, 3), ["1|Hier hebt die erste Zeile anXund hier steht die zweite", "2|bis zum Ende der Spalte"]);
});

test("a selection that holds a column break may be deleted as one holding a page break may", () => {
  const { state } = stateWith(manuscript);
  const from = KODEX.indexOf("Spalte\n") + 2;
  const to = KODEX.indexOf("wo die") + 2;
  const next = state.update({ changes: { from, to }, selection: EditorSelection.cursor(from), userEvent: "delete.selection" }).state;
  assert.equal(next.doc.toString(), KODEX.slice(0, from) + KODEX.slice(to));
});

test("line numbers leave the hidden ranges, the empty lines and the walls as they are, also on empty lines and around a block end", () => {
  const doc = KODEX.replace("<lb/>und hier steht", "<lb/>\n        <lb/>und hier steht").replace("<lb/>und neu gezählt wird.", "<lb/>und neu gezählt wird.<lb/>");
  const numbered = stateWith(manuscript, "lines", doc);
  const plain = stateWith({ ...manuscript, textView: { columnBreak: "cb", placeLabels: manuscript.textView.placeLabels } }, "lines", doc);
  const a = /** @type {any} */ (numbered.tv.info(numbered.state));
  const b = /** @type {any} */ (plain.tv.info(plain.state));
  for (const key of ["hidden", "emptyLines", "gaps", "starts"]) assert.deepEqual(a[key], b[key], key);
  assert.deepEqual(margin(numbered.state, numbered.tv).map((m) => m.split("|")[0]), ["Kopfzeile", "1", "2", "3", "4", "1", "2", "3", "1", "2"]);
  // Each number stands where it is drawn: at the edge of a hidden range or a widget, never inside one.
  const points = widgets(numbered.state, numbered.tv).filter((w) => w.cls.startsWith("tv-line"));
  const replaced = [];
  a.deco.between(0, doc.length, (/** @type {number} */ from, /** @type {number} */ to, /** @type {any} */ d) => {
    if (to > from && !d.spec.widget?.cls?.startsWith("tv-line")) replaced.push([from, to]);
  });
  for (const p of points) assert.ok(!replaced.some(([from, to]) => from < p.at && p.at < to), `the number ${p.text} at ${p.at} is drawn`);
});

/** A body in the codex in place of its own. @param {string} body */
const withBody = (body) => KODEX.replace(/<body>[\s\S]*<\/body>/, `<body>\n${body}\n    </body>`);

test("a line next to a table keeps its number, and a line break inside a cell is no numbered line", () => {
  const doc = withBody("<p>\n<lb/>zwei</p>\n<table><row><cell>a<lb/>b</cell></row></table>\n<p>\n<lb/>drei\n<lb/>vier</p>");
  const { state, tv } = stateWith({ ...manuscript, textView: { lineNumbers: {} } }, "lines", doc);
  assert.deepEqual(margin(state, tv), ["1|zwei", "2|drei", "3|vier"]);
});

test("a line break between a page and a column break is a line of its own, where the caret rests and its number stands", () => {
  const doc = withBody('<p>\n<lb/>eins\n<pb n="2"/>\n<lb/>\n<cb/>\n<lb/>drei</p>');
  const { state, tv } = stateWith({ ...manuscript, textView: { columnBreak: "cb", lineNumbers: {} } }, "lines", doc);
  const built = /** @type {any} */ (tv.info(state));
  const between = doc.indexOf("<lb/>\n<cb/>") + "<lb/>".length;
  assert.ok(built.emptyLines.some((/** @type {any} */ e) => e.at === between), "the line break before the column break is an empty line to type on");
  const numbers = widgets(state, tv).filter((w) => w.cls === "tv-line");
  assert.deepEqual(numbers.map((w) => w.text), ["1", "2", "3"]);
  assert.equal(numbers[1].at, between);
  // Without the keys the same line break between two page breaks is a line of its own as well.
  const pages = stateWith(images, "lines", doc.replace("<cb/>", '<pb n="3"/>'));
  assert.ok(/** @type {any} */ (pages.tv.info(pages.state)).emptyLines.some((/** @type {any} */ e) => e.at === between));
});

test("a place label that comes out empty, and a column past the alphabet, keep a label", () => {
  const cols = Array.from({ length: 27 }, () => "<cb/>").join("\n");
  const doc = withBody(`<pb/>\n${cols}\n<p>x</p>`);
  const { state, tv } = stateWith({ ...manuscript, textView: { columnBreak: "cb", placeLabels: { page: "{n}", column: "{column}" } } }, "lines", doc);
  const labels = widgets(state, tv).filter((w) => w.cls === "tv-page" || w.cls === "tv-column").map((w) => w.text);
  assert.equal(labels[0], "Seite");
  assert.deepEqual(labels.slice(-2), ["z", "27"]);
});

test("a mark over a line break is drawn in pieces at the line number, so the number stands outside the mark", () => {
  const doc = KODEX.replace("<lb/>und hier steht die zweite", "<lb/>und <add>hier\n        <lb/>steht</add> die zweite");
  const { state, tv } = stateWith(manuscript, "lines", doc);
  const number = widgets(state, tv).find((w) => w.cls === "tv-line" && w.text === "3");
  /** @type {[number, number][]} */
  const marks = [];
  /** @type {any} */ (tv.info(state)).deco.between(0, doc.length, (/** @type {number} */ from, /** @type {number} */ to, /** @type {any} */ d) => {
    if (d.spec.class?.startsWith("tv-mark")) marks.push([from, to]);
  });
  assert.equal(marks.length, 2);
  assert.ok(number && marks.every(([from, to]) => !(from < number.at && number.at < to)));
});

test("mid-manuscript-line block tags under numbered lines do not inject spurious visual line breaks", () => {
  const doc = withBody('<l><lb/>Erster Teil </l><l>zweiter Teil</l>\n<l><lb/>Nächste Zeile</l>');
  const { state, tv } = stateWith({ ...manuscript, textView: { blocks: ["p", "l", "head"], lineNumbers: {} } }, "lines", doc);
  const drawnLines = tv.drawn(state).trim().split("\n");
  assert.equal(drawnLines.length, 2, "two manuscript lines, no mid-line break at </l><l>");
  assert.ok(drawnLines[0].includes("Erster Teil") && drawnLines[0].includes("zweiter Teil"), drawnLines[0]);
  assert.ok(drawnLines[1].includes("Nächste Zeile"), drawnLines[1]);
});

test("inside a word element, layout whitespace is hidden without inserting tv-space", () => {
  const doc = withBody('<p><lb/><w>vor\n    her</w>\n  <w>wort</w></p>');
  const cfg = { ...withDefaults(manuscript).textView, words: { element: "w", punctuation: "pc" } };
  const tv = textView(cfg, hooks, "lines");
  const state = EditorState.create({ doc, extensions: [tv.extension] });
  assert.equal(tv.drawn(state).trim(), "vorher wort");
});

test("inside a word element, spaces before a newline around child tags are treated as layout whitespace", () => {
  const doc = withBody('<p><lb/><w>sein<choice>       \n         <abbr>e</abbr><expan>en</expan></choice></w> <w>wort</w></p>');
  const cfg = { ...withDefaults(manuscript).textView, words: { element: "w", punctuation: "pc" } };
  const tv = textView(cfg, hooks, "lines");
  const state = EditorState.create({ doc, extensions: [tv.extension] });
  assert.equal(tv.drawn(state).trim(), "seineen wort");

  // Outside a word element, a trailing space before a newline stays visible.
  const outsideDoc = withBody('<p><lb/><w>eins</w> \n  <w>zwei</w></p>');
  const outsideState = EditorState.create({ doc: outsideDoc, extensions: [tv.extension] });
  assert.equal(tv.drawn(outsideState).trim(), "eins  zwei");
});

test("selectLine resolves the word at head first (word spanning lb) and excludes wrapper tags before the first token", () => {
  const doc = withBody('<p><lb n="1"/><hi><w xml:id="w1">eins</w></hi> <w xml:id="w2">vor<lb n="2" break="no"/>her</w> <w xml:id="w3">zwei</w><lb n="3"/><w xml:id="w4">drei</w></p>');
  const cfg = { ...withDefaults(manuscript).textView, lineNumbers: {}, words: { element: "w", punctuation: "pc" } };
  const tv = textView(cfg, hooks, "lines");
  const state = EditorState.create({ doc, extensions: [tv.extension] });
  const her = doc.indexOf("her</w>") + 1;
  // Find Shift-End keymap handler and run it on a minimal EditorView-like object.
  let chosen = null;
  const view = {
    state: state.update({ selection: EditorSelection.cursor(her) }).state,
    dispatch(/** @type {any} */ spec) {
      chosen = spec.selection;
    },
  };
  const shiftEnd = state.facet(keymap).flat().find((b) => b?.key === "Shift-End");
  assert.ok(shiftEnd);
  assert.equal(/** @type {any} */ (shiftEnd).run(view), true);
  assert.ok(chosen);
  assert.equal(doc.slice(chosen.from, chosen.to), '<w xml:id="w1">eins</w></hi> <w xml:id="w2">vor<lb n="2" break="no"/>her</w>');
});

test("editing <pb n=\"1r\"/> in flow layout updates subsequent column divider labels past checkpoints", () => {
  const filler = Array.from({ length: 40 }, (_, i) => `<p>Absatz ${i + 1} mit weiterem Text zur Erzeugung von Checkpoints im Dokument.</p>`).join("\n");
  const doc = withBody(`${filler}\n<pb n="1r"/>\n${filler}\n<cb/>\n<p>Spaltentext</p>`);
  const { state, tv } = stateWith(manuscript, "flow", doc);
  const colsBefore = widgets(state, tv).filter((w) => w.cls === "tv-column").map((w) => w.text);
  assert.deepEqual(colsBefore, ["fol. 1r a"]);

  const nPos = doc.indexOf('n="1r"') + 3;
  const updated = state.update({ changes: { from: nPos, to: nPos + 2, insert: "2r" }, userEvent: "app" }).state;
  const colsAfter = widgets(updated, tv).filter((w) => w.cls === "tv-column").map((w) => w.text);
  assert.deepEqual(colsAfter, ["fol. 2r a"]);
});
