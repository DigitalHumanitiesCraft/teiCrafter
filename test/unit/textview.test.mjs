// The text view on a CodeMirror state without a page: what it hides, what
// it keeps as line breaks, and which edits its guard lets through.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadActions } from "../../docs/core/js/actions.js";
import { sameLineBreaks } from "../../docs/core/js/editor.js";
import { openWorkFor } from "../../docs/core/js/openwork.js";
import source from "../editions/szd/edition/edition.js";
import { openSpots } from "../../docs/core/js/state.js";
import { drawnQuote, hasLineBreaks, hasLineBreaksIn, plainText, textView } from "../../docs/core/js/textview.js";

const REFUSED = "Hier liegt eine Auszeichnung; zum Entfernen die Markierung öffnen.";
import { escapeText } from "../../docs/core/js/lib/escape.js";
import { TEI_NS, wellFormed, withDocument } from "./parsers.mjs";
import { referenceEnd } from "../../docs/core/js/lib/xmlscan.js";
import { defaultKeymap, EditorSelection, EditorState, EditorView, history, historyKeymap, keymap, StateEffect, StateField } from "../../docs/core/vendor/codemirror/codemirror.js";

const LETTER = readFileSync(new URL("../editions/szd/data/o_szd.1222.tei.xml", import.meta.url), "utf8");
const EVIDENCE = readFileSync(new URL("../evidence/review/o_szd.1222/o_szd.1222.geprueft.tei.xml", import.meta.url), "utf8");
const openWork = openWorkFor(loadActions(JSON.parse(readFileSync(new URL("../editions/szd/edition/actions.json", import.meta.url), "utf8"))), source.openWork);
const refusals = [];
const hooks = { openWork: (/** @type {string} */ t) => openSpots(t, openWork), onRefuse: (/** @type {string} */ m) => refusals.push(m), onPage: () => {}, onMarkKey: () => {} };

/** A state as the editor builds it in the text view. @param {string} doc @param {"lines" | "flow"} layout */
function stateWith(doc, layout = "lines", separator = "\n") {
  const tv = textView(source.textView, hooks, layout);
  return { tv, state: EditorState.create({ doc, extensions: [EditorState.lineSeparator.of(separator), sameLineBreaks, history(), tv.extension] }) };
}

/** The text a reader sees: visible characters, with kept source breaks as line ends. */
function shown(/** @type {EditorState} */ state, /** @type {ReturnType<typeof textView>} */ tv) {
  const built = /** @type {any} */ (tv.info(state));
  let out = "";
  let at = 0;
  for (const h of built.hidden) {
    out += state.doc.sliceString(at, h.from);
    at = h.to;
  }
  return out + state.doc.sliceString(at);
}

test("the layout defaults to lines where the shown text has <lb/>", () => {
  assert.ok(hasLineBreaks(LETTER, source.textView));
  assert.ok(!hasLineBreaks(LETTER.replace(/<lb\/>/g, ""), source.textView));
});

test("lines layout shows one transcription line per line, without header or tags", () => {
  const { state, tv } = stateWith(LETTER, "lines");
  const lines = shown(state, tv).split("\n");
  assert.ok(!shown(state, tv).includes("<"), "no markup is visible");
  assert.ok(!shown(state, tv).includes("Machine-generated"), "the header is hidden");
  assert.ok(lines.includes("Vor allem erinnere ich daran, dass ich am 10. mit dem Conte"), lines.slice(0, 8).join(" / "));
  assert.ok(lines.includes("di Savoia nach New York fahre. Drüben ist meine Adresse selbst-"));
});

test("flowing layout joins the lines of a paragraph", () => {
  const { state, tv } = stateWith(LETTER, "flow");
  const text = shown(state, tv);
  assert.ok(text.includes("Vor allem erinnere ich daran, dass ich am 10. mit dem Conte"), "first line of the paragraph");
  assert.ok(!text.split("\n").includes("di Savoia nach New York fahre. Drüben ist meine Adresse selbst-"), "the second line no longer stands alone");
});

test("typing escapes markup characters and stays byte-exact otherwise", () => {
  const { state } = stateWith(LETTER);
  const at = LETTER.indexOf("Hotel Westminster");
  const next = state.update({ changes: { from: at, insert: "a<b & c" }, userEvent: "input.type" }).state;
  assert.equal(next.sliceDoc(), `${LETTER.slice(0, at)}a&lt;b &amp; c${LETTER.slice(at)}`);
});

test("deleting across hidden markup that would cut an element is refused", () => {
  refusals.length = 0;
  const doc = LETTER.replace("Herr Reichner", 'Herr <persName ref="x">Reichner</persName>');
  const { state } = stateWith(doc);
  const from = doc.indexOf("Herr <persName");
  const to = doc.indexOf("Reich</") >= 0 ? 0 : doc.indexOf("Reichner") + 3;
  const after = state.update({ changes: { from, to }, userEvent: "delete.selection" }).state;
  assert.equal(after.sliceDoc(), doc, "nothing deleted");
  return new Promise((resolve) =>
    queueMicrotask(() => {
      assert.deepEqual(refusals, [REFUSED]);
      resolve(undefined);
    }),
  );
});

test("edits outside the shown text are refused, application edits pass", () => {
  const { state } = stateWith(LETTER);
  const title = LETTER.indexOf("Brief an");
  assert.equal(state.update({ changes: { from: title, insert: "x" }, userEvent: "input.type" }).state.sliceDoc(), LETTER);
  assert.notEqual(state.update({ changes: { from: title, insert: "x" }, userEvent: "app.edit" }).state.sliceDoc(), LETTER);
});

test("editor commands that work on source lines are refused", () => {
  const { state } = stateWith(LETTER);
  const at = LETTER.indexOf("Westminster");
  const line = state.doc.lineAt(at);
  // Commenting out a line (no user event) and copying a line would act on hidden markup.
  assert.equal(state.update({ changes: { from: line.from, insert: "<!-- " } }).state.sliceDoc(), LETTER);
  assert.equal(state.update({ changes: { from: line.to, insert: `\n${line.text}` }, userEvent: "input.copyline" }).state.sliceDoc(), LETTER);
  assert.equal(state.update({ changes: { from: line.from, insert: "  " }, userEvent: "input.indent" }).state.sliceDoc(), LETTER);
});

test("text typed at the visual end of a paragraph stays in that paragraph", () => {
  const { state } = stateWith(LETTER);
  const end = LETTER.indexOf("</p>", LETTER.indexOf("<body>"));
  const lastText = LETTER.slice(0, end).trimEnd().length;
  // The caret position right before the kept line break after the hidden "</p>...<p>".
  const keptBreak = LETTER.lastIndexOf("\n", LETTER.indexOf("<lb/>", end));
  const out = state.update({ changes: { from: keptBreak, insert: "X" }, userEvent: "input.type" }).state.sliceDoc();
  assert.equal(out, LETTER.slice(0, lastText) + "X" + LETTER.slice(lastText));
});

test("Enter writes a line break element in the document's line ending", () => {
  const crlf = LETTER.replace(/\n/g, "\r\n");
  const { state } = stateWith(crlf, "lines", "\r\n");
  const at = LETTER.indexOf("Westminster") + "Westminster".length;
  const tr = state.update({ changes: { from: at, insert: `${state.lineBreak}        <lb/>` }, userEvent: "input.linebreak" });
  const out = tr.state.sliceDoc();
  assert.ok(out.includes("Hotel Westminster\r\n        <lb/> "), "the break and the element follow the word");
  assert.equal((out.match(/(^|[^\r])\n/g) ?? []).length, 0, "no bare LF");
});

test("copying from the text view gives plain text", () => {
  assert.equal(plainText('<lb/>Herr <persName ref="x">Reichner</persName> &amp; Co.\n        <lb/>weiter'), "Herr Reichner & Co.\nweiter");
});

// TC-SEC-02: the bounds of the text view, the offsets of its marks and the
// ranges it hides come from the scanner of the library layer. libxml2, which
// shares no code with the scanner, confirms where an edit landed.

const NS = { t: TEI_NS };
const OUTSIDE = "Außerhalb des Haupttexts lässt sich in der Textansicht nichts ändern. Die XML-Ansicht zeigt den ganzen Quelltext.";
const ONLY = "Sie zeigt nur ein <body> ohne Präfix, das unmittelbar in einem <text> des Wurzelelements oder eines <TEI> in <teiCorpus> steht, außerhalb von <teiHeader> und im Namensraum des Wurzelelements. Die XML-Ansicht zeigt den Quelltext.";
/** A small TEI document; `body` is the content of <body>. */
const teiDoc = (/** @type {string} */ body, { doctype = "", header = "<title>Brief</title>" } = {}) =>
  `${doctype}<TEI xmlns="${TEI_NS}">
  <teiHeader><fileDesc><titleStmt>${header}</titleStmt></fileDesc></teiHeader>
  <text><body>
    ${body}
  </body></text>
</TEI>
`;
/** The document after one edit of the given kind; the guard decides what is written. */
const edited = (/** @type {EditorState} */ state, /** @type {number} */ from, /** @type {number} */ to, /** @type {string} */ insert, userEvent = "input.type") =>
  state.update({ changes: { from, to, insert }, userEvent }).state.sliceDoc();
/** The refusals reported for edits made so far, once the microtasks have run. */
const reported = () => new Promise((resolve) => queueMicrotask(() => resolve(refusals.splice(0))));
const string = (/** @type {string} */ text, /** @type {string} */ xpath) => withDocument(text, (doc) => /** @type {string} */ (doc.eval(`string(${xpath})`, NS)));

/**
 * Confirms the bounds of the text view through libxml2: markers written at
 * both bounds stand at the start and the end of the text of <body>.
 * @param {string} doc @param {{ from: number, to: number } | null} root
 */
function boundsAgree(doc, root) {
  assert.ok(root, "the text view found no bounds");
  const [open, close] = ["\u{E000}", "\u{E001}"];
  const marked = doc.slice(0, root.from) + open + doc.slice(root.from, root.to) + close + doc.slice(root.to);
  assert.ok(wellFormed(marked), "a bound lies outside the root element");
  const body = string(marked, "/t:TEI/t:text/t:body");
  assert.ok(body.startsWith(open) && body.endsWith(close), JSON.stringify(body));
  assert.equal(string(marked, "/t:TEI/t:teiHeader"), string(doc, "/t:TEI/t:teiHeader"), "a bound lies in the header");
}

// The ">" before "<body>" ends the declaration early for a reader that ignores its internal subset.
const DOCTYPE_BODY = `<!DOCTYPE TEI [\n  <!ENTITY e "a > <body><persName ref='#x'>">\n]>\n`;

test("TC-SEC-02 a <body> inside the document type declaration moves neither the bounds of the text view nor what may be typed", async () => {
  const doc = teiDoc("<p>Herr <persName ref=\"#a\">Reichner</persName> schreibt.</p>", { doctype: DOCTYPE_BODY, header: '<title>Brief</title><respStmt><persName ref="#b">Anna</persName></respStmt>' });
  assert.ok(wellFormed(doc), "libxml2 accepts the document");
  const { state, tv } = stateWith(doc);
  boundsAgree(doc, /** @type {any} */ (tv.info(state)).root);
  refusals.length = 0;
  // Typing into the header title and into the declaration is refused, typing into the text passes.
  assert.equal(edited(state, doc.indexOf("Brief") + 2, doc.indexOf("Brief") + 2, "X"), doc, "typed into the header");
  assert.equal(edited(state, doc.indexOf("'>\">") + 1, doc.indexOf("'>\">") + 1, "X"), doc, "typed into the document type declaration");
  assert.deepEqual(await reported(), [OUTSIDE]);
  const out = edited(state, doc.indexOf("schreibt"), doc.indexOf("schreibt"), "X");
  assert.equal(string(out, "/t:TEI/t:text/t:body/t:p"), "Herr Reichner Xschreibt.");
  assert.equal(string(out, "/t:TEI/t:teiHeader"), string(doc, "/t:TEI/t:teiHeader"));
});

test("TC-SEC-02 the marks of the text view are the marked passages inside <body> and their offsets are those of their tags", () => {
  const doc = teiDoc("<p>Herr <persName ref=\"#a\">Reichner</persName> und <persName ref=\"#c\">Frau Meingast</persName>.</p>", { doctype: DOCTYPE_BODY, header: '<title>Brief</title><respStmt><persName ref="#b">Anna</persName></respStmt>' });
  const { state, tv } = stateWith(doc);
  const marks = /** @type {any} */ (tv.info(state)).marks;
  // An attribute written into each start tag at the offsets of the mark must land on the passages libxml2 finds in <body>.
  let out = doc;
  for (const m of [...marks].sort((a, b) => b.openTo - a.openTo)) out = out.slice(0, m.openTo - 1) + ' mk="1"' + out.slice(m.openTo - 1);
  withDocument(out, (parsed) => {
    const found = parsed.find("//*[@mk]").map((/** @type {any} */ n) => `${n.name} ${n.content}`);
    assert.deepEqual(found, ["persName Reichner", "persName Frau Meingast"]);
    assert.equal(parsed.find("/t:TEI/t:text/t:body//t:persName[@mk]", NS).length, 2);
  });
  for (const m of marks) assert.equal(m.attrs, doc.slice(m.openFrom + 1 + m.name.length, m.openTo - 1));
});

for (const [name, body, doctype] of [
  ["a comment that holds the start tag of the root", "<p>Text</p>", ""],
  ["a processing instruction that holds the start tag of the root", "<p>Text</p>", ""],
  ["a CDATA section that holds the end tag of the root", "<p>Te<![CDATA[</body>]]>xt</p>", ""],
  ["an attribute value that holds „<body“ as a reference and „>“", '<p n="&lt;body&gt;" rend="a>body">Text</p>', ""],
  ["a comment inside the document type declaration that holds the start tag of the root", "<p>Text</p>", `<!DOCTYPE TEI [\n  <!-- <body> -->\n  <?pi <body> ?>\n]>\n`],
]) {
  test(`TC-SEC-02 the bounds of the text view stay those of <body> with ${name}`, async () => {
    const header = name.startsWith("a comment that") ? "<title>Brief</title><!-- <body> -->" : name.startsWith("a processing") ? "<title>Brief</title><?x <body> ?>" : "<title>Brief</title>";
    const doc = teiDoc(body, { doctype, header });
    assert.ok(wellFormed(doc), "libxml2 accepts the document");
    const { state, tv } = stateWith(doc);
    boundsAgree(doc, /** @type {any} */ (tv.info(state)).root);
    refusals.length = 0;
    assert.equal(edited(state, doc.indexOf("Brief") + 2, doc.indexOf("Brief") + 2, "X"), doc, "typed into the header");
    assert.deepEqual(await reported(), [OUTSIDE]);
  });
}

test("TC-SEC-02 an element name beyond ASCII is markup the text view hides, never text one may type into", async () => {
  const doc = teiDoc("<p>Herr <ü n=\"1\">Reichner</ü> schreibt.</p>");
  assert.ok(wellFormed(doc), "libxml2 accepts the document");
  const { state, tv } = stateWith(doc);
  assert.ok(!shown(state, tv).includes("<"), JSON.stringify(shown(state, tv)));
  refusals.length = 0;
  const inTag = doc.indexOf("ü n=");
  assert.equal(edited(state, inTag + 1, inTag + 1, "X"), doc, "typed into the tag");
  assert.deepEqual(await reported(), ["Nichts geschrieben: Hier steht Auszeichnung, die die Textansicht nicht zeigt (<ü>). Die XML-Ansicht zeigt den Quelltext."]);
  const out = edited(state, doc.indexOf("Reichner"), doc.indexOf("Reichner"), "X");
  assert.equal(string(out, "/t:TEI/t:text/t:body/t:p/t:ü"), "XReichner");
});

test("TC-SEC-02 the layout follows an <lb/> of the shown text, not one inside a comment, CDATA section or before <body>", () => {
  assert.ok(!hasLineBreaks(teiDoc("<p>Text<!-- <lb/> --> und <![CDATA[<lb/>]]></p>", { header: "<title>Brief<!-- <body> --><lb/></title>" }), source.textView));
  assert.ok(!hasLineBreaks(teiDoc("<p>Text</p>", { doctype: `<!DOCTYPE TEI [\n  <!ENTITY e "<body><lb/>">\n]>\n` }), source.textView));
  assert.ok(hasLineBreaks(teiDoc("<p><lb/>Text</p>", { doctype: `<!DOCTYPE TEI [\n  <!ENTITY e "<body>">\n]>\n` }), source.textView));
});

test("TC-SEC-02 a prefixed root is named as such, and nothing in it can be typed", async () => {
  const doc = `<tei:TEI xmlns:tei="${TEI_NS}"><tei:teiHeader/><tei:text><tei:body><tei:p>Text</tei:p></tei:body></tei:text></tei:TEI>\n`;
  withDocument(doc, (parsed) => assert.equal(parsed.find("//t:body", NS).length, 1, "libxml2 finds the body"));
  const { state, tv } = stateWith(doc);
  assert.equal(/** @type {any} */ (tv.info(state)).root, null);
  const label = /** @type {any} */ (tv.info(state)).deco.iter().value.spec.widget.text;
  assert.equal(label, `Die Textansicht zeigt nichts: Gefunden ist ein <tei:body> in Zeile 1 mit Präfix. ${ONLY}`);
  refusals.length = 0;
  assert.equal(edited(state, doc.indexOf("Text"), doc.indexOf("Text"), "X"), doc);
  assert.deepEqual(await reported(), [OUTSIDE]);
});

test("TC-SEC-02 a root whose end the scanner cannot read shows the reason, and nothing can be typed", async () => {
  const doc = teiDoc("<p>Text</q>");
  assert.ok(!wellFormed(doc), "libxml2 refuses the document as well");
  const { state, tv } = stateWith(doc);
  assert.equal(/** @type {any} */ (tv.info(state)).root, null);
  const label = /** @type {any} */ (tv.info(state)).deco.iter().value.spec.widget.text;
  assert.equal(label, "Die Textansicht kann die Grenzen von <body> nicht bestimmen, weil in Zeile 4 das End-Tag </q> nicht zum offenen <p> passt. Die XML-Ansicht zeigt den Quelltext.");
  refusals.length = 0;
  assert.equal(edited(state, doc.indexOf("Text"), doc.indexOf("Text"), "X"), doc);
  assert.deepEqual(await reported(), [OUTSIDE]);
});

test("TC-SEC-02 text typed after a character reference at the end of a line lands after it", () => {
  const doc = teiDoc("<p>\n      <lb/>Herr Reichner &amp;\n      <lb/>Co.</p>");
  const { state } = stateWith(doc);
  const end = doc.indexOf("&amp;") + "&amp;".length;
  const out = edited(state, end, end, "X");
  assert.equal(out, doc.slice(0, end) + "X" + doc.slice(end));
  assert.match(string(out, "/t:TEI/t:text/t:body/t:p"), /Reichner &X\s+Co\./);
});

