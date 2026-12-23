// New text together with its element (insertions, js/insert.js) and two words
// marked as exchanged (js/exchange.js): typed in the text view and written as
// the edition's form names it, one undo step each. Every text is made up for
// the cases.

import "./german.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { withDefaults } from "../../docs/core/js/edition-check.js";
import { sameLineBreaks } from "../../docs/core/js/editor.js";
import { createChangedWords, proposedValue, proposing } from "../../docs/core/js/wordproposal.js";
import { exchange, exchangeOffer } from "../../docs/core/js/exchange.js";
import { insertForm, PLAIN_SIGN, withoutSign } from "../../docs/core/js/insert.js";
import { romanNumber } from "../../docs/core/js/numeral.js";
import { textView } from "../../docs/core/js/textview.js";
import { asTextLike } from "../../docs/core/js/words.js";
import { EditorSelection, EditorState, history, historyKeymap, keymap } from "../../docs/core/vendor/codemirror/codemirror.js";
import edition from "../editions/words/edition/edition.js";

const slots = withDefaults(edition);
/** @type {string[]} */
const refusals = [];
/** @type {string[]} */
const notes = [];
/** @type {any[]} */
const choices = [];
const hooks = {
  openWork: () => [],
  onRefuse: (/** @type {string} */ m) => refusals.push(m),
  onNote: (/** @type {string} */ m) => notes.push(m),
  onPage: () => {},
  onMarkKey: () => {},
  onChoose: (/** @type {any} */ entries) => choices.push(entries),
};
const settled = () => new Promise((resolve) => queueMicrotask(() => resolve(undefined)));

const supplied = { element: "supplied", attributes: { reason: "illegible" } };
const insertions = {
  within: ["num"],
  groups: [
    { label: "Ergänzt", form: "supplied", signs: [{ sign: ",", label: "Komma", typed: true }, { sign: ".", label: "Punkt", typed: true }, { sign: "-", label: "Strich" }] },
    { label: "Quelle", form: "mark", signs: [{ sign: "/", label: "Schrägstrich", typed: true }, { sign: "=", label: "Trennstrich", form: "hyphen", typed: true }, { sign: "-", label: "Strich", form: "hyphen" }] },
    { label: "Buchstaben", signs: [{ sign: "ſ", label: "langes s" }] },
  ],
  forms: {
    supplied: { label: "ergänztes Zeichen", place: "beside", elements: [supplied, { element: "pc" }] },
    mark: { label: "Zeichen der Quelle", place: "beside", elements: [{ element: "pc" }] },
    hyphen: { label: "Trennstrich im Wort", place: "inside", elements: [{ element: "pc" }] },
    ending: { label: "ergänzte Endung", place: "inside", counts: true, text: true, elements: [supplied] },
    word: { label: "Neues Wort", place: "beside", text: true, elements: [{ element: "w", id: true, attributes: { lemma: "{text}" } }] },
    addition: { label: "Zusatz", place: "beside", text: true, elements: [{ element: "add", ask: [{ name: "place", label: "Stelle", values: [{ value: "margin", label: "am Rand" }] }] }, { element: "w" }] },
  },
};
const LINES = `<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <text>
    <body>
      <p>
        <lb n="1"/>
        <w xml:id="w1" lemma="der">der</w>
        <persName>
          <w xml:id="w2" lemma="kaiser">kaiser</w>
        </persName>
        <w xml:id="w3" lemma="gebot">ge<lb n="2" break="no"/>bot</w>
        <num>
          <w xml:id="w4">XII</w>
        </num>
        <pc>/</pc>
        <w xml:id="w5" lemma="tag">tag</w>
      </p>
    </body>
  </text>
</TEI>
`;
const FLOWING = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p><w xml:id="w1">der</w> <w xml:id="w2">alte</w> <w xml:id="w3">herr</w></p></body></text></TEI>\n';
const BLOCK = { attributeOrder: "alphabetical", block: true };

/** @param {string} doc @param {any} [config] */
function open(doc, config = {}) {
  for (const list of [refusals, notes, choices]) list.length = 0;
  const tv = textView({ ...slots.textView, words: slots.words, writtenForm: BLOCK, insertions, ...config }, hooks, "lines");
  return { tv, state: EditorState.create({ doc, extensions: [sameLineBreaks, history(), tv.extension] }) };
}
const edit = (/** @type {EditorState} */ state, /** @type {number} */ caret, /** @type {any} */ changes, /** @type {string} */ userEvent) =>
  state.update({ selection: EditorSelection.cursor(caret) }).state.update({ changes, userEvent }).state;
/** Types at a place, or at the caret for -1. */
const type = (/** @type {EditorState} */ state, /** @type {number} */ place, /** @type {string} */ insert, at = place < 0 ? state.selection.main.head : place) => edit(state, at, { from: at, insert }, "input.type");
const UNDO = /** @type {(view: any) => boolean} */ (historyKeymap.find((b) => b.key === "Mod-z")?.run);
function undo(/** @type {EditorState} */ state) {
  let next = state;
  UNDO({ state, dispatch: (/** @type {any} */ tr) => { next = tr.state; } });
  return next;
}
const endOf = (/** @type {string} */ doc, /** @type {string} */ word) => doc.indexOf(`${word}</w>`) + word.length;
const context = (/** @type {any} */ more = {}) => ({
  words: slots.words, view: { lineBreak: "lb", blocks: ["p"], root: "body" }, leaves: (/** @type {string} */ n) => !["p", "body", "num"].includes(n), order: /** @type {const} */ ("alphabetical"), block: true, reserved: { value: {}, why: "" }, ...more,
});
const applied = (/** @type {string} */ doc, /** @type {any} */ done) => {
  assert.equal(done.refused, undefined);
  return EditorState.create({ doc }).update({ changes: done.changes }).state.sliceDoc();
};

