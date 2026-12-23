// Passages of complete elements (TC-EDT-03) and the switch for completed end
// tags in the XML view (TC-FID-04): a range over whole words, punctuation,
// line breaks, anchors and marks is admitted, a boundary at the edge of the
// content of an element moves outward over its tags, a range that still
// cuts an element is refused with its name, and an edition may restrict
// passages and switch the completion off. The fixture is
// test/editions/words, every word a w element.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { tags, wrapChanges } from "../../docs/core/js/actions.js";
import { checkEdition, withDefaults } from "../../docs/core/js/edition-check.js";
import { keptProblem, passageAt, scanCache, selectionProblem } from "../../docs/core/js/menu.js";
import { shownPart } from "../../docs/core/js/textview.js";
import { passageRange, scan } from "../../docs/core/js/lib/xmlscan.js";
import { EditorState } from "../../docs/core/vendor/codemirror/codemirror.js";
import szd from "../editions/szd/edition/edition.js";
import words from "../editions/words/edition/edition.js";

const TEXT = readFileSync(new URL("../editions/words/data/words.tei.xml", import.meta.url), "utf8");
const SCHEMA = JSON.parse(readFileSync(new URL("../../docs/core/edition.schema.json", import.meta.url), "utf8"));
const BLOCKS = { blocks: withDefaults({ name: "x" }).textView.blocks };

/** The offsets of the text of a word element, from its first to its last character, as the text view selects it. @param {string} id */
function wordText(id) {
  const start = TEXT.indexOf(`<w xml:id="${id}"`);
  const from = TEXT.indexOf(">", start) + 1;
  return { start, from, to: TEXT.indexOf("</w>", from), end: TEXT.indexOf("</w>", from) + 4 };
}

/** Wraps a range as an action that asks for nothing does. @param {{ from: number, to: number }} r */
function wrapped(r) {
  const state = EditorState.create({ doc: TEXT });
  return state.update({ changes: wrapChanges(r.from, r.to, tags({ element: "persName", fixed: {} })) }).state.doc.toString();
}

test("TC-EDT-03 a selection from the first to the last character of two words takes both word elements whole and wraps them", () => {
  const a = wordText("w3");
  const b = wordText("w4");
  const p = passageAt(TEXT, a.from, b.to, BLOCKS);
  assert.equal(p.problem, "");
  assert.deepEqual([p.from, p.to], [a.start, b.end], "the boundaries move over the tags of the two words, not over text");
  const expected = TEXT.replace('<w xml:id="w3" lemma="Karl">karl</w> <w xml:id="w4" lemma="der">der</w>', '<persName><w xml:id="w3" lemma="Karl">karl</w> <w xml:id="w4" lemma="der">der</w></persName>');
  assert.notEqual(expected, TEXT);
  assert.equal(wrapped(p), expected, "every byte outside the two inserted tags stays");
});

test("TC-EDT-03 a passage over words, an anchor, a broken word with its line break, punctuation and a whole mark is admitted", () => {
  const from = wordText("w4").from;
  const to = wordText("w8").to;
  const p = passageAt(TEXT, from, to, BLOCKS);
  assert.equal(p.problem, "");
  assert.equal(p.from, wordText("w4").start);
  // w8 stands in a hi, so its end moves over </w> and then over </hi>.
  assert.equal(p.to, TEXT.indexOf("</hi>", to) + 5);
  assert.equal(TEXT.slice(p.from, p.to).match(/<anchor|<lb |<pc>|<hi /g)?.length, 4);
});

test("TC-EDT-03 a selection inside one word stays inside it", () => {
  const w = wordText("w3");
  assert.deepEqual(passageAt(TEXT, w.from, w.to, BLOCKS), { from: w.from, to: w.to, problem: "", element: "", markup: false });
});

test("TC-EDT-03 a selection that cuts a word within its text is refused with the name of the element and moves no boundary over text", () => {
  const a = wordText("w3");
  const b = wordText("w4");
  const p = passageAt(TEXT, a.from + 2, b.to, BLOCKS);
  assert.equal(p.problem, "cut");
  assert.equal(p.element, "w");
  assert.equal(passageAt(TEXT, a.from, b.to - 1, BLOCKS).problem, "cut");
  assert.equal(selectionProblem(TEXT, a.from + 2, b.to, BLOCKS), "cut");
});

test("TC-EDT-03 a passage that holds the tag of a block is refused with the name of the block", () => {
  const p = passageAt(TEXT, wordText("w8").from, wordText("w10").to, BLOCKS);
  assert.equal(p.problem, "block");
  assert.equal(p.element, "p");
});

