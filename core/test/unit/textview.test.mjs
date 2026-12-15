// The text view on a CodeMirror state without a page: what it hides, what
// it keeps as line breaks, and which edits its guard lets through.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadActions } from "../../docs/js/actions.js";
import { sameLineBreaks } from "../../docs/js/editor.js";
import { openWorkFor, source } from "../../docs/js/source.js";
import { openSpots } from "../../docs/js/state.js";
import { hasLineBreaks, plainText, REFUSED, textView } from "../../docs/js/textview.js";
import { TEI_NS, wellFormed, withDocument } from "./parsers.mjs";
import { referenceEnd } from "../../docs/js/lib/xmlscan.js";
import { defaultKeymap, EditorSelection, EditorState, EditorView, history, historyKeymap } from "../../docs/vendor/codemirror/codemirror.js";

const LETTER = readFileSync(new URL("../../docs/data/o_szd.1222.tei.xml", import.meta.url), "utf8");
const EVIDENCE = readFileSync(new URL("../../evidence/review/o_szd.1222/o_szd.1222.geprueft.tei.xml", import.meta.url), "utf8");
const openWork = openWorkFor(loadActions(JSON.parse(readFileSync(new URL("../../docs/data/actions.json", import.meta.url), "utf8"))));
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
  assert.deepEqual(await reported(), [OUTSIDE, OUTSIDE]);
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
    // Replacing a selection writes nothing either, not even the deletion.
    assert.equal(edited(state, at, at + 5, insert, userEvent), LETTER);
    assert.deepEqual(await reported(), [message, message]);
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
  assert.deepEqual(await reported(), [UNWRITABLE, UNWRITABLE, UNWRITABLE]);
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
  assert.deepEqual(await reported(), [OUTSIDE, OUTSIDE, OUTSIDE]);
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