// TC-SEC-02: text that reaches the document from the text view holds no
// character XML 1.0 forbids. Each case names the character by its code point
// and its place in the text, and writes nothing.
for (const [what, insert, userEvent, message] of [
  ["a pasted control character", "a\u0007b", "input.paste", "Nichts geschrieben: Der eingefügte Text enthält als 2. Zeichen U+0007, und XML 1.0 erlaubt dieses Zeichen nicht."],
  ["a typed NUL", "\u0000", "input.type", "Nichts geschrieben: Der eingegebene Text enthält als 1. Zeichen U+0000, und XML 1.0 erlaubt dieses Zeichen nicht."],
  ["a dropped vertical tab after a character beyond the Basic Multilingual Plane", "\u{1F600}x\u000B", "input.drop", "Nichts geschrieben: Der abgelegte Text enthält als 3. Zeichen U+000B, und XML 1.0 erlaubt dieses Zeichen nicht."],
  ["the non-character U+FFFE", "ab\u{FFFE}", "input.paste", "Nichts geschrieben: Der eingefügte Text enthält als 3. Zeichen U+FFFE, und XML 1.0 erlaubt dieses Zeichen nicht."],
  ["the non-character U+FFFF", "\u{FFFF}", "input.paste", "Nichts geschrieben: Der eingefügte Text enthält als 1. Zeichen U+FFFF, und XML 1.0 erlaubt dieses Zeichen nicht."],
  ["a lone high surrogate", "x\uD800y", "input.paste", "Nichts geschrieben: Der eingefügte Text enthält als 2. Zeichen U+D800, und XML 1.0 erlaubt dieses Zeichen nicht."],
  ["a lone low surrogate", "\uDC00", "input.type", "Nichts geschrieben: Der eingegebene Text enthält als 1. Zeichen U+DC00, und XML 1.0 erlaubt dieses Zeichen nicht."],
  ["a pasted form feed", "a\u000Cb", "input.paste", "Nichts geschrieben: Der eingefügte Text enthält als 2. Zeichen U+000C, und XML 1.0 erlaubt dieses Zeichen nicht."],
  ["a control character dragged inside the editor", "a\u0007", "move.drop", "Nichts geschrieben: Der abgelegte Text enthält als 2. Zeichen U+0007, und XML 1.0 erlaubt dieses Zeichen nicht."],
]) {
  test(`TC-SEC-02 ${what} is refused with its code point and place, and nothing is written`, async () => {
    const { state } = stateWith(LETTER);
    const at = LETTER.indexOf("Hotel Westminster");
    refusals.length = 0;
    assert.equal(edited(state, at, at, insert, userEvent), LETTER);
    // Replacing a selection writes nothing either, not even the deletion (identical refusal throttled within REFUSAL_PAUSE).
    assert.equal(edited(state, at, at + 5, insert, userEvent), LETTER);
    assert.deepEqual(await reported(), [message]);
  });
}

test("TC-SEC-02 a transaction with one forbidden character among several insertions writes none of them", async () => {
  const { state } = stateWith(LETTER);
  const a = LETTER.indexOf("Hotel Westminster");
  const b = LETTER.indexOf("Liebe Frau");
  refusals.length = 0;
  const out = state.update({ changes: [{ from: a, insert: "gut" }, { from: b, insert: "x\u001Fy" }], userEvent: "input.paste" }).state.sliceDoc();
  assert.equal(out, LETTER);
  // With more than one insertion the message says which one is meant.
  assert.deepEqual(await reported(), ["Nichts geschrieben: Der eingefügte Text enthält an der 2. von 2 Stellen als 2. Zeichen U+001F, und XML 1.0 erlaubt dieses Zeichen nicht."]);
});

test("TC-SEC-02 tab, line feed, carriage return, DEL, U+FFFD and characters beyond the Basic Multilingual Plane are written as typed", () => {
  const { state } = stateWith(LETTER);
  const at = LETTER.indexOf("Hotel Westminster");
  const out = edited(state, at, at, "a\tb\u007F\u0085\u{FFFD}\u{1F600}<", "input.paste");
  assert.equal(out, `${LETTER.slice(0, at)}a\tb\u007F\u0085\u{FFFD}\u{1F600}&lt;${LETTER.slice(at)}`);
  withDocument(out, (parsed) => assert.ok(/** @type {string} */ (parsed.eval("string(//t:body)", NS)).includes("a\tb\u007F\u0085\u{FFFD}\u{1F600}<Hotel"), "libxml2 reads the characters as typed"));
});

// TC-SEC-02, second round: every place the text view writes to is character
// data between the scanner's tokens inside the shown part, also after the
// view has moved an insertion; references are delimited by the name rules of
// the library layer; CDATA sections, comments and processing instructions are
// never removed unseen; the shown part is the main text; and no change leaves
// half a character.

const NO_TEXT = "Nichts geschrieben: Im Haupttext steht noch kein Text, hinter den sich schreiben ließe. Die XML-Ansicht zeigt den Quelltext.";
const IN_REFERENCE = "Nichts geschrieben: Die Stelle liegt in einem Zeichenverweis wie &amp;, den die Textansicht als ein Zeichen zeigt.";
const UNWRITABLE = "Nichts geschrieben: Hier beginnt mit „&“ kein vollständiger Zeichenverweis, darum schreibt die Textansicht hier nichts. Die XML-Ansicht zeigt den Quelltext.";
const IN_CDATA = "Nichts geschrieben: Die Stelle liegt in einem CDATA-Abschnitt, den die Textansicht zeigt, aber nicht bearbeitet. Die XML-Ansicht zeigt den Quelltext.";
const IN_COMMENT = "Nichts geschrieben: Die Stelle liegt in einem Kommentar, den die Textansicht nicht zeigt. Die XML-Ansicht zeigt den Quelltext.";
const CDATA_TIP = "CDATA-Abschnitt: Die Textansicht zeigt seinen Text, bearbeitet ihn aber nicht. Die XML-Ansicht zeigt den Quelltext.";
const contains = (/** @type {string} */ verb, /** @type {string} */ what) => `Nichts ${verb}: Die Auswahl enthält ${what}, und die Textansicht entfernt so etwas nicht. Die XML-Ansicht zeigt den Quelltext.`;
const half = (/** @type {string} */ verb, /** @type {string} */ code) => `Nichts ${verb}: Danach stünde im Text die Hälfte ${code} eines Zeichens ohne die andere, und XML 1.0 erlaubt das nicht.`;

/** The widgets the view draws, with their class, text and title, in document order. @param {EditorState} state @param {ReturnType<typeof textView>} tv */
function widgets(state, tv) {
  const out = [];
  for (const it = /** @type {any} */ (tv.info(state)).deco.iter(); it.value; it.next()) {
    const w = it.value.spec.widget;
    if (w) out.push({ from: it.from, to: it.to, cls: w.cls, text: w.text, tip: w.tip });
  }
  return out;
}
const labelOf = (/** @type {EditorState} */ state, /** @type {ReturnType<typeof textView>} */ tv) => /** @type {any} */ (tv.info(state)).deco.iter().value.spec.widget.text;

test("TC-SEC-02 text typed at the start of <body> lands before the first visible text, never before the XML declaration", async () => {
  for (const [doc, first, layout] of /** @type {[string, string, "lines" | "flow"][]} */ ([
    [teiDoc("<p>\n      <lb/>Herr Reichner</p>"), "Herr Reichner", "lines"],
    [LETTER, "Hotel Westminster", "lines"],
    [teiDoc("<p>Herr Reichner</p>"), "Herr Reichner", "flow"],
  ])) {
    const { state, tv } = stateWith(doc, layout);
    const root = /** @type {any} */ (tv.info(state)).root;
    const at = doc.indexOf(first);
    const expected = doc.slice(0, at) + "X" + doc.slice(at);
    assert.equal(edited(state, root.from, root.from, "X"), expected);
    assert.ok(wellFormed(expected));
    assert.match(string(expected, "//t:body").trimStart(), /^XHe|^XHo/);
    // Enter there writes the line break element in front of the first text as well.
    const enter = state.update({ changes: { from: root.from, insert: "\n<lb/>" }, userEvent: "input.linebreak" }).state.sliceDoc();
    assert.equal(enter, doc.slice(0, at) + "\n<lb/>" + doc.slice(at));
    // The caret at the start of the document, as Ctrl+Home and the switch to the view place it, stands there too.
    assert.equal(state.update({ selection: EditorSelection.cursor(0) }).state.selection.main.head, at);
    assert.equal(state.update({ selection: EditorSelection.cursor(root.from) }).state.selection.main.head, at);
    assert.equal(tv.visiblePos(state, 0), at);
  }
  refusals.length = 0;
});

test("TC-SEC-02 text typed at the start of a <body> without visible text is refused with the reason", async () => {
  const doc = teiDoc("<p/>");
  const { state, tv } = stateWith(doc);
  const root = /** @type {any} */ (tv.info(state)).root;
  refusals.length = 0;
  assert.equal(edited(state, root.from, root.from, "X"), doc);
  assert.deepEqual(await reported(), [NO_TEXT]);
});

test("TC-SEC-02 a drop at the start of a transcription line lands behind its hidden line break element", () => {
  const { state } = stateWith(LETTER);
  const lb = LETTER.indexOf("<lb/>di Savoia");
  const lineStart = LETTER.lastIndexOf("\n", lb) + 1;
  const out = edited(state, lineStart, lineStart, "X", "input.drop");
  assert.equal(out, LETTER.slice(0, lb + 5) + "X" + LETTER.slice(lb + 5));
});

test("TC-SEC-02 the library delimits references by the XML name rules, as libxml2 does", () => {
  const declared = (/** @type {string} */ body) => `<!DOCTYPE r [<!ENTITY ü "u"><!ENTITY _x "u"><!ENTITY x·y "u">]><r>${body}</r>`;
  for (const ref of ["&amp;", "&#x1F600;", "&#10;", "&ü;", "&_x;", "&x·y;"]) {
    assert.ok(wellFormed(declared(ref)), `libxml2 reads ${ref}`);
    assert.deepEqual(referenceEnd(`a${ref}b`, 1), { to: 1 + ref.length, reason: "" }, ref);
  }
  for (const ref of ["&;", "&#;", "&#x;", "&1a;", "&a b;", "&#xG;"]) {
    assert.ok(!wellFormed(declared(ref)), `libxml2 refuses ${ref}`);
    assert.equal(referenceEnd(`a${ref}`, 1).to, -1, ref);
  }
});

for (const name of ["ü", "_x", "x·y"]) {
  test(`TC-SEC-02 the reference &${name}; is one character of the text view, and nothing is typed into it`, async () => {
    const doc = teiDoc(`<p>Herr &${name}; Reichner</p>`, { doctype: `<!DOCTYPE TEI [\n  <!ENTITY ${name} "u">\n]>\n` });
    assert.ok(wellFormed(doc), "libxml2 accepts the document");
    const { state, tv } = stateWith(doc);
    const amp = doc.indexOf(`&${name};`);
    const end = amp + name.length + 2;
    assert.ok(/** @type {any} */ (tv.info(state)).hidden.some((/** @type {any} */ h) => h.from === amp && h.to === end), "the reference is one hidden range");
    refusals.length = 0;
    assert.equal(edited(state, amp + 1, amp + 1, "X"), doc);
    assert.deepEqual(await reported(), [IN_REFERENCE]);
    const out = edited(state, end, end, "X");
    assert.ok(wellFormed(out), "typing behind the reference keeps the document readable");
  });
}

test("TC-SEC-02 an & that starts no complete reference is a place where nothing is written", async () => {
  const doc = teiDoc("<p>Herr & Co &x Reichner &1y; fertig</p>");
  assert.ok(!wellFormed(doc), "libxml2 refuses the document as well");
  const { state } = stateWith(doc);
  refusals.length = 0;
  const bare = doc.indexOf("& Co");
  const open = doc.indexOf("&x Reichner");
  const digit = doc.indexOf("&1y;");
  assert.equal(edited(state, bare + 1, bare + 1, "X"), doc, "behind a bare &");
  assert.equal(edited(state, open + 2, open + 2, ";"), doc, "behind &x, where a ; would complete a reference");
  assert.equal(edited(state, digit + 2, digit + 2, "X"), doc, "inside &1y;");
  assert.deepEqual(await reported(), [UNWRITABLE]);
  assert.notEqual(edited(state, bare, bare, "X"), doc, "before the & text is written");
});

test("TC-SEC-02 a CDATA section of the body is shown where it stands and marked as not edited here", () => {
  const doc = teiDoc("<p>Vor <![CDATA[geheim & <b>]]> nach</p>");
  const { state, tv } = stateWith(doc);
  const cdata = widgets(state, tv).filter((w) => w.cls === "tv-cdata");
  assert.deepEqual(cdata, [{ from: doc.indexOf("<![CDATA["), to: doc.indexOf("]]>") + 3, cls: "tv-cdata", text: "geheim & <b>", tip: CDATA_TIP }]);
  assert.equal(string(doc, "//t:p"), "Vor geheim & <b> nach", "libxml2 reads the same words");
});

test("TC-SEC-02 a deletion or replacement that would remove a CDATA section, a comment or a processing instruction is refused with what it contains", async () => {
  const cases = [
    ["<p>Vor <![CDATA[geheim & <b>]]> nach</p>", "einen CDATA-Abschnitt"],
    ["<p>Vor <!-- Notiz des Editors --> nach</p>", "einen Kommentar"],
    ["<p>Vor <?editor prüfen?> nach</p>", "eine Verarbeitungsanweisung"],
    ["<p>Vor <!-- a --><?b c?> nach</p>", "einen Kommentar und eine Verarbeitungsanweisung"],
  ];
  for (const [body, what] of cases) {
    const doc = teiDoc(body);
    const { state } = stateWith(doc);
    const from = doc.indexOf("Vor ") + 2;
    const to = doc.indexOf(" nach") + 3;
    refusals.length = 0;
    assert.equal(edited(state, from, to, "", "delete.selection"), doc);
    assert.equal(edited(state, from, to, "neu", "input.paste"), doc);
    assert.deepEqual(await reported(), [contains("gelöscht", what), contains("geschrieben", what)]);
  }
  // Cutting one apart is refused in the same words.
  const doc = teiDoc("<p>Vor <![CDATA[geheim]]> nach</p>");
  const { state } = stateWith(doc);
  refusals.length = 0;
  assert.equal(edited(state, doc.indexOf("Vor "), doc.indexOf("heim"), "", "delete.selection"), doc);
  assert.deepEqual(await reported(), [contains("gelöscht", "einen CDATA-Abschnitt")]);
});

test("TC-SEC-02 typing into a CDATA section or a comment is refused", async () => {
  const doc = teiDoc("<p>Vor <![CDATA[geheim]]> und <!-- Notiz --> nach</p>");
  const { state } = stateWith(doc);
  refusals.length = 0;
  assert.equal(edited(state, doc.indexOf("heim"), doc.indexOf("heim"), "X", "input.drop"), doc);
  assert.equal(edited(state, doc.indexOf("Notiz"), doc.indexOf("Notiz"), "X", "input.drop"), doc);
  assert.deepEqual(await reported(), [IN_CDATA, IN_COMMENT]);
});

test("TC-SEC-02 the shown part is the first <body> in <text>, outside the header and in the namespace of the root element", async () => {
  const doc = `<TEI xmlns="${TEI_NS}"><teiHeader><xenoData><body xmlns="urn:x"><p>Fremd</p></body></xenoData><encodingDesc><body><p>Kopf</p></body></encodingDesc></teiHeader>
<body><p>Lose</p></body>
<text><body><p>Echt</p></body></text></TEI>
`;
  assert.ok(wellFormed(doc), "libxml2 accepts the document");
  const { state, tv } = stateWith(doc);
  boundsAgree(doc, /** @type {any} */ (tv.info(state)).root);
  refusals.length = 0;
  for (const word of ["Fremd", "Kopf", "Lose"]) assert.equal(edited(state, doc.indexOf(word), doc.indexOf(word), "X"), doc, word);
  assert.deepEqual(await reported(), [OUTSIDE]);
  // A document whose root element is in another namespace shows the <body> of that namespace.
  const other = `<TEI xmlns="urn:other"><teiHeader/><text><body><p>Anders</p></body></text></TEI>`;
  const o = stateWith(other);
  assert.deepEqual(/** @type {any} */ (o.tv.info(o.state)).root, { from: other.indexOf("<p>"), to: other.indexOf("</body>") });
});

test("TC-SEC-02 where no <body> qualifies, the label says what was found and why it is not shown", () => {
  const doc = `<TEI xmlns="${TEI_NS}"><teiHeader><xenoData><body xmlns="urn:x"/></xenoData></teiHeader>
<text><front/><nobody/></text></TEI>
`;
  assert.ok(wellFormed(doc));
  const { state, tv } = stateWith(doc);
  assert.equal(labelOf(state, tv), `Die Textansicht zeigt nichts: Gefunden ist ein <body> in Zeile 1 im <teiHeader>. ${ONLY}`);
  const ns = `<TEI xmlns="${TEI_NS}"><teiHeader/>\n<text><body xmlns="urn:x"><p>x</p></body></text></TEI>`;
  const n = stateWith(ns);
  assert.equal(labelOf(n.state, n.tv), `Die Textansicht zeigt nichts: Gefunden ist ein <body> in Zeile 2 im Namensraum urn:x. ${ONLY}`);
  // An element whose name only ends in the name of the root is no prefixed root.
  const none = `<TEI xmlns="${TEI_NS}"><teiHeader/><text><nobody/></text></TEI>`;
  const m = stateWith(none);
  assert.equal(labelOf(m.state, m.tv), "Kein <body> gefunden; die XML-Ansicht zeigt den Quelltext.");
});

test("TC-SEC-02 an empty first <body> is named as such, and further ones are mentioned", () => {
  const corpus = `<teiCorpus xmlns="${TEI_NS}"><teiHeader/>\n<TEI><teiHeader/><text><body/></text></TEI>\n<TEI><teiHeader/><text><body><p>Zweiter</p></body></text></TEI></teiCorpus>`;
  assert.ok(wellFormed(corpus));
  const c = stateWith(corpus);
  assert.equal(labelOf(c.state, c.tv), "Das erste <body> innerhalb von <text> (Zeile 2) ist leer; die Textansicht hat nichts zu zeigen. Das Dokument hat weitere <body>, die Textansicht zeigt aber nur das erste. Die XML-Ansicht zeigt den Quelltext.");
  const single = `<TEI xmlns="${TEI_NS}"><teiHeader/><text><body/></text></TEI>`;
  const s = stateWith(single);
  assert.equal(labelOf(s.state, s.tv), "Das erste <body> innerhalb von <text> (Zeile 1) ist leer; die Textansicht hat nichts zu zeigen. Die XML-Ansicht zeigt den Quelltext.");
});

