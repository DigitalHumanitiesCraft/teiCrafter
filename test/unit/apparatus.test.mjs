// A stand-off apparatus as text (TC-EDT-19): entries in one container that
// point with two attributes to a pair of anchors in the text, read with the
// scanner, shown for the place they cover, nested or sharing a note through
// @sameAs, reported where a pointer names no anchor and never repaired,
// created, edited as a difference and deleted as edits of the text. Two
// shapes of the slot are read: a stand-off listApp of app entries with notes
// in two languages, as an apparatus file beside a book holds it, and a
// noteGrp of notes that point with @target and @targetEnd, as a critical
// edition in one file holds it. The wiring is checked in
// test/browser/apparatus.test.mjs.

import "./german.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { covering, deleteEdits, findings, newEntryEdits, orphanAnchors, readApparatus, textEdit, wantedTexts } from "../../docs/core/js/apparatus.js";
import { createApparatusFiles, hasInlineStandOff, scanCoverRanges } from "../../docs/core/js/apparatusfiles.js";
import { readComments } from "../../docs/core/js/comments.js";
import { companionOf, companionsExtension, loadCompanions } from "../../docs/core/js/companions.js";
import { checkEdition, withDefaults } from "../../docs/core/js/edition-check.js";
import { pointedIds, pointsTo } from "../../docs/core/js/tei.js";
import { ChangeSet, EditorState, Text } from "../../docs/core/vendor/codemirror/codemirror.js";
import { readFileSync } from "node:fs";

const SCHEMA = JSON.parse(readFileSync(new URL("../../docs/core/edition.schema.json", import.meta.url), "utf8"));

/** The slot of a stand-off apparatus in a companion file. */
const COMMENTS = {
  label: "Kommentare",
  in: "standOff",
  container: "listApp",
  entry: "app",
  from: "from",
  to: "to",
  sameAs: "sameAs",
  anchor: "anchor",
  ids: { start: "start_{key}", end: "end_{key}" },
  type: {
    attribute: "type",
    values: [
      { value: "textual", label: "Edition", offered: true },
      { value: "explanatory", label: "Verständnis", offered: true },
      { value: "translation", label: "Übersetzung" },
    ],
  },
  texts: [
    { label: "Deutsch", element: "note", attribute: "xml:lang", value: "de", required: true },
    { label: "Englisch", element: "note", attribute: "xml:lang", value: "en", always: true },
  ],
};

/** The slot of notes in one file that point with @target and @targetEnd. */
const NOTES = {
  label: "Notes",
  container: "noteGrp",
  entry: "note",
  from: "target",
  to: "targetEnd",
  anchor: "anchor",
  ids: { start: "n{key}-s", end: "n{key}-e" },
  type: { attribute: "type", values: [{ value: "textual", label: "Textual", offered: true }] },
  texts: [{ label: "Note", required: true }],
};

const TEXT = [
  "<TEI><text><body>",
  '<p><anchor xml:id="start_1"></anchor>Der ganze <anchor xml:id="start_2"></anchor>Satz mit <w>ei<anchor xml:id="start_3"></anchor>nem<anchor xml:id="end_3"></anchor></w> Wort<anchor xml:id="end_2"></anchor> und mehr.<anchor xml:id="end_1"></anchor> Danach <persName>eine Person</persName> ohne Kommentar.</p>',
  "</body></text></TEI>",
].join("\n");
const APP = [
  '<standOff xmlns="http://www.tei-c.org/ns/1.0">',
  "    <listApp>",
  '      <app from="#start_1" to="#end_1" type="explanatory">',
  '        <note xml:lang="de">Der ganze Satz.</note>',
  '        <note xml:lang="en">The whole sentence.</note>',
  "      </app>",
  '      <app from="#start_2" to="#end_2" type="textual" xml:id="shared">',
  '        <note xml:lang="de">Steht &quot;so&quot; da, &amp; mehr.</note>',
  '        <note xml:lang="en">Stands <hi>so</hi>.</note>',
  "      </app>",
  '      <app sameAs="#shared" type="translation"></app>',
  '      <app from="#start_3" to="#end_3" type="unknown_type">',
  '        <note xml:lang="de">Im Wort.</note>',
  "      </app>",
  '      <app from="#start_9" to="#end_1" type="textual">',
  '        <note xml:lang="de">Verloren.</note>',
  "      </app>",
  "    </listApp>",
  "</standOff>",
].join("\n");

const at = (/** @type {string} */ text, /** @type {string} */ word) => text.indexOf(word);
/** Applies changes counted in one text. @param {string} text @param {{ from: number, to: number, insert: string }[]} changes */
const apply = (text, changes) => [...changes].sort((a, b) => b.from - a.from).reduce((s, c) => s.slice(0, c.from) + c.insert + s.slice(c.to), text);
/** The body of the text view, as the text view bounds it. @param {import("../../docs/core/js/lib/xmlscan.js").Scan} s */
const body = (s) => {
  const start = s.tokens.find((t) => t.name === "body" && t.kind === "start");
  const end = s.tokens.find((t) => t.name === "body" && t.kind === "end");
  return start && end ? { from: start.to, to: end.from } : { why: "no body" };
};

test("TC-EDT-19 the entries of a stand-off container resolve against the anchors of the text, and a word shows every entry whose range covers it, nested ones from the outside in", () => {
  const model = readApparatus(COMMENTS, TEXT, APP);
  assert.equal(model.problem, "");
  assert.equal(model.entries.length, 5);
  const shown = covering(model, COMMENTS, at(TEXT, "nem") + 1, at(TEXT, "nem") + 1);
  // The entry that only names the second one through @sameAs follows it.
  assert.deepEqual(shown.map((s) => s.entry.type), ["explanatory", "textual", "translation", "unknown_type"]);
  // A type outside the list is shown with its value, and one inside it with its label.
  assert.deepEqual(shown.map((s) => s.typeLabel), ["Verständnis", "Edition", "Übersetzung", "unknown_type"]);
  assert.deepEqual(shown[0].texts.map((x) => x.shown), ["Der ganze Satz.", "The whole sentence."]);
  // A word outside every range shows none.
  assert.deepEqual(covering(model, COMMENTS, at(TEXT, "Person"), at(TEXT, "Person") + 6), []);
  // An anchor inside a word is read as any other: the range of the third entry lies inside <w>.
  assert.deepEqual(covering(model, COMMENTS, at(TEXT, "ei<"), at(TEXT, "ei<") + 1).map((s) => s.entry.type), ["explanatory", "textual", "translation"]);
});

test("TC-EDT-19 an entry that carries only @sameAs is kept and shows the notes of the entry it names, which is then not edited from either place", () => {
  const model = readApparatus(COMMENTS, TEXT, APP);
  const shared = model.entries.find((e) => e.id === "shared");
  const same = model.entries.find((e) => e.same === "#shared");
  assert.ok(shared && same);
  assert.equal(same.range, null);
  const shown = covering(model, COMMENTS, at(TEXT, "Satz mit"), at(TEXT, "Satz mit") + 4);
  const edition = shown.find((s) => s.entry === shared);
  assert.ok(edition);
  assert.deepEqual(edition.texts.map((x) => x.shown), ['Steht "so" da, & mehr.', "Stands so."]);
  assert.deepEqual(edition.texts.map((x) => x.span), [null, null], "a note another entry shares is not edited");
  assert.deepEqual(edition.sharedBy.map((e) => e.type), ["translation"]);
  // The sharer is listed with its own type and the texts it names, and once it is deleted the entry it named can be.
  const sharer = shown.find((s) => s.entry === same);
  assert.ok(sharer);
  assert.equal(sharer.typeLabel, "Übersetzung");
  assert.deepEqual(sharer.texts.map((x) => x.shown), ['Steht "so" da, & mehr.', "Stands so."]);
  const gone = deleteEdits(model, COMMENTS, same, [TEXT, APP]);
  assert.deepEqual(gone.text, [], "an entry without a range has no anchors to remove");
  const app = apply(APP, gone.entries);
  assert.equal(app, APP.replace('\n      <app sameAs="#shared" type="translation"></app>', ""));
  const after = readApparatus(COMMENTS, TEXT, app);
  assert.doesNotThrow(() => deleteEdits(after, COMMENTS, /** @type {any} */ (after.entries.find((e) => e.id === "shared")), [TEXT, app]));
});