test("TC-EDT-22 a typed sign stands in the element its form names, on lines of its own, says so and is one undo step", async () => {
  const { state } = open(LINES);
  const typed = type(state, endOf(LINES, "der"), ",");
  assert.equal(typed.sliceDoc(), LINES.replace("der</w>\n", 'der</w>\n        <supplied reason="illegible">\n          <pc>,</pc>\n        </supplied>\n'));
  assert.equal(typed.sliceDoc(typed.selection.main.head - 5, typed.selection.main.head), "<pc>,");
  await settled();
  assert.match(notes.join(), /„,“ eingefügt als: ergänztes Zeichen/);
  assert.equal(undo(typed).sliceDoc(), LINES);
});

test("TC-EDT-22 a sign stands outside the marks that end at the word, inside those the edition keeps it in, and before the word where the caret does", () => {
  const { state } = open(LINES);
  assert.equal(type(state, endOf(LINES, "kaiser"), "/").sliceDoc(), LINES.replace("</persName>\n", "</persName>\n        <pc>/</pc>\n"));
  assert.equal(type(state, endOf(LINES, "XII"), "/").sliceDoc(), LINES.replace("XII</w>\n", "XII</w>\n          <pc>/</pc>\n"));
  const tag = LINES.indexOf(">tag<") + 1;
  assert.equal(type(state, tag, ".").sliceDoc(), LINES.replace('        <w xml:id="w5"', '        <supplied reason="illegible">\n          <pc>.</pc>\n        </supplied>\n        <w xml:id="w5"'));
});

test("TC-EDT-22 a sign with a form never becomes a letter of a word: in a word, in a longer text and over a selection it is refused", async () => {
  const { state } = open(LINES);
  const at = LINES.indexOf("kaiser</w>") + 3;
  for (const [next, why] of /** @type {const} */ ([
    [() => type(state, at, ","), /vor oder nach einem Wort/],
    [() => edit(state, at, { from: at, insert: "a,b" }, "input.paste"), /einzeln eingeben/],
    [() => state.update({ selection: EditorSelection.range(at, at + 2) }).state.update({ changes: { from: at, to: at + 2, insert: "." }, userEvent: "input.type" }).state, /ersetzt keine Auswahl/],
  ])) {
    refusals.length = 0;
    assert.equal(next().sliceDoc(), LINES);
    await settled();
    assert.match(refusals.join(), why);
  }
  // Without the slot the comma is typed into the word, which the forms prevent.
  assert.equal(type(open(LINES, { insertions: null }).state, at, ",").sliceDoc(), LINES.replace(">kaiser<", ">kai,ser<").replace('"kaiser"', '"kai,ser"'));
});

test("TC-EDT-22 a sign with several meanings writes nothing and offers those that fit the place", async () => {
  const { state } = open(LINES);
  assert.equal(type(state, endOf(LINES, "der"), "-").sliceDoc(), LINES);
  await settled();
  assert.deepEqual(choices[0].map((/** @type {any} */ e) => e.form), ["supplied", "hyphen"]);
  // In the word only one is left, and it is still a choice, since typing alone does not decide it.
  type(state, LINES.indexOf("kaiser</w>") + 3, "-");
  await settled();
  assert.deepEqual(choices[1].map((/** @type {any} */ e) => e.form), ["hyphen"]);
});

test("TC-EDT-22 a sign inside a word leaves the readings alone, and they stay in step without it afterwards", () => {
  const { state } = open(LINES);
  const at = LINES.indexOf("<lb n=\"2\"");
  const typed = type(state, at, "=");
  const wanted = LINES.replace('ge<lb n="2"', 'ge<pc>=</pc>\n          <lb n="2"');
  assert.equal(typed.sliceDoc(), wanted);
  assert.equal(undo(typed).sliceDoc(), LINES);
  const end = endOf(wanted, "bot");
  assert.equal(type(open(wanted).state, end, "e").sliceDoc(), wanted.replace("bot</w>", "bote</w>").replace('"gebot"', '"gebote"'));
});

test("TC-EDT-22 text the form counts becomes part of the reading of its word", () => {
  const at = endOf(FLOWING, "alte");
  const doc = FLOWING.replace('xml:id="w2"', 'xml:id="w2" lemma="alte"');
  const done = insertForm(asTextLike(doc), at + ' lemma="alte"'.length, insertions.forms.ending, "n", context({ block: false }));
  assert.equal(applied(doc, done), doc.replace("alte</w>", 'alte<supplied reason="illegible">n</supplied></w>').replace('lemma="alte"', 'lemma="alten"'));
});