test("TC-SEC-02 a <body> without an end tag is named with the line of its start tag", () => {
  const doc = `<TEI xmlns="${TEI_NS}"><teiHeader/>\n<text><body>\n<p>x</p>\n`;
  assert.ok(!wellFormed(doc), "libxml2 refuses the document as well");
  const { state, tv } = stateWith(doc);
  assert.equal(labelOf(state, tv), "Die Textansicht kann die Grenzen von <body> nicht bestimmen, weil das <body> aus Zeile 2 kein End-Tag hat. Die XML-Ansicht zeigt den Quelltext.");
});

test("TC-SEC-02 a line break inside a tag, a comment or a CDATA section is no line of the view, and nothing is written inside it", async () => {
  // Between two paragraphs the insertion goes to the next text, which starts the paragraph the caret is drawn in.
  for (const [body, written, why] of [['<p>Erste Zeile.</p><p\n      rend="x">Zweite</p>', '<p>Erste Zeile.</p><p\n      rend="x">XZweite</p>', null], ["<p>Erste.</p><p><!-- a\nb -->Zweite</p>", "<p>Erste.</p><p><!-- a\nb -->XZweite</p>", null], ["<p>Erste. <!-- a\nb -->Zweite</p>", null, IN_COMMENT]]) {
    const doc = teiDoc(body);
    assert.ok(wellFormed(doc));
    const { state, tv } = stateWith(doc);
    const nl = doc.indexOf("\n", doc.indexOf("Erste"));
    assert.ok(/** @type {any} */ (tv.info(state)).hidden.some((/** @type {any} */ h) => h.from <= nl && nl < h.to), "the line break inside the token is hidden");
    refusals.length = 0;
    for (const event of ["input.type", "input.drop", "input.paste"]) assert.equal(edited(state, nl + 1, nl + 1, "X", event), written ? teiDoc(written) : doc, event);
    assert.deepEqual(await reported(), why ? [why] : []);
  }
  const doc = teiDoc("<p>Erste.</p><p><![CDATA[a\nb]]>Zweite</p>");
  const { state } = stateWith(doc);
  const nl = doc.indexOf("a\nb") + 1;
  refusals.length = 0;
  assert.equal(edited(state, nl + 1, nl + 1, "<X>", "input.drop"), doc);
  assert.equal(edited(state, nl, nl + 1, "", "delete.selection"), doc);
  assert.deepEqual(await reported(), [IN_CDATA, contains("gelöscht", "einen CDATA-Abschnitt")]);
});

test("TC-SEC-02 a deletion that ends inside a tag is refused", async () => {
  const doc = teiDoc('<p>Herr <persName ref="#a">Reichner</persName> schreibt.</p>');
  const { state } = stateWith(doc);
  refusals.length = 0;
  assert.equal(edited(state, doc.indexOf("Herr"), doc.indexOf('ref="#a"'), "", "delete.selection"), doc);
  assert.equal(edited(state, doc.indexOf('ref="#a"'), doc.indexOf("schreibt"), "", "delete.selection"), doc);
  assert.deepEqual(await reported(), [REFUSED]);
});

test("TC-SEC-02 text typed after a badge at the end of a line lands after it", () => {
  const doc = teiDoc("<p>\n      <lb/>Herr Reichner [?]\n      <lb/>Co.</p>");
  const { state, tv } = stateWith(doc);
  assert.ok(widgets(state, tv).some((w) => w.cls === "tv-badge"), "the badge is drawn");
  const end = doc.indexOf("[?]") + 3;
  assert.equal(edited(state, end, end, "X"), doc.slice(0, end) + "X" + doc.slice(end));
});

test("TC-SEC-02 the layout ignores an <lb/> behind </body> and a processing instruction named like an element", () => {
  const back = `<TEI xmlns="${TEI_NS}"><teiHeader/><text><body><p>Text</p></body><back><p><lb/>x</p></back></text></TEI>`;
  assert.ok(!hasLineBreaks(back, source.textView));
  const doc = teiDoc("<p>Herr<?lb x?>Reichner<?p y?>und<!--c-->so</p>");
  for (const layout of /** @type {const} */ (["lines", "flow"])) {
    const { state, tv } = stateWith(doc, layout);
    const inText = widgets(state, tv).filter((w) => w.from > doc.indexOf("Herr") && w.to < doc.indexOf("so</p>"));
    assert.deepEqual(inText.map((w) => w.cls), [], layout);
  }
});

test("TC-SEC-02 no change leaves half of a character, and one that completes a pair is written", async () => {
  const doc = teiDoc("<p>Herr \u{1F600} Reichner</p>");
  const { state } = stateWith(doc);
  const at = doc.indexOf("\u{1F600}");
  refusals.length = 0;
  assert.equal(edited(state, at + 1, at + 2, "", "delete.backward"), doc, "the low half deleted");
  assert.equal(edited(state, at, at + 1, "", "delete.forward"), doc, "the high half deleted");
  assert.equal(edited(state, at + 1, at + 1, "x", "input.type"), doc, "typed between the halves");
  assert.equal(edited(state, at + 1, at + 2, "y", "input.paste"), doc, "the low half replaced");
  assert.deepEqual(await reported(), [half("gelöscht", "U+D83D"), half("gelöscht", "U+DE00"), half("geschrieben", "U+D83D")]);
  const completed = edited(state, at, at + 1, "\uD83E", "input.paste");
  assert.equal(completed, doc.slice(0, at) + "\u{1FA00}" + doc.slice(at + 2));
  assert.ok(wellFormed(completed), "libxml2 reads the completed pair");
});

// TC-SEC-02, third round: nothing is removed that the person cannot see go,
// each refusal says what is the case where it appears, the end of the text is
// treated like its start, no "]]>" forms in character data, and the shown part
// is the main text.

const SOURCE_NOTE = " Die XML-Ansicht zeigt den Quelltext.";
const COMMAND = "Dieser Befehl arbeitet auf Quelltextzeilen und steht nur in der XML-Ansicht zur Verfügung.";
const EMPTY_NOTE = "Der Haupttext enthält noch keinen Text. Die XML-Ansicht zeigt den Quelltext.";
const lost = (/** @type {string} */ verb, /** @type {string} */ name) => `Nichts ${verb}: Dabei ginge das Element <${name}> verloren, das die Textansicht nicht zeigt. Die XML-Ansicht zeigt es.`;
const markupHere = (/** @type {string} */ verb, /** @type {string} */ tag) => `Nichts ${verb}: Hier steht Auszeichnung, die die Textansicht nicht zeigt (${tag}).${SOURCE_NOTE}`;
const besideCaret = (/** @type {"Vor" | "Hinter"} */ side, /** @type {string} */ what, passes = true) =>
  `Nichts gelöscht: ${side} der Einfügemarke steht ${what}.${passes ? ` Die Pfeiltaste nach ${side === "Vor" ? "links" : "rechts"} geht darüber hinweg.` : ""}${SOURCE_NOTE}`;
const endsHidden = (/** @type {string} */ verb) => `Nichts ${verb}: Die Auswahl endet in Quelltext, den die Textansicht nicht zeigt.${SOURCE_NOTE}`;
const cdataEnd = (/** @type {string} */ verb) => `Nichts ${verb}: Danach stünde im Text die Zeichenfolge „]]>“, die XML 1.0 außerhalb eines CDATA-Abschnitts nicht erlaubt.`;

/** A keystroke as the editor dispatches it: the caret stands at `caret`, and the key removes [from, to). */
const keyed = (/** @type {EditorState} */ state, /** @type {number} */ caret, /** @type {number} */ from, /** @type {number} */ to, /** @type {string} */ userEvent) =>
  state.update({ selection: EditorSelection.cursor(caret) }).state.update({ changes: { from, to }, userEvent }).state.sliceDoc();
/** The hidden range that ends at, or starts at, a place. */
const hiddenEnding = (/** @type {any} */ built, /** @type {number} */ at) => built.hidden.find((/** @type {any} */ h) => h.to === at);
const hiddenStarting = (/** @type {any} */ built, /** @type {number} */ at) => built.hidden.find((/** @type {any} */ h) => h.from === at);

test("TC-SEC-02 commands that work on source lines are refused in the text view by their user event", async () => {
  const doc = teiDoc("<p>eins<lb/>\n      zwei</p>");
  const { state } = stateWith(doc);
  const line = state.doc.lineAt(doc.indexOf("zwei"));
  refusals.length = 0;
  const events = ["delete.dedent", "delete.line", "input.indent", "indent", "input.copyline", "move.line", "move.character", "input.complete", "input"];
  for (const userEvent of events) assert.equal(edited(state, line.from, line.from + 2, "", userEvent), doc, userEvent);
  assert.deepEqual(await reported(), [COMMAND]);
});

test("TC-SEC-02 a deletion or replacement whose end lies in hidden source indentation is refused, also by replace all", async () => {
  const doc = teiDoc("<p>eins<lb/>\n      zwei</p>");
  const { state } = stateWith(doc);
  const nl = doc.indexOf("\n", doc.indexOf("eins"));
  refusals.length = 0;
  // From inside "eins" into the indentation before <lb/>zwei.
  assert.equal(edited(state, doc.indexOf("ins"), nl + 3, "", "delete.selection"), doc);
  assert.deepEqual(await reported(), [endsHidden("gelöscht")]);
  // Replace all over the indentations of the letter, as the search panel dispatches it.
  const { state: letter } = stateWith(LETTER);
  const body = LETTER.indexOf("<body");
  const end = LETTER.indexOf("</body>");
  const changes = [...LETTER.slice(body, end).matchAll(/\n( {2,})/g)].map((m) => ({ from: body + (m.index ?? 0) + 1, to: body + (m.index ?? 0) + 1 + m[1].length }));
  assert.ok(changes.length > 10);
  assert.equal(letter.update({ changes, userEvent: "input.replace.all" }).state.sliceDoc(), LETTER);
  assert.equal((await reported()).length, 1);
});

/**
 * Backspace and Delete as CodeMirror computes them in a view: one character,
 * or in leading spaces back to the indentation column, widened over every
 * atomic range the target ends inside. Its commands skip atomic ranges only
 * on a real view, so a state alone needs this; the browser checks press the
 * keys themselves, their word and line variants included.
 * @param {boolean} forward
 */
const deleting = (forward) => (/** @type {{ state: EditorState, dispatch: (tr: any) => void }} */ view) => {
  const { state } = view;
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  const before = line.text.slice(0, head - line.from);
  let target = forward ? head + 1 : head - 1;
  if (!forward && head > line.from && !/[^ ]/.test(before)) target = head - (before.length % 2 || 2);
  const sets = state.facet(EditorView.atomicRanges).map((f) => f(/** @type {any} */ ({ state })));
  for (let moved = true; moved; ) {
    moved = false;
    for (const set of sets) {
      set.between(target - 1, target + 1, (from, to) => {
        if (target > from && target < to) {
          target = forward ? to : from;
          moved = true;
        }
      });
    }
  }
  if (target < 0 || target > state.doc.length) return false;
  view.dispatch(state.update({ changes: { from: Math.min(head, target), to: Math.max(head, target) }, userEvent: forward ? "delete.forward" : "delete.backward" }));
  return true;
};
const KEYS = { Backspace: deleting(false), Delete: deleting(true) };
const UNDO = /** @type {(view: any) => boolean} */ (historyKeymap.find((b) => b.key === "Mod-z")?.run);
const REDO = /** @type {(view: any) => boolean} */ (historyKeymap.find((b) => b.key === "Mod-y")?.run);
/** The state after a command. @param {EditorState} state @param {(view: any) => boolean} run */
function pressKey(state, run) {
  let next = state;
  run({ state, dispatch: (/** @type {any} */ tr) => { next = tr.state; } });
  return next;
}
/** The state with the caret put at `p`, where the view lets it stand. @param {EditorState} state @param {number} p */
const caretTo = (state, p) => state.update({ selection: EditorSelection.cursor(p) }).state;
/** The text of a widget as it stands on screen. @param {any} w */
const widgetText = (w) => (w.cls === "tv-space" || w.cls === "tv-entity" || w.cls === "tv-cdata" ? w.text : w.cls.startsWith("tv-break") ? "\n" : `[${w.text}]`);
/**
 * What the view draws, read from the decorations CodeMirror renders: the
 * characters outside replaced ranges and the text of each widget, up to `to`.
 * With `lines`, the class of each line decoration stands as {class}.
 * @param {EditorState} state @param {ReturnType<typeof textView>} tv
 */
function drawnOf(state, tv, to = state.doc.length, lines = false) {
  const built = /** @type {any} */ (tv.info(state));
  let out = "";
  let at = 0;
  for (const c = built.deco.iter(); c.value && c.from < to; c.next()) {
    const { spec } = c.value;
    if (spec.class) {
      if (lines && c.from === c.to) {
        out += state.doc.sliceString(at, c.from) + `{${spec.class}}`;
        at = c.from;
      }
      continue;
    }
    out += state.doc.sliceString(at, c.from);
    at = Math.min(c.to, to);
    if (spec.widget && c.to <= to) out += widgetText(spec.widget);
  }
  return out + state.doc.sliceString(at, to);
}
/** The number of lines the view draws before `p`. @param {EditorState} state @param {ReturnType<typeof textView>} tv @param {number} p */
const drawnLines = (state, tv, p) => (drawnOf(state, tv, p).match(/\n/g) ?? []).length;
/** The number of lines the reading holds before `r`. @param {string} text @param {number} r */
const readLines = (text, r) => (text.slice(0, r).match(/\n/g) ?? []).length;
const unchanged = (/** @type {string} */ verb, /** @type {string} */ what) => `Nichts ${verb}: Dabei ginge ${what} verloren, und die Textansicht sähe danach genauso aus.${SOURCE_NOTE}`;
const dragged = (/** @type {string} */ what) => `Nichts verschoben: Die gezogene Passage enthält ${what}. Ziehen verschiebt in der Textansicht nur Text ohne Auszeichnung und ohne Zeichenverweise.${SOURCE_NOTE}`;

test("TC-SEC-02 the keys pass an element the view draws nothing for, and a selection over it is refused with its name", async () => {
  const anchor = teiDoc('<p>abc<anchor xml:id="a1"/>def</p>');
  const a = stateWith(anchor);
  const from = anchor.indexOf("<anchor");
  const to = anchor.indexOf("def");
  assert.deepEqual(hiddenEnding(a.tv.info(a.state), to), { from, to, kind: "markup", shows: "" });
  // The caret stands in front of the anchor, where it is drawn; Backspace takes the c, Delete the d.
  const caret = caretTo(a.state, to);
  assert.equal(caret.selection.main.head, from);
  const back = pressKey(caret, KEYS.Backspace).sliceDoc();
  assert.equal(back, anchor.slice(0, from - 1) + anchor.slice(from));
  const forward = pressKey(caret, KEYS.Delete).sliceDoc();
  assert.equal(forward, anchor.slice(0, to) + anchor.slice(to + 1));
  for (const [out, text] of [[back, "abdef"], [forward, "abcef"]]) {
    assert.equal(string(out, "//t:p"), text);
    assert.equal(string(out, "count(//t:anchor)"), "1");
  }
  refusals.length = 0;
  assert.equal(edited(a.state, anchor.indexOf("c<anchor"), to + 1, "Q"), anchor, "a selection over it overwritten");
  assert.equal(edited(a.state, anchor.indexOf("c<anchor"), to + 1, "", "delete.selection"), anchor, "a selection over it deleted");
  assert.deepEqual(await reported(), [lost("geschrieben", "anchor"), lost("gelöscht", "anchor")]);
  const sup = teiDoc('<p>abc<hi rend="sup"></hi>def</p>');
  const s = stateWith(sup);
  assert.equal(edited(s.state, sup.indexOf("c<hi"), sup.indexOf("def") + 1, "", "delete.selection"), sup, "a selection over an empty element");
  assert.deepEqual(await reported(), [lost("gelöscht", "hi")]);
});

test("TC-SEC-02 a deletion removes an element where the view draws it: a marked passage or an element with text selected whole, a line break with its line and a page break", () => {
  const doc = LETTER.replace("Herr Reichner", 'Herr <persName ref="x">Reichner</persName> <hi rend="i">sehr</hi>');
  const { state } = stateWith(doc);
  const mark = [doc.indexOf("<persName"), doc.indexOf("</persName>") + "</persName>".length];
  assert.equal(edited(state, mark[0], mark[1], "", "delete.selection"), doc.slice(0, mark[0]) + doc.slice(mark[1]));
  const hi = [doc.indexOf('<hi rend="i">'), doc.indexOf("</hi>") + 5];
  assert.equal(edited(state, hi[0], hi[1], "", "delete.selection"), doc.slice(0, hi[0]) + doc.slice(hi[1]));
  // Backspace at the start of a transcription line inside a paragraph removes its line break element with the source line end before it, so the lines join.
  const lb = doc.indexOf("<lb/>di Savoia");
  const lineEnd = doc.lastIndexOf("\n", lb);
  assert.equal(pressKey(caretTo(state, lb + 5), KEYS.Backspace).sliceDoc(), doc.slice(0, lineEnd) + doc.slice(lb + 5));
  // Backspace behind a page break removes it; the page divider goes with it.
  const paged = teiDoc('<p>eins <pb n="2" facs="#f2"/>zwei</p>');
  const p = stateWith(paged);
  const pb = [paged.indexOf("<pb"), paged.indexOf("zwei")];
  assert.equal(pressKey(caretTo(p.state, pb[1]), KEYS.Backspace).sliceDoc(), paged.slice(0, pb[0]) + paged.slice(pb[1]));
});

test("TC-SEC-02 Backspace and Delete beside a comment or a processing instruction take the character drawn beside the caret; beside a CDATA section they name it and say that the arrow key passes it; at the ends of the main text they say nothing", async () => {
  for (const [body, piece] of [["<p>abc<!-- note -->def</p>", "<!-- note -->"], ["<p>abc<?pi x?>def</p>", "<?pi x?>"]]) {
    const doc = teiDoc(body);
    const { state } = stateWith(doc);
    const from = doc.indexOf(piece);
    const to = from + piece.length;
    const caret = caretTo(state, to);
    assert.equal(caret.selection.main.head, from, piece);
    assert.equal(pressKey(caret, KEYS.Backspace).sliceDoc(), doc.slice(0, from - 1) + doc.slice(from), piece);
    assert.equal(pressKey(caret, KEYS.Delete).sliceDoc(), doc.slice(0, to) + doc.slice(to + 1), piece);
  }
  const doc = teiDoc("<p>abc<![CDATA[a&b]]>def</p>");
  const { state } = stateWith(doc);
  const from = doc.indexOf("<![CDATA[");
  const to = doc.indexOf("def");
  refusals.length = 0;
  assert.equal(pressKey(caretTo(state, to), KEYS.Backspace).sliceDoc(), doc);
  assert.equal(pressKey(caretTo(state, from), KEYS.Delete).sliceDoc(), doc);
  const what = "ein CDATA-Abschnitt, den die Textansicht zeigt, aber nicht bearbeitet";
  assert.deepEqual(await reported(), [besideCaret("Vor", what), besideCaret("Hinter", what)]);
  const edge = teiDoc("<p><!--x-->Hallo<!--y--></p>");
  const e = stateWith(edge);
  const hallo = edge.indexOf("Hallo");
  assert.equal(pressKey(caretTo(e.state, hallo), KEYS.Backspace).sliceDoc(), edge);
  assert.equal(pressKey(caretTo(e.state, hallo + 5), KEYS.Delete).sliceDoc(), edge);
  assert.deepEqual(await reported(), []);
});

