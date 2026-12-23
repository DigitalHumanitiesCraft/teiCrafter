// TC-VAL-08: the place of a finding in the manuscript, as the text view labels
// it. The places are read in one pass over the text off the main thread, and
// the text view is the measure: at every character it draws, the place read
// here is the page, the column and the line number the view shows there.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { handleRequest } from "../../docs/core/js/check-worker.js";
import { withDefaults } from "../../docs/core/js/edition-check.js";
import { manuscriptPlaces } from "../../docs/core/js/manuscript.js";
import { textView } from "../../docs/core/js/textview.js";
import { EditorState } from "../../docs/core/vendor/codemirror/codemirror.js";
import manuscript from "../editions/manuscript/edition/edition.js";

const KODEX = readFileSync(new URL("../editions/manuscript/data/kodex.tei.xml", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const VIEW = withDefaults(manuscript).textView;
const hooks = { openWork: () => [], onRefuse: () => {}, onPage: () => {}, onMarkKey: () => {} };

/** The line and column of an offset, counted from 1. @param {string} text @param {number} at */
const point = (text, at) => ({ line: text.slice(0, at).split("\n").length, column: at - text.lastIndexOf("\n", at - 1) });
/** The place of the first occurrence of a text, at its exact column. @param {string} text @param {string} words @param {any} [view] */
const placeAt = (text, words, view = VIEW) => {
  assert.ok(text.includes(words), words);
  return manuscriptPlaces(text, view, [point(text, text.indexOf(words))])[0];
};
/** The place of the line on which a text stands, for a finding that names no column. @param {string} text @param {string} words @param {any} [view] */
const placeOfLine = (text, words, view = VIEW) => manuscriptPlaces(text, view, [{ line: point(text, text.indexOf(words)).line, column: 1 }])[0];
/** @param {string} body */
const tei = (body) => `<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><fileDesc/></teiHeader>\n<text>\n<body>\n${body}\n</body></text></TEI>`;

/**
 * What the text view shows at each character it draws: the last page, column
 * and line number drawn before it.
 * @param {string} doc @param {any} textViewSlot
 */
function shown(doc, textViewSlot) {
  const tv = textView(textViewSlot, hooks, "lines");
  const state = EditorState.create({ doc, extensions: [tv.extension] });
  const built = /** @type {any} */ (tv.info(state));
  /** @type {{ at: number, cls: string, text: string }[]} */
  const widgets = [];
  built.deco.between(0, doc.length, (/** @type {number} */ from, /** @type {number} */ _to, /** @type {any} */ d) => {
    const w = d.spec.widget;
    if (w && /^tv-(page|column|line)/.test(w.cls)) widgets.push({ at: from, cls: w.cls, text: w.text });
  });
  // The set of decorations is layered, so it is not read in the order of the text.
  widgets.sort((a, b) => a.at - b.at);
  /** @type {{ at: number, place: string }[]} */
  const out = [];
  let page = "";
  let column = "";
  let line = "";
  let i = 0;
  let h = 0;
  for (let at = built.root.from; at < built.root.to; at++) {
    for (; i < widgets.length && widgets[i].at <= at; i++) {
      const { cls, text } = widgets[i];
      if (cls === "tv-page") [page, column, line] = [text, "", ""];
      else if (cls === "tv-column") [column, line] = [text, ""];
      else line = cls.includes("header") ? text : `Z. ${text}`;
    }
    while (h < built.hidden.length && built.hidden[h].to <= at) h++;
    if ((h < built.hidden.length && built.hidden[h].from <= at) || /\s/.test(doc[at])) continue;
    out.push({ at, place: [column || page, line].filter(Boolean).join(", ") });
  }
  return out;
}

/** Compares the places with the text view at every drawn character. @param {string} doc @param {any} view @param {string} name */
function sameAsView(doc, view, name) {
  const drawn = shown(doc, view);
  assert.ok(drawn.length, name);
  // A finding without a column carries the column 1, so a character at the start of a line is asked for by its line.
  const asked = drawn.map((d) => ({ ...d, ...point(doc, d.at) })).filter((d) => d.column > 1);
  assert.deepEqual(manuscriptPlaces(doc, view, asked), asked.map((d) => d.place), `${name}\n${doc}`);
}

test("TC-VAL-08 the place at every drawn character is the page, column and line number the text view shows there", () => {
  sameAsView(KODEX, VIEW, "the manuscript edition");
  sameAsView(KODEX, { ...VIEW, lineNumbers: {} }, "counted through");
  sameAsView(KODEX, { ...VIEW, lineNumbers: { restartAt: ["page"] }, headerLine: undefined }, "header lines counted");
  sameAsView(KODEX.replaceAll("<lb/>", "<lb></lb>").replaceAll(/<cb ([^>]*)\/>/g, "<cb $1></cb>"), VIEW, "breaks written as pairs");
});

test("TC-VAL-08 places and text view agree on documents put together at random, with breaks in comments, words, marks, header lines and cells", () => {
  const view = { ...VIEW, cells: ["cell"] };
  const words = { element: "w", punctuation: "pc", keep: ["lb"] };
  const pieces = [
    "Text ", "<lb/>", "<lb/>", "\n  <lb/>Zeile", "<lb></lb>", "<cb/>", '<cb n="x"></cb>', '<pb n="2r"/>', '\n<pb n="3 &amp; 4"/>\n<cb/>\n', "<pb/>",
    '<fw ana="header"><lb/>Kopf</fw>', '<fw ana="foot header">\n<lb/>Kopf<lb/>zwei</fw>', "<fw><lb/>Fuß</fw>", "<fw ana='header'></fw>",
    "<!-- <lb/> <pb n='9r'/> -->", "<![CDATA[<lb/>]]>", "<?pi <lb/>?>", "<w>ei<lb/>nes</w>", "<w>wort</w>", "<w/>", "<hi>rot<lb/>e</hi>", "<hi></hi>",
    "</p>\n<p>", "</p><p><lb/>", "<table><row><cell>a<lb/>b</cell><cell/><cell></cell></row></table>", "&amp;", "<lb n='&lt;'/>x",
  ];
  let seed = 7;
  const random = (/** @type {number} */ n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let run = 0; run < 300; run++) {
    const body = Array.from({ length: 4 + random(24) }, () => pieces[random(pieces.length)]).join("");
    sameAsView(tei(`<p>Anfang${body}Ende</p>`), run % 2 ? { ...view, words } : view, `run ${run}`);
  }
});

test("TC-VAL-08 an element stands where its content begins, and a break at the place it opens", () => {
  // The paragraph is written on a line of its own before the line break of its first line.
  const p = KODEX.indexOf("<p>\n        <lb/>Hier");
  assert.equal(manuscriptPlaces(KODEX, VIEW, [{ line: point(KODEX, p).line, column: 1 }])[0], "fol. 1r a, Z. 1");
  assert.equal(placeAt(KODEX, "<p>\n        <lb/>Auf"), "fol. 1v a, Z. 1");
  assert.equal(placeAt(KODEX, '<pb n="1v"'), "fol. 1v");
  assert.equal(placeAt(KODEX, 'facs="#f1v"'), "fol. 1v", "an attribute of the break");
  assert.equal(placeAt(KODEX, '<cb facs="#f1r_b"/>'), "fol. 1r b");
  assert.equal(placeAt(KODEX, "<lb/>und hier"), "fol. 1r a, Z. 2");
  assert.equal(placeAt(KODEX, "VORREDE"), "fol. 1r a, Kopfzeile");
  assert.equal(placeAt(KODEX, "<fw "), "fol. 1r a, Kopfzeile");
  // An empty element stands in the line it is written in, also right before the next line break.
  const anchors = tei('<pb n="1r"/><lb/>eins<anchor xml:id="a"></anchor><anchor xml:id="b"/>\n<lb/>zwei');
  assert.equal(placeAt(anchors, '<anchor xml:id="a"'), "fol. 1r, Z. 1");
  assert.equal(placeAt(anchors, '<anchor xml:id="b"'), "fol. 1r, Z. 1");
});

test("TC-VAL-08 a finding that names only its line of the file takes the manuscript line of it, or both ends where the line holds several", () => {
  assert.equal(placeOfLine(KODEX, "und hier steht"), "fol. 1r a, Z. 2");
  const split = tei('<p><pb n="1r"/>\n<lb/>eins\n<w>zwei<lb/>drei</w>\n<w>vier<pb n="1v"/><lb/>fünf</w>\n nur Text\n</p>');
  assert.equal(placeOfLine(split, "<w>zwei"), "fol. 1r, Z. 1 bis Z. 2");
  assert.equal(placeOfLine(split, "<w>vier"), "fol. 1r, Z. 2 bis fol. 1v, Z. 1");
  assert.equal(placeOfLine(split, "nur Text"), "fol. 1v, Z. 1");
});

test("TC-VAL-08 a finding outside the shown text, before the first page or in a text the view cannot bound has no place", () => {
  assert.equal(placeOfLine(KODEX, "<titleStmt>"), "");
  assert.equal(placeAt(KODEX, "Testdaten"), "");
  assert.equal(placeAt(KODEX, "</TEI>"), "");
  assert.equal(placeOfLine(KODEX, "<body>"), "");
  // A line that holds more than the shown text does not say on which side the finding lies.
  const one = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p><pb n="1r"/><lb/>eins</p></body></text></TEI>';
  assert.equal(placeOfLine(one, "eins"), "");
  assert.equal(placeAt(one, "eins"), "fol. 1r, Z. 1");
  assert.equal(placeAt(tei("<p>ohne Seite</p>"), "ohne"), "");
  assert.deepEqual(manuscriptPlaces("<TEI><text><body><p>offen", VIEW, [{ line: 1, column: 20 }]), [""]);
  assert.deepEqual(manuscriptPlaces(KODEX, VIEW, [{ line: 0, column: 0 }, { line: 9999, column: 4 }]), ["", ""]);
  assert.deepEqual(manuscriptPlaces(KODEX, VIEW, []), []);
});

test("TC-VAL-08 a column label without the page stands beside the page, and the core's labels serve where the edition names none", () => {
  const view = { ...VIEW, placeLabels: undefined };
  assert.equal(placeAt(KODEX, "und hier", view), "Seite 1r, Spalte a, Z. 2");
  assert.equal(placeAt(KODEX, "und hier", { ...VIEW, placeLabels: { page: "Blatt {n}", column: "{column}" } }), "Blatt 1r, a, Z. 2");
});

test("TC-VAL-08 lines are counted as the checks count them, with CR LF, CR and LF each as one break, and the answers keep the order asked", () => {
  const mixed = KODEX.replace("an\n", "an\r\n").replace("zweite\n", "zweite\r");
  const line = point(KODEX, KODEX.indexOf("bis zum")).line;
  assert.deepEqual(manuscriptPlaces(mixed, VIEW, [{ line: line + 3, column: 1 }, { line, column: 1 }, { line, column: 12 }, { line, column: 1 }]), ["fol. 1r b, Z. 2", "fol. 1r a, Z. 3", "fol. 1r a, Z. 3", "fol. 1r a, Z. 3"]);
});

test("TC-VAL-08 the check worker answers with the places on its copy of the document, and as stale for another version", async () => {
  const points = [point(KODEX, KODEX.indexOf("und neu"))];
  assert.deepEqual(await handleRequest({ id: 1, kind: "open", version: 4, text: KODEX, places: true, view: VIEW, points }), ["fol. 1r b, Z. 2"]);
  assert.deepEqual(await handleRequest({ id: 2, kind: "places", version: 4, view: VIEW, points }), ["fol. 1r b, Z. 2"]);
  assert.deepEqual(await handleRequest({ id: 3, kind: "places", version: 5, view: VIEW, points }), { stale: true });
});
