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
import { EditorSelection, EditorState, history } from "../../docs/vendor/codemirror/codemirror.js";

const LETTER = readFileSync(new URL("../../docs/data/o_szd.1222.tei.xml", import.meta.url), "utf8");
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

test("deleting a whole element and an <lb/> with its line passes", () => {
  const doc = LETTER.replace("Herr Reichner", 'Herr <persName ref="x">Reichner</persName>');
  const { state } = stateWith(doc);
  const from = doc.indexOf("<persName");
  const to = doc.indexOf("</persName>") + "</persName>".length;
  assert.equal(state.update({ changes: { from, to }, userEvent: "delete.selection" }).state.sliceDoc(), doc.slice(0, from) + doc.slice(to));
  const lb = doc.indexOf("<lb/>di Savoia");
  const lineStart = doc.lastIndexOf("\n", lb) + 1;
  const joined = state.update({ changes: { from: lineStart, to: lb + 5 }, userEvent: "delete.backward" }).state.sliceDoc();
  assert.equal(joined, doc.slice(0, lineStart) + doc.slice(lb + 5));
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
const ONLY = "Sie zeigt nur ein <body> ohne Präfix innerhalb von <text>, außerhalb von <teiHeader> und im Namensraum des Wurzelelements. Die XML-Ansicht zeigt den Quelltext.";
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
  assert.deepEqual(await reported(), [REFUSED]);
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

test("TC-SEC-02 typing at the end of the document or behind </body> is refused", async () => {
  const doc = teiDoc("<p>Text</p>");
  const { state } = stateWith(doc);
  refusals.length = 0;
  assert.equal(edited(state, doc.length, doc.length, "X"), doc);
  const after = doc.indexOf("</body>") + "</body>".length;
  assert.equal(edited(state, after, after, "X"), doc);
  assert.deepEqual(await reported(), [OUTSIDE, OUTSIDE]);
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
  for (const [body, why] of [['<p>Erste Zeile.</p><p\n      rend="x">Zweite</p>', REFUSED], ["<p>Erste.</p><p><!-- a\nb -->Zweite</p>", IN_COMMENT]]) {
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
  assert.equal(edited(state, nl, nl + 1, "", "delete.forward"), doc);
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