test("TC-EDT-19 a pointer that names no anchor is a finding of its entry and the entry is never attached elsewhere", () => {
  const model = readApparatus(COMMENTS, TEXT, APP);
  const found = findings(model, COMMENTS, "kodex.app.xml");
  // The lost pointer, and the type unknown_type that the list of the edition does not hold.
  assert.equal(found.length, 2);
  assert.match(found[1].message, /#start_9/);
  assert.match(found[1].message, /kodex\.app\.xml/);
  assert.match(found[0].message, /unknown_type/);
  const lost = model.entries.find((e) => e.start === "#start_9");
  assert.equal(lost?.range, null);
  // A pointer another check reports, as the check of the files against each other does one that names nothing, is left to it.
  assert.equal(findings(model, COMMENTS, "kodex.app.xml", (id) => id === "start_9").length, 1);
  // Start after end is a finding too.
  const reversed = readApparatus(COMMENTS, TEXT, APP.replace('from="#start_1" to="#end_1"', 'from="#end_1" to="#start_1"'));
  assert.equal(findings(reversed, COMMENTS, "a.xml").length, 3);
  // A @sameAs that names no entry is a finding, unless another check reports it.
  const nowhere = readApparatus(COMMENTS, TEXT, APP.replace('sameAs="#shared"', 'sameAs="#gone"'));
  assert.ok(findings(nowhere, COMMENTS, "a.xml").some((f) => /#gone/.test(f.message)));
  assert.ok(!findings(nowhere, COMMENTS, "a.xml", (id) => id === "gone").some((f) => /#gone/.test(f.message)));
  // The other check is asked with the attribute, so one it does not read stays a finding here.
  const asked = [];
  findings(model, COMMENTS, "a.xml", (id, attribute) => (asked.push(`${attribute} ${id}`), false));
  assert.deepEqual(asked, ["from start_9"]);
  // An entry without a type lacks it.
  const untyped = readApparatus(COMMENTS, TEXT, APP.replace(' type="explanatory"', ""));
  assert.ok(findings(untyped, COMMENTS, "a.xml").some((f) => /@type/.test(f.message)));
});

test("TC-EDT-19 creating an entry inserts two anchors in the form the text already uses and appends one entry after the last, in the indentation of the entries", () => {
  const model = readApparatus(COMMENTS, TEXT, APP);
  const from = at(TEXT, "Danach");
  const edits = newEntryEdits(model, COMMENTS, { from, to: from + "Danach".length, type: "textual", texts: ["Ein Wort & <mehr>.", ""], key: "k1", taken: () => false, shown: body, nl: "\n" });
  const text = apply(TEXT, edits.text);
  const app = apply(APP, edits.entries);
  assert.equal(text, TEXT.replace("Danach", '<anchor xml:id="start_k1"></anchor>Danach<anchor xml:id="end_k1"></anchor>'));
  assert.equal(
    app,
    APP.replace(
      '        <note xml:lang="de">Verloren.</note>\n      </app>',
      '        <note xml:lang="de">Verloren.</note>\n      </app>\n      <app from="#start_k1" to="#end_k1" type="textual">\n        <note xml:lang="de">Ein Wort &amp; &lt;mehr&gt;.</note>\n        <note xml:lang="en"></note>\n      </app>',
    ),
  );
  // The new entry is read back and covers its word.
  const after = readApparatus(COMMENTS, text, app);
  assert.deepEqual(covering(after, COMMENTS, at(text, "Danach") + 1, at(text, "Danach") + 2).map((s) => s.entry.start), ["#start_k1"]);
  // Line breaks of the entries file are kept.
  const crlf = newEntryEdits(model, COMMENTS, { from, to: from + 6, type: "textual", texts: ["Zwei\nZeilen", ""], key: "k2", taken: () => false, shown: body, nl: "\r\n" });
  assert.match(crlf.entries[0].insert, /^\r\n {6}<app .*>\r\n {8}<note xml:lang="de">Zwei\r\nZeilen<\/note>\r\n/);
});

/** A slot that names the word element, the anchor form and the indentation, so that a new entry is written byte for byte as an earlier editor of an edition wrote it. */
const PARITY = { ...COMMENTS, word: "w", anchorForm: "pair", indent: "      " };

test("TC-EDT-19 a slot that names the word element writes around whole words, in the anchor form and indentation it names, as an earlier editor of an edition writes", () => {
  const text = '<TEI><text><body>\n<p><w>Der</w> <w>ganze</w> <w>Satz</w>.</p>\n</body></text></TEI>';
  const app = '<standOff>\n  <listApp>\n  <app from="#a" to="#b" type="textual">\n    <note xml:lang="de">Alt.</note>\n  </app>\n  </listApp>\n</standOff>';
  const model = readApparatus(PARITY, text, app);
  const args = { type: "explanatory", texts: [" Neu. ", ""], key: "k", taken: () => false, shown: body, nl: "\n" };
  // A selection from inside one word into another takes both words whole, the anchors outside their elements.
  const edits = newEntryEdits(model, PARITY, { ...args, from: at(text, "anze"), to: at(text, "atz") });
  assert.equal(apply(text, edits.text), text.replace("<w>ganze</w> <w>Satz</w>", '<anchor xml:id="start_k"></anchor><w>ganze</w> <w>Satz</w><anchor xml:id="end_k"></anchor>'));
  assert.equal(
    apply(app, edits.entries),
    app.replace("  </app>\n  </listApp>", '  </app>\n      <app from="#start_k" to="#end_k" type="explanatory">\n        <note xml:lang="de">Neu.</note>\n        <note xml:lang="en"></note>\n      </app>\n  </listApp>'),
  );
  // A caret in a word takes that word, and one outside every word is refused.
  const caret = newEntryEdits(model, PARITY, { ...args, from: at(text, "er<"), to: at(text, "er<") });
  assert.equal(apply(text, caret.text), text.replace("<w>Der</w>", '<anchor xml:id="start_k"></anchor><w>Der</w><anchor xml:id="end_k"></anchor>'));
  assert.throws(() => newEntryEdits(model, PARITY, { ...args, from: at(text, "."), to: at(text, ".") }), /Wort/);
  // A word at the edge of a mark takes its anchors at the word, inside the mark, and a word without character data, or one inside another, is taken whole.
  const marked = '<TEI><text><body>\n<p><w>AA</w> <hi><w>BB</w></hi> <w><g ref="#x"/></w> <w>C<w>D</w></w></p>\n</body></text></TEI>';
  const m = readApparatus(PARITY, marked, app);
  const range = (/** @type {number} */ from, /** @type {number} */ to) => apply(marked, newEntryEdits(m, PARITY, { ...args, from, to }).text);
  assert.equal(range(at(marked, "AA"), at(marked, "BB") + 1), marked.replace("<w>AA</w> <hi><w>BB</w>", '<anchor xml:id="start_k"></anchor><w>AA</w> <hi><w>BB</w><anchor xml:id="end_k"></anchor>'));
  assert.equal(range(at(marked, "<g"), at(marked, "<g")), marked.replace('<w><g ref="#x"/></w>', '<anchor xml:id="start_k"></anchor><w><g ref="#x"/></w><anchor xml:id="end_k"></anchor>'));
  assert.equal(range(at(marked, "<w>C"), at(marked, "<w>C")), marked.replace("<w>C<w>D</w></w>", '<anchor xml:id="start_k"></anchor><w>C<w>D</w></w><anchor xml:id="end_k"></anchor>'));
  assert.equal(range(at(marked, "D<"), at(marked, "D<")), marked.replace("<w>C<w>D</w></w>", '<anchor xml:id="start_k"></anchor><w>C<w>D</w></w><anchor xml:id="end_k"></anchor>'));
  // Without the word element, the anchor form and the indentation follow the files, and an empty text that is neither required nor always written is left out.
  const plain = { ...COMMENTS, texts: [COMMENTS.texts[0], { ...COMMENTS.texts[1], always: false }] };
  const own = newEntryEdits(readApparatus(plain, text, app), plain, { ...args, from: at(text, "anze"), to: at(text, "anze") + 2 });
  assert.equal(apply(text, own.text), text.replace("ganze", 'g<anchor xml:id="start_k"/>an<anchor xml:id="end_k"/>ze'));
  assert.equal(own.entries[0].insert, '\n  <app from="#start_k" to="#end_k" type="explanatory">\n    <note xml:lang="de">Neu.</note>\n  </app>');
});

test("TC-EDT-19 a new entry may cross a mark and the range of another entry, also holding its anchors, and is refused where a boundary cuts markup or nothing is said", () => {
  const model = readApparatus(COMMENTS, TEXT, APP);
  const args = { type: "textual", texts: ["Text", ""], key: "k", taken: () => false, shown: body, nl: "\n" };
  // A range from inside a mark to after it: anchors are milestones, so a mark and an entry may overlap.
  const p = at(TEXT, "Person");
  const over = newEntryEdits(model, COMMENTS, { ...args, from: p, to: at(TEXT, " ohne") + 5 });
  assert.equal(apply(TEXT, over.text).includes('<persName>eine <anchor xml:id="start_k"></anchor>Person</persName> ohne<anchor xml:id="end_k"></anchor>'), true);
  // Ranges may cross: an entry from inside the first one to after its end is written, and read back, both ranges cover their words.
  const cross = newEntryEdits(model, COMMENTS, { ...args, from: at(TEXT, "mehr."), to: at(TEXT, "Danach") + 6 });
  const crossed = apply(TEXT, cross.text);
  const after = readApparatus(COMMENTS, crossed, apply(APP, cross.entries));
  assert.deepEqual(covering(after, COMMENTS, at(crossed, "mehr."), at(crossed, "mehr.") + 1).map((s) => s.entry.start), ["#start_1", "#start_k"]);
  assert.deepEqual(covering(after, COMMENTS, at(crossed, "Danach"), at(crossed, "Danach") + 1).map((s) => s.entry.start), ["#start_k"]);
  // A selection that holds the start anchor of another entry, as B over 3 to 8 where A covers 1 to 5, keeps it inside.
  const b = newEntryEdits(model, COMMENTS, { ...args, from: at(TEXT, "ganze"), to: at(TEXT, "Danach") + 6 });
  assert.equal(apply(TEXT, b.text).includes('<anchor xml:id="start_k"></anchor>ganze <anchor xml:id="start_2"></anchor>Satz'), true);
  // The new entry B, and A that crosses it, are each deleted with their own anchors only.
  const both = readApparatus(COMMENTS, apply(TEXT, b.text), apply(APP, b.entries));
  const newB = /** @type {any} */ (both.entries.find((e) => e.start === "#start_k"));
  const removed = deleteEdits(both, COMMENTS, newB, [apply(TEXT, b.text), apply(APP, b.entries)]);
  assert.equal(apply(apply(TEXT, b.text), removed.text), TEXT);
  assert.equal(apply(apply(APP, b.entries), removed.entries), APP);
  // A boundary inside a tag, an empty selection, a missing type or a missing required text is refused.
  assert.throws(() => newEntryEdits(model, COMMENTS, { ...args, from: at(TEXT, "<persName>") + 2, to: p }));
  assert.throws(() => newEntryEdits(model, COMMENTS, { ...args, from: p, to: p }));
  assert.throws(() => newEntryEdits(model, COMMENTS, { ...args, from: p, to: p + 6, type: "translation" }), /Art aus der Liste/);
  assert.throws(() => newEntryEdits(model, COMMENTS, { ...args, from: p, to: p + 6, texts: [" ", "en"] }), /Deutsch/);
  // An identifier already taken is refused rather than declared twice.
  assert.throws(() => newEntryEdits(model, COMMENTS, { ...args, from: p, to: p + 6, taken: () => true }));
  // In one file the container takes no anchors, even where the text view shows it.
  const inBody = TEXT.replace("</body>", APP.slice(APP.indexOf("<listApp>"), APP.indexOf("</listApp>") + 10) + "</body>");
  const one = readApparatus({ ...COMMENTS, in: null }, inBody, inBody);
  assert.throws(() => newEntryEdits(one, { ...COMMENTS, in: null }, { ...args, from: at(one.file, "Verloren"), to: at(one.file, "Verloren") + 8 }), /listApp/);
  // Outside the part the text view shows nothing is written.
  assert.throws(() => newEntryEdits(model, COMMENTS, { ...args, from: at(TEXT, "<text>") + 6, to: at(TEXT, "<text>") + 6 }));
});

test("TC-EDT-19 editing a text writes only its difference, so untouched character references stay as written, and a note another entry shares or one holding markup is not offered", () => {
  const app = APP.replace(' xml:id="shared"', "").replace('<app sameAs="#shared" type="translation"></app>', "");
  const model = readApparatus(COMMENTS, TEXT, app);
  const entry = model.entries.find((e) => e.start === "#start_2");
  assert.ok(entry);
  const [de, en] = entry.fields;
  assert.equal(de.value, 'Steht "so" da, & mehr.');
  assert.equal(en.span, null, "a note holding markup is not offered for editing");
  const changes = textEdit(model, de, 'Steht "so" hier, & mehr!', "\n");
  assert.equal(apply(app, changes), app.replace("Steht &quot;so&quot; da, &amp; mehr.", "Steht &quot;so&quot; hier, &amp; mehr!"));
  assert.throws(() => textEdit(model, de, de.value, "\n"), /unverändert/);
  assert.throws(() => textEdit(model, de, "  ", "\n"));
  assert.throws(() => textEdit(model, en, "x", "\n"));
});

test("TC-EDT-19 deleting an entry removes it with its leading white space and both its anchors, keeps an anchor another pointer names, and is refused while an entry names it by @sameAs", () => {
  const model = readApparatus(COMMENTS, TEXT, APP);
  const inner = model.entries.find((e) => e.start === "#start_3");
  assert.ok(inner);
  const edits = deleteEdits(model, COMMENTS, inner, [TEXT, APP]);
  assert.equal(apply(TEXT, edits.text), TEXT.replace('<anchor xml:id="start_3"></anchor>', "").replace('<anchor xml:id="end_3"></anchor>', ""));
  assert.equal(apply(APP, edits.entries), APP.replace('\n      <app from="#start_3" to="#end_3" type="unknown_type">\n        <note xml:lang="de">Im Wort.</note>\n      </app>', ""));
  const shared = model.entries.find((e) => e.id === "shared");
  assert.throws(() => deleteEdits(model, COMMENTS, /** @type {any} */ (shared), [TEXT, APP]), /sameAs/);
  // end_1 is named by the entry with the lost start as well, so it stays.
  const outer = model.entries.find((e) => e.start === "#start_1");
  const kept = deleteEdits(model, COMMENTS, /** @type {any} */ (outer), [TEXT, APP]);
  assert.equal(apply(TEXT, kept.text), TEXT.replace('<anchor xml:id="start_1"></anchor>', ""));
  // An anchor that holds anything, even a comment, is never removed, so deleting leaves the text well-formed.
  const holding = TEXT.replace('<anchor xml:id="start_3"></anchor>', '<anchor xml:id="start_3"><!--c--></anchor>');
  const m = readApparatus(COMMENTS, holding, APP);
  const e = /** @type {any} */ (m.entries.find((x) => x.start === "#start_3"));
  assert.ok(e.range, "the anchor still resolves");
  assert.equal(apply(holding, deleteEdits(m, COMMENTS, e, [holding, APP]).text), holding.replace('<anchor xml:id="end_3"></anchor>', ""));
});

test("TC-EDT-19 a range may hold line, column and page breaks and a running head between its anchors", () => {
  const text = [
    "<TEI><text><body>",
    '<p>Am Ende der <anchor xml:id="a1"/>Spalte<lb/>steht<cb n="b"/>ein Wort<pb n="2r"/><fw type="header">Kopf</fw>und <anchor xml:id="a2"/>geht<lb/>weiter.</p>',
    "</body></text><standOff><listApp>",
    '  <app from="#a1" to="#a2" type="textual"><note xml:lang="de">Bereich.</note><note xml:lang="en"/></app>',
    "</listApp></standOff></TEI>",
  ].join("\n");
  const slot = { ...COMMENTS, in: null };
  const model = readApparatus(slot, text, text);
  assert.deepEqual(covering(model, slot, at(text, "Kopf"), at(text, "Kopf") + 1).map((s) => s.entry.start), ["#a1"]);
  const from = at(text, "Ende");
  const edits = newEntryEdits(model, slot, { from, to: at(text, "weiter") + 6, type: "textual", texts: ["Lang", ""], key: "k", taken: () => false, shown: body, nl: "\n" });
  const written = apply(text, edits.text);
  assert.equal(written.includes('<anchor xml:id="start_k"/>Ende'), true);
  assert.equal(written.includes('weiter<anchor xml:id="end_k"/>.'), true);
  const back = readApparatus(slot, written, written);
  assert.deepEqual(covering(back, slot, at(written, "Kopf"), at(written, "Kopf") + 1).map((s) => s.entry.start), ["#start_k", "#a1"]);
  // A boundary inside the running head cuts it, and anchors there are milestones as well.
  assert.doesNotThrow(() => newEntryEdits(model, slot, { from: at(text, "Kopf") + 1, to: at(text, "geht"), type: "textual", texts: ["x", ""], key: "m", taken: () => false, shown: body, nl: "\n" }));
});

const CRITICAL = [
  '<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body>',
  '<p>The <anchor xml:id="n1-s"/>first reading<anchor xml:id="n1-e"/> of a line.</p>',
  "</body><back><div>",
  "  <noteGrp>",
  '    <note type="textual" target="#n1-s" targetEnd="#n1-e">Witness B reads &#8220;lesson&#8221;.</note>',
  "  </noteGrp>",
  "</div></back></text></TEI>",
].join("\n");

test("TC-EDT-19 notes in the same file that point with @target and @targetEnd are read, created and edited by the same slot, their text being the content of the entry", () => {
  const model = readApparatus(NOTES, CRITICAL, CRITICAL);
  const shown = covering(model, NOTES, at(CRITICAL, "reading"), at(CRITICAL, "reading") + 3);
  assert.deepEqual(shown.map((s) => s.texts[0].shown), ["Witness B reads “lesson”."]);
  const from = at(CRITICAL, "line");
  const edits = newEntryEdits(model, NOTES, { from, to: from + 4, type: "textual", texts: ["A gap."], key: "k", taken: () => false, shown: body, nl: "\n" });
  assert.deepEqual(edits.entries, [], "in one file every change is one of the text");
  assert.equal(edits.caret, from + 4);
  const text = apply(CRITICAL, edits.text);
  assert.equal(
    text,
    CRITICAL.replace("line.", '<anchor xml:id="nk-s"/>line<anchor xml:id="nk-e"/>.').replace(
      "&#8221;.</note>",
      '&#8221;.</note>\n    <note target="#nk-s" targetEnd="#nk-e" type="textual">A gap.</note>',
    ),
  );
  const field = model.entries[0].fields[0];
  assert.ok(field.span);
  assert.equal(apply(CRITICAL, textEdit(model, field, "Witness C reads “lesson”.", "\n")), CRITICAL.replace("Witness B", "Witness C"));
});

test("TC-EDT-19 the slot is off by default, and an apparatus in a companion needs that companion's role", () => {
  assert.equal(withDefaults({ name: "x" }).apparatus, null);
  assert.deepEqual(checkEdition({ name: "x", apparatus: NOTES }, SCHEMA), []);
  const problems = checkEdition({ name: "x", apparatus: COMMENTS }, SCHEMA);
  assert.deepEqual(problems.map((p) => p.slot), ["apparatus.in"]);
  assert.deepEqual(checkEdition({ name: "x", companions: { roles: { standOff: "Apparat" } }, apparatus: COMMENTS }, SCHEMA), []);
  // A text that is the content of the entry stands alone, and an identifier template names its key.
  assert.deepEqual(checkEdition({ name: "x", apparatus: { ...NOTES, texts: [{ label: "a" }, { label: "b", element: "note" }] } }, SCHEMA).map((p) => p.slot), ["apparatus.texts"]);
  assert.deepEqual(checkEdition({ name: "x", apparatus: { ...NOTES, ids: { start: "s", end: "e{key}" } } }, SCHEMA).map((p) => p.slot), ["apparatus.ids.start"]);
  assert.deepEqual(checkEdition({ name: "x", apparatus: { ...NOTES, ids: { start: "a{key}", end: "a{key}" } } }, SCHEMA).map((p) => p.slot), ["apparatus.ids"]);
  assert.deepEqual(checkEdition({ name: "x", companions: { roles: { standOff: "Apparat" } }, apparatus: PARITY }, SCHEMA), []);
  assert.deepEqual(checkEdition({ name: "x", apparatus: { ...NOTES, indent: "x" } }, SCHEMA).map((p) => p.slot), ["apparatus.indent"]);
});

test("TC-EDT-19 hasInlineStandOff and scanCoverRanges ignore commented, CDATA and PI markup", () => {
  const onlyCommentedStandOff = '<TEI><text><body><p>Text</p></body></text><!-- <standOff><listApp><app from="#a" to="#b"/></listApp></standOff> --></TEI>';
  const cdataStandOff = '<TEI><text><body><p><![CDATA[<standOff><listApp/></standOff>]]></p></body></text></TEI>';
  const piStandOff = '<TEI><text><body><?pi <standOff><listApp/></standOff> ?></body></text></TEI>';
  const commentedContainer = '<TEI><text><body><p>Text</p></body></text><standOff><!-- <listApp/> --></standOff></TEI>';
  const realInline = '<TEI><text><body><p><anchor xml:id="a"/>Word<anchor xml:id="b"/></p></body></text><standOff><listApp><app from="#a" to="#b" type="textual"><note xml:lang="de">N</note></app></listApp></standOff></TEI>';

  assert.equal(hasInlineStandOff(onlyCommentedStandOff, COMMENTS), false);
  assert.equal(hasInlineStandOff(cdataStandOff, COMMENTS), false);
  assert.equal(hasInlineStandOff(piStandOff, COMMENTS), false);
  assert.equal(hasInlineStandOff(commentedContainer, COMMENTS), false);
  assert.equal(hasInlineStandOff(realInline, COMMENTS), true);

  // Commented anchors sharing an xml:id with a real anchor must not poison the real range,
  // and commented apparatus entries must not produce phantom cover ranges.
  const docWithComments = [
    "<TEI><text><body>",
    '<!-- <anchor xml:id="a"/> <anchor xml:id="ghost_s"/> -->',
    '<p><anchor xml:id="a"></anchor>Text<anchor xml:id="b"></anchor></p>',
    '<!-- <anchor xml:id="ghost_e"/> -->',
    "</body></text></TEI>",
  ].join("\n");
  const appWithComments = [
    "<standOff><listApp>",
    '  <!-- <app from="#ghost_s" to="#ghost_e" type="textual"/> -->',
    '  <!-- <app from="#a" to="#b" type="textual"/> -->',
    '  <app from="#a" to="#b" type="textual"><note xml:lang="de">Real</note></app>',
    "</listApp></standOff>",
  ].join("\n");
  const ranges = scanCoverRanges(COMMENTS, docWithComments, appWithComments);
  assert.deepEqual(ranges, [
    {
      from: docWithComments.indexOf('<anchor xml:id="a"></anchor>'),
      to: docWithComments.indexOf('<anchor xml:id="b"></anchor>') + '<anchor xml:id="b"></anchor>'.length,
      start: "#a",
      end: "#b",
    },
  ]);

  // Entries outside the configured container (e.g. a body <note> when slot.entry is "note") are ignored.
  const noteOutside = [
    '<TEI><text><body><p><anchor xml:id="n1-s"/>text<anchor xml:id="n1-e"/><note target="#n1-s" targetEnd="#n1-e">body note</note></p></body>',
    "<back><noteGrp></noteGrp></back></text></TEI>",
  ].join("\n");
  assert.deepEqual(scanCoverRanges(NOTES, noteOutside, noteOutside), []);
});

test("TC-EDT-19 createApparatusFiles avoids full-document reads on prose edits without companion and maps companion coverRanges incrementally", () => {
  const bigBody = Array.from({ length: 400 }, (_, i) => `<p>Paragraph ${i} with sample text.</p>`).join("\n");
  const docTextNoStandOff = `<TEI><text><body>\n${bigBody}\n</body></text></TEI>`;
  let state = EditorState.create({ doc: docTextNoStandOff, extensions: [companionsExtension(() => {})] });
  const editor = /** @type {any} */ ({
    get state() {
      return state;
    },
    selection: () => ({ from: 0, to: 0, text: "" }),
    focus() {},
    dispatch(/** @type {any} */ spec) {
      state = state.update(spec).state;
    },
  });

  const apparatus = createApparatusFiles({
    slot: COMMENTS,
    editor,
    shown: body,
    name: () => "doc.xml",
  });

  apparatus.onOpen(state.doc);

  // Prose edit when no companion and no inline standOff exist: 0 full-doc reads on coveringAnchors and findings.
  const editAt = state.doc.toString().indexOf("Paragraph 200");
  const tr = state.update({ changes: { from: editAt, to: editAt, insert: "Edited " } });
  const beforeDoc = state.doc;
  state = tr.state;
  apparatus.onChange(tr.changes, beforeDoc, state.doc);

  let fullReads = 0;
  const origToString = state.doc.toString;
  /** @type {any} */ (state.doc).toString = function () {
    fullReads++;
    return origToString.call(this);
  };
  assert.deepEqual(apparatus.coveringAnchors(state, editAt), []);
  assert.deepEqual(apparatus.findings(), []);
  assert.equal(fullReads, 0, "no companion and no inline standOff must read 0 chars via doc.toString()");

  // Inserting an inline <standOff><listApp> invalidates inlineState and makes coveringAnchors see it.
  const insertAt = state.doc.toString().indexOf("</TEI>");
  const inlineInsert = '<standOff><listApp><app from="#s1" to="#e1" type="textual"><note xml:lang="de">N</note></app></listApp></standOff>';
  const anchorInsert = '<anchor xml:id="s1"/>Marked<anchor xml:id="e1"/>';
  const pAt = state.doc.toString().indexOf("Paragraph 10");
  const trInline = state.update({
    changes: [
      { from: pAt, to: pAt, insert: anchorInsert },
      { from: insertAt, to: insertAt, insert: inlineInsert },
    ],
  });
  const prevDoc = state.doc;
  state = trInline.state;
  apparatus.onChange(trInline.changes, prevDoc, state.doc);
  assert.deepEqual(apparatus.coveringAnchors(state, pAt + anchorInsert.indexOf("Marked") + 2), ["#s1", "#e1"]);

  // With a companion loaded, prose edits map coverRanges in O(ranges) without calling state.doc.toString().
  const docWithIntro = TEXT.replace("<body>\n", "<body>\n<p>Leading prose paragraph without anchors.</p>\n");
  state = EditorState.create({ doc: docWithIntro, extensions: [companionsExtension(() => {})] });
  state = state.update(loadCompanions([companionOf({ name: "app.xml", text: APP })])).state;
  apparatus.onOpen(state.doc);

  const wordPos = docWithIntro.indexOf("Wort") + 1;
  assert.deepEqual(apparatus.coveringAnchors(state, wordPos), ["#start_1", "#end_1", "#start_2", "#end_2"]);

  // Insert prose in the leading paragraph, shifting all anchor ranges forward without touching <anchor>.
  const shiftAt = docWithIntro.indexOf("Leading");
  const trShift = state.update({ changes: { from: shiftAt, to: shiftAt, insert: "Prefix " } });
  const beforeShift = state.doc;
  state = trShift.state;
  apparatus.onChange(trShift.changes, beforeShift, state.doc);

  let companionReads = 0;
  const origShiftToString = state.doc.toString;
  /** @type {any} */ (state.doc).toString = function () {
    companionReads++;
    return origShiftToString.call(this);
  };
  assert.deepEqual(apparatus.coveringAnchors(state, wordPos + "Prefix ".length), ["#start_1", "#end_1", "#start_2", "#end_2"]);
  assert.equal(companionReads, 0, "prose edit with loaded companion must map coverRanges without calling doc.toString()");

  // Editing an anchor tag invalidates coverMemo so removed/renamed anchors are rescanned.
  const anchorIdAt = state.doc.sliceString(0, state.doc.length).indexOf("start_2");
  const trAnchor = state.update({ changes: { from: anchorIdAt, to: anchorIdAt + 7, insert: "start_x" } });
  const beforeAnchor = state.doc;
  state = trAnchor.state;
  apparatus.onChange(trAnchor.changes, beforeAnchor, state.doc);
  assert.deepEqual(apparatus.coveringAnchors(state, wordPos + "Prefix ".length), ["#start_1", "#end_1"]);
});

test("TC-SAV-08 an anchor in the form of the slot that no entry points to is a notice at its place, and no other anchor is", () => {
  const app = APP.replace(/ {6}<app from="#start_2"[\s\S]*?<\/app>\n/, "").replace(/ {6}<app sameAs[^\n]*\n/, "");
  const text = TEXT.replace("Danach", '<anchor xml:id="point_7"/><anchor/><anchor xml:id="start_"/><milestone xml:id="start_m"/>Danach');
  const model = readApparatus(COMMENTS, text, app);
  const orphans = orphanAnchors(model, COMMENTS, "app.xml", () => pointedIds(text));
  assert.deepEqual(orphans.map((o) => [o.at, o.severity]), [[at(text, '<anchor xml:id="start_2"'), "warning"], [at(text, '<anchor xml:id="end_2"'), "warning"]]);
  assert.match(orphans[0].message, /^Hinweis, Kommentare: .*<anchor>.*start_2.*app\.xml/);
  // Every anchor with an entry, the whole document as delivered.
  assert.deepEqual(orphanAnchors(readApparatus(COMMENTS, TEXT, APP), COMMENTS, "app.xml", () => assert.fail("no candidate, so no pointer is read")), []);
  // An anchor another pointer of the files names is used for something else.
  const used = text.replace("<persName>", '<persName corresp="#start_2 #end_2">');
  assert.deepEqual(orphanAnchors(readApparatus(COMMENTS, used, app), COMMENTS, "app.xml", () => pointedIds(used)), []);
  // Entries that cannot be read say nothing about the anchors.
  assert.deepEqual(orphanAnchors(readApparatus(COMMENTS, text, null, "missing"), COMMENTS, "app.xml", () => new Set()), []);
});

test("TC-SAV-08 notes in the same file: an anchor without a note is a notice that names no interrupted save", () => {
  const doc = '<TEI><text><body><p><anchor xml:id="n1-s"/>eins<anchor xml:id="n1-e"/> <anchor xml:id="n2-s"/>zwei<anchor xml:id="n2-e"/><anchor xml:id="n3"/></p></body><back><noteGrp><note target="#n1-s" targetEnd="#n1-e" type="textual">N</note></noteGrp></back></text></TEI>';
  const found = orphanAnchors(readApparatus(NOTES, doc, doc), NOTES, "doc.xml", () => pointedIds(doc));
  assert.deepEqual(found.map((o) => o.at), [at(doc, '<anchor xml:id="n2-s"'), at(doc, '<anchor xml:id="n2-e"')]);
  assert.doesNotMatch(found[0].message, /Speichern/);
});

test("TC-SAV-08 pointedIds names what pointsTo finds, also percent-encoded, escaped and as an argument of a scheme", () => {
  const text = '<a target="#eins x.xml#zwei"/><b corresp=\'#dr%65i\'/><c ref="&#35;vier"/><d target="#range(f&#252;nf,sechs)"/><e n="sieben"/>#acht';
  const ids = pointedIds(text);
  for (const id of ["eins", "zwei", "drei", "vier", "fünf", "sechs", "sieben", "acht"]) assert.equal(ids.has(id), pointsTo(text, id), id);
  assert.ok(ids.has("drei") && ids.has("sechs") && !ids.has("sieben"));
});

test("TC-SAV-08 an edit inside a pointer elsewhere in the text changes the notices as a fresh reading of the same text would read them, and typing prose reads no text", () => {
  const filler = "Fließtext ohne Zeiger ".repeat(20);
  const source = (/** @type {string} */ extra) =>
    `<TEI><text><body><p><anchor xml:id="n1-s"/>eins<anchor xml:id="n1-e"/> <anchor xml:id="n2-s"/>zwei</p><p>${filler}${extra}${filler}</p></body><back><noteGrp><note target="#n1-s" targetEnd="#n1-e" type="textual">N</note></noteGrp></back></text></TEI>`;
  const cases = /** @type {[string, string, string, string][]} */ ([
    ['<ref target="#n9-s">x</ref>', "#n9-s", "#n2-s", "typed into place"],
    ['<ref target="#n2-s">x</ref>', "#n2-s", "#n9-s", "typed away"],
    ['<ref target="#n1-e #n2-s">x</ref>', "n2-s", "n9-s", "the second of two"],
    ['<ref target="#n1-e x.xml%23n2-s">x</ref>', "%23", "%20", "percent-encoded"],
    ['<ref type="lang" corresp="#n2-s">x</ref>', "corresp=", "corresp ", "the sign before the value"],
    ['<!-- a > b target="#n2-s" -->', "#n2-s", "#n9-s", "in a comment"],
  ]);
  for (const [extra, was, is, name] of cases) {
    let state = EditorState.create({ doc: source(extra) });
    const editor = /** @type {any} */ ({ get state() { return state; }, placesOf: (/** @type {number[]} */ list) => list.map((p) => ({ line: 1, column: p + 1 })) });
    const make = () => {
      const d = createApparatusFiles({ slot: NOTES, editor, shown: body, name: () => "doc.xml" });
      d.onOpen(state.doc);
      return d;
    };
    const apparatus = make();
    const said = (/** @type {ReturnType<typeof make>} */ d) => d.findings().map((f) => `${f.column} ${f.message}`);
    apparatus.findings();
    /** @param {number} from @param {number} to @param {string} insert */
    const change = (from, to, insert) => {
      const tr = state.update({ changes: { from, to, insert } });
      const before = state.doc;
      state = tr.state;
      apparatus.onChange(tr.changes, before, state.doc);
    };
    const p = source(extra).indexOf(extra) + extra.indexOf(was);
    // Only the characters that differ change, as a person types them.
    for (let i = 0; i < was.length; i++) if (was[i] !== is[i]) change(p + i, p + i + 1, is[i]);
    const got = said(apparatus);
    assert.deepEqual(got, said(make()), name);
    let reads = 0;
    const own = state.doc.toString;
    const typing = state.update({ changes: { from: source(extra).indexOf("Fließtext") + 3, insert: "x" } });
    const before = state.doc;
    state = typing.state;
    /** @type {any} */ (state.doc).toString = function () {
      reads++;
      return own.call(this);
    };
    apparatus.onChange(typing.changes, before, state.doc);
    apparatus.findings();
    assert.equal(reads, 0, "a key press in prose reads the whole text");
  }
});

test("TC-SAV-08 the notice follows its anchor through edits before it, and goes with the entry's return", () => {
  const app = APP.replace(/ {6}<app from="#start_3"[\s\S]*?<\/app>\n/, "");
  let state = EditorState.create({ doc: TEXT, extensions: [companionsExtension(() => {})] });
  state = state.update(loadCompanions([companionOf({ name: "app.xml", text: app })])).state;
  const editor = /** @type {any} */ ({
    get state() {
      return state;
    },
    placesOf: (/** @type {number[]} */ list) => list.map((p) => ({ line: state.doc.lineAt(p).number, column: p - state.doc.lineAt(p).from + 1 })),
  });
  const apparatus = createApparatusFiles({ slot: COMMENTS, editor, shown: body, name: () => "doc.xml" });
  apparatus.onOpen(state.doc);
  const notice = () => apparatus.findings().filter((f) => /start_3/.test(f.message));
  const placed = () => {
    const text = state.doc.toString();
    const p = text.indexOf('<anchor xml:id="start_3"');
    return { line: text.slice(0, p).split("\n").length, column: p - text.lastIndexOf("\n", p - 1) };
  };
  assert.equal(notice().length, 1);
  assert.deepEqual({ line: notice()[0].line, column: notice()[0].column }, placed());
  // Prose with a line break before it, which leaves the findings as they are.
  const tr = state.update({ changes: { from: at(TEXT, "ganze") + 2, insert: "neu\nund " } });
  const before = state.doc;
  state = tr.state;
  apparatus.onChange(tr.changes, before, state.doc);
  assert.equal(placed().line, 3);
  assert.deepEqual({ line: notice()[0].line, column: notice()[0].column }, placed());
  state = state.update(loadCompanions([companionOf({ name: "app.xml", text: APP })])).state;
  assert.equal(notice().length, 0);
});

/** The slot of the comments with an English text the edition wants. */
const WANTED = { ...COMMENTS, texts: [COMMENTS.texts[0], { label: "Englisch", element: "note", attribute: "xml:lang", value: "en", wanted: true }] };

test("TC-EDT-19 anchors stand outside the elements the edition names, both on one level, also where these lie inside each other or only one end lies inside", () => {
  const text = "<TEI><text><body><p><w>a</w> <surplus><w>b</w> <sic><w>c</w> <w>d</w></sic></surplus> <w>e</w> <hi><w>f</w></hi></p></body></text></TEI>";
  const model = readApparatus(COMMENTS, text, '<standOff><listApp></listApp></standOff>');
  const written = (/** @type {string} */ from, /** @type {string} */ to, slot = { ...COMMENTS, word: "w", outside: ["surplus", "sic"] }) => {
    const edits = newEntryEdits(model, slot, { from: text.indexOf(`>${from}<`) + 1, to: text.indexOf(`>${to}<`) + 2, type: "textual", texts: ["x", ""], key: "k", taken: () => false, shown: () => ({ from: 0, to: text.length }), nl: "\n" });
    return ChangeSet.of(edits.text, text.length).apply(Text.of([text])).toString().replace(/<anchor xml:id="(start|end)_k"\/>/g, (_, end) => (end === "start" ? "[" : "]"));
  };
  assert.ok(written("c", "c").includes("[<surplus><w>b</w> <sic><w>c</w> <w>d</w></sic></surplus>]"), written("c", "c"));
  assert.ok(written("a", "b").includes("[<w>a</w> <surplus><w>b</w> <sic><w>c</w> <w>d</w></sic></surplus>] <w>e"), written("a", "b"));
  assert.ok(written("d", "e").includes("</w> [<surplus>") && written("d", "e").includes("<w>e</w>]"), written("d", "e"));
  assert.ok(written("f", "f").includes("<hi>[<w>f</w>]</hi>"), "an element the edition does not name keeps the anchors inside");
  assert.ok(written("c", "c", { ...COMMENTS, word: "w" }).includes("<sic>[<w>c</w>]"), "without the key nothing changes");
});

test("TC-EDT-19 an entry without a text the edition wants is an open place, and the text is written into an element of its own or into its empty one", () => {
  const app = [
    "<standOff>", "  <listApp>",
    '    <app from="#start_1" to="#end_1" type="textual">', '      <note xml:lang="de">Eins.</note>', "    </app>",
    '    <app from="#start_2" to="#end_2" type="textual" xml:id="two">', '      <note xml:lang="de">Zwei.</note>', '      <note xml:lang="en"/>', "    </app>",
    '    <app sameAs="#two" from="#start_3" to="#end_3" type="textual"></app>',
    "  </listApp>", "</standOff>",
  ].join("\n");
  const model = readApparatus(WANTED, TEXT, app);
  assert.deepEqual(wantedTexts(model, WANTED).map((w) => [w.from, w.to, w.entry.fields[0].shown]), [
    [TEXT.indexOf('<anchor xml:id="start_1"'), TEXT.indexOf(" Danach"), "Eins."],
    [TEXT.indexOf('<anchor xml:id="start_2"'), TEXT.indexOf(" und mehr"), "Zwei."],
  ]);
  assert.deepEqual(wantedTexts(readApparatus(COMMENTS, TEXT, app), COMMENTS), [], "no edition that does not ask gets such places");
  const write = (/** @type {number} */ i, /** @type {string} */ value) => textEdit(model, model.entries[i].fields[1], value, "\n").reduce((s, c) => s.slice(0, c.from) + c.insert + s.slice(c.to), app);
  assert.equal(write(0, " One & only. "), app.replace('Eins.</note>', 'Eins.</note>\n      <note xml:lang="en">One &amp; only.</note>'));
  assert.equal(write(1, "Two."), app.replace('<note xml:lang="en"/>', '<note xml:lang="en">Two.</note>'));
  assert.throws(() => write(0, "  "));
  assert.equal(wantedTexts(readApparatus(WANTED, TEXT, write(0, "One.")), WANTED).length, 1);
  assert.equal(covering(model, WANTED, TEXT.indexOf("nem"), TEXT.indexOf("nem")).at(-1)?.texts[1].add, undefined, "a shared text is not written from either place");
  assert.deepEqual(checkEdition({ name: "K", storageKey: "k", apparatus: { ...NOTES, outside: ["sic"], texts: [{ label: "Note", wanted: true }] } }, SCHEMA), []);
});

test("TC-EDT-19 a wanted text is written also into an entry without any element, and into one another entry shares, whose copy stays closed", () => {
  const app = [
    "<standOff>", "  <listApp>",
    '    <app from="#start_1" to="#end_1" type="textual">', "    </app>",
    '    <app from="#start_2" to="#end_2" type="textual" xml:id="two"/>',
    '    <app sameAs="#two" from="#start_3" to="#end_3" type="textual"></app>',
    "  </listApp>", "</standOff>",
  ].join("\n");
  const model = readApparatus(WANTED, TEXT, app);
  const write = (/** @type {number} */ i) => textEdit(model, model.entries[i].fields[1], "x", "\n").reduce((s, c) => s.slice(0, c.from) + c.insert + s.slice(c.to), app);
  assert.equal(write(0), app.replace('type="textual">\n    </app>', 'type="textual">\n      <note xml:lang="en">x</note>\n    </app>'));
  assert.equal(write(1), app.replace('xml:id="two"/>', 'xml:id="two">\n      <note xml:lang="en">x</note>\n    </app>'));
  const at = TEXT.indexOf("nem");
  const texts = (/** @type {string} */ id, /** @type {string} */ same) => covering(model, WANTED, at, at).find((i) => i.entry.id === id && i.entry.same === same)?.texts[1].add;
  assert.ok(texts("two", ""));
  assert.equal(texts("", "#two"), undefined);
});

test("TC-EDT-19 a missing wanted text is written through the files also where another entry shares it, and two into an entry without any element", () => {
  const slot = { ...WANTED, in: undefined, texts: WANTED.texts.map((f) => ({ ...f, required: false, wanted: true })) };
  const doc = '<TEI><text><body><p><anchor xml:id="s"/>eins<anchor xml:id="e"/> zwei</p></body><back><listApp><app xml:id="a" from="#s" to="#e" type="textual"/><app sameAs="#a" from="#s" to="#e" type="textual"/></listApp></back></text></TEI>';
  let state = EditorState.create({ doc });
  const editor = /** @type {any} */ ({ get state() { return state; }, dispatch: (/** @type {any} */ spec) => { state = state.update(spec).state; } });
  const files = createApparatusFiles({ slot, editor, shown: body, name: () => "doc.xml" });
  const place = files.wanted()?.places[0];
  assert.ok(place);
  const at = files.wantedAt(place);
  assert.ok(at);
  assert.deepEqual(files.entry(at.key, at.index).fields.map((f) => f.editable), [true, true]);
  const [, copy] = readComments({ slot, text: doc, entries: doc }).items;
  assert.deepEqual(files.entry(copy.key, 1).fields.map((f) => f.editable), [false, false], "the copy stays closed");
  files.change(at.key, at.index, { type: null, texts: ["Eins & zwei", "One"], was: ["", ""] });
  assert.equal(state.doc.toString(), doc.replace('type="textual"/>', 'type="textual"><note xml:lang="de">Eins &amp; zwei</note><note xml:lang="en">One</note></app>'));
  assert.deepEqual(files.wanted()?.places, []);
});

test("TC-EDT-19 the entries without a wanted text follow every edit as files read anew would give them", () => {
  const slot = { ...WANTED, in: undefined };
  const source = (/** @type {string} */ note) =>
    `<TEI><text><body><p rend="x"><anchor xml:id="s"/>eins<anchor xml:id="e"/> zwei <w norm="drei">drei</w></p></body><back><listApp><app from="#s" to="#e" type="textual"><note xml:lang="de">N</note>${note}</app></listApp></back></text></TEI>`;
  const cases = /** @type {[string, string, string, string][]} */ ([
    ['<note xml:lang="en">E</note>', '"en"', '"fn"', "the language that chooses the text"],
    ['<note xml:lang="fn">E</note>', '"fn"', '"en"', "the language back again"],
    ['<note xml:lang="en"> </note>', "> <", "> X<", "the first letter after white space"],
    ['<note xml:lang="en">X </note>', ">X <", "> <", "the last letter before white space"],
    ["", 'rend="x>', 'rend="x">', "a tag that is mended"],
    ["", ">zwei", ">zweit", "a word"],
    ["", '"drei"', '"dreix"', "a value of a word"],
  ]);
  for (const [note, was, is, name] of cases) {
    const start = name === "a tag that is mended" ? source(note).replace('rend="x">', 'rend="x>') : source(note).replace(" zwei", " <hi>zwei</hi>");
    let state = EditorState.create({ doc: start });
    const editor = /** @type {any} */ ({ get state() { return state; }, placesOf: (/** @type {number[]} */ list) => list.map((p) => ({ line: 1, column: p + 1 })) });
    const make = () => {
      const d = createApparatusFiles({ slot, editor, shown: body, name: () => "doc.xml" });
      d.onOpen(state.doc);
      return d;
    };
    const files = make();
    files.wanted();
    const at = start.indexOf(was);
    assert.ok(at >= 0, name);
    let head = 0;
    while (was[head] === is[head] && head < was.length) head++;
    let tail = 0;
    while (tail < Math.min(was.length, is.length) - head && was.at(-1 - tail) === is.at(-1 - tail)) tail++;
    const tr = state.update({ changes: { from: at + head, to: at + was.length - tail, insert: is.slice(head, is.length - tail) } });
    const before = state.doc;
    state = tr.state;
    files.onChange(tr.changes, before, state.doc);
    assert.deepEqual(files.wanted()?.places.map((p) => [p.from, p.to]), make().wanted()?.places.map((p) => [p.from, p.to]), name);
  }
});

/** The files of an apparatus over a state that `edit` changes as typing does. @param {string} doc @param {any} slot @param {string | null} app */
function typedInto(doc, slot, app) {
  let state = EditorState.create({ doc, extensions: [companionsExtension(() => {})] });
  if (app !== null) state = state.update(loadCompanions([companionOf({ name: "app.xml", text: app })])).state;
  const editor = /** @type {any} */ ({
    get state() {
      return state;
    },
    placesOf: (/** @type {number[]} */ list) => list.map((p) => ({ line: state.doc.lineAt(p).number, column: p - state.doc.lineAt(p).from + 1 })),
  });
  const make = () => {
    const made = createApparatusFiles({ slot, editor, shown: body, name: () => "doc.xml" });
    made.onOpen(state.doc);
    return made;
  };
  const files = make();
  return {
    files,
    make,
    at: (/** @type {string} */ word) => state.doc.toString().indexOf(word),
    /** @param {number} from @param {number} to @param {string} insert */
    edit(from, to, insert) {
      const before = state.doc;
      const tr = state.update({ changes: { from, to, insert } });
      state = tr.state;
      files.onChange(tr.changes, before, state.doc);
    },
    /** How often the whole text is read from now on. */
    reads() {
      let count = 0;
      const own = state.doc.toString;
      /** @type {any} */ (state.doc).toString = function () {
        count++;
        return own.call(this);
      };
      return () => count;
    },
  };
}

test("TC-EDT-19 the word line shows the comment of a word again once a text that could not be read is mended, also after later edits", () => {
  const filler = "Wort ".repeat(100);
  const m = typedInto(`<TEI><text><body><p rend="abcdefghijklmnopqrstuvwxyz">${filler}</p><p><anchor xml:id="start_1"/>Garten<anchor xml:id="end_1"/></p></body></text></TEI>`, COMMENTS, APP);
  // The places are known before the text breaks, as after any move of the caret.
  assert.equal(m.files.shownAt(m.at("Wort")), "");
  const inside = m.at("mnop");
  m.edit(inside, inside, '"');
  assert.equal(m.files.shownAt(m.at("Garten") + 1), "");
  m.edit(inside, inside + 1, "");
  assert.equal(m.files.shownAt(m.at("Garten") + 1), "Kommentare: Der ganze Satz.");
  m.edit(m.at("Wort"), m.at("Wort"), "x");
  const word = m.at("Garten") + 1;
  const reads = m.reads();
  assert.equal(m.files.shownAt(word), "Kommentare: Der ganze Satz.");
  assert.equal(reads(), 0, "a letter typed elsewhere reads the text again");
});

test("TC-EDT-19 the word line shows a comment of the document as it stands after a letter typed in the comment itself", () => {
  const filler = "Beet ".repeat(80);
  const m = typedInto(`<TEI><text><body><p><anchor xml:id="n1-s"/>eins<anchor xml:id="n1-e"/></p></body><back><noteGrp><note target="#n1-s" targetEnd="#n1-e" type="textual">${filler}</note></noteGrp></back></text></TEI>`, NOTES, null);
  assert.ok(m.files.shownAt(m.at("eins") + 1).includes("Beet"));
  m.edit(m.at("Beet") + 200, m.at("Beet") + 200, "NEU");
  assert.ok(m.files.shownAt(m.at("eins") + 1).includes("NEU"));
});

test("TC-EDT-19 a finding about an entry of the document names the line the entry stands in after line breaks near and far from it", () => {
  const filler = "Fließtext ohne Zeiger ".repeat(30);
  const doc = `<TEI><text><body><p>Anfang ${filler}</p>\n\n<p><anchor xml:id="n1-s"/>eins<anchor xml:id="n1-e"/> danach</p></body><back><noteGrp><note target="#n1-s" targetEnd="#n1-e" type="fremd">N</note>\n<note target="#n9-s" targetEnd="#n1-e" type="textual">M</note></noteGrp></back></text></TEI>`;
  const m = typedInto(doc, NOTES, null);
  const said = (files = m.files) => files.findings().map((f) => f.message);
  const lines = () => said().map((message) => Number(/Zeile (\d+)/.exec(message)?.[1]));
  assert.deepEqual(lines(), [3, 4]);
  const far = m.at("Anfang") + 3;
  const near = m.at("danach") + 6;
  for (const [from, to, insert, want] of /** @type {[number, number, string, number[]][]} */ ([
    [near, near, "\n", [4, 5]],
    [near, near + 1, "", [3, 4]],
    [far, far, "\n\n\n", [6, 7]],
    [far, far + 2, "", [4, 5]],
    [m.at("eins") - 1, m.at("eins") - 1, "\n", [5, 6]],
  ])) {
    m.edit(from, to, insert);
    assert.deepEqual(lines(), want, JSON.stringify([from, to, insert]));
    assert.deepEqual(said(), said(m.make()));
  }
  m.files.findings();
  m.edit(m.at("Fließtext") + 3, m.at("Fließtext") + 3, "x");
  const reads = m.reads();
  assert.deepEqual(lines(), [5, 6]);
  assert.equal(reads(), 0, "a letter typed in the text reads it whole");
});