test("TC-EDT-22 a new word takes its text as reading and a free identifier, several words one each, and none where the edition cannot prove one free", () => {
  const at = endOf(FLOWING, "der");
  const flow = applied(FLOWING, insertForm(asTextLike(FLOWING), at, insertions.forms.word, "gute  & alte", context({ block: false })));
  assert.equal(flow, FLOWING.replace("der</w>", 'der</w> <w lemma="gute" xml:id="w4">gute</w> <w lemma="&amp;" xml:id="w5">&amp;</w> <w lemma="alte" xml:id="w6">alte</w>'));
  const refusing = context({ words: { ...slots.words, newId: () => false }, reserved: { value: null, why: "Keine Datei." } });
  assert.match(/** @type {any} */ (insertForm(asTextLike(FLOWING), at, insertions.forms.word, "gute", refusing)).refused, /keine neue Kennung.*Keine Datei/);
  // An identifier given without the indices of the other files says so.
  assert.match(/** @type {any} */ (insertForm(asTextLike(FLOWING), at, insertions.forms.word, "gute", context({ reserved: { value: null, why: "Keine Datei." } }))).note, /nicht geprüft/);
});

test("TC-EDT-22 an addition writes the value a person chose", () => {
  const done = insertForm(asTextLike(LINES), endOf(LINES, "der"), insertions.forms.addition, "alte", context(), { "0:place": "margin" });
  assert.equal(applied(LINES, done), LINES.replace("der</w>\n", 'der</w>\n        <add place="margin">\n          <w>alte</w>\n        </add>\n'));
});

test("TC-EDT-22 Backspace after an inserted sign takes its elements with it", () => {
  const { state } = open(LINES);
  const typed = type(state, endOf(LINES, "der"), ",");
  const at = typed.selection.main.head;
  assert.equal(typed.update({ changes: { from: at - 1, to: at }, userEvent: "delete.backward" }).state.sliceDoc(), LINES);
  // A sign in an element of another kind stays, since only a person can say what the element was for.
  const other = LINES.replace("<num>", "<foreign>\n          <pc>/</pc>\n        </foreign>\n        <num>");
  const pc = other.indexOf("<pc>/") + 5;
  assert.equal(edit(open(other).state, pc, { from: pc - 1, to: pc }, "delete.backward").sliceDoc(), other);
});

/** Deletes with Backspace (-1) or Delete (1) at the caret, or the selection. @param {EditorState} state @param {number} dir @param {number} [to] */
function remove(state, dir, to = undefined) {
  const at = state.selection.main.head;
  const [from, end] = to !== undefined ? [at, to] : dir < 0 ? [at - 1, at] : [at, at + 1];
  const start = to === undefined ? state : state.update({ selection: EditorSelection.range(at, to) }).state;
  return start.update({ changes: { from, to: end }, userEvent: to !== undefined ? "delete.selection" : dir < 0 ? "delete.backward" : "delete.forward" }).state;
}

test("TC-EDT-22 every sign is taken out with its elements by one Backspace, inside a word and beside it, and the file is as before", () => {
  const word = LINES.indexOf("<lb n=\"2\"");
  for (const [at, sign] of /** @type {const} */ ([[endOf(LINES, "der"), ","], [endOf(LINES, "XII"), "/"], [LINES.indexOf(">tag<") + 1, "."], [word, "="], [endOf(LINES, "kaiser"), "="], [LINES.indexOf("aiser</w>"), "="]])) {
    const typed = type(open(LINES).state, at, sign);
    assert.notEqual(typed.sliceDoc(), LINES);
    assert.equal(remove(typed, -1).sliceDoc(), LINES, `${sign} at ${at}`);
  }
  // Two signs in a row: after the second is gone the caret stands behind the elements of the first.
  let two = type(open(LINES).state, endOf(LINES, "der"), ",");
  two = two.update({ changes: { from: two.selection.main.head, insert: "/" }, userEvent: "input.type" }).state;
  assert.equal(remove(remove(two, -1), -1).sliceDoc(), LINES);
  const plain = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>der alte herr</p></body></text></TEI>\n';
  assert.equal(remove(type(open(plain, { words: null, writtenForm: null }).state, plain.indexOf("alte") + 4, ","), -1).sliceDoc(), plain);
});

test("TC-EDT-22 the space between two words stays when a sign before the second is taken out", () => {
  const typed = type(open(FLOWING).state, FLOWING.indexOf("alte</w>"), ".");
  assert.match(typed.sliceDoc(), /der<\/w> <supplied reason="illegible"><pc>\.<\/pc><\/supplied><w xml:id="w2">alte/);
  assert.equal(remove(typed, -1).sliceDoc(), FLOWING);
  const from = typed.sliceDoc().indexOf("<pc>.") + 4;
  assert.equal(remove(typed.update({ selection: EditorSelection.cursor(from) }).state, 1, from + 1).sliceDoc(), FLOWING);
});

test("TC-EDT-22 a sign whose elements say more than the form keeps them, and so does a word", () => {
  for (const attributes of ['reason="illegible" resp="#ed"', 'reason="other"', 'reason="illegible" xml:id="s9"']) {
    const doc = LINES.replace("<num>", `<supplied ${attributes}>\n          <pc>,</pc>\n        </supplied>\n        <num>`);
    const { state } = open(doc);
    assert.ok(remove(state.update({ selection: EditorSelection.cursor(doc.indexOf("<pc>,") + 5) }).state, -1).sliceDoc().includes(`<supplied ${attributes}>`), attributes);
  }
  const doc = LINES.replace('<w xml:id="w5" lemma="tag">tag</w>', '<add place="margin">\n          <w>tag</w>\n        </add>');
  const at = doc.indexOf(">tag<") + 1;
  assert.equal(remove(open(doc).state.update({ selection: EditorSelection.cursor(at) }).state, 1, at + 3).sliceDoc(), doc);
});