test("TC-SEC-02 the card wording stands only where a card can be opened; elsewhere the refusal says that markup the view does not show stands here", async () => {
  const hi = teiDoc('<p><hi rend="i">abc</hi>def</p>');
  const h = stateWith(hi);
  const pers = teiDoc('<p><persName ref="#x">Reichner</persName> schreibt</p>');
  const p = stateWith(pers);
  refusals.length = 0;
  assert.equal(edited(h.state, hi.indexOf("bc</hi>"), hi.indexOf("ef</p>"), "", "delete.selection"), hi, "a selection that cuts </hi>, whose element has no card");
  assert.equal(edited(p.state, pers.indexOf("ner</"), pers.indexOf("chreibt"), "", "delete.selection"), pers, "a selection that cuts </persName>, whose card opens with Enter");
  // Delete at the end of a paragraph would remove its end tag; the arrow key passes it.
  const two = teiDoc("<p>eins</p>\n    <p>zwei</p>");
  const t = stateWith(two);
  const eins = two.indexOf("eins") + 4;
  assert.equal(pressKey(caretTo(t.state, eins), KEYS.Delete).sliceDoc(), two);
  assert.deepEqual(await reported(), [markupHere("gelöscht", "</hi>"), REFUSED, besideCaret("Hinter", "Auszeichnung, die die Textansicht nicht zeigt (</p>)")]);
});

test("TC-SEC-02 source places drawn at the same spot are one caret place: behind hidden markup at the start of a line, in front of it elsewhere", () => {
  const doc = teiDoc('<p>abc<!-- note -->def\n      <lb/>Herr <persName ref="#x">Reichner</persName> schreibt.</p>\n    <p>\n      <lb/>Neu</p>');
  const { state, tv } = stateWith(doc);
  const head = (/** @type {number} */ p) => caretTo(state, p).selection.main.head;
  const comment = doc.indexOf("<!--");
  for (let p = comment; p <= doc.indexOf("def"); p++) assert.equal(head(p), comment, `in the comment at ${p}`);
  const herr = doc.indexOf("Herr");
  const nl = doc.indexOf("\n", comment);
  assert.equal(head(nl), nl, "the end of the line before");
  for (let p = nl + 1; p <= herr; p++) assert.equal(head(p), herr, `before Herr at ${p}`);
  assert.equal(head(doc.indexOf("Reichner")), doc.indexOf("<persName"));
  assert.equal(head(doc.indexOf(" schreibt")), doc.indexOf("</persName>"));
  const end = doc.indexOf("schreibt.") + 9;
  const kept = doc.lastIndexOf("\n", doc.indexOf("<lb/>Neu"));
  for (let p = end; p <= kept; p++) assert.equal(head(p), end, `behind schreibt. at ${p}`);
  const neu = doc.indexOf("Neu");
  for (let p = kept + 1; p <= neu; p++) assert.equal(head(p), neu, `before Neu at ${p}`);
  assert.equal(tv.visiblePos(state, doc.indexOf("<lb/>Herr") + 2), herr);
});

test("TC-SEC-02 a deletion passes only where what the view draws changes: at the start of a paragraph Backspace does nothing and say nothing, and a selection of a hidden line break alone is refused with its name", async () => {
  const { state } = stateWith(LETTER);
  const starts = [...LETTER.matchAll(/<p>\n\s*<lb\/>/g)].map((m) => (m.index ?? 0) + m[0].length);
  assert.ok(starts.length > 5);
  refusals.length = 0;
  for (const s of starts) assert.equal(pressKey(caretTo(state, s), KEYS.Backspace).sliceDoc(), LETTER, `Backspace before ${LETTER.slice(s, s + 20)}`);
  assert.deepEqual(await reported(), []);
  const s = starts[1];
  assert.equal(edited(state, LETTER.lastIndexOf("\n", s) + 1, s, "", "delete.selection"), LETTER, "the indentation and <lb/> selected");
  assert.deepEqual(await reported(), [unchanged("gelöscht", "das Element <lb/>")]);
  // In the flowing layout the line break behind a hyphen is drawn as nothing:
  // the keys beside it take the hyphen and the v, never the <lb/> alone.
  const f = stateWith(LETTER, "flow");
  const hy = LETTER.indexOf("selbst-") + 7;
  const lb = LETTER.indexOf("<lb/>verständlich") + 5;
  const caret = caretTo(f.state, lb);
  assert.equal(caret.selection.main.head, hy);
  assert.equal(pressKey(caret, KEYS.Backspace).sliceDoc(), LETTER.slice(0, hy - 1) + LETTER.slice(hy));
  assert.equal(pressKey(caret, KEYS.Delete).sliceDoc(), LETTER.slice(0, lb) + LETTER.slice(lb + 1));
  assert.equal(edited(f.state, hy, lb, "", "delete.selection"), LETTER, "the hidden break selected");
  assert.deepEqual(await reported(), [unchanged("gelöscht", "das Element <lb/>")]);
});

test("TC-SEC-02 Backspace at the start of a transcription line and Delete at its end join the lines by removing the <lb/> with the source line end beside it, wherever it stands in the source", () => {
  for (const [body, source] of [["<p>eins<lb/>\n      zwei</p>", "<lb/>\n      "], ["<p>eins\n      <lb/>zwei</p>", "\n      <lb/>"], ["<p>eins \n      <lb/>zwei</p>", "\n      <lb/>"]]) {
    const doc = teiDoc(body);
    const { state } = stateWith(doc);
    const joined = doc.replace(source, "");
    const back = pressKey(caretTo(state, doc.indexOf("zwei")), KEYS.Backspace).sliceDoc();
    const forward = pressKey(caretTo(state, doc.indexOf("eins") + (body.includes("eins ") ? 5 : 4)), KEYS.Delete).sliceDoc();
    for (const out of [back, forward]) {
      assert.equal(string(out, "count(//t:lb)"), "0", body);
      // A space typed before the line end stays, since it is drawn.
      assert.equal(string(out, "//t:p"), body.includes("eins ") ? "eins zwei" : "einszwei", body);
    }
    assert.equal(back, joined, body);
    assert.equal(forward, joined, body);
  }
});

test("TC-SEC-02 at the two ends of the main text Backspace and Delete do nothing and say nothing", async () => {
  const { state } = stateWith(LETTER);
  const first = LETTER.indexOf("Hotel Westminster");
  const last = LETTER.indexOf("Lesung durch den Geist erteilt") + "Lesung durch den Geist erteilt".length;
  refusals.length = 0;
  assert.equal(pressKey(caretTo(state, first), KEYS.Backspace).sliceDoc(), LETTER, "Backspace at the start");
  assert.equal(pressKey(caretTo(state, last), KEYS.Delete).sliceDoc(), LETTER, "Delete at the end");
  assert.deepEqual(await reported(), []);
  assert.equal(pressKey(caretTo(state, last), KEYS.Backspace).sliceDoc(), LETTER.slice(0, last - 1) + LETTER.slice(last), "one place in, the keys work");
});

test("TC-SEC-02 a passage dragged inside the editor that holds markup or a reference is refused with what it holds, and plain text moves", async () => {
  const doc = teiDoc('<p>Brief an Herrn &amp; Co. heute\n      <lb/>und <persName ref="#x">Reichner</persName> morgen</p>');
  const { state } = stateWith(doc);
  // As the editor dispatches a move: the passage goes, its plain text arrives at the drop place.
  const drag = (/** @type {number} */ from, /** @type {number} */ to, /** @type {number} */ at) =>
    state.update({ changes: [{ from, to }, { from: at, insert: plainText(doc.slice(from, to)) }], userEvent: "move.drop" }).state.sliceDoc();
  refusals.length = 0;
  const brief = doc.indexOf("Brief an");
  assert.equal(drag(doc.indexOf("Herrn"), doc.indexOf(" heute"), doc.indexOf("morgen")), doc, "a reference");
  assert.equal(drag(doc.indexOf("heute"), doc.indexOf(" <persName"), brief), doc, "a line break");
  assert.equal(drag(doc.indexOf("und <pers"), doc.indexOf(" morgen"), brief), doc, "a marked passage");
  assert.deepEqual(await reported(), [dragged("einen Zeichenverweis (&amp;)"), dragged("einen Zeilenumbruch"), dragged("eine Auszeichnung („Person“)")]);
  const word = doc.indexOf("heute");
  const moved = drag(word, word + 5, brief);
  assert.equal(moved, doc.slice(0, brief) + "heute" + doc.slice(brief, word) + doc.slice(word + 5));
  assert.equal(string(moved, "//t:p").slice(0, 10), "heuteBrief");
});

// The note on an undo or redo the view does not show comes from the view, so the browser case checks it.
test("TC-SEC-02 undo and redo stay possible in the text view, also of a change the view does not show", async () => {
  const { state } = stateWith(LETTER);
  const p = LETTER.indexOf("<p>", LETTER.indexOf("<body")) + 2;
  const withAttr = state.update({ changes: { from: p, insert: ' rend="x"' }, userEvent: "app.edit" }).state;
  refusals.length = 0;
  const undone = pressKey(withAttr, UNDO);
  assert.equal(undone.sliceDoc(), LETTER);
  const redone = pressKey(undone, REDO);
  assert.equal(redone.sliceDoc(), withAttr.sliceDoc());
  assert.deepEqual(await reported(), []);
  const first = LETTER.indexOf("Hotel Westminster");
  const typed = caretTo(state, first).update({ changes: { from: first, insert: "X" }, userEvent: "input.type" }).state;
  assert.equal(pressKey(typed, UNDO).sliceDoc(), LETTER);
  assert.deepEqual(await reported(), []);
});

test("TC-SEC-02 replace all with hits outside the main text says how many lie there and that the XML view replaces there", async () => {
  const doc = teiDoc("<p>Anna schreibt an Anna</p>", { header: "<title>Brief an Anna</title>" });
  const { state } = stateWith(doc);
  const hits = [...doc.matchAll(/Anna/g)].map((m) => ({ from: m.index ?? 0, to: (m.index ?? 0) + 4, insert: "Berta" }));
  assert.equal(hits.length, 3);
  refusals.length = 0;
  assert.equal(state.update({ changes: hits, userEvent: "input.replace.all" }).state.sliceDoc(), doc);
  assert.equal(state.update({ changes: hits.slice(0, 1), userEvent: "input.replace.all" }).state.sliceDoc(), doc);
  const body = hits.slice(1);
  const replaced = state.update({ changes: body, userEvent: "input.replace.all" }).state.sliceDoc();
  assert.equal(string(replaced, "//t:p"), "Berta schreibt an Berta");
  assert.deepEqual(await reported(), [
    "Nichts ersetzt: 1 von 3 Treffern liegt außerhalb des Haupttexts, wo die Textansicht nichts ändert. Dort ersetzt die XML-Ansicht.",
    "Nichts ersetzt: Der Treffer liegt außerhalb des Haupttexts, wo die Textansicht nichts ändert. Dort ersetzt die XML-Ansicht.",
  ]);
});

/**
 * A view as CodeMirror's commands see it, for a state without a page. It is
 * made from the editor's own prototype, so the commands skip atomic ranges as
 * they do in the editor; the line boundary of the Mac line commands is the
 * nearest line the view draws, as its kept line breaks, break widgets and page
 * widgets bound it. Wrapped lines do not exist here; the browser sweep presses
 * the keys on a page.
 * @param {EditorState} state @param {ReturnType<typeof textView>} tv @param {(tr: any) => void} dispatch
 */
function commandView(state, tv, dispatch) {
  const built = /** @type {any} */ (tv.info(state));
  /** @type {number[]} */
  const starts = [0];
  /** @type {number[]} */
  const ends = [];
  /** @type {{ from: number, to: number }[]} */
  const replaced = [];
  for (const c = built.deco.iter(); c.value; c.next()) {
    const { spec } = c.value;
    if (spec.class) continue;
    replaced.push({ from: c.from, to: c.to });
    if (spec.widget && /^tv-(break|page)/.test(spec.widget.cls)) {
      ends.push(c.from);
      starts.push(c.to);
    }
  }
  const doc = state.doc.toString();
  for (let i = doc.indexOf("\n"); i >= 0; i = doc.indexOf("\n", i + 1)) {
    if (replaced.some((r) => r.from <= i && i < r.to)) continue;
    ends.push(i);
    starts.push(i + 1);
  }
  ends.push(doc.length);
  const view = Object.create(EditorView.prototype);
  Object.defineProperties(view, {
    state: { value: state },
    dispatch: { value: dispatch },
    moveToLineBoundary: {
      value: (/** @type {any} */ range, /** @type {boolean} */ forward) =>
        EditorSelection.cursor(forward ? Math.min(...ends.filter((e) => e >= range.head)) : Math.max(...starts.filter((s) => s <= range.head))),
    },
  });
  return view;
}
/** The deleting keys of the editor with the commands they run, the Mac line commands included. */
const DELETING = /** @type {[string, (view: any) => boolean][]} */ ([
  ["Backspace", defaultKeymap.find((b) => b.key === "Backspace")?.run],
  ["Delete", defaultKeymap.find((b) => b.key === "Delete")?.run],
  ["Ctrl+Backspace", defaultKeymap.find((b) => b.key === "Mod-Backspace")?.run],
  ["Ctrl+Delete", defaultKeymap.find((b) => b.key === "Mod-Delete")?.run],
  ["Cmd+Backspace (Mac)", defaultKeymap.find((b) => b.mac === "Mod-Backspace" && !b.key)?.run],
  ["Cmd+Delete (Mac)", defaultKeymap.find((b) => b.mac === "Mod-Delete" && !b.key)?.run],
]);
const MARKS = new RegExp(`</?(${Object.keys(source.textView.marks).join("|")})[\\s/>]`);

/**
 * The gap between two pieces of text as both readings count it, and what it
 * draws: a page on a line of its own; in the lines layout each <lb/> before
 * the last block tag a line, then the block's line, then each further <lb/>
 * after its first; in the flow layout a block a line and an <lb/> or a line
 * end of the source a space, none after a hyphen.
 */
const newGap = () => ({ lbs: 0, before: 0, block: false, pages: 0, layout: false });
/** @param {ReturnType<typeof newGap>} gap @param {string} name */
function countTag(gap, name) {
  const cfg = source.textView;
  if (name === cfg.lineBreak) gap.lbs++;
  else if (name === cfg.pageBreak) Object.assign(gap, { pages: gap.pages + 1, lbs: 0, before: gap.pages ? gap.before : gap.before + gap.lbs });
  // After a page every further <lb/> is a line after it, block tags or not.
  else if (cfg.blocks.includes(name)) Object.assign(gap, gap.pages ? { block: true } : { block: true, before: gap.before + gap.lbs, lbs: 0 });
}
/** What the gap at the end of the main text draws: its pages, and in the lines layout its line breaks. @param {ReturnType<typeof newGap>} gap @param {"lines" | "flow"} layout */
function endText(gap, layout) {
  const lines = layout === "lines";
  if (gap.pages) return `\n${lines ? "\n".repeat(gap.before) : ""}${Array(gap.pages).fill("⎘").join("\n")}${lines ? "\n".repeat(gap.lbs) : ""}`;
  return lines ? "\n".repeat(gap.before + gap.lbs) : "";
}
/** @param {ReturnType<typeof newGap>} gap @param {string} out @param {"lines" | "flow"} layout */
function gapText(gap, out, layout) {
  const lines = layout === "lines";
  if (gap.pages) return `${out ? "\n" : ""}${lines && out ? "\n".repeat(gap.before) : ""}${Array(gap.pages).fill("⎘").join("\n")}\n${lines ? "\n".repeat(Math.max(gap.lbs - 1, 0)) : ""}`;
  if (gap.block) return lines ? "\n".repeat(gap.before + Math.max(gap.lbs, 1)) : "\n";
  if (gap.lbs && lines) return "\n".repeat(gap.lbs);
  if (gap.lbs || gap.layout) return gap.lbs && /[-¬]$/.test(out) ? "" : " ";
  return "";
}

/**
 * The offsets of the text around the content of each open spot the edition
 * draws in its meaning: its spots as its detectors find them, and the
 * delimiters its configuration names for their kind. Offsets count UTF-16
 * units, as the readings do.
 * @param {string} text
 */
function delimiterOffsets(text) {
  const at = new Set();
  for (const s of openSpots(text, openWork)) {
    const d = source.textView.delimiters?.find((x) => x.key === s.key);
    if (!d || s.to - s.from <= d.open.length + d.close.length || !text.startsWith(d.open, s.from) || !text.startsWith(d.close, s.to - d.close.length)) continue;
    for (let q = 0; q < d.open.length; q++) at.add(s.from + q);
    for (let q = 1; q <= d.close.length; q++) at.add(s.to - q);
  }
  return at;
}

/**
 * The main text as libxml2 reads it, in the notation of readSource below and
 * by the same rules, but from the parsed tree, so that the two readings share
 * neither code nor parser: a line end with the indentation after it as one
 * space, a page on a line of its own, a block as a line, an <lb/> as a line
 * or in the flow layout as a space (none after a hyphen), an empty mark as □.
 * @param {string} text @param {"lines" | "flow"} layout
 */
function readByLibxml2(text, layout) {
  const cfg = source.textView;
  return withDocument(text, (doc) => {
    let out = "";
    /** @type {ReturnType<typeof newGap> | null} */
    let gap = null;
    const open = () => (gap ??= newGap());
    const put = (/** @type {string} */ s) => {
      if (gap && (out || gap.pages)) out += gapText(gap, out, layout);
      gap = null;
      out += s;
    };
    const walk = (/** @type {any} */ node) => {
      for (let c = node.firstChild; c; c = c.next) {
        const kind = c.constructor.name;
        if (kind === "XmlText") {
          for (const part of c.content.split(/((?:\n[ \t]*)+)/)) {
            const delimiters = delimiterOffsets(part);
            if (/^\n/.test(part)) open().layout = true;
            else if (part) put(part.split("").filter((_, q) => !delimiters.has(q)).join(""));
          }
        } else if (kind === "XmlCData") put(c.content);
        else if (kind === "XmlElement") {
          if (c.name === cfg.lineBreak || c.name === cfg.pageBreak || cfg.blocks.includes(c.name)) countTag(open(), c.name);
          if (!c.firstChild && Object.hasOwn(cfg.marks, c.name)) put("□");
          else walk(c);
          if (cfg.blocks.includes(c.name)) countTag(open(), c.name);
        }
      }
    };
    walk(doc.find("//t:text/t:body", NS)[0]);
    return gap && out ? out + endText(gap, layout) : out;
  });
}