test("TC-EDT-03 a boundary inside a tag or a character reference is refused as markup", () => {
  const tag = TEXT.indexOf('xml:id="w3"');
  assert.equal(passageAt(TEXT, tag, wordText("w4").to, BLOCKS).problem, "markup");
  const ref = "<p>a &amp; b</p>";
  assert.equal(selectionProblem(ref, ref.indexOf("amp"), ref.indexOf(" b"), BLOCKS), "markup");
});

test("TC-EDT-03 an edition that restricts passages to its line-break element refuses the same passage by its restriction, and keeps the line break", () => {
  const only = { ...BLOCKS, only: ["lb"] };
  assert.equal(passageAt(TEXT, wordText("w3").from, wordText("w4").to, only).problem, "restricted");
  const broken = wordText("w5");
  assert.equal(passageAt(TEXT, broken.from, broken.to, only).problem, "", "a word broken by a line break inside its element");
});

test("TC-EDT-03 the scanner snaps over adjacent tags only and names a cut element", () => {
  const text = "<p><w><hi>Ka</hi>rl</w> <w>der</w></p>";
  const r = passageRange(text, text.indexOf("Ka"), text.indexOf("der") + 3);
  assert.equal(r.reason, "");
  assert.deepEqual([r.from, r.to], [text.indexOf("<w>"), text.lastIndexOf("</w>") + 4]);
  assert.equal(r.cut, "");
  const cut = passageRange(text, text.indexOf("rl"), text.indexOf("der") + 3);
  assert.equal(cut.cut, "w");
  assert.equal(cut.from, text.indexOf("rl"));
  assert.match(passageRange("<p><x>a</q>b</p>", 3, 12).reason, /does not close/);
});

test("TC-EDT-03 tags on lines of their own are snapped over as adjacent ones are, while a space between them is text and is not", () => {
  const text = "<p>\n  <pc>.</pc>\n  <choice>\n    <abbr>\n      <w>Str</w>\n    </abbr>\n    <expan>Straße</expan>\n  </choice>\n  <w>acht</w>\n</p>";
  const whole = text.slice(text.indexOf("<choice>"), text.indexOf("</choice>") + 9);
  const more = passageRange(text, text.indexOf("<pc>") + 4, text.indexOf("Straße") + 6);
  assert.deepEqual([text.slice(more.from, more.to), more.cut], [text.slice(text.indexOf("<pc>"), text.indexOf(whole)) + whole, ""]);
  const spaced = text.replace(/\n +<\/choice>/, " </choice>");
  assert.equal(passageRange(spaced, spaced.indexOf("<pc>") + 4, spaced.indexOf("Straße") + 6).cut, "choice");
});

test("TC-EDT-03 a boundary just inside a tag at the edge of the range moves inward over it, so a hidden start or end tag of the next word cuts nothing", () => {
  const text = "<p><w>karl</w> <w>der</w> <w>große</w></p>";
  const ends = passageRange(text, text.indexOf("der"), text.indexOf("große"));
  // The white space between the word and the moved boundary stays outside, so the passage is the word alone.
  assert.deepEqual([ends.from, ends.to, ends.cut], [text.indexOf("<w>der"), text.indexOf("</w> <w>große") + 4, ""]);
  const starts = passageRange(text, text.indexOf("</w> <w>der"), text.indexOf("der") + 3);
  assert.deepEqual([starts.from, starts.to, starts.cut], [text.indexOf("<w>der"), text.indexOf("</w> <w>große") + 4, ""]);
  const a = "<p><w>a</w> <w>b</w></p>";
  assert.equal(a.slice(...Object.values(passageRange(a, a.indexOf("a</w>"), a.indexOf("b</w>"))).slice(0, 2)), "<w>a</w>");
  assert.equal(passageAt(text, text.indexOf("</w> <w>der"), text.indexOf("der"), BLOCKS).problem, "empty", "tags alone leave nothing to wrap");
});

test("TC-EDT-03 the passage check runs in linear time on a deeply nested hostile string", () => {
  const depth = 100000;
  const text = `${"<a>".repeat(depth)}x${"</a>".repeat(depth)}`;
  const started = performance.now();
  const r = passageRange(text, depth * 3, text.length - 4);
  assert.ok(performance.now() - started < 2000);
  assert.equal(r.reason, "");
  assert.equal(r.cut, "", "every enclosing element is taken whole up to the outermost, whose end the range leaves out");
});