test("TC-EDT-22 the only text of an element is not taken from it, also where an empty element or a comment stands beside the sign", () => {
  const { ending } = insertions.forms;
  for (const beside of ["", '<lb n="9"/>', '<anchor xml:id="a"></anchor>', "<!-- x -->"]) {
    for (const own of [`${beside}<supplied reason="illegible">n</supplied>`, `<supplied reason="illegible">n</supplied>${beside}`]) {
      const doc = FLOWING.replace("alte</w>", `alte</w> <w xml:id="w9" lemma="n">${own}</w>`);
      const at = doc.indexOf(">n<") + 2;
      assert.equal(withoutSign(asTextLike(doc), { from: at - 1, to: at }, -1, { forms: { ending } }, context()), null, own);
    }
  }
});

test("TC-EDT-22 a sign with an identifier, one written as a reference and one of several characters go by one Backspace", () => {
  const slot = { groups: [{ label: "Zeichen", form: "sign", signs: [{ sign: "...", label: "Lücke" }] }], forms: { sign: { label: "Zeichen", place: /** @type {const} */ ("beside"), elements: [{ element: "supplied", id: true }, { element: "pc" }] } } };
  for (const sign of ["/", "&", "..."]) {
    const at = endOf(FLOWING, "alte");
    const done = /** @type {any} */ (insertForm(asTextLike(FLOWING), at, slot.forms.sign, sign, context({ block: false })));
    const doc = applied(FLOWING, done);
    assert.match(doc, /<supplied xml:id="w4"><pc>/);
    assert.equal(applied(doc, { changes: withoutSign(asTextLike(doc), { from: done.head - 1, to: done.head }, -1, slot, context()) }), FLOWING, sign);
  }
});

test("TC-EDT-22 in a line that holds several words the new elements stand in the line as well", () => {
  assert.equal(type(open(FLOWING).state, endOf(FLOWING, "alte"), ",").sliceDoc(), FLOWING.replace("alte</w>", 'alte</w><supplied reason="illegible"><pc>,</pc></supplied>'));
  assert.equal(type(open(FLOWING).state, endOf(FLOWING, "alte"), "=").sliceDoc(), FLOWING.replace("alte</w>", "alte<pc>=</pc></w>"));
});

test("TC-EDT-22 one undo takes the sign alone, also where a letter was typed at once after it", () => {
  const typed = type(open(LINES).state, LINES.indexOf("aiser</w>"), "=");
  const more = typed.update({ changes: { from: typed.selection.main.head, insert: "x" }, userEvent: "input.type" }).state;
  assert.notEqual(more.sliceDoc(), typed.sliceDoc());
  assert.equal(undo(more).sliceDoc(), typed.sliceDoc());
});

test("TC-EDT-22 a plain sign chosen in the palette stays plain, and typing offers it beside the forms of the same sign", async () => {
  const both = { ...insertions, groups: [...insertions.groups, { label: "Schlicht", signs: [{ sign: ",", label: "Komma im Wort" }, { sign: "-", label: "Strich im Wort" }] }] };
  const at = LINES.indexOf("aiser</w>");
  assert.match(edit(open(LINES, { insertions: both }).state, at, { from: at, insert: "," }, PLAIN_SIGN).sliceDoc(), />k,aiser</);
  type(open(LINES, { insertions: both }).state, at, "-");
  await settled();
  assert.deepEqual(choices[0].map((/** @type {any} */ e) => e.form), ["hyphen", ""]);
});

test("TC-EDT-22 text that already held the sign may be written over, and at several places at once a sign is refused with its reason", async () => {
  const doc = LINES.replace(">tag<", ">t.g<");
  const at = doc.indexOf(">t.g<") + 1;
  const over = open(doc).state.update({ selection: EditorSelection.range(at, at + 3) }).state;
  assert.match(over.update({ changes: { from: at, to: at + 3, insert: "t.G" }, userEvent: "input.type" }).state.sliceDoc(), />t\.G</);
  const twice = doc.replace(">der<", ">t.g<");
  const hits = [twice.indexOf(">t.g<") + 1, twice.lastIndexOf(">t.g<") + 1];
  assert.equal(open(twice).state.update({ changes: hits.map((from) => ({ from, to: from + 3, insert: "t.G" })), userEvent: "input.replace.all" }).state.sliceDoc().split(">t.G<").length, 3);
  const { state } = open(LINES);
  const two = [LINES.indexOf("aiser</w>"), LINES.indexOf("ag</w>")];
  assert.equal(state.update({ changes: two.map((from) => ({ from, insert: "," })), userEvent: "input.type" }).state.sliceDoc(), LINES);
  await settled();
  assert.match(refusals.join(), /einzeln eingeben/);
});