/**
 * Where the reviewed evidence file differs from the letter: its marks, which
 * carry a resp, its page breaks, its badges and its {...} remarks. The letter
 * is swept at every place; the evidence file at the places within 40
 * characters of one of these, which leaves out the plain text between them,
 * the same text the letter sweep covers. The whole run of both took about
 * 35 s, too long for the unit suite.
 * @param {string} doc
 */
const nearEvidence = (doc) => {
  const at = [...doc.matchAll(new RegExp(`</?(${Object.keys(source.textView.marks).join("|")})[\\s>]|<pb\\b|\\[\\?\\]|[{}]`, "g"))].map((m) => m.index ?? 0);
  return (/** @type {number} */ h) => at.some((p) => Math.abs(p - h) <= 40);
};
/**
 * The main text as a reader sees it, read from the source by the rules the
 * view is to follow and written apart from the view, so that its expectation
 * does not come from the code under test. Text stands as text, a reference as
 * its character, a line end of the source with the indentation after it as
 * one space, the delimiters of an open spot drawn in its meaning as nothing;
 * at a page break the page stands on a line of its own (⎘), a
 * paragraph or another block starts a line, and in the lines layout every
 * <lb/> starts one, two of them an empty line; in the flow layout an <lb/>
 * is a space, none after a hyphen. An empty mark stands as a box (□).
 * Comments and processing instructions stand as nothing. For each source
 * offset, lo and hi bound where a caret there is drawn in the reading.
 * Without `meaning` the delimiters stand as text.
 * @param {string} doc @param {"lines" | "flow"} layout
 */
function readSource(doc, layout, meaning = true) {
  const cfg = source.textView;
  const start = doc.indexOf(">", doc.indexOf("<body", doc.indexOf("<text"))) + 1;
  const end = doc.lastIndexOf("</body>");
  const lo = new Int32Array(doc.length + 1);
  const hi = new Int32Array(doc.length + 1);
  let out = "";
  /** @type {ReturnType<typeof newGap> | null} */
  let gap = null;
  let started = false;
  /** @type {number[]} */
  const pending = [];
  const open = () => (gap ??= newGap());
  const flush = () => {
    const before = out.length;
    if (gap && (started || gap.pages)) out += gapText(gap, out, layout);
    // A caret at the start of the gap stands behind the text before it, one at its end before the text after it.
    pending.forEach((p, i) => ([lo[p], hi[p]] = [i === pending.length - 1 ? out.length : before, i === 0 ? before : out.length]));
    pending.length = 0;
    gap = null;
  };
  const hidden = (/** @type {number} */ a, /** @type {number} */ b) => {
    open();
    for (let q = a; q < b; q++) pending.push(q);
  };
  const shown = (/** @type {number} */ q, /** @type {string} */ ch, /** @type {number} */ to = q + 1) => {
    if (gap) {
      pending.push(q);
      flush();
    } else [lo[q], hi[q]] = [out.length, out.length];
    for (let r = q + 1; r < to; r++) [lo[r], hi[r]] = [out.length, out.length + ch.length];
    started = true;
    out += ch;
  };
  const delimiters = meaning ? delimiterOffsets(doc) : new Set();
  const characters = (/** @type {number} */ a, /** @type {number} */ b) => {
    for (let q = a; q < b; ) {
      if (delimiters.has(q)) {
        hidden(q, q + 1);
        q++;
        continue;
      }
      const layoutRun = /^(?:\r?\n[ \t]*)+/.exec(doc.slice(q, b));
      if (layoutRun) {
        hidden(q, q + layoutRun[0].length);
        /** @type {any} */ (gap).layout = true;
        q += layoutRun[0].length;
      } else {
        shown(q, doc[q]);
        q++;
      }
    }
  };
  const TOKEN = /<!--[^]*?-->|<\?[^]*?\?>|<!\[CDATA\[([^]*?)\]\]>|<(\/?)([A-Za-z_][\w.:-]*)[^>]*?(\/?)>|&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z]+);/g;
  const NAMED = /** @type {Record<string, string>} */ ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" });
  for (let q = 0; q < start; q++) [lo[q], hi[q]] = [0, 0];
  let at = start;
  TOKEN.lastIndex = start;
  for (let m = TOKEN.exec(doc); m && m.index < end; m = TOKEN.exec(doc)) {
    characters(at, m.index);
    const to = m.index + m[0].length;
    at = to;
    if (m[5]) {
      const ref = m[5];
      shown(m.index, ref[0] === "#" ? String.fromCodePoint(ref[1] === "x" ? Number.parseInt(ref.slice(2), 16) : Number(ref.slice(1))) : (NAMED[ref] ?? m[0]), to);
      continue;
    }
    if (m[1] !== undefined) {
      for (let q = 0; q < m[1].length; q++) shown(m.index + 9 + q, m[1][q], q === 0 ? m.index + 10 : m.index + 10 + q);
      hidden(to - 3, to);
      continue;
    }
    const name = m[3];
    if (!name) {
      hidden(m.index, to);
      continue;
    }
    const closing = m[2] === "/";
    const empty = m[4] === "/";
    if (((name === cfg.lineBreak || name === cfg.pageBreak) && !closing) || cfg.blocks.includes(name)) countTag(open(), name);
    if (!closing && !empty && Object.hasOwn(cfg.marks, name) && doc.startsWith(`</${name}>`, to)) {
      // An empty mark: its box stands between the two tags, and the caret in it before the box.
      hidden(m.index, to);
      flush();
      [lo[to], hi[to]] = [out.length, out.length + 1];
      started = true;
      out += "□";
      const close = to + name.length + 3;
      hidden(to + 1, close);
      at = close;
      TOKEN.lastIndex = close;
      continue;
    }
    hidden(m.index, to);
  }
  characters(at, end);
  const last = out.length;
  if (gap && started) out += endText(gap, layout);
  // A caret in the run at the end stands behind the last text or on a line it draws.
  pending.forEach((p, i) => ([lo[p], hi[p]] = [last, i ? out.length : last]));
  for (let q = end; q <= doc.length; q++) [lo[q], hi[q]] = [out.length, out.length];
  return { text: out, lo, hi };
}

/** One drawn unit: a character, a pair of halves, a short run of white space, page and box signs, or the marker a badge stands for. */
const UNIT = new RegExp(`^(?:[^]|[\\uD800-\\uDBFF][\\uDC00-\\uDFFF]|[\\s⎘□]{1,3}|${source.textView.badges.map((b) => b.pattern).join("|")})$`);
/**
 * Whether reading `after` is reading `before` changed as a key says, at a place
 * in [lo, hi]: `insert` put in (also in place of an empty mark's box), or one
 * drawn unit removed before (`back`) or behind the place. In the flowing text
 * a hyphen hides the line break after it; removing the hyphen shows that line
 * break as the space it is drawn as there.
 * @param {string} before @param {string} after @param {number} lo @param {number} hi
 * @param {{ insert: string } | { back: boolean }} key
 * @returns {{ at: number, plain: boolean } | null} the reading offset where it changed, and whether as the key says without a named exception
 */
function changedAt(before, after, lo, hi, key) {
  for (let r = lo; r <= hi; r++) {
    if ("insert" in key) {
      // Typed behind such a hyphen the line break shows; a typed hyphen before one hides it.
      if (/[-¬]$/.test(before.slice(0, r)) && after === `${before.slice(0, r)}${key.insert} ${before.slice(r)}`) return { at: r, plain: false };
      if (/[-¬]$/.test(key.insert) && before[r] === " " && after === before.slice(0, r) + key.insert + before.slice(r + 1)) return { at: r, plain: false };
      continue;
    }
    const [a, b] = key.back ? [r - 1, r] : [r, r + 1];
    if (/^[-¬]$/.test(before.slice(a, b)) && after === `${before.slice(0, a)} ${before.slice(b)}`) return { at: r, plain: false };
    // A unit removed behind a hyphen leaves the hyphen before the line break, which it then hides.
    if (/[-¬]/.test(before[a - 1] ?? "") && UNIT.test(before.slice(a, b)) && before[b] === " " && after === before.slice(0, a) + before.slice(b + 1)) return { at: r, plain: false };
    // A unit that stood alone between two drawn white spaces, such as the last
    // letter of a line, leaves one run of source white space behind, drawn once.
    for (let k = 1; k <= 2; k++) {
      const [c, d] = key.back ? [r - k, r] : [r, r + k];
      // The end of the text counts as a line end.
      if (c < 1 || !UNIT.test(before.slice(c, d)) || !/[ \n]/.test(before[c - 1]) || !/[ \n]/.test(before[d] ?? "\n")) continue;
      if (after === before.slice(0, c - 1) + before.slice(d) || after === before.slice(0, c) + before.slice(d + 1)) return { at: r, plain: false };
    }
  }
  for (let r = lo; r <= hi; r++) {
    if ("insert" in key) {
      if (after === before.slice(0, r) + key.insert + before.slice(r)) return { at: r, plain: true };
      if (before[r] === "□" && after === before.slice(0, r) + key.insert + before.slice(r + 1)) return { at: r, plain: true };
      continue;
    }
    for (let k = 1; k <= 3; k++) {
      const [a, b] = key.back ? [r - k, r] : [r, r + k];
      if (a >= 0 && UNIT.test(before.slice(a, b)) && after === before.slice(0, a) + before.slice(b)) return { at: r, plain: true };
    }
  }
  return null;
}

const SWEPT = /** @type {[string, string, ((h: number) => boolean) | null][]} */ ([
  ["the letter at every place", LETTER, null],
  ["its reviewed evidence file near its marks, page breaks, badges and remarks", EVIDENCE, nearEvidence(EVIDENCE)],
]);
for (const [label, doc, chosen] of SWEPT) {
  for (const layout of /** @type {const} */ (["lines", "flow"])) {
    test(`TC-SEC-02 sweep of ${label} in the ${layout} layout: every deleting key at every caret place changes what the view draws or leaves the source as it was, with true refusals and silence only at the ends of the main text and the start of a paragraph`, { timeout: 300000 }, async () => {
      const { state, tv } = stateWith(doc, layout);
      // The reading that judges every step is first checked against libxml2.
      assert.equal(readSource(doc, layout).text, readByLibxml2(doc, layout));
      const root = /** @type {any} */ (tv.info(state)).root;
      // Every place the caret can rest on: what the arrow keys reach, which the browser sweep walks.
      const places = new Set();
      for (let p = root.from; p <= root.to; p++) places.add(caretTo(state, p).selection.main.head);
      const all = [...places].sort((x, y) => x - y);
      const [first, last] = [all[0], all.at(-1)];
      const sorted = chosen ? all.filter(chosen) : all;
      /** @type {string[]} */
      const problems = [];
      let removals = 0;
      let refused = 0;
      refusals.length = 0;
      for (const h of sorted) {
        const at = caretTo(state, h);
        const where = JSON.stringify(`${doc.slice(h - 15, h)}|${doc.slice(h, h + 15)}`);
        const startOfLine = /\{tv-(block-start|page-line)\}$/.test(drawnOf(state, tv, h, true));
        const read = readSource(doc, layout);
        for (const [key, run] of DELETING) {
          let next = at;
          try {
            run(commandView(at, tv, (/** @type {any} */ tr) => { next = tr.state; }));
          } catch (e) {
            problems.push(`${key} at ${where} threw ${/** @type {Error} */ (e).message}`);
            await reported();
            continue;
          }
          const said = await reported();
          const out = next.sliceDoc();
          const back = key.includes("Backspace");
          if (out !== doc) {
            removals++;
            const now = readSource(out, layout).text;
            if (now === read.text) problems.push(`${key} at ${where} changed the source and nothing a reader sees`);
            else if ((key === "Backspace" || key === "Delete") && !changedAt(read.text, now, read.lo[h], read.hi[h], { back }))
              problems.push(`${key} at ${where} changed what a reader sees other than by one unit at the caret: ${JSON.stringify(read.text.slice(read.lo[h] - 12, read.hi[h] + 12))} became ${JSON.stringify(now.slice(read.lo[h] - 12, read.hi[h] + 12))}`);
            if (!wellFormed(out)) problems.push(`${key} at ${where} left a document libxml2 does not read`);
            continue;
          }
          if (!said.length) {
            const quiet = back ? h === first || startOfLine : h === last;
            if (!quiet) problems.push(`${key} at ${where} did nothing and said nothing`);
            continue;
          }
          refused++;
          for (const m of said) {
            if (m.startsWith("Außerhalb") || m.includes("Die Auswahl")) problems.push(`${key} at ${where} said ${m}`);
            if (m.includes("Vor der Einfügemarke") && !back) problems.push(`${key} at ${where} speaks of before the caret: ${m}`);
            if (m.includes("Hinter der Einfügemarke") && back) problems.push(`${key} at ${where} speaks of behind the caret: ${m}`);
            if (m === REFUSED) {
              const run = back ? /(?:<[^<>]*>|\s)*$/.exec(doc.slice(0, h))?.[0] : /^(?:<[^<>]*>|\s)*/.exec(doc.slice(h))?.[0];
              if (!MARKS.test(run ?? "")) problems.push(`${key} at ${where} speaks of a mark where none stands: ${JSON.stringify(run)}`);
            }
          }
        }
      }
      assert.ok(sorted.length > (chosen ? 500 : 2000) && removals > 3 * sorted.length, JSON.stringify({ places: sorted.length, removals, refused }));
      assert.deepEqual(problems.slice(0, 12), [], `${problems.length} problems at ${sorted.length} places, ${removals} removals, ${refused} refusals`);
    });
  }
}

test("TC-SEC-02 a caret or an insertion behind the last visible text stands at its end, also in a corpus", () => {
  const doc = teiDoc("<p>Text</p>");
  const { state } = stateWith(doc);
  const end = doc.indexOf("Text") + 4;
  const expected = doc.slice(0, end) + "X" + doc.slice(end);
  assert.equal(edited(state, doc.length, doc.length, "X"), expected, "at the end of the document, as Ctrl+End places the caret");
  const after = doc.indexOf("</body>") + "</body>".length;
  assert.equal(edited(state, after, after, "X"), expected, "behind </body>");
  assert.equal(string(expected, "/t:TEI/t:text/t:body"), "\n    TextX\n  ");
  assert.equal(state.update({ selection: EditorSelection.cursor(doc.length) }).state.selection.main.head, end, "the caret after Ctrl+End");
  const corpus = `<teiCorpus xmlns="${TEI_NS}"><teiHeader/>\n<TEI><teiHeader/><text><body>\n<p>Mitglied eins</p>\n</body></text></TEI>\n<TEI><teiHeader/><text><body>\n<p>Mitglied zwei</p>\n</body></text></TEI>\n</teiCorpus>\n`;
  assert.ok(wellFormed(corpus));
  const c = stateWith(corpus);
  const one = corpus.indexOf("Mitglied eins") + "Mitglied eins".length;
  const typed = edited(c.state, corpus.length, corpus.length, "V");
  assert.equal(typed, corpus.slice(0, one) + "V" + corpus.slice(one));
  assert.equal(withDocument(typed, (d) => /** @type {string} */ (d.eval("string(/t:teiCorpus/t:TEI[1]//t:p)", NS))), "Mitglied einsV");
});

test("TC-SEC-02 a main text without visible text says so in the view, and typing anywhere gives the reason", async () => {
  const doc = teiDoc("<p/>");
  const { state, tv } = stateWith(doc);
  assert.equal(labelOf(state, tv), EMPTY_NOTE);
  refusals.length = 0;
  for (const at of [0, doc.indexOf("<p/>"), doc.length]) assert.equal(edited(state, at, at, "W"), doc);
  assert.deepEqual(await reported(), [NO_TEXT]);
});

test("TC-SEC-02 no change leaves „]]>“ in character data, which no parser accepts there", async () => {
  const doc = teiDoc("<p>a]>b und c]]x>d</p>");
  assert.ok(wellFormed(doc));
  const { state } = stateWith(doc);
  const bracket = doc.indexOf("]>b");
  const x = doc.indexOf("x>d");
  assert.ok(!wellFormed(doc.slice(0, bracket) + "]" + doc.slice(bracket)), "libxml2 refuses the typed result");
  assert.ok(!wellFormed(doc.slice(0, x) + doc.slice(x + 1)), "libxml2 refuses the deleted result");
  refusals.length = 0;
  assert.equal(edited(state, bracket, bracket, "]"), doc, "a typed ]");
  assert.equal(edited(state, bracket + 1, bracket + 1, "]]", "input.paste"), doc, "a pasted ]] between ] and >");
  assert.equal(edited(state, x, x + 1, "", "delete.forward"), doc, "a deleted x between ]] and >");
  assert.deepEqual(await reported(), [cdataEnd("geschrieben"), cdataEnd("gelöscht")]);
  const fine = edited(state, bracket, bracket, "[");
  assert.ok(wellFormed(fine), "another character there is written");
  assert.notEqual(fine, doc);
});

test("TC-SEC-02 a <body> nested in a floatingText or a group is passed over for the main text and named where nothing else qualifies", () => {
  const floating = teiDoc("<p>Haupt</p>").replace("<text><body>", "<text>\n<front><floatingText><body><p>Motto</p></body></floatingText></front>\n<body>");
  assert.ok(wellFormed(floating));
  const f = stateWith(floating);
  boundsAgree(floating, /** @type {any} */ (f.tv.info(f.state)).root);
  const only = `<TEI xmlns="${TEI_NS}"><teiHeader/><text>\n<front><floatingText><body><p>Motto</p></body></floatingText></front>\n<group><text><body><p>Teil</p></body></text></group></text></TEI>`;
  assert.ok(wellFormed(only));
  const o = stateWith(only);
  assert.equal(labelOf(o.state, o.tv), `Die Textansicht zeigt nichts: Gefunden sind ein <body> in Zeile 2 in <floatingText> und ein <body> in Zeile 3 in <group>. ${ONLY}`);
});