test("the slots passages and xmlView are checked, and their absence keeps passages free and end tags completed", () => {
  assert.deepEqual(checkEdition(words, SCHEMA), []);
  assert.deepEqual(checkEdition(szd, SCHEMA), []);
  assert.deepEqual(checkEdition({ name: "x", passages: { elements: "lb" }, xmlView: { completeEndTags: "nein" } }, SCHEMA).map((p) => p.slot).sort(), ["passages.elements", "xmlView.completeEndTags"]);
  const absent = withDefaults({ name: "x" });
  assert.equal(absent.passages, null);
  assert.equal(absent.xmlView.completeEndTags, true);
  assert.equal(withDefaults(words).xmlView.completeEndTags, false);
  assert.deepEqual(withDefaults(szd).passages, { elements: ["lb"] });
});

test("TC-EDT-03 no boundary of a passage, nor of a part of it, lies inside a character or entity reference, read by the names of XML", () => {
  const date = "<p><w>&#1935;</w></p>";
  assert.match(passageRange(date, date.indexOf("1935"), date.indexOf(";")).reason, /reference/);
  for (const ref of ["&my-ent;", "&a.b;", "&äöü;", "&#x1F600;"]) {
    const text = `<p>vor ${ref} nach</p>`;
    const inside = text.indexOf(ref) + 2;
    assert.equal(passageAt(text, text.indexOf("vor"), inside, BLOCKS).problem, "markup", ref);
    assert.equal(passageAt(text, inside, text.indexOf("nach") + 4, BLOCKS).problem, "markup", ref);
    assert.equal(passageAt(text, text.indexOf("vor"), text.indexOf("nach") + 4, BLOCKS).problem, "", ref);
  }
});

test("TC-EDT-03 a passage without character data is empty: a line break, an anchor, a comment, an empty word; CDATA text counts", () => {
  const text = "<p>a <lb/> <anchor/> <!-- c --> <?pi x?> <w></w> b <![CDATA[x]]> c</p>";
  for (const piece of ["<lb/>", "<anchor/>", "<!-- c -->", "<?pi x?>", "<w></w>", "<lb/> <anchor/>"]) {
    const at = text.indexOf(piece);
    assert.equal(passageAt(text, at, at + piece.length, BLOCKS).problem, "empty", piece);
  }
  const cdata = text.indexOf("<![CDATA[");
  assert.equal(passageAt(text, cdata, cdata + 13, BLOCKS).problem, "");
});

/** The rules of the menu with the part the text view of the core shows. @param {string[]} [blocks] */
const viewRules = (blocks = ["p", "pb", "cb"]) => {
  const config = withDefaults({ name: "x" }).textView;
  return { blocks, lineBreak: "lb", root: { name: config.root, shown: (/** @type {any} */ s) => shownPart(s, config) } };
};

test("TC-EDT-03 a passage that holds markup lies within the part the text view shows; page and column breaks count as blocks", () => {
  const text = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><titleStmt><title>T</title></titleStmt></teiHeader><text><body><p>a <pb/>b <cb/>c <w>d</w> <lb/>e</p></body></text></TEI>';
  const rules = viewRules();
  const header = passageRange(text, text.indexOf("<titleStmt>"), text.indexOf("</titleStmt>") + 12);
  assert.equal(passageAt(text, header.from, header.to, rules).problem, "outside");
  assert.equal(passageAt(text, text.indexOf("T</title>"), text.indexOf("T</title>") + 1, rules).problem, "", "text without markup in the header stays as before");
  assert.equal(passageAt(text, text.indexOf("a <pb/>"), text.indexOf("b <cb/>") + 1, rules).element, "pb");
  assert.equal(passageAt(text, text.indexOf("b <cb/>"), text.indexOf("c <w>") + 1, rules).problem, "block");
  const word = passageAt(text, text.indexOf("c <w>"), text.indexOf("d</w>") + 1, rules);
  assert.deepEqual([word.problem, word.markup], ["", true]);
  const lineBreak = passageAt(text, text.indexOf("d</w> <lb/>") + 6, text.indexOf("e</p>") + 1, rules);
  assert.deepEqual([lineBreak.problem, lineBreak.markup], ["", false], "a line break alone needs no check of the schema");
  // An edition that restricts passages keeps the check for the markup it admits beside the line break.
  const restricted = passageAt(text, text.indexOf("c <w>"), text.indexOf("d</w>") + 1, { ...rules, only: ["w", "lb"] });
  assert.deepEqual([restricted.problem, restricted.markup], ["", true]);
});