test("TC-EDT-22 the text of a new word is taken as it is, a chosen value wins over a fixed one, and the word is parted from its neighbours", () => {
  const at = endOf(FLOWING, "der");
  assert.match(applied(FLOWING, insertForm(asTextLike(FLOWING), at, insertions.forms.word, "$& $$", context({ block: false }))), /<w lemma="\$&amp;" xml:id="w4">\$&amp;<\/w> <w lemma="\$\$" xml:id="w5">\$\$<\/w>/);
  const twice = { label: "Zusatz", place: /** @type {const} */ ("beside"), elements: [{ element: "add", attributes: { place: "above" }, ask: [{ name: "place", label: "Stelle", values: [] }] }, { element: "w" }] };
  assert.match(applied(FLOWING, insertForm(asTextLike(FLOWING), at, twice, "neu", context({ block: false }), { "0:place": "margin" })), /<\/w> <add place="margin"><w>neu<\/w><\/add> <w/);
  const glued = FLOWING.replace("der</w> ", "der</w> <pc>(</pc>");
  assert.match(applied(glued, insertForm(asTextLike(glued), glued.indexOf("<pc>(") + 5, insertions.forms.word, "neu", context({ block: false }))), /<pc>\(<\/pc> <w [^>]*>neu<\/w> <w xml:id="w2">/);
  const doc = FLOWING.replace("der</w> ", "der</w><pc>/</pc> ");
  assert.match(applied(doc, insertForm(asTextLike(doc), doc.indexOf("<pc>/") + 4, insertions.forms.word, "neu", context({ block: false }))), /der<\/w> <w [^>]*>neu<\/w><pc>\/<\/pc>/);
});

test("TC-EDT-22 a text without a word model takes a sign at the caret", () => {
  const doc = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>der alte herr</p></body></text></TEI>\n';
  const { state } = open(doc, { words: null, writtenForm: null });
  const at = doc.indexOf("alte") + 4;
  const typed = type(state, at, ",");
  assert.equal(typed.sliceDoc(), doc.replace("alte", 'alte<supplied reason="illegible"><pc>,</pc></supplied>'));
  assert.equal(undo(typed).sliceDoc(), doc);
});

const EXCHANGE = { from: { element: "surplus", attributes: { reason: "exchanged" } }, to: { element: "supplied", attributes: { reason: "exchanged" } } };

test("TC-EDT-23 two words are marked as exchanged by one command, the repeated one outside a mark around the other, and taken back by the same, byte for byte", () => {
  const doc = LINES;
  const [from, to] = [doc.indexOf('<w xml:id="w1"'), endOf(doc, "kaiser") + 4];
  assert.equal(exchangeOffer(asTextLike(doc), from, to, EXCHANGE, context()), "write");
  const done = applied(doc, exchange(asTextLike(doc), from, to, EXCHANGE, context()));
  assert.equal(
    done,
    doc
      .replace('        <w xml:id="w1" lemma="der">der</w>\n', '        <surplus reason="exchanged">\n        <w xml:id="w1" lemma="der">der</w>\n        </surplus>\n')
      .replace("</persName>\n", '</persName>\n        <supplied reason="exchanged">\n          <w lemma="der">der</w>\n        </supplied>\n'),
  );
  // At either mark the command takes the pair back.
  for (const at of [done.indexOf("der</w>"), done.lastIndexOf("der</w>")]) {
    assert.equal(exchangeOffer(asTextLike(done), at, at, EXCHANGE, context()), "undo");
    assert.equal(applied(done, exchange(asTextLike(done), at, at, EXCHANGE, context())), doc);
  }
});

test("TC-EDT-23 the whole passage is repeated with its two words exchanged where the edition writes it so, with identifiers of their own", () => {
  const [from, to] = [FLOWING.indexOf("<w"), endOf(FLOWING, "herr") + 4];
  const done = applied(FLOWING, exchange(asTextLike(FLOWING), from, to, { ...EXCHANGE, repeats: "all", id: true }, context({ block: false })));
  assert.equal(
    done,
    FLOWING.replace(/<p>(.*)<\/p>/, '<p><surplus reason="exchanged">$1</surplus> <supplied reason="exchanged"><w xml:id="w4">herr</w> <w xml:id="w5">alte</w> <w xml:id="w6">der</w></supplied></p>'),
  );
  const at = done.indexOf("alte");
  assert.equal(applied(done, exchange(asTextLike(done), at, at, EXCHANGE, context({ block: false }))), FLOWING);
});

test("TC-EDT-23 a pair is found by the words it repeats: one inside another, one whose mate is gone, one changed since and one in a comment are told apart", () => {
  const ctx = context({ block: false });
  const word = (/** @type {string} */ id) => FLOWING.indexOf(`<w xml:id="${id}"`);
  const outer = applied(FLOWING, exchange(asTextLike(FLOWING), word("w1"), FLOWING.indexOf("</p>"), EXCHANGE, ctx));
  const inner = applied(outer, exchange(asTextLike(outer), outer.indexOf('<w xml:id="w2"'), endOf(outer, "herr") + 4, EXCHANGE, ctx));
  const at = inner.lastIndexOf("alte</w>");
  assert.equal(applied(inner, exchange(asTextLike(inner), at, at, EXCHANGE, ctx)), outer);
  const here = (/** @type {string} */ doc, /** @type {string} */ needle) => exchangeOffer(asTextLike(doc), doc.lastIndexOf(needle), doc.lastIndexOf(needle), EXCHANGE, ctx);
  const orphan = outer.replace("<p>", '<p><surplus reason="exchanged"><w>rest</w></surplus> ');
  assert.equal(here(orphan, "der</w>"), "undo");
  assert.equal(here(orphan, "rest</w>"), "");
  assert.equal(here(outer.replace("<w>der</w>", "<w>derer</w>"), "derer</w>"), "");
  assert.equal(here(outer.replace('<supplied reason="exchanged">', '<supplied reason="exchanged" resp="#ed">'), "der</w>"), "");
  // What a person added to the repeated word since is not deleted with it.
  for (const added of ["<w>der</w> nota", '<w>der</w><anchor xml:id="k"/>', "<w>der</w><!-- note -->", '<persName ref="#p"><w>der</w></persName>', '<w cert="low">der</w>']) assert.equal(here(outer.replace("<w>der</w>", added), "der</w>"), "", added);
  const comment = FLOWING.replace("<p>", '<p><!-- <surplus reason="exchanged"><w>der</w></surplus> --><supplied reason="exchanged"><w>der</w></supplied> ');
  assert.equal(here(comment, "der</w></supplied>"), "");
});

test("TC-EDT-23 words that share a line are marked in the line, and the pair is taken back byte for byte", () => {
  // The layout inside a word is no part of its text.
  const doc = LINES.replace("der</w>\n        <persName>", "d<ex>\n            er</ex>\n        </w> <persName>");
  const [from, to] = [doc.indexOf('<w xml:id="w1"'), endOf(doc, "kaiser") + 4];
  const done = applied(doc, exchange(asTextLike(doc), from, to, EXCHANGE, context()));
  const at = done.indexOf(">d<ex>") + 1;
  assert.equal(applied(done, exchange(asTextLike(done), at, at, EXCHANGE, context())), doc);
});

test("TC-EDT-23 an exchange is refused for one word, for a word with a line break and where the passage cuts an element", () => {
  const refused = (/** @type {number} */ from, /** @type {number} */ to, /** @type {any} */ more = {}) => /** @type {any} */ (exchange(asTextLike(LINES), from, to, { ...EXCHANGE, ...more }, context())).refused;
  assert.match(refused(LINES.indexOf('<w xml:id="w1"'), endOf(LINES, "der")), /mindestens zwei Wörter/);
  assert.match(refused(LINES.indexOf('<w xml:id="w3"'), endOf(LINES, "XII")), /Zeilenwechsel/);
  assert.match(refused(LINES.indexOf('<w xml:id="w1"'), endOf(LINES, "kaiser"), { repeats: "all" }), /innerhalb einer Auszeichnung/);
});

test("TC-EDT-24 a Roman numeral reads as a number, also with a sign four times over, and what is none gives no number", () => {
  for (const [text, number] of /** @type {const} */ ([["XVI", 16], ["xiiii", 14], ["XIX", 19], ["XL", 40], ["XC IX", 99], ["MCMXXXV", 1935], ["IIX", null], ["VX", null], ["", null], ["der", null], ["16", null]])) assert.equal(romanNumber(text), number, text);
});

test("TC-EDT-24 the edition names letters written for a sign and words beside the numeral, and a larger number after a smaller one is a second numeral", () => {
  const slot = { letters: { u: "V" }, skip: ["Cap."] };
  assert.equal(romanNumber("CAP XUI", slot), 16);
  // Without the slot neither reads.
  assert.equal(romanNumber("XUI"), null);
  assert.equal(romanNumber("CAP XVI"), null);
  assert.equal(romanNumber("I X", slot), null);
});

test("TC-EDT-22 one supplied sign after another stands in elements of its own, before and after a word, and between two", () => {
  const two = (/** @type {string} */ doc, /** @type {number} */ at) => {
    const first = type(open(doc).state, at, ",");
    return first.update({ changes: { from: first.selection.main.head, insert: "." }, userEvent: "input.type" }).state.sliceDoc();
  };
  const each = /<supplied reason="illegible">\s*<pc>,<\/pc>\s*<\/supplied>\s*<supplied reason="illegible">\s*<pc>\.<\/pc>\s*<\/supplied>/;
  for (const doc of [LINES, FLOWING]) for (const at of [endOf(doc, "der"), doc.lastIndexOf("</w>"), doc.indexOf(">der<") + 1]) assert.match(two(doc, at), each);
  // Without the word model, in a form with neither word nor mark, and where the slot or the view stays inside the element.
  const sign = (/** @type {any[]} */ elements, more = {}) => ({ forms: { own: { label: "Zeichen", place: "beside", elements } }, groups: [{ label: "Zeichen", form: "own", signs: [",", "."].map((s) => ({ sign: s, label: s, typed: true })) }], ...more });
  const PROSE = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>der Kaiser</p></body></text></TEI>\n';
  const twice = (/** @type {string} */ doc, /** @type {number} */ at, /** @type {any} */ config) => type(type(open(doc, config).state, at, ","), -1, ".").sliceDoc();
  for (const [outer, more] of /** @type {[string, any][]} */ ([["supplied", {}], ["supplied", { within: ["supplied"] }], ["note", {}]])) {
    const slot = sign([{ element: outer }, { element: "pc" }], more);
    assert.match(twice(FLOWING, endOf(FLOWING, "der"), { insertions: slot }), new RegExp(`<${outer}><pc>,</pc></${outer}><${outer}><pc>\\.</pc></${outer}>`), outer);
    assert.match(twice(PROSE, PROSE.indexOf(" Kaiser"), { insertions: slot, words: undefined, writtenForm: undefined }), new RegExp(`der<${outer}><pc>,</pc></${outer}><${outer}><pc>\\.</pc></${outer}> Kaiser`), outer);
  }
  assert.match(twice(FLOWING, endOf(FLOWING, "der"), { insertions: sign([{ element: "supplied" }]) }), /<supplied>,<\/supplied><supplied>\.<\/supplied>/);
  // A word that begins with a mark in it is not left at that mark.
  const marked = FLOWING.replace(">der<", "><pc>/</pc>der<");
  assert.ok(type(open(marked).state, marked.indexOf("/</pc>der"), "/").sliceDoc().includes('<p><pc>/</pc><w xml:id="w1"><pc>/</pc>der</w>'));
  // A sign set before the first or typed at its start does not enter it either.
  const one = type(open(FLOWING).state, endOf(FLOWING, "der"), ",").sliceDoc();
  assert.match(type(open(one).state, one.indexOf("<pc>,") + 4, ".").sliceDoc(), /<supplied reason="illegible"><pc>\.<\/pc><\/supplied><supplied reason="illegible"><pc>,/);
});

test("TC-EDT-18 a line break beside a word or in it gets an identifier of its own where the edition gives one, pasted lines one each, and none is written where none is free", async () => {
  const counted = (/** @type {{ ids: string[] }} */ { ids }) => `lb${ids.filter((id) => id.startsWith("lb")).length + 1}`;
  const enter = (/** @type {string} */ doc, /** @type {number} */ at, /** @type {any} */ newBreakId, more = {}) => {
    let { state } = open(doc, { words: { ...slots.words, breakInside: true, newBreakId, ...more } });
    state = state.update({ selection: EditorSelection.cursor(at) }).state;
    const run = /** @type {any} */ (state.facet(keymap).flat().find((b) => b.key === "Enter")).run;
    run({ get state() { return state; }, dispatch: (/** @type {any} */ spec) => { state = state.update(spec).state; } });
    return state;
  };
  for (const [at, next] of /** @type {[number, string][]} */ ([[endOf(LINES, "der"), "tag"], [LINES.indexOf(">tag<") + 1, "der"], [LINES.indexOf("ag</w>"), "der"]])) {
    const once = enter(LINES, at, counted);
    assert.equal(once.sliceDoc().replace(' xml:id="lb1"', ""), enter(LINES, at, undefined).sliceDoc());
    assert.match(once.sliceDoc(), /<lb xml:id="lb1"\/>/);
    assert.equal(undo(once).sliceDoc(), LINES);
    assert.match(enter(once.sliceDoc(), endOf(once.sliceDoc(), next), counted).sliceDoc(), /<lb xml:id="lb2"\/>/);
  }
  assert.equal(enter(LINES, endOf(LINES, "der"), () => false).sliceDoc(), LINES);
  await settled();
  assert.match(refusals.join(), /keine neue Kennung/);
  // A name built from the line break before, which the edit itself may have written.
  const chained = (/** @type {any} */ { lineBreak }) => `${lineBreak?.["xml:id"] ?? "l"}x`;
  const chain = open(FLOWING, { enterWrites: "element", words: { ...slots.words, breakInside: true, newBreakId: chained } }).state;
  const places = [FLOWING.indexOf("er</w>"), FLOWING.indexOf("lte</w>")];
  assert.equal(chain.update({ changes: places.map((from) => ({ from, insert: "\n" })), userEvent: "input.paste" }).state.sliceDoc(), FLOWING.replace(">der<", '>d<lb xml:id="lx"/>er<').replace(">alte<", '>a<lb xml:id="lxx"/>lte<'));
  assert.match(enter(FLOWING, places[0], counted, { breakInside: { attribute: "rend", value: "a>b" } }).sliceDoc(), />d<lb rend="a>b" xml:id="lb1"\/>er</);
  // Lines pasted at two places at once are counted together.
  const { state } = open(LINES, { enterWrites: "element", words: { ...slots.words, breakInside: true, newBreakId: counted } });
  const pasted = state.update({ changes: [LINES.indexOf("er</w>"), LINES.indexOf("ag</w>")].map((from) => ({ from, insert: "\n" })), userEvent: "input.paste" }).state.sliceDoc();
  assert.equal(pasted, LINES.replace(">der<", '>d<lb xml:id="lb1"/>er<').replace(">tag<", '>t<lb xml:id="lb2"/>ag<'));
});

test("TC-EDT-22 a sign set in a word that holds a pair of readings leaves both readings right, and the second one still follows its element after it", () => {
  const words = { ...slots.words, firstChild: ["choice"], normalised: { attribute: "norm", letters: { ſ: "s" } } };
  const doc = FLOWING.replace('<w xml:id="w1">der</w>', '<w lemma="ſt" norm="sagt" xml:id="w1"><choice><abbr>ſt</abbr><expan>ſagt</expan></choice></w>');
  const state = type(open(doc, { words }).state, doc.indexOf("ſt</abbr>") + 1, "=");
  const signed = doc.replace("<abbr>ſt", "<abbr>ſ<pc>=</pc>t");
  assert.equal(state.sliceDoc(), signed);
  assert.equal(type(state, signed.indexOf("agt</expan>"), "e").sliceDoc(), signed.replace("<expan>ſagt", "<expan>ſeagt").replace('norm="sagt"', 'norm="seagt"'));
  assert.equal(type(state, signed.indexOf("t</abbr>"), "o").sliceDoc(), signed.replace("</pc>t", "</pc>ot").replace('lemma="ſt"', 'lemma="ſot"'));
  // At the end of the first reading the sign stays in it, for between the two it would count as the second.
  const closing = type(open(doc, { words }).state, doc.indexOf("ſt</abbr>") + 2, "=");
  assert.equal(closing.sliceDoc(), doc.replace("<abbr>ſt", "<abbr>ſt<pc>=</pc>"));
  const opening = type(open(doc, { words }).state, doc.indexOf("ſagt</expan>"), "=").sliceDoc();
  assert.equal(opening, doc.replace("<expan>ſagt", "<expan><pc>=</pc>ſagt"));
  // Also in a pair within a reading, beside a closed pair, and where a comment or a long reading stands before or after.
  const PAIR = (/** @type {string} */ first, second = "ſagt") => `<w xml:id="w1"><choice><abbr>${first}</abbr><expan>${second}</expan></choice></w>`;
  const apart = (/** @type {string} */ html, /** @type {string} */ sign, /** @type {string} */ outer) => {
    const at = html.indexOf("|");
    const own = FLOWING.replace('<w xml:id="w1">der</w>', html.replace("|", ""));
    const out = type(open(own, { words }).state, FLOWING.indexOf('<w xml:id="w1">') + at, sign).sliceDoc();
    assert.notEqual(out, own, outer);
    assert.doesNotMatch(out, /<\/abbr>\s*<pc>|<pc>[^<]*<\/pc>\s*<expan>/, outer);
  };
  apart(PAIR("x<choice><abbr>a</abbr><expan>b|</expan></choice>"), "=", "a pair in a reading");
  apart(PAIR("<!-- <choice> -->ſt|"), "=", "a comment that names the element");
  apart(PAIR(`<hi rend="${"x".repeat(9000)}">ſt</hi>a|`), "=", "a long tag");
  apart(PAIR("ſt|", `<hi rend="${"x".repeat(9000)}">ſagt</hi>`), "=", "a long reading after it");
  apart("<choice><abbr><choice><abbr><w>a</w></abbr><expan><w>b</w></expan></choice> <w>z|</w></abbr><expan><w>c</w></expan></choice>", "/", "words after a closed pair");
  // A comment does not keep a sign in the element of the one before.
  const noted = FLOWING.replace("</w> <w xml:id=\"w2\"", '</w><supplied reason="illegible"><pc>,</pc><!-- c --><?x y?></supplied> <w xml:id="w2"');
  assert.match(type(open(noted).state, noted.indexOf(",</pc>") + 1, "/").sliceDoc(), /<\?x y\?><\/supplied><pc>\/<\/pc>/);
  // Beside a word in a pair around words as well, and outside the pair at its end.
  const around = FLOWING.replace('<w xml:id="w1">der</w>', '<choice><abbr><w xml:id="w1">der</w></abbr><expan><w xml:id="w1b">derer</w></expan></choice>');
  const beside = (/** @type {string} */ word) => type(open(around, { words }).state, endOf(around, word), "/").sliceDoc();
  assert.equal(beside("der"), around.replace(">der</w>", ">der</w><pc>/</pc>"));
  assert.equal(beside("derer"), around.replace("</choice>", "</choice><pc>/</pc>"));
  // In the second reading the sign leaves both as they are.
  const second = doc.indexOf("agt</expan>");
  assert.equal(type(open(doc, { words }).state, second, "=").sliceDoc(), `${doc.slice(0, second)}<pc>=</pc>${doc.slice(second)}`);
});

test("TC-EDT-22 a new word waits for a normalised reading unless its form fills it, in the spelling of the edition", () => {
  const words = { ...slots.words, field: { attribute: "norm", label: "Lesung" }, normalised: { attribute: "norm", letters: { ſ: "s" } } };
  const view = { lineBreak: "lb", blocks: ["p"], root: "body" };
  const proposal = (/** @type {Record<string, string>} */ attributes) => {
    const changed = createChangedWords({ config: words, attribute: "norm", view });
    const { state } = open(FLOWING);
    const at = endOf(FLOWING, "der");
    const done = /** @type {any} */ (insertForm(state.doc, at, { label: "Wort", place: "beside", elements: [{ element: "supplied" }, { element: "w", attributes }] }, "ſo", { ...context(), words, view }));
    const tr = state.update({ changes: done.changes, userEvent: "app" });
    changed.note(tr.changes, state.doc, tr.state.doc);
    const text = tr.state.sliceDoc();
    const from = text.lastIndexOf("<w", text.indexOf("ſo</w>"));
    const value = /norm="([^"]*)"/.exec(text.slice(from, text.indexOf(">", from)))?.[1] ?? "";
    return { value, waits: changed.waits(from, "ſo", value), proposed: proposedValue(text.slice(from, text.indexOf("</w>", from) + 4), words, /** @type {any} */ (proposing(words))) };
  };
  assert.deepEqual(proposal({ lemma: "{text}" }), { value: "", waits: true, proposed: "so" });
  assert.deepEqual(proposal({ norm: "{text}" }), { value: "ſo", waits: true, proposed: "so" });
  assert.deepEqual(proposal({ norm: "{normalised}" }), { value: "so", waits: false, proposed: "so" });
});