test("TC-SEC-02 a CDATA section stands for text: typing at the start of a body that begins with one lands before it, and typing behind one at a line end lands behind it", () => {
  const doc = teiDoc("<p><![CDATA[a<b]]> und\n      <lb/>weiter</p>");
  const { state, tv } = stateWith(doc);
  const root = /** @type {any} */ (tv.info(state)).root;
  const cdata = doc.indexOf("<![CDATA[");
  assert.equal(edited(state, root.from, root.from, "X"), doc.slice(0, cdata) + "X" + doc.slice(cdata));
  const lineEnd = teiDoc("<p>vor <![CDATA[a<b]]>\n      <lb/>weiter</p>");
  const l = stateWith(lineEnd);
  const end = lineEnd.indexOf("]]>") + 3;
  const out = edited(l.state, end, end, "X");
  assert.equal(out, lineEnd.slice(0, end) + "X" + lineEnd.slice(end));
  assert.equal(string(out, "//t:p"), "vor a<bX\n      weiter");
});

test("TC-SEC-02 the independent reading puts a space, a line and a page where the view draws them, in both layouts", () => {
  for (const layout of /** @type {const} */ (["lines", "flow"])) {
    const { state, tv } = stateWith(LETTER, layout);
    const read = readSource(LETTER, layout).text;
    const drawn = tv.drawn(state).replace(/Seite \d+/g, "⎘").replace(/([^]*)/g, "$1");
    // Badges stand for their marker; the reader keeps the marker.
    assert.equal(drawn.replace(/[ \t]*\n[ \t]*/g, "\n").trim(), read.replace(/\[\?\]/g, "?").replace(/[ \t]*\n[ \t]*/g, "\n").trim(), layout);
  }
});

test("TC-SEC-02 a source line end without <lb/> is drawn as a space and is a space: Backspace behind it, Delete before it and Ctrl+Backspace remove the white space it stands for", async () => {
  for (const layout of /** @type {const} */ (["lines", "flow"])) {
    for (const [body, kept] of [["<p>eins\n      zwei</p>", "<p>einszwei</p>"], ['<p>eins\n      <hi rend="b">zwei</hi></p>', '<p>eins<hi rend="b">zwei</hi></p>']]) {
      const doc = teiDoc(body);
      const { state, tv } = stateWith(doc, layout);
      assert.ok(readSource(doc, layout).text.includes("eins zwei"), layout);
      const zwei = caretTo(state, doc.indexOf("zwei"));
      const eins = caretTo(state, doc.indexOf("eins") + 4);
      for (const [at, key] of /** @type {const} */ ([[zwei, "Backspace"], [eins, "Delete"], [zwei, "Ctrl+Backspace"]])) {
        let next = at;
        /** @type {any} */ (DELETING.find(([k]) => k === key))[1](commandView(at, tv, (/** @type {any} */ tr) => { next = tr.state; }));
        const out = next.sliceDoc();
        assert.deepEqual(await reported(), [], `${layout} ${key} ${body}`);
        if (key === "Ctrl+Backspace") assert.notEqual(out, doc, `${layout} ${key} ${body}`);
        else assert.equal(out, teiDoc(kept), `${layout} ${key} ${body}`);
      }
    }
  }
});

test("TC-SEC-02 on the line of a page divider the caret rests at the next text, and typing there lands in the paragraph, never as character data of <div>", () => {
  for (const layout of /** @type {const} */ (["lines", "flow"])) {
    const { state, tv } = stateWith(LETTER, layout);
    const pb = LETTER.indexOf('<pb n="2"');
    const pbEnd = LETTER.indexOf("/>", pb) + 2;
    const die = LETTER.indexOf("die Bedingungen");
    for (const p of [pbEnd, pb, LETTER.indexOf("\n", pbEnd) + 3]) {
      assert.equal(tv.visiblePos(state, p), die, `${layout} at ${p}`);
      const out = edited(state, p, p, "X");
      assert.ok(out.includes("<lb/>Xdie Bedingungen"), `${layout} at ${p}`);
      assert.equal(string(out, "count(//t:div/text()[contains(., 'X')])"), "0");
    }
    // Behind the end tag of the paragraph before, still on its line, the caret rests at the end of its text.
    const after = LETTER.lastIndexOf("</p>", pb) + 4;
    const restlos = LETTER.indexOf("restlos") + "restlos".length;
    assert.equal(tv.visiblePos(state, after), restlos, layout);
    assert.ok(edited(state, after, after, "X").includes("restlosX\n"), layout);
  }
});