test("TC-EDT-03 a body in a floatingText or in the header is no part the text view shows, and a reading error after the part read is reported, not taken as outside", () => {
  const nested = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>x<floatingText><body><p>a <w>b</w></p></body></floatingText></p></body><back><p>z</p></back></text></TEI>';
  assert.equal(passageAt(nested, nested.indexOf("a <w>"), nested.indexOf("b</w>") + 1, viewRules()).problem, "", "inside the shown body the floatingText is part of it");
  const first = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><body><p>h <w>i</w></p></body></teiHeader><text><body><p>a</p></body></text></TEI>';
  assert.equal(passageAt(first, first.indexOf("h <w>"), first.indexOf("i</w>") + 1, viewRules()).problem, "outside", "the first body stands in the header");
  const floating = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><front><floatingText><body><p>f <w>g</w></p></body></floatingText></front><body><p>a</p></body></text></TEI>';
  assert.equal(passageAt(floating, floating.indexOf("f <w>"), floating.indexOf("g</w>") + 1, viewRules()).problem, "outside");
  const broken = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>a <w>b</w></p><p>c < d</p></body></text></TEI>';
  const problem = passageAt(broken, broken.indexOf("a <w>"), broken.indexOf("b</w>") + 1, viewRules()).problem;
  assert.ok(!["outside", "", "cut", "markup"].includes(problem), problem);
});

test("TC-EDT-03 an end tag that does not close the element opened before it in the selection has its own reason", () => {
  const text = "<p>a <x>b</y> c</p>";
  assert.equal(passageAt(text, text.indexOf("a"), text.indexOf(" c"), BLOCKS).problem, "mismatch");
});

test("TC-EDT-03 the text a marker leaves is a passage with character data, and its marker syntax holds no markup", () => {
  assert.equal(keptProblem("[ karl ]", [1, 7]), false);
  assert.equal(keptProblem("[   ]", [1, 4]), true, "white space alone");
  assert.equal(keptProblem("[<w>karl</w>]", [1, 12]), false);
  assert.equal(keptProblem("<w>[karl]</w>", [4, 8]), true, "the marker syntax holds the tags of the word");
  assert.equal(keptProblem("[&amp;]", [2, 6]), true, "a boundary inside a reference");
});

test("TC-EDT-03 the scan of the menu is read again for every new document, and the part the view shows for every new scan", () => {
  let parts = 0;
  const cache = scanCache(() => ({ from: parts++, to: 0 }));
  const a = EditorState.create({ doc: "<p>a</p>" }).doc;
  const b = EditorState.create({ doc: "<p>b <w>c</w></p>" }).doc;
  const first = cache.scan(a, () => a.toString());
  assert.equal(cache.scan(a, () => { throw new Error("read again"); }), first);
  const second = cache.scan(b, () => b.toString());
  assert.equal(second.text, "<p>b <w>c</w></p>");
  assert.equal(second.tokens.length, 4);
  cache.shown(second);
  cache.shown(second);
  cache.shown(first);
  assert.equal(parts, 2);
});

test("TC-EDT-03 a read error right at the end of a selection is named as such, not as a cut element", () => {
  const text = "<p><w>der</w</p>";
  const problem = passageAt(text, text.indexOf("der"), text.indexOf("</w"), BLOCKS).problem;
  assert.ok(!["cut", "markup", "", "empty"].includes(problem), problem);
});

test("TC-EDT-03 passageAt reads a scan it is given, so the menu scans a document once per request", () => {
  const s = scan(TEXT);
  const w = wordText("w3");
  assert.deepEqual(passageAt(s, w.from, w.to, BLOCKS), passageAt(TEXT, w.from, w.to, BLOCKS));
});

test("TC-EDT-03 a selection that cuts an element holding another names the outer one, whose whole selection helps, whichever boundary cuts it", () => {
  const text = "<p>vor <seg><hi>N.B.</hi> am Rand</seg> nach</p>";
  const inHi = text.indexOf("B.");
  const enters = passageAt(text, text.indexOf("vor"), inHi, { blocks: ["p"] });
  assert.deepEqual([enters.problem, enters.element], ["cut", "seg"]);
  const leaves = passageAt(text, inHi, text.indexOf(" nach") + 5, { blocks: ["p"] });
  assert.deepEqual([leaves.problem, leaves.element], ["cut", "seg"]);
  // Where the outer element is whole, the inner one is the one that is cut.
  const inner = passageAt(text, inHi, text.indexOf("Rand"), { blocks: ["p"] });
  assert.deepEqual([inner.problem, inner.element], ["cut", "hi"]);
});