test("TC-SEC-02 a line break inside a tag, a comment or a CDATA section is no line of the view, and nothing is written there", async () => {
  for (const [body, why] of [['<p>Erste Zeile.</p><p\n      rend="x">Zweite</p>', "Nichts geschrieben: Hier steht Auszeichnung, die die Textansicht nicht zeigt (<p>). Die XML-Ansicht zeigt den Quelltext."], ["<p>Erste.</p><p><!-- a\nb -->Zweite</p>", IN_COMMENT]]) {
    const doc = teiDoc(body);
    assert.ok(wellFormed(doc));
    const { state, tv } = stateWith(doc);
    const nl = doc.indexOf("\n", doc.indexOf("Erste"));
    assert.ok(/** @type {any} */ (tv.info(state)).hidden.some((/** @type {any} */ h) => h.from <= nl && nl < h.to), "the line break inside the token is hidden");
    refusals.length = 0;
    for (const event of ["input.type", "input.drop", "input.paste"]) assert.equal(edited(state, nl + 1, nl + 1, "X", event), doc, event);
    assert.deepEqual(await reported(), [why, why, why]);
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
  assert.deepEqual(await reported(), [REFUSED, REFUSED]);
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
  assert.deepEqual(await reported(), [half("gelöscht", "U+D83D"), half("gelöscht", "U+DE00"), half("geschrieben", "U+D83D"), half("geschrieben", "U+D83D")]);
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
  assert.deepEqual(await reported(), events.map(() => COMMAND));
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
  // Backspace at the start of a transcription line inside a paragraph removes its line break element with the indentation before it.
  const lb = doc.indexOf("<lb/>di Savoia");
  const lineStart = doc.lastIndexOf("\n", lb) + 1;
  assert.equal(pressKey(caretTo(state, lb + 5), KEYS.Backspace).sliceDoc(), doc.slice(0, lineStart) + doc.slice(lb + 5));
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

test("TC-SEC-02 Backspace at the start of a transcription line and Delete at its end join the lines by removing the <lb/>, wherever it stands in the source", () => {
  for (const [body, source] of [["<p>eins<lb/>\n      zwei</p>", "<lb/>"], ["<p>eins\n      <lb/>zwei</p>", "      <lb/>"]]) {
    const doc = teiDoc(body);
    const { state } = stateWith(doc);
    const joined = doc.replace(source, "");
    const back = pressKey(caretTo(state, doc.indexOf("zwei")), KEYS.Backspace).sliceDoc();
    const forward = pressKey(caretTo(state, doc.indexOf("eins") + 4), KEYS.Delete).sliceDoc();
    for (const out of [back, forward]) {
      assert.equal(string(out, "count(//t:lb)"), "0", body);
      assert.match(string(out, "//t:p"), /^eins\s+zwei$/, body);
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
  assert.deepEqual(await reported(), [dragged("einen Zeichenverweis (&amp;)"), dragged("einen Zeilenumbruch (<lb/>)"), dragged("Auszeichnung (<persName>)")]);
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
 * The text of the main text as libxml2 reads it, which shares no code with
 * the view: text with its white space as spaces and CDATA, a line end at every element that breaks a line in
 * the layout, and each badge pattern of the edition as its badge. Its lines
 * without white space are what the view draws, labels of its own aside.
 * @param {string} text @param {"lines" | "flow"} layout
 */
function readByLibxml2(text, layout) {
  const cfg = source.textView;
  const breaks = new Set([cfg.pageBreak, ...cfg.blocks, ...(layout === "lines" ? [cfg.lineBreak] : [])]);
  const read = withDocument(text, (doc) => {
    let out = "";
    const walk = (/** @type {any} */ node) => {
      for (let c = node.firstChild; c; c = c.next) {
        const kind = c.constructor.name;
        // White space of the source, line ends included, is layout; lines come from the elements alone.
        if (kind === "XmlText") out += c.content.replace(/\s+/g, " ");
        else if (kind === "XmlCData") out += c.content;
        else if (kind === "XmlElement") {
          if (breaks.has(c.name)) out += "\n";
          walk(c);
        }
      }
    };
    walk(doc.find("//t:text/t:body", NS)[0]);
    return out;
  });
  return cfg.badges.reduce((s, b) => s.replace(new RegExp(b.pattern, "g"), b.text), read);
}
/** Lines without white space and without empty lines. @param {string} s */
const inkLines = (s) => s.split("\n").map((l) => l.replace(/\s+/g, "")).filter(Boolean);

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
const SWEPT = /** @type {[string, string, ((h: number) => boolean) | null][]} */ ([
  ["the letter at every place", LETTER, null],
  ["its reviewed evidence file near its marks, page breaks, badges and remarks", EVIDENCE, nearEvidence(EVIDENCE)],
]);
for (const [label, doc, chosen] of SWEPT) {
  for (const layout of /** @type {const} */ (["lines", "flow"])) {
    test(`TC-SEC-02 sweep of ${label} in the ${layout} layout: every deleting key at every caret place changes what the view draws or leaves the source as it was, with true refusals and silence only at the ends of the main text and the start of a paragraph`, { timeout: 300000 }, async () => {
      const { state, tv } = stateWith(doc, layout);
      const before = tv.drawn(state);
      // The drawn text the guard compares is first checked against libxml2.
      const badges = new Set(source.textView.badges.map((b) => b.text));
      const own = before.replace(/([^]*)/g, (_m, l) => (badges.has(l) ? l : ""));
      assert.deepEqual(inkLines(own), inkLines(readByLibxml2(doc, layout)));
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
            if (tv.drawn(next) === before) problems.push(`${key} at ${where} changed the source and nothing drawn`);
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
  assert.deepEqual(await reported(), [NO_TEXT, NO_TEXT, NO_TEXT]);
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
  assert.deepEqual(await reported(), [cdataEnd("geschrieben"), cdataEnd("geschrieben"), cdataEnd("gelöscht")]);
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