test("TC-SEC-02 an empty mark is drawn as a box: the caret stands in it after its last letter is deleted, typing goes into it with its link, and Backspace once more removes the element", async () => {
  const doc = teiDoc('<p>Herr <persName ref="#r">R</persName> hat</p>');
  const { state, tv } = stateWith(doc, "lines");
  const r = doc.indexOf("R<");
  const emptied = pressKey(caretTo(state, r + 1), KEYS.Backspace);
  assert.equal(emptied.sliceDoc(), doc.replace(">R<", "><"));
  assert.equal(emptied.selection.main.head, r);
  const box = /** @type {any} */ (tv.info(emptied)).hidden.find((/** @type {any} */ h) => h.from === r);
  assert.ok(box && //.test(box.shows), "the end tag is drawn as a box");
  const decos = [];
  for (const c = /** @type {any} */ (tv.info(emptied)).deco.iter(); c.value; c.next()) if (c.value.spec.widget) decos.push(c.value.spec.widget);
  const widget = decos.find((w) => /tv-empty/.test(w.cls));
  assert.ok(widget && /tv-el-persName/.test(widget.cls) && /persName/.test(widget.tip), "the box has the colour of its mark and names it");
  assert.equal(tv.visiblePos(emptied, r), r, "the caret rests in the box");
  const typed = emptied.update({ changes: { from: r, insert: "S" }, selection: EditorSelection.cursor(r + 1), userEvent: "input.type" }).state;
  assert.equal(string(typed.sliceDoc(), "string(//t:persName)"), "S");
  assert.equal(string(typed.sliceDoc(), "string(//t:persName/@ref)"), "#r");
  for (const key of /** @type {const} */ (["Backspace", "Delete"])) {
    const gone = pressKey(caretTo(emptied, r), KEYS[key]).sliceDoc();
    assert.equal(string(gone, "count(//t:persName)"), "0", key);
    assert.equal(string(gone, "string(//t:p)"), "Herr  hat", key);
  }
  assert.deepEqual(await reported(), []);
  // An empty unlinked mark found in a file is drawn the same way, with its open spot on the box.
  const unlinked = teiDoc("<p>Herr <persName></persName> hat</p>");
  const u = stateWith(unlinked, "lines");
  const ws = [];
  for (const c = /** @type {any} */ (u.tv.info(u.state)).deco.iter(); c.value; c.next()) if (c.value.spec.widget) ws.push(c.value.spec.widget.cls);
  assert.ok(ws.some((c) => /tv-empty/.test(c) && /tv-open/.test(c)), ws.join(" | "));
});

const NOT_SEEN = "Nichts geschrieben: Das Eingegebene wäre in der Textansicht nicht zu sehen. Die XML-Ansicht zeigt den Quelltext.";
const FLOW_BREAK = "Zeilenumbruch geschrieben. Im Fließtext ist er nicht zu sehen; die Ansicht „Zeilen“ zeigt ihn als neue Zeile.";
/** The state after the view's own Enter with the caret at `at`, and the caret where it puts it. @param {EditorState} state @param {number} at */
const pressEnter = (state, at) => {
  const enter = /** @type {any} */ (state.facet(keymap).flat().find((b) => b.key === "Enter")).run;
  const from = state.update({ selection: EditorSelection.cursor(at), filter: false }).state;
  let next = from;
  enter({ state: from, dispatch: (/** @type {any} */ t) => { next = "startState" in t ? t.state : from.update(t).state; } });
  return next;
};

test("TC-SEC-02 typed input is seen: Enter at a line start draws an empty line, a space at a line end or start is drawn, and an Enter the flowing text does not show says so", async () => {
  const doc = teiDoc("<p>eins\n      <lb/>zwei</p>");
  const lines = stateWith(doc, "lines");
  const zwei = caretTo(lines.state, doc.indexOf("zwei")).selection.main.head;
  const entered = pressEnter(lines.state, zwei);
  assert.notEqual(entered.sliceDoc(), doc);
  assert.ok(readSource(entered.sliceDoc(), "lines").text.includes("eins\n\nzwei"));
  assert.ok(lines.tv.drawn(entered).includes("eins\n\nzwei"), JSON.stringify(lines.tv.drawn(entered).slice(-40)));
  for (const p of [doc.indexOf("eins") + 4, zwei]) {
    const spaced = lines.state.update({ changes: { from: p, insert: " " }, selection: EditorSelection.cursor(p + 1), userEvent: "input.type" }).state;
    assert.notEqual(spaced.sliceDoc(), doc, `space at ${p}`);
    assert.notEqual(lines.tv.drawn(spaced), lines.tv.drawn(lines.state), `space at ${p}`);
    assert.notEqual(readSource(spaced.sliceDoc(), "lines").text, readSource(doc, "lines").text, `space at ${p}`);
  }
  assert.deepEqual(await reported(), []);
  const flow = stateWith(doc, "flow");
  const flowEntered = pressEnter(flow.state, doc.indexOf("eins") + 4);
  assert.equal(string(flowEntered.sliceDoc(), "count(//t:lb)"), "2");
  assert.deepEqual(await reported(), [FLOW_BREAK]);
  // Enter after the last text of the main text draws a line too, and a page break after it its divider.
  for (const tail of ["", '\n    <pb n="2"/>']) {
    const last = teiDoc(`<p>eins</p>${tail}`);
    const s = stateWith(last, "lines");
    const end = pressEnter(s.state, last.indexOf("eins") + 4);
    assert.notEqual(s.tv.drawn(end), s.tv.drawn(s.state), tail);
    assert.ok(s.tv.drawn(end).endsWith(`eins\n${tail ? "\nSeite 2" : ""}`), JSON.stringify(s.tv.drawn(end).slice(-30)));
    assert.equal(readSource(end.sliceDoc(), "lines").text, `eins\n${tail ? "\n⎘" : ""}`);
  }
});

test("TC-SEC-02 a line break in pasted text becomes in the lines layout what Enter writes, and stays a line end of the source in the flowing text", async () => {
  const doc = teiDoc("<p>eins zwei</p>");
  const at = doc.indexOf("zwei");
  const pasted = (/** @type {"lines" | "flow"} */ layout) => stateWith(doc, layout).state.update({ changes: { from: at, insert: "a\nb" }, userEvent: "input.paste" }).state.sliceDoc();
  assert.equal(pasted("lines"), doc.replace("eins zwei", "eins a\n    <lb/>bzwei"));
  assert.equal(pasted("flow"), doc.replace("eins zwei", "eins a\nbzwei"));
  assert.ok(readSource(pasted("flow"), "flow").text.includes("eins a bzwei"));
  assert.deepEqual(await reported(), []);
});

test("TC-SEC-02 a drawn line is a line: after Enter at the end of a paragraph or page the caret rests on the new line, a click on it reaches it, typing goes onto it inside the paragraph, Backspace removes it and a second Enter adds another one", async () => {
  for (const [word, next] of [["Liebe Frau Meingast!", "Vor allem"], ["restlos", "die Bedingungen"], ["Mit besten Grüssen Ihr", "Stefan"]]) {
    const { state, tv } = stateWith(LETTER, "lines");
    const at = LETTER.indexOf(word) + word.length;
    const entered = pressEnter(state, at);
    const h = entered.selection.main.head;
    const src = entered.sliceDoc();
    assert.equal(src.slice(h - 5, h), "<lb/>", word);
    assert.equal(tv.visiblePos(entered, h), h, `${word}: the caret rests on the new line`);
    const line = drawnLines(entered, tv, h);
    assert.equal(line, drawnLines(entered, tv, at) + 1, `${word}: the caret is drawn on the line after the text`);
    for (let p = at + 1; p < src.indexOf(next, h); p++) if (drawnLines(entered, tv, p) === line) assert.equal(tv.visiblePos(entered, p), h, `${word}: a click at ${p} on the new line`);
    const typed = entered.update({ changes: { from: h, insert: "Q" }, selection: EditorSelection.cursor(h + 1), userEvent: "input.type" }).state.sliceDoc();
    assert.equal(typed, `${src.slice(0, h)}Q${src.slice(h)}`, word);
    assert.ok(readSource(typed, "lines").text.includes(`${word}\nQ\n`), word);
    assert.equal(pressKey(entered, KEYS.Backspace).sliceDoc(), LETTER, `${word}: Backspace on the new line removes it`);
    const twice = pressEnter(entered, h);
    const h2 = twice.selection.main.head;
    assert.equal(tv.visiblePos(twice, h2), h2, `${word}: the caret rests on the second new line`);
    assert.ok(readSource(twice.sliceDoc(), "lines").text.includes(`${word}\n\n\n`), word);
    const typed2 = twice.update({ changes: { from: h2, insert: "Q" }, selection: EditorSelection.cursor(h2 + 1), userEvent: "input.type" }).state.sliceDoc();
    assert.ok(readSource(typed2, "lines").text.includes(`${word}\n\nQ\n`), word);
  }
  assert.deepEqual(await reported(), []);
});

test("TC-SEC-02 text typed after Enter at the end of a paragraph on one line, or in the empty paragraph of a new document, stands behind the new line break in both layouts and line endings, and undo leads back to the bytes", async () => {
  for (const separator of ["\n", "\r\n"]) {
    for (const [body, want] of [["<p>A</p>", "<p>A\n    <lb/>B</p>"], ["<p></p>", "<p>\n    <lb/>B</p>"]]) {
      for (const layout of /** @type {const} */ (["lines", "flow"])) {
        const doc = teiDoc(body).replace(/\n/g, separator);
        const { state, tv } = stateWith(doc, layout, separator);
        const at = body === "<p></p>" ? tv.visiblePos(state, 0) : state.doc.toString().indexOf("A</p>") + 1;
        const entered = pressEnter(state, at);
        const h = entered.selection.main.head;
        const typed = entered.update({ changes: { from: h, insert: "B" }, selection: EditorSelection.cursor(h + 1), userEvent: "input.type" }).state;
        assert.equal(typed.sliceDoc(), teiDoc(want).replace(/\n/g, separator), `${body} ${layout} ${JSON.stringify(separator)}`);
        let back = typed;
        for (let n = 0; n < 10 && pressKey(back, UNDO) !== back; n++) back = pressKey(back, UNDO);
        assert.equal(back.sliceDoc(), doc, `${body} ${layout} ${JSON.stringify(separator)}: undo`);
      }
    }
  }
  await reported();
});

test("TC-SEC-02 in a document with CRLF line ends the caret stands right behind what Enter and a paste of several lines wrote", async () => {
  const crlf = LETTER.replace(/\n/g, "\r\n");
  const typed = (/** @type {EditorState} */ s) => {
    const h = s.selection.main.head;
    return s.update({ changes: { from: h, insert: "Q" }, selection: EditorSelection.cursor(h + 1), userEvent: "input.type" }).state;
  };
  for (const layout of /** @type {const} */ (["lines", "flow"])) {
    const { state } = stateWith(crlf, layout, "\r\n");
    const at = state.doc.toString().indexOf("Vor allem") + "Vor al".length;
    const entered = typed(pressEnter(state, at));
    assert.ok(entered.sliceDoc().includes("Vor al\r\n        <lb/>Qlem"), `${layout} Enter: ${JSON.stringify(entered.doc.toString().slice(at - 6, at + 24))}`);
    const pasted = typed(state.update({ changes: { from: at, insert: state.toText("a\r\nb") }, selection: EditorSelection.cursor(at + 3), userEvent: "input.paste" }).state);
    const want = layout === "lines" ? "Vor ala\r\n        <lb/>bQlem" : "Vor ala\r\nbQlem";
    assert.ok(pasted.sliceDoc().includes(want), `${layout} paste: ${JSON.stringify(pasted.doc.toString().slice(at - 6, at + 24))}`);
  }
  assert.deepEqual(await reported(), []);
});

const BETWEEN = "Nichts geschrieben: Die Auswahl beginnt zwischen Absätzen oder Seiten, vor dem ersten oder hinter dem letzten Text, wo kein Text stehen kann. Einen markierten Seitenumbruch entfernen Rücktaste und Entf.";

test("TC-SEC-02 typing or pasting over a selection between blocks or pages is refused with the reason, and Backspace on a selected page break removes it", async () => {
  const paper = readFileSync(new URL("../editions/szd/data/aufsatzablage/o_szd.2412.tei.xml", import.meta.url), "utf8");
  const card = readFileSync(new URL("../editions/szd/data/lebensdokumente/o_szd.153.tei.xml", import.meta.url), "utf8");
  const pb3 = paper.indexOf('<pb n="3"');
  const pb3End = paper.indexOf("/>", pb3) + 2;
  const div = card.indexOf(">", card.indexOf("<div")) + 1;
  const last = card.indexOf("/>", card.indexOf('<pb n="2"')) + 2;
  /** @type {[string, number, number][]} */
  const cases = [[paper, pb3, pb3End], [card, div, card.indexOf('<pb n="1"')], [card, last, card.indexOf('<pb n="3"')]];
  for (const [doc, from, to] of cases) {
    for (const layout of /** @type {const} */ (["lines", "flow"])) {
      for (const userEvent of ["input.type", "input.paste"]) {
        const { state } = stateWith(doc, layout);
        const out = state.update({ changes: { from, to, insert: "X" }, selection: EditorSelection.cursor(from + 1), userEvent }).state.sliceDoc();
        assert.equal(out, doc, `${layout} ${userEvent} over ${JSON.stringify(doc.slice(from, to))}`);
        assert.deepEqual(await reported(), [BETWEEN], `${layout} ${userEvent} over ${JSON.stringify(doc.slice(from, to))}`);
      }
    }
  }
  const { state } = stateWith(paper, "lines");
  const gone = state.update({ changes: { from: pb3, to: pb3End }, selection: EditorSelection.cursor(pb3), userEvent: "delete.selection" }).state.sliceDoc();
  assert.equal(gone, paper.slice(0, pb3) + paper.slice(pb3End));
  assert.deepEqual(await reported(), []);
});

/** A seeded generator of numbers in [0, 1). @param {number} seed */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Text standing directly in an element of the letter that holds none of its own, where the view draws none. */
const NO_TEXT_THERE = "count(//t:body/text()[normalize-space()] | //t:div/text()[normalize-space()])";

for (const [layout, seed, separator] of /** @type {const} */ ([["lines", 1222, "\n"], ["flow", 2026, "\n"], ["lines", 2412, "\r\n"]])) {
  const crlf = separator === "\r\n";
  const start = crlf ? LETTER.replace(/\n/g, "\r\n") : LETTER;
  test(`TC-SEC-02 seeded sequence of ordinary work on the letter${crlf ? " with CRLF line ends" : ""} in the ${layout} layout: typing, Enter also at the end of paragraphs and pages, the deleting keys, clicks and selections also between blocks, cut, paste of words and lines, undo and redo keep the document well-formed, put typed text on the line where the caret is drawn and the caret behind it, change what a reader sees as each key says at the caret or leave the source as it was, and undo leads back to the bytes of the start`, { timeout: 120000 }, async () => {
    const tv = textView(source.textView, hooks, layout);
    // Every step its own undo step, kept, so that undo can lead back to the start.
    let state = EditorState.create({ doc: start, extensions: [EditorState.lineSeparator.of(separator), sameLineBreaks, history({ minDepth: 1e6, newGroupDelay: 0 }), tv.extension] });
    const random = seeded(seed);
    const pick = (/** @type {number} */ n) => Math.floor(random() * n);
    const root = /** @type {any} */ (tv.info(state)).root;
    const somewhere = () => tv.visiblePos(state, root.from + pick(state.doc.length - root.from - 30));
    /** A run where text cannot stand: between blocks or pages, before the first text or behind the last. */
    const between = () => {
      const built = /** @type {any} */ (tv.info(state));
      const runs = [...built.gaps.filter((/** @type {any} */ g) => g.wall && !g.end), { from: built.root.from, to: tv.visiblePos(state, 0) }, { from: tv.visiblePos(state, state.doc.length), to: built.root.to }];
      return runs[pick(runs.length)];
    };
    /** The end of the text of a paragraph or a page, where Enter starts a line at its end. */
    const blockEnd = () => {
      const walls = /** @type {any} */ (tv.info(state)).gaps.filter((/** @type {any} */ g) => g.wall && !g.end);
      return walls.length && random() < 0.85 ? walls[pick(walls.length)].from : tv.visiblePos(state, state.doc.length);
    };
    state = caretTo(state, somewhere());
    /** @type {string[]} */
    const steps = [];
    let clipboard = "fern";
    let context = "";
    /** @type {number[]} steps that follow a placed one, such as typing after Enter */
    const forced = [];
    const fail = (/** @type {string} */ why) => assert.fail(`seed ${seed}, step ${steps.at(-1)?.split(":")[0]}: ${why}\n${context}\n${steps.slice(-25).join("\n")}`);
    refusals.length = 0;
    for (let i = 0; i < 4000; i++) {
      // Offsets count a line end as one, as the editor does, also where the bytes hold CRLF.
      const doc = state.doc.toString();
      const bytes = state.sliceDoc();
      const wasForced = forced.length > 0;
      let roll = forced.shift() ?? pick(18);
      let aim = "";
      if (roll < 14 && !wasForced && random() < 0.3) state = caretTo(state, somewhere());
      if (roll === 14) {
        // Enter at the end of a paragraph or page, then typing and Backspace on the new line.
        state = caretTo(state, blockEnd());
        aim = "at a block end, ";
        roll = 4;
        forced.push(...(random() < 0.5 ? [0, 5, 5] : [4, 0, 5]));
      } else if (roll === 15) {
        // A paste of several lines, then typing behind it.
        clipboard = `${["fern", "nah", "weit"][pick(3)]}\n${["hin", "her", "ab"][pick(3)]}`;
        roll = 11;
        forced.push(0);
      } else if (roll === 16) {
        // A click that ends in the run between blocks, then typing.
        const g = between();
        state = caretTo(state, g.from + pick(g.to - g.from + 1));
        aim = "after a click between blocks, ";
        roll = 0;
      }
      const head = state.selection.main.head;
      const before = state;
      const read = readSource(doc, layout);
      const where = `${JSON.stringify(doc.slice(head - 12, head))}|${JSON.stringify(doc.slice(head, head + 12))}`;
      // Behind a line break the flowing text does not draw, as one Enter wrote at a block end, text follows it after a space.
      const unseen = layout === "flow" && /** @type {any} */ (tv.info(state)).emptyLines.some((/** @type {any} */ e) => e.at === head);
      const lead = unseen && !/[-¬]$/.test(read.text.slice(0, read.lo[head])) ? " " : "";
      /** @type {{ insert: string } | { back: boolean } | null} */
      let expect = null;
      let name = "";
      if (roll <= 3) {
        const c = "aeinrstuäß "[pick(11)];
        name = `type ${JSON.stringify(c)}`;
        state = state.update({ changes: { from: head, insert: c }, selection: EditorSelection.cursor(head + 1), userEvent: "input.type" }).state;
        expect = { insert: lead + c };
      } else if (roll === 4) {
        if (tv.markAt(state, head)) continue;
        name = "Enter";
        state = pressEnter(state, head);
        expect = { insert: layout === "lines" ? "\n" : " " };
      } else if (roll <= 8) {
        const [key, run] = DELETING[[0, 1, 0, 1, 2, 3][roll - 5] ?? pick(DELETING.length)];
        name = key;
        let next = state;
        run(commandView(state, tv, (/** @type {any} */ tr) => { next = tr.state; }));
        state = next;
        if (key === "Backspace" || key === "Delete") expect = { back: key === "Backspace" };
      } else if (roll <= 10 || roll === 17) {
        // Selections stay short, so that the document keeps the size of a letter over thousands of steps.
        let a = somewhere();
        let b = tv.visiblePos(state, Math.min(a + 1 + pick(60), state.doc.length));
        if (roll === 17) {
          // One that lies in the run between blocks, such as a page break alone.
          const g = between();
          const pages = /** @type {any} */ (tv.info(state)).tokens.filter((/** @type {any} */ t) => t.name === "pb" && t.from >= g.from && t.to <= g.to);
          const pb = pages.length && random() < 0.5 ? pages[pick(pages.length)] : null;
          a = pb ? pb.from : g.from + pick(g.to - g.from);
          b = pb ? pb.to : a + 1 + pick(g.to - a);
        }
        if (b <= a) continue;
        const kind = roll === 17 ? 1 + pick(2) * 2 : pick(3);
        name = `${["delete", "type over", "cut", "paste over"][kind]} ${a}..${b}`;
        if (kind === 2) clipboard = [...(plainText(doc.slice(a, b)) || clipboard)].slice(0, 40).join("");
        const insert = kind === 1 ? "Q" : kind === 3 ? state.toText(clipboard.replace(/\n/g, state.lineBreak)) : "";
        state = state.update({ changes: { from: a, to: b, insert }, selection: EditorSelection.cursor(a + insert.length), userEvent: ["delete.selection", "input.type", "delete.cut", "input.paste"][kind] }).state;
      } else if (roll === 11) {
        name = `paste ${JSON.stringify(clipboard.slice(0, 20))}`;
        // As the editor pastes: the line ends of the document, and the caret behind the pasted text.
        const pasted = state.toText(clipboard.replace(/\n/g, state.lineBreak));
        state = state.update({ changes: { from: head, insert: pasted }, selection: EditorSelection.cursor(head + pasted.length), userEvent: "input.paste" }).state;
        // Words and lines of words are judged; a clipboard cut from the letter may hold white space the reading joins.
        if (/^[^\s]+(\n[^\s]+)*$/.test(clipboard)) expect = { insert: lead + (layout === "lines" ? clipboard : clipboard.replace(/\n/g, " ")) };
      } else {
        name = roll === 12 ? "undo" : "redo";
        state = pressKey(state, roll === 12 ? UNDO : REDO);
        // The caret undo leaves is not judged; the next step starts where the view lets it stand.
        state = caretTo(state, state.selection.main.head);
      }
      steps.push(`${i}: ${aim}${name} at ${head} ${where}`);
      const out = state.sliceDoc();
      const said = await reported();
      if (out === bytes) continue;
      const now = state.doc.toString();
      let d = 0;
      while (d < doc.length && doc[d] === now[d]) d++;
      context = `source before ${JSON.stringify(doc.slice(d - 40, d + 40))}\nsource after  ${JSON.stringify(now.slice(d - 40, d + 40))}`;
      if (!wellFormed(out)) fail("libxml2 does not read the document");
      if (string(out, NO_TEXT_THERE) !== "0") fail("text was written where the view draws none, directly in <body> or <div>");
      const reading = readSource(now, layout);
      if (name === "Enter" && layout === "flow" && reading.text === read.text && said.includes(FLOW_BREAK)) continue;
      // Undo and redo repeat earlier steps; one the view does not show is named by its note, which needs a page.
      if (reading.text === read.text && (name === "undo" || name === "redo")) continue;
      // Without any text the view shows its note that the main text holds none, with no page or line.
      if (reading.text === "" && [...read.text.replace(/[\s⎘]/g, "")].length === 1) continue;
      if (reading.text === read.text) fail(`the source changed and nothing a reader sees (${said.join(" / ")})`);
      if (!expect) continue;
      const found = changedAt(read.text, reading.text, read.lo[head], read.hi[head], expect);
      // An edit that breaks or forms a marker drawn in its meaning, such as a
      // pasted line end in an insertion, also shows or hides its delimiters;
      // it is judged on the readings that keep them.
      if (!found && delimiterOffsets(doc).size !== delimiterOffsets(now).size) {
        const raw = readSource(doc, layout, false);
        if (changedAt(raw.text, readSource(now, layout, false).text, raw.lo[head], raw.hi[head], expect)) continue;
      }
      if (!found) fail(`what a reader sees changed other than by the key at the caret: ${JSON.stringify(read.text.slice(read.lo[head] - 15, read.hi[head] + 15))} became ${JSON.stringify(reading.text.slice(read.lo[head] - 15, read.hi[head] + 16))}`);
      if (!("insert" in expect) || !found?.plain) continue;
      // Typed text stands on the line the caret was drawn on, counted from the first text.
      const first = tv.visiblePos(before, 0);
      let anchor = first;
      while (anchor < doc.length && read.lo[anchor] !== read.hi[anchor]) anchor++;
      const drawnLine = drawnLines(before, tv, head) - drawnLines(before, tv, anchor);
      const readLine = readLines(read.text, found.at) - readLines(read.text, read.lo[anchor]);
      // A caret a cut or deletion left before the first text is drawn before it, and typing goes to that text (placeFor); it is not judged here.
      if (name !== "Enter" && head >= first && drawnLine !== readLine) fail(`typed on drawn line ${drawnLine}, written on line ${readLine} of the reading: ${JSON.stringify(reading.text.slice(found.at - 20, found.at + 20))}`);
      // And the caret stands right behind what was written.
      const behind = found.at + expect.insert.length;
      const h = state.selection.main.head;
      if (reading.lo[h] > behind || reading.hi[h] < behind) fail(`the caret stands at ${h}, drawn at ${reading.lo[h]}..${reading.hi[h]} of the reading, not behind what was written at ${behind}: ${JSON.stringify(now.slice(h - 20, h))}|${JSON.stringify(now.slice(h, h + 20))}`);
    }
    for (let n = 0; n < 1e5 && pressKey(state, UNDO) !== state; n++) state = pressKey(state, UNDO);
    assert.equal(state.sliceDoc(), start, `seed ${seed}: undo leads back to the start`);
  });
}

test("TC-SEC-02 an empty mark at the start, at the end or as the sole content of <body> is reachable and receives typed text", async () => {
  refusals.length = 0;
  for (const [label, body, want] of [
    ["sole", "<p><persName></persName></p>", "<p><persName>A</persName></p>"],
    ["start", "<p><persName></persName> world</p>", "<p><persName>A</persName> world</p>"],
    ["end", "<p>Hello <persName></persName></p>", "<p>Hello <persName>A</persName></p>"],
  ]) {
    const doc = teiDoc(body);
    const inside = doc.indexOf("</persName>");
    const { state, tv } = stateWith(doc, "lines");
    assert.equal(tv.visiblePos(state, inside), inside, `${label}: caret rests inside empty mark`);
    const typed = state.update({ changes: { from: inside, insert: "A" }, selection: EditorSelection.cursor(inside + 1), userEvent: "input.type" }).state.sliceDoc();
    assert.equal(typed, teiDoc(want), `${label}: typing enters empty mark`);
  }
  assert.deepEqual(await reported(), []);
});

test("TC-SEC-02 TC-FID-02 a drawn empty line before the first text is editable, and Enter at the start of the first paragraph draws a new line", async () => {
  refusals.length = 0;
  const plain = `<TEI xmlns="${TEI_NS}"><text><body>\n  <p>First</p>\n  <p>Second</p>\n</body></text></TEI>`;
  const p = stateWith(plain, "lines");
  const atFirst = plain.indexOf("First");
  const entered = pressEnter(p.state, atFirst);
  assert.notEqual(p.tv.drawn(entered), p.tv.drawn(p.state), "Enter at start of first paragraph changes what is drawn");
  const withEmpty = `<TEI xmlns="${TEI_NS}"><text><body>\n  <p>\n  <lb/>\n  <lb/>First</p>\n</body></text></TEI>`;
  const e = stateWith(withEmpty, "lines");
  const afterFirstLb = withEmpty.indexOf("<lb/>") + 5;
  assert.equal(e.tv.visiblePos(e.state, afterFirstLb), afterFirstLb, "caret rests on leading empty line");
  const typed = e.state.update({ changes: { from: afterFirstLb, insert: "X" }, selection: EditorSelection.cursor(afterFirstLb + 1), userEvent: "input.type" }).state.sliceDoc();
  assert.equal(typed, withEmpty.slice(0, afterFirstLb) + "X" + withEmpty.slice(afterFirstLb));
  assert.deepEqual(await reported(), []);
});

test("open deletions and insertions are drawn in their meaning: their delimiters are hidden, their content is marked by kind, the source stays as it is, and a broken marker shows its text again", async () => {
  for (const layout of /** @type {const} */ (["lines", "flow"])) {
    const { state, tv } = stateWith(LETTER, layout);
    const drawn = drawnOf(state, tv);
    assert.ok(drawn.includes("Dr. Hamb[?]"), JSON.stringify(drawn.slice(drawn.indexOf("Dr. H"), drawn.indexOf("Dr. H") + 20)));
    assert.ok(drawn.includes("ich bitte sende ich selbst"), "the insertion without its braces");
    assert.ok(!/~~|[{}]/.test(drawn), "no delimiter is drawn");
    assert.equal(state.sliceDoc(), LETTER, "drawing changes no byte");
    const built = /** @type {any} */ (tv.info(state));
    const del = LETTER.indexOf("~~amb~~");
    const add = LETTER.indexOf("{sende ich selbst}");
    assert.deepEqual(
      built.hidden.filter((/** @type {any} */ h) => h.kind === "delimiter").slice(0, 4).map((/** @type {any} */ h) => LETTER.slice(h.from, h.to)),
      ["~~", "~~", "{", "}"],
    );
    /** @type {string[]} */
    const meanings = [];
    for (const c = built.deco.iter(); c.value; c.next()) if (/tv-meaning/.test(c.value.spec.class ?? "")) meanings.push(`${c.value.spec.class}:${LETTER.slice(c.from, c.to)}`);
    assert.deepEqual(meanings.slice(0, 2), ["tv-meaning tv-meaning-del:amb", "tv-meaning tv-meaning-add:sende ich selbst"]);
    // The open spot keeps its delimiters, so F8 selects the marker the annotation action takes.
    const spot = openSpots(LETTER, openWork).find((s) => s.key === "del");
    assert.deepEqual([spot?.from, spot?.to], [del, del + 7]);
    const selected = state.update({ selection: EditorSelection.range(del, del + 7) }).state.selection.main;
    assert.deepEqual([selected.from, selected.to], [del, del + 7]);
    assert.ok(add > del);
  }
  // Typing over the content and the closing delimiter breaks the marker, and its text shows again.
  const { state, tv } = stateWith(LETTER);
  const del = LETTER.indexOf("~~amb~~");
  const broken = state.update({ changes: { from: del + 2, to: del + 7, insert: "x" }, userEvent: "input.type" }).state;
  assert.equal(broken.sliceDoc(), `${LETTER.slice(0, del + 2)}x${LETTER.slice(del + 7)}`);
  assert.ok(drawnOf(broken, tv).includes("Dr. H~~x[?]"));
  assert.deepEqual(await reported(), []);
});

test("beside the hidden delimiters of an open spot the keys work on what is drawn: Delete and Backspace take its letters, typing stands outside before it and inside at its end, at a line start behind the line break and before the delimiter, and a selection of a delimiter alone is refused", async () => {
  const doc = teiDoc("<p>\n      <lb/>Dr. H~~amb~~ und\n      <lb/>~~beta~~ gamma</p>");
  const { state, tv } = stateWith(doc);
  const del = doc.indexOf("~~amb~~");
  // The places before and behind the opening delimiter are one place, before it.
  const start = tv.visiblePos(state, del + 2);
  assert.equal(start, del);
  const at = caretTo(state, start);
  const run = (/** @type {EditorState} */ s, /** @type {string} */ key) => {
    let next = s;
    /** @type {any} */ (defaultKeymap.find((b) => b.key === key)?.run)(commandView(s, tv, (/** @type {any} */ tr) => { next = tr.state; }));
    return next.sliceDoc();
  };
  assert.equal(run(at, "Delete"), doc.replace("~~amb~~", "~~mb~~"));
  assert.equal(edited(at, start, start, "X"), doc.replace("H~~amb", "HX~~amb"));
  const end = tv.visiblePos(state, del + 7);
  assert.equal(end, del + 5, "at the end of its content the caret rests inside");
  assert.equal(run(caretTo(state, end), "Backspace"), doc.replace("~~amb~~", "~~am~~"));
  assert.equal(edited(state, end, end, "s"), doc.replace("~~amb~~", "~~ambs~~"));
  // At the start of a line: behind <lb/>, before the delimiter; Backspace joins the lines.
  const beta = doc.indexOf("~~beta~~");
  const lineStart = tv.visiblePos(state, beta + 2);
  assert.equal(lineStart, beta);
  assert.equal(edited(state, lineStart, lineStart, "Y"), doc.replace("<lb/>~~beta", "<lb/>Y~~beta"));
  assert.equal(run(caretTo(state, lineStart), "Backspace"), doc.replace(" und\n      <lb/>~~beta", " und~~beta"));
  // A delimiter alone is source the view does not show.
  refusals.length = 0;
  assert.equal(edited(state, del, del + 2, "", "input.replace"), doc);
  assert.deepEqual(await reported(), ["Nichts gelöscht: Die Auswahl enthält nur Quelltext, den die Textansicht nicht zeigt. Die XML-Ansicht zeigt den Quelltext."]);
  assert.equal(edited(state, del + 1, del + 1, "Z"), doc);
  assert.match(String((await reported())[0]), /Marker einer offenen Stelle/);
});

test("a gap that closes two blocks, as between two stanzas, starts its line with more space, and nothing drawn changes", () => {
  const doc = teiDoc("<lg>\n      <l>eins</l>\n      <l>zwei</l>\n    </lg>\n    <lg>\n      <l>drei</l>\n    </lg>");
  for (const layout of /** @type {const} */ (["lines", "flow"])) {
    const { state, tv } = stateWith(doc, layout);
    assert.equal(drawnOf(state, tv, state.doc.length, true).trim(), "{tv-block-start}eins\n{tv-block-start}zwei\n{tv-block-start tv-group-start}drei", layout);
    assert.equal(drawnOf(state, tv).trim(), "eins\nzwei\ndrei", layout);
  }
});

test("the text view starts with the main text: no note about the header and no empty line before the first page or paragraph", () => {
  for (const layout of /** @type {const} */ (["lines", "flow"])) {
    const { state, tv } = stateWith(LETTER, layout);
    const drawn = drawnOf(state, tv, state.doc.length, true);
    assert.ok(!drawn.includes("Kopfdaten"), "the note is gone");
    assert.ok(drawn.startsWith("{tv-page-line}[Seite 1]\n{tv-block-start}Hotel Westminster"), JSON.stringify(drawn.slice(0, 80)));
    const plain = teiDoc("<p>\n      <lb/>Erste Zeile\n      <lb/>zweite</p>");
    const p = stateWith(plain, layout);
    assert.ok(drawnOf(p.state, p.tv, p.state.doc.length, true).startsWith("{tv-block-start}Erste Zeile"), layout);
  }
  // The notes for a document without a shown part or without text stay.
  const { state, tv } = stateWith(teiDoc("<pb/>"));
  assert.match(labelOf(state, tv), /noch keinen Text/);
  // An empty block in a main text without text, as in a new document, is where writing begins (TC-NFR-03).
  const fresh = stateWith(teiDoc("<p></p>"));
  assert.deepEqual(widgets(fresh.state, fresh.tv).map((w) => w.text), ["Der Haupttext ist noch leer. Was du schreibst, steht im leeren Element <p>."]);
  const at = fresh.state.doc.toString().indexOf("<p></p>") + 3;
  const inserted = fresh.state.update({ changes: { from: at, insert: "A" }, userEvent: "input.type" });
  assert.equal(inserted.state.doc.toString().includes("<p>A</p>"), true, "typing in the empty block is refused");
});

test("the menu quotes a selection in the text view as the view draws it, without markers and badges, and in the XML view as the source", () => {
  const { state } = stateWith(LETTER);
  const unclear = LETTER.indexOf("H~~amb~~[?]");
  assert.equal(drawnQuote(state, unclear, unclear + "H~~amb~~[?]".length), "Hamb");
  const add = LETTER.indexOf("{sende ich selbst}");
  assert.equal(drawnQuote(state, add, add + "{sende ich selbst}".length), "sende ich selbst");
  const across = LETTER.indexOf("Dr. Eugen");
  assert.equal(drawnQuote(state, across, LETTER.indexOf("Dortmunderstr")), "Dr. Eugen Wolbe, Berlin N.W.21,");
  assert.equal(drawnQuote(EditorState.create({ doc: LETTER }), unclear, unclear + 11), null);
});

test("a mark carries the id of the registry entry that describes it as data-action, an empty mark too, so that an edition can draw kinds of one element apart", () => {
  const doc = teiDoc('<p>Zahlt <measure type="money">5 $</measure> für <measure type="commodity">Mehl</measure> und <measure type="money"></measure> <hi>x</hi></p>');
  const action = (/** @type {string} */ name, /** @type {string} */ attrs) => (name !== "measure" ? "" : attrs.includes('"money"') ? "bk:money" : "bk:commodity");
  const tv = textView({ ...source.textView, marks: null, action }, hooks, "flow");
  const state = EditorState.create({ doc, extensions: [tv.extension] });
  const seen = [];
  for (const c = /** @type {any} */ (tv.info(state)).deco.iter(); c.value; c.next()) {
    const data = c.value.spec.attributes ?? c.value.spec.widget?.data;
    if (data?.["data-el"]) seen.push(`${data["data-el"]}:${data["data-action"] ?? "-"}:${c.value.spec.widget ? "empty" : state.sliceDoc(c.from, c.to)}`);
  }
  assert.deepEqual(seen, ["measure:bk:money:5 $", "measure:bk:commodity:Mehl", "measure:bk:money:empty", "hi:-:x"]);
});

test("incremental checkpoint updates handle single edits, multi-change mark removal, and prepare/follow equivalently to a full build", () => {
  const paras = Array.from({ length: 40 }, (_, i) => `      <p><lb/>Absatz ${i + 1} mit <persName ref="#p${i}">Person ${i + 1}</persName> und weiterem Text im Dokument.</p>`).join("\n");
  const doc = teiDoc(`\n${paras}\n    `);
  const quietHooks = { openWork: () => [], onRefuse: () => {}, onPage: () => {}, onMarkKey: () => {} };
  const tv = textView(source.textView, quietHooks, "lines");
  let state = EditorState.create({ doc, extensions: [tv.extension] });

  // Single character edit past the first checkpoint uses the incremental path (regions set) and matches a fresh build.
  const target = doc.indexOf("Person 25") + 3;
  state = state.update({ changes: { from: target, to: target, insert: "X" }, userEvent: "input.type" }).state;
  const incBuilt = /** @type {any} */ (tv.info(state));
  assert.ok(Array.isArray(incBuilt.regions) && incBuilt.regions.length === 1, "single edit ran incrementally");
  const freshTv = textView(source.textView, quietHooks, "lines");
  const freshState = EditorState.create({ doc: state.doc, extensions: [freshTv.extension] });
  const freshBuilt = /** @type {any} */ (freshTv.info(freshState));
  assert.equal(tv.drawn(state), freshTv.drawn(freshState));
  assert.deepEqual(incBuilt.hidden, freshBuilt.hidden);
  assert.deepEqual(incBuilt.marks, freshBuilt.marks);
  assert.deepEqual(incBuilt.tokens, freshBuilt.tokens);

  // Multi-change transaction (removing start and end tags of a mark, as #mark-card-remove does) updates incrementally.
  const mark = incBuilt.marks.find((/** @type {any} */ m) => m.attrs.includes("#p24"));
  assert.ok(mark);
  const removed = state.update({
    changes: [
      { from: mark.openFrom, to: mark.openTo, insert: "" },
      { from: mark.closeFrom, to: mark.closeTo, insert: "" },
    ],
    userEvent: "app",
  }).state;
  const multiBuilt = /** @type {any} */ (tv.info(removed));
  assert.ok(Array.isArray(multiBuilt.regions) && multiBuilt.regions.length >= 1, "multi-change edit ran incrementally");
  const freshRemovedTv = textView(source.textView, quietHooks, "lines");
  const freshRemovedState = EditorState.create({ doc: removed.doc, extensions: [freshRemovedTv.extension] });
  assert.equal(tv.drawn(removed), freshRemovedTv.drawn(freshRemovedState));
  assert.deepEqual(multiBuilt.marks, /** @type {any} */ (freshRemovedTv.info(freshRemovedState)).marks);

  // prepare(doc) + follow(changes, beforeDoc, doc) advances a cached textView on XML edits.
  const cachedTv = textView(source.textView, quietHooks, "lines");
  const xml0 = EditorState.create({ doc });
  cachedTv.prepare(xml0.doc);
  const xmlTr = xml0.update({ changes: { from: target, to: target, insert: "Y" } });
  cachedTv.follow(xmlTr.changes, xml0.doc, xmlTr.state.doc);
  const mounted = EditorState.create({ doc: xmlTr.state.doc, extensions: [cachedTv.extension] });
  const mountedBuilt = /** @type {any} */ (cachedTv.info(mounted));
  assert.ok(Array.isArray(mountedBuilt.regions) && mountedBuilt.regions.length === 1, "mounted state reused followed incremental build");
  const freshFollowedTv = textView(source.textView, quietHooks, "lines");
  const freshFollowed = EditorState.create({ doc: xmlTr.state.doc, extensions: [freshFollowedTv.extension] });
  assert.equal(cachedTv.drawn(mounted), freshFollowedTv.drawn(freshFollowed));
});

test("a document with open spots is updated in place away from them, draws them as a full build does, and is built anew only where they lie or change", () => {
  const paras = Array.from({ length: 80 }, (_, i) => `      <p><lb/>Absatz ${i + 1} mit <persName ref="#p${i}">Person ${i + 1}</persName>${i === 2 || i === 77 ? " und [offen]" : ""} im Dokument.</p>`).join("\n");
  const doc = teiDoc(`\n${paras}\n    `);
  const again = StateEffect.define();
  const spotsOf = (/** @type {EditorState} */ state) => [...state.doc.toString().matchAll(/\[\w+\]/g)].map((m) => ({ from: m.index, to: m.index + m[0].length, key: "unclear" }));
  const made = () => textView(source.textView, /** @type {any} */ ({ openWork: (/** @type {string} */ _, /** @type {any} */ state) => spotsOf(state), refresh: (/** @type {any} */ tr) => tr.effects.some((/** @type {any} */ e) => e.is(again)), onRefuse: () => {}, onPage: () => {}, onMarkKey: () => {} }), "lines");
  const drawn = (/** @type {any} */ built) => {
    const list = [];
    for (const c = built.deco.iter(); c.value; c.next()) list.push(`${c.from}-${c.to} ${c.value.spec.class ?? ""}`);
    return list.sort();
  };
  const same = (/** @type {any} */ tv, /** @type {EditorState} */ state, /** @type {string} */ name) => {
    const fresh = made();
    const freshState = EditorState.create({ doc: state.doc, extensions: [fresh.extension] });
    assert.deepEqual(drawn(tv.info(state)), drawn(fresh.info(freshState)), name);
    assert.equal(tv.drawn(state), fresh.drawn(freshState), name);
  };
  const tv = made();
  let state = EditorState.create({ doc, extensions: [tv.extension] });
  const type = (/** @type {string} */ at, /** @type {string} */ insert) => {
    const from = state.doc.toString().indexOf(at) + 2;
    state = state.update({ changes: { from, insert }, userEvent: "input.type" }).state;
    return /** @type {any} */ (tv.info(state)).regions;
  };
  assert.equal(type("Person 40", "X")?.length, 1, "an edit away from the spots is placed in the view that stands");
  same(tv, state, "away");
  const built = tv.info(state);
  state = state.update({ effects: again.of(null) }).state;
  assert.equal(tv.info(state), built, "an answer with the same spots builds nothing");
  assert.equal(type("[offen]", "y"), undefined, "an edit in a spot builds the view anew");
  same(tv, state, "inside");

  // The view kept beside the XML view follows as well, and is taken as it is.
  const kept = made();
  const xml = EditorState.create({ doc });
  kept.prepare(xml.doc, xml);
  const from = doc.indexOf("Person 40") + 2;
  const tr = xml.update({ changes: { from, insert: "Y" } });
  kept.follow(tr.changes, xml.doc, tr.state.doc);
  const mounted = EditorState.create({ doc: tr.state.doc, extensions: [kept.extension] });
  assert.equal(/** @type {any} */ (kept.info(mounted)).regions?.length, 1);
  same(kept, mounted, "followed");
});

test("hasLineBreaksIn detects line breaks via windowed scan without reading a whole large document", () => {
  const pad = `<p>${"wort ".repeat(20000)}</p>`;
  const withLb = teiDoc(`<p><lb/>Anfang</p>${pad}`);
  const withoutLb = teiDoc(`<p>Anfang</p>${pad}`);
  assert.equal(hasLineBreaksIn(EditorState.create({ doc: withLb }).doc, source.textView), true);
  assert.equal(hasLineBreaksIn(EditorState.create({ doc: withoutLb }).doc, source.textView), false);
});

test("REFUSAL_PAUSE throttles identical consecutive refusals and clears on accepted edits via onRefuseGone", async () => {
  const doc = teiDoc("<p>Hallo Welt</p>");
  /** @type {string[]} */
  const seen = [];
  /** @type {string[]} */
  const cleared = [];
  const tv = textView(
    source.textView,
    {
      openWork: () => [],
      onRefuse: (m) => seen.push(m),
      onRefuseGone: (m) => cleared.push(String(m ?? "")),
      onPage: () => {},
      onMarkKey: () => {},
    },
    "flow",
  );
  let state = EditorState.create({ doc, extensions: [tv.extension] });
  const at = doc.indexOf("Hallo");
  // Two identical consecutive refusals within 1000 ms report only once.
  state.update({ changes: { from: 0, to: 0, insert: "X" }, userEvent: "input.type" });
  state.update({ changes: { from: 0, to: 0, insert: "X" }, userEvent: "input.type" });
  await Promise.resolve();
  assert.equal(seen.length, 1);
  assert.equal(cleared.length, 0);
  // A different refusal reports immediately.
  state.update({ changes: { from: at, to: at, insert: "\u0007" }, userEvent: "input.type" });
  await Promise.resolve();
  assert.equal(seen.length, 2);
  // An accepted edit calls onRefuseGone and resets the throttle.
  state = state.update({ changes: { from: at, to: at, insert: "!" }, userEvent: "input.type" }).state;
  await Promise.resolve();
  assert.equal(cleared.length, 1);
  // Repeating the previous refusal now reports again immediately.
  state.update({ changes: { from: at, to: at, insert: "\u0007" }, userEvent: "input.type" });
  await Promise.resolve();
  assert.equal(seen.length, 3);
});

test("prepare and field.create rebuild when open spots change without a doc edit", () => {
  const docText = teiDoc("<p>Dr. H~~amb~~[?] und ~~beta~~ Ende</p>");
  const setSpots = StateEffect.define();
  const spotsField = StateField.define({
    create: () => /** @type {{ from: number, to: number, key: string }[]} */ ([]),
    update: (v, tr) => {
      for (const e of tr.effects) if (e.is(setSpots)) return e.value;
      return v;
    },
  });
  const spot1 = { from: docText.indexOf("~~amb~~"), to: docText.indexOf("~~amb~~") + 7, key: "del" };
  const spot2 = { from: docText.indexOf("~~beta~~"), to: docText.indexOf("~~beta~~") + 8, key: "del" };
  const spotHooks = {
    openWork: (/** @type {string} */ _t, /** @type {EditorState | undefined} */ st) => (st ? st.field(spotsField, false) ?? [] : []),
    refresh: (/** @type {any} */ tr) => tr.effects.some((/** @type {any} */ e) => e.is(setSpots)),
    onRefuse: () => {},
    onPage: () => {},
    onMarkKey: () => {},
  };
  const tv = textView(source.textView, spotHooks, "flow");

  // 1. prepare while spots are empty, then spots arrive without a doc edit; field.create must not reuse stale empty decorations.
  const base0 = EditorState.create({ doc: docText, extensions: [spotsField] });
  tv.prepare(base0.doc, base0);
  const withOne = base0.update({ effects: setSpots.of([spot1]) }).state;
  assert.equal(withOne.doc, base0.doc, "doc reference is unchanged");
  const mounted1 = EditorState.create({ doc: withOne.doc, extensions: [spotsField.init(() => withOne.field(spotsField)), tv.extension] });
  assert.ok(/** @type {any} */ (tv.info(mounted1)).hidden.some((/** @type {any} */ h) => h.kind === "delimiter"), "new open spot delimiter is drawn");

  // 2. prepare with [spot1], then spots change to [spot1, spot2] on the same doc.
  const withTwo = withOne.update({ effects: setSpots.of([spot1, spot2]) }).state;
  tv.prepare(withTwo.doc, withTwo);
  const mounted2 = EditorState.create({ doc: withTwo.doc, extensions: [spotsField.init(() => withTwo.field(spotsField)), tv.extension] });
  const delims2 = /** @type {any} */ (tv.info(mounted2)).hidden.filter((/** @type {any} */ h) => h.kind === "delimiter");
  assert.equal(delims2.length, 4, "both open spots draw delimiters");

  // 3. spots clear back to [] on the same doc without a doc edit; stale delimiters must disappear.
  const cleared = withTwo.update({ effects: setSpots.of([]) }).state;
  const mounted0 = EditorState.create({ doc: cleared.doc, extensions: [spotsField.init(() => cleared.field(spotsField)), tv.extension] });
  const delims0 = /** @type {any} */ (tv.info(mounted0)).hidden.filter((/** @type {any} */ h) => h.kind === "delimiter");
  assert.equal(delims0.length, 0, "cleared open spots remove stale delimiters");
});

test("TC-NFR-01 a letter typed anywhere updates the view from a small part of the text, wherever that part ends", () => {
  // Names and values of many lengths, so that the parts read end inside tags, attribute names and values and between them.
  const doc = teiDoc(Array.from({ length: 1500 }, (_, i) => `<p><lb/><persName ref="#${"p".repeat(1 + (i % 37))}" xml:id="n${i}">Person${i}</persName> kommt.</p>`).join("\n"));
  const tv = textView(source.textView, { openWork: () => [], onRefuse: () => {}, onPage: () => {}, onMarkKey: () => {} }, "lines");
  const opened = EditorState.create({ doc, extensions: [tv.extension] });
  assert.ok(tv.info(opened), "the view is built");
  for (const m of [...doc.matchAll(/>Person\d+</g)].slice(100, 1300)) {
    const state = opened.update({ changes: { from: m.index + 4, insert: "e" }, userEvent: "input.type" }).state;
    const { regions } = /** @type {any} */ (tv.info(state));
    assert.equal(regions?.length, 1, `built anew for a letter at ${m.index}`);
    assert.ok(regions[0].newTo - regions[0].newFrom < 16384, `${regions[0].newTo - regions[0].newFrom} characters built again for a letter at ${m.index}`);
  }
});

test("incremental builds link via numeric prevId without retaining prevBuilt, and dispose() removes field and clears cached state", () => {
  const paras = Array.from({ length: 40 }, (_, i) => `      <p><lb/>Absatz ${i + 1} mit Text im Dokument.</p>`).join("\n");
  const doc = teiDoc(`\n${paras}\n    `);
  const quietHooks = { openWork: () => [], onRefuse: () => {}, onPage: () => {}, onMarkKey: () => {} };
  const tv = textView(source.textView, quietHooks, "lines");
  const state0 = EditorState.create({ doc, extensions: [tv.extension] });
  const built0 = /** @type {any} */ (tv.info(state0));
  assert.equal(typeof built0.id, "number");

  const target = doc.indexOf("Absatz 25") + 3;
  const state1 = state0.update({ changes: { from: target, to: target, insert: "X" }, userEvent: "input.type" }).state;
  const built1 = /** @type {any} */ (tv.info(state1));
  assert.equal(built1.prevId, built0.id);
  assert.equal("prevBuilt" in built1, false, "no strong prevBuilt chain retained");

  // Before dispose: drawnQuote finds this text view's field and visiblePos uses cached kept state.
  const quoteStart = doc.indexOf("Absatz 1 ");
  assert.equal(drawnQuote(state1, quoteStart, quoteStart + 8), "Absatz 1");
  const unmounted = EditorState.create({ doc: state1.doc });
  assert.ok(tv.visiblePos(unmounted, 0) > 0, "visiblePos uses cached kept build before dispose");

  tv.dispose();
  assert.equal(drawnQuote(state1, quoteStart, quoteStart + 8), null, "dispose removes field from active fields set");
  assert.equal(tv.visiblePos(unmounted, 0), 0, "dispose clears cached kept build");
});
