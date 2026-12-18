// The word model of the text view (TC-EDT-18) on the trial edition
// test/editions/words, whose every word is a w with @lemma as the reading
// kept in step, beside the same document under a text view without the slot.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { withDefaults } from "../../docs/core/js/edition-check.js";
import { textView } from "../../docs/core/js/textview.js";
import { EditorSelection, EditorState, history, historyKeymap, keymap } from "../../docs/core/vendor/codemirror/codemirror.js";
import { sameLineBreaks } from "../../docs/core/js/editor.js";
import { readReserved, RESERVED_LIMIT } from "../../docs/core/js/words.js";
import edition from "../editions/words/edition/edition.js";

const DOC = readFileSync(new URL("../editions/words/data/words.tei.xml", import.meta.url), "utf8");
const LABELS = JSON.parse(readFileSync(new URL("../../docs/core/labels/de.json", import.meta.url), "utf8"));
const slots = withDefaults(edition);
const WITH = { ...slots.textView, words: slots.words };
const WITHOUT = { ...slots.textView };
/** @type {string[]} */
const refusals = [];
const hooks = { openWork: () => [], onRefuse: (/** @type {string} */ m) => refusals.push(m), onPage: () => {}, onMarkKey: () => {} };
const reported = () => new Promise((resolve) => queueMicrotask(() => resolve(refusals.splice(0))));

/** A state as the editor builds it in the text view. @param {string} doc @param {any} config */
function stateWith(doc = DOC, config = WITH, layout = /** @type {"lines" | "flow"} */ ("lines")) {
  const tv = textView(config, hooks, layout);
  return { tv, state: EditorState.create({ doc, extensions: [sameLineBreaks, history(), tv.extension] }) };
}
/** The offset of the text of a word in the document. @param {string} word */
const textOf = (word, doc = DOC) => doc.indexOf(`>${word}<`) + 1;
/** The state after an edit as the editor dispatches it from a caret. @param {EditorState} state @param {number} caret @param {any} changes @param {string} userEvent */
const edit = (state, caret, changes, userEvent) => state.update({ selection: EditorSelection.cursor(caret) }).state.update({ changes, userEvent }).state;
/** The state after a key of the view with the caret at `at`. @param {EditorState} state @param {string} key @param {number} at */
function press(state, key, at, head = at) {
  const run = /** @type {any} */ (state.facet(keymap).flat().find((b) => b.key === key)).run;
  const from = state.update({ selection: EditorSelection.range(at, head), filter: false }).state;
  let next = from;
  run({ state: from, dispatch: (/** @type {any} */ t) => { next = from.update(t).state; } });
  return next;
}
const UNDO = /** @type {(view: any) => boolean} */ (historyKeymap.find((b) => b.key === "Mod-z")?.run);
/** The state after undo. @param {EditorState} state */
function undo(state) {
  let next = state;
  UNDO({ state, dispatch: (/** @type {any} */ tr) => { next = tr.state; } });
  return next;
}

test("TC-EDT-18 typing in a word keeps @lemma in step where it equalled the word, changes no other byte and is one undo step", () => {
  const { state } = stateWith();
  const at = textOf("zu") + 2;
  const typed = edit(state, at, { from: at, insert: "m" }, "input.type");
  assert.equal(typed.sliceDoc(), DOC.replace('<w xml:id="w6" lemma="zu">zu</w>', '<w xml:id="w6" lemma="zum">zum</w>'));
  assert.equal(undo(typed).sliceDoc(), DOC);
  // A lemma that differs from the word stays as written.
  const k = textOf("karl") + 4;
  assert.equal(edit(state, k, { from: k, insert: "s" }, "input.type").sliceDoc(), DOC.replace(">karl<", ">karls<"));
  // Without the slot the view types into the word and leaves its lemma behind, which the word model prevents.
  const plain = stateWith(DOC, WITHOUT).state;
  assert.equal(edit(plain, at, { from: at, insert: "m" }, "input.type").sliceDoc(), DOC.replace(">zu<", ">zum<"));
});

test("TC-EDT-18 a deletion in a word keeps the lemma in step, and the last character of a word is not deleted", async () => {
  const { state } = stateWith();
  const at = textOf("Januar");
  const shorter = edit(state, at + 6, { from: at + 5, to: at + 6 }, "delete.backward");
  assert.equal(shorter.sliceDoc(), DOC.replace('lemma="Januar">Januar<', 'lemma="Janua">Janua<'));
  refusals.length = 0;
  const zu = textOf("zu");
  assert.equal(edit(state, zu + 2, { from: zu, to: zu + 2 }, "delete.selection").sliceDoc(), DOC);
  assert.equal((await reported()).length, 1);
});

test("TC-EDT-18 text typed where no word stands is refused, and text typed before a word goes into it", async () => {
  const { state } = stateWith();
  const after = DOC.indexOf('<anchor xml:id="c1"/>') + '<anchor xml:id="c1"/>'.length;
  refusals.length = 0;
  assert.equal(edit(state, after, { from: after, insert: "x" }, "input.type").sliceDoc(), DOC);
  assert.deepEqual(await reported(), ["Nichts geschrieben: Die Textansicht schreibt nur in Wörter, und hier steht kein Wort."]);
  // The caret before „ſprach“ stands in front of its start tag, and the letter goes into the word.
  const start = DOC.indexOf('<w xml:id="w2"');
  assert.equal(edit(state, start, { from: start, insert: "x" }, "input.type").sliceDoc(), DOC.replace(">ſprach<", ">xſprach<"));
});

test("TC-EDT-18 a space typed inside a word divides it: the second part takes the lemma of its text and a new identifier in the order of the old tag", async () => {
  const { state } = stateWith();
  const at = textOf("Januar") + 3;
  const split = edit(state, at, { from: at, insert: " " }, "input.type");
  assert.equal(split.sliceDoc(), DOC.replace('<w xml:id="w16" lemma="Januar">Januar</w>', '<w xml:id="w16" lemma="Jan">Jan</w> <w xml:id="w18" lemma="uar">uar</w>'));
  // The caret stands at the start of the second part.
  assert.equal(split.sliceDoc(split.selection.main.head, split.selection.main.head + 3), "uar");
  assert.equal(undo(split).sliceDoc(), DOC);
  // At the edge of a word nothing is divided.
  refusals.length = 0;
  const edge = textOf("Januar");
  assert.equal(edit(state, edge, { from: edge, insert: " " }, "input.type").sliceDoc(), DOC);
  assert.deepEqual(await reported(), ["Nichts geschrieben: Am Rand eines Wortes teilt ein Leerzeichen nichts, und zwischen Wörtern steht schon eines."]);
});

test("TC-EDT-18 Backspace at the start of a word joins it with the word before, and Delete at its end with the word after", async () => {
  const { state } = stateWith();
  // The caret before „der“ stands in front of its start tag, and Backspace there would take the space.
  const der = DOC.indexOf('<w xml:id="w4"');
  const joined = edit(state, der, { from: der - 1, to: der }, "delete.backward");
  assert.equal(joined.sliceDoc(), DOC.replace('<w xml:id="w3" lemma="Karl">karl</w> <w xml:id="w4" lemma="der">der</w>', '<w xml:id="w3" lemma="Karlder">karlder</w>'));
  assert.equal(undo(joined).sliceDoc(), DOC);
  const es = textOf("es") + 2;
  assert.equal(edit(state, es, { from: es, to: es + 1 }, "delete.forward").sliceDoc(), DOC.replace('<w xml:id="w10" lemma="es">es</w> <w xml:id="w11" lemma="hören">hoͤrte</w>', '<w xml:id="w10" lemma="eshören">eshoͤrte</w>'));
  // Before „zu“ stands a punctuation mark, which is no word.
  refusals.length = 0;
  const zu = DOC.indexOf('<w xml:id="w6"');
  assert.equal(edit(state, zu, { from: zu - 1, to: zu }, "delete.backward").sliceDoc(), DOC);
  assert.match(String((await reported())[0]), /^Nicht verbunden: „,“ und „zu“ lassen sich nicht verbinden, weil ein Satzzeichen kein Wort ist/);
});

test("TC-EDT-18 a join is refused where only the second word carries the reading", async () => {
  const doc = DOC.replace('<w xml:id="w3" lemma="Karl">karl</w>', '<w xml:id="w3">karl</w>');
  const { state } = stateWith(doc);
  refusals.length = 0;
  const der = doc.indexOf('<w xml:id="w4"');
  assert.equal(edit(state, der, { from: der - 1, to: der }, "delete.backward").sliceDoc(), doc);
  assert.match(String((await reported())[0]), /nur „der“ lemma trägt/);
});

test("TC-EDT-18 selected whole words are deleted with the space before them, and a word holding a line break or the only word of a mark stays", async () => {
  const { state } = stateWith();
  const zu = textOf("zu");
  const select = (/** @type {number} */ a, /** @type {number} */ b) => state.update({ selection: EditorSelection.range(a, b) }).state;
  const removed = select(zu, zu + 2).update({ changes: { from: zu, to: zu + 2 }, userEvent: "delete.selection" }).state;
  assert.equal(removed.sliceDoc(), DOC.replace(' <w xml:id="w6" lemma="zu">zu</w>', ""));
  assert.equal(undo(removed).sliceDoc(), DOC);
  refusals.length = 0;
  const volk = textOf("volk");
  assert.equal(select(volk, volk + 4).update({ changes: { from: volk, to: volk + 4 }, userEvent: "delete.selection" }).state.sliceDoc(), DOC);
  const gro = textOf("gro");
  const end = DOC.indexOf("ße</w>") + 2;
  assert.equal(select(gro, end).update({ changes: { from: gro, to: end }, userEvent: "delete.selection" }).state.sliceDoc(), DOC);
  const said = /** @type {string[]} */ (await reported());
  assert.match(said[0], /einzige Wort in <hi>/);
  assert.match(said[1], /enthält <lb>/);
});

test("TC-EDT-18 Enter at the edge of a word writes the line break between the elements, in the form the file writes it", () => {
  const { state } = stateWith();
  const zu = textOf("zu");
  const indent = "      ";
  assert.equal(press(state, "Enter", zu).sliceDoc(), DOC.replace('<pc>,</pc> <w xml:id="w6"', `<pc>,</pc>\n${indent}<lb/><w xml:id="w6"`));
  assert.equal(press(state, "Enter", zu + 2).sliceDoc(), DOC.replace('lemma="zu">zu</w> ', `lemma="zu">zu</w>\n${indent}<lb/>`));
  const ending = DOC.replace(/<lb([^>]*)\/>/g, "<lb$1></lb>");
  const { state: closed } = stateWith(ending);
  const zu2 = textOf("zu", ending);
  assert.equal(press(closed, "Enter", zu2).sliceDoc(), ending.replace('<pc>,</pc> <w xml:id="w6"', `<pc>,</pc>\n${indent}<lb></lb><w xml:id="w6"`));
});

test("TC-EDT-18 a selection by pointer or by Shift and an arrow key covers whole words", () => {
  const { state } = stateWith();
  const karl = textOf("karl");
  const der = textOf("der");
  const from = DOC.indexOf('<w xml:id="w3"');
  const to = DOC.indexOf("</w>", der) + 4;
  const s = state.update({ selection: EditorSelection.range(karl + 2, der + 1), userEvent: "select.pointer" }).state.selection.main;
  assert.deepEqual([s.anchor, s.head], [from, to]);
  const back = state.update({ selection: EditorSelection.range(der + 1, karl + 2), userEvent: "select.pointer" }).state.selection.main;
  assert.deepEqual([back.anchor, back.head], [to, from]);
  // A single word selected from its first to its last character covers its element, so an action wraps it whole.
  const one = state.update({ selection: EditorSelection.range(karl, karl + 4), userEvent: "select.pointer" }).state.selection.main;
  assert.deepEqual([one.anchor, one.head], [from, DOC.indexOf("</w>", karl) + 4]);
  // Without the slot the selection stays where the pointer put it.
  const plain = stateWith(DOC, WITHOUT).state.update({ selection: EditorSelection.range(karl + 2, der + 1), userEvent: "select.pointer" }).state.selection.main;
  assert.deepEqual([plain.anchor, plain.head], [karl + 2, der + 1]);
});


const SPEECH = readFileSync(new URL("../editions/words/data/speech.tei.xml", import.meta.url), "utf8");

test("TC-EDT-09 under the word model's join the flowing text draws no space where @join joins a word to the punctuation after it, and without it a space", () => {
  const drawn = (/** @type {any} */ config) => {
    const { tv, state } = stateWith(SPEECH, config, "flow");
    // The two empty parts of the contraction „del“ are boxes, which the drawn text frames.
    return tv.drawn(state).replace(/\s+/g, " ").replaceAll("\uE000\uE000", "□").trim();
  };
  assert.match(drawn(WITH), /Ana García vino del□□ pleno, señorías\.$/);
  assert.match(drawn(WITHOUT), /Ana García vino del pleno , señorías \.$/);
});

test("TC-EDT-18 typing in a contraction keeps its empty parts, and a selected word with a name around another word is deleted whole", () => {
  const { state } = stateWith(SPEECH, WITH, "flow");
  const del = SPEECH.indexOf(">del<") + 4;
  const typed = edit(state, del, { from: del, insert: "l" }, "input.type");
  assert.equal(typed.sliceDoc(), SPEECH.replace(">del<", ">dell<"));
  // One of the two words of the name goes with the source line it stood on, and the name stays.
  const garcia = SPEECH.indexOf(">García<") + 1;
  const one = state.update({ selection: EditorSelection.range(garcia, garcia + 6) }).state.update({ changes: { from: garcia, to: garcia + 6 }, userEvent: "delete.selection" }).state;
  assert.equal(one.sliceDoc(), SPEECH.replace(/\n +<w xml:id="s2" lemma="García" pos="PROPN">García<\/w>/, ""));
});

test("TC-EDT-18 Shift and an arrow key extend a selection word by word, and a selection of the search stays inside a word", () => {
  const { state } = stateWith();
  const karl = textOf("karl");
  const der = textOf("der");
  const start = DOC.indexOf('<w xml:id="w3"');
  // Each step moves the head by one place, as an arrow key over the hidden tags does.
  let s = state.update({ selection: EditorSelection.range(karl + 2, karl + 3), userEvent: "select" }).state;
  assert.deepEqual([s.selection.main.anchor, s.selection.main.head], [start, DOC.indexOf("</w>", karl) + 4]);
  for (let i = 0; i < 4 && s.selection.main.head < der; i++) s = s.update({ selection: EditorSelection.range(s.selection.main.anchor, s.selection.main.head + 1), userEvent: "select" }).state;
  assert.equal(s.selection.main.head, DOC.indexOf("</w>", der) + 4);
  // A match of the search inside „karl“ stays as found, so „Ersetzen“ replaces it.
  const found = state.update({ selection: EditorSelection.range(karl + 1, karl + 3), userEvent: "select.search" }).state.selection.main;
  assert.deepEqual([found.anchor, found.head], [karl + 1, karl + 3]);
});

test("TC-EDT-18 text typed over a selected word replaces its text and keeps its lemma in step", async () => {
  const { state } = stateWith();
  const from = DOC.indexOf('<w xml:id="w6"');
  const to = DOC.indexOf("</w>", from) + 4;
  const typed = state.update({ selection: EditorSelection.range(from, to) }).state.update({ changes: { from, to, insert: "an" }, userEvent: "input.type" }).state;
  assert.equal(typed.sliceDoc(), DOC.replace('<w xml:id="w6" lemma="zu">zu</w>', '<w xml:id="w6" lemma="an">an</w>'));
  assert.deepEqual(await reported(), []);
});

test("TC-EDT-18 a divided word keeps every attribute, a word the document points to is not joined away, and Backspace at the start of a paragraph says nothing", async () => {
  const { state } = stateWith(SPEECH, WITH, "flow");
  const at = textOf("García", SPEECH) + 3;
  const split = edit(state, at, { from: at, insert: " " }, "input.type");
  assert.match(split.sliceDoc(), /<w xml:id="s2" lemma="Gar" pos="PROPN">Gar<\/w>\n {10}<w xml:id="w1" lemma="cía" pos="PROPN">cía<\/w>/);
  // A lemma that differs from the word cannot be divided with it.
  const vino = textOf("vino", SPEECH) + 2;
  assert.equal(edit(state, vino, { from: vino, insert: " " }, "input.type").sliceDoc(), SPEECH);
  assert.match(String(await reported()), /lemma „venir“/);
  // Another attribute of the second word that the first does not share stays, so the join is refused.
  const nouns = SPEECH.replace('lemma="García" pos="PROPN"', 'lemma="García" pos="NOUN"');
  const n = stateWith(nouns, WITH, "flow").state;
  const garcia = textOf("García", nouns);
  assert.equal(edit(n, garcia, { from: garcia - 1, to: garcia }, "delete.backward").sliceDoc(), nouns);
  assert.match(String(await reported()), /pos=„NOUN“/);
  const pointed = DOC.replace('<anchor xml:id="c1"/>', '<anchor xml:id="c1" corresp="#w4"/>');
  const p = stateWith(pointed).state;
  const der = pointed.indexOf('<w xml:id="w4"');
  assert.equal(edit(p, der, { from: der - 1, to: der }, "delete.backward").sliceDoc(), pointed);
  assert.match(String(await reported()), /w4/);
  const und = textOf("Und");
  const q = stateWith().state;
  assert.equal(edit(q, und, { from: und - 1, to: und }, "delete.backward").sliceDoc(), DOC);
  assert.deepEqual(await reported(), []);
});

test("TC-EDT-18 a deleted word that starts its source line takes the space after it, and Enter between two words leaves no space at the edge of a line", () => {
  const doc = DOC.replace('<lb n="3" facs="#z3"/><w xml:id="w9"', '<lb n="3" facs="#z3"/>\n        <w xml:id="w9"');
  const { state } = stateWith(doc);
  const from = doc.indexOf('<w xml:id="w9"');
  const to = doc.indexOf("</w>", from) + 4;
  const gone = state.update({ selection: EditorSelection.range(from, to) }).state.update({ changes: { from, to }, userEvent: "delete.selection" }).state;
  assert.equal(gone.sliceDoc(), doc.replace('<w xml:id="w9" lemma="und">Und</w> ', ""));
  const zu = textOf("zu") + 2;
  const entered = press(stateWith().state, "Enter", zu);
  assert.match(entered.sliceDoc(), /zu<\/w>\n {6}<lb\/?>(<\/lb>)?<w xml:id="w7"/);
});

test("TC-EDT-18 Enter inside a word writes the line break the edition marks, is refused without that mark, and under enterWrites element writes the element alone", async () => {
  const { state } = stateWith();
  const at = textOf("Januar") + 3;
  assert.equal(press(state, "Enter", at).sliceDoc(), DOC.replace(">Januar<", '>Jan<lb break="no"/>uar<'));
  const { breakInside, ...plain } = slots.words;
  const unmarked = stateWith(DOC, { ...WITH, words: plain }).state;
  assert.equal(press(unmarked, "Enter", at).sliceDoc(), DOC);
  assert.match(String(await reported()), /Kennzeichnung/);
  // Under enterWrites "element" Enter writes the line break element alone, without a source line break or indentation.
  const bare = stateWith(DOC, { ...WITH, enterWrites: "element" }).state;
  const zu = textOf("zu") + 2;
  assert.equal(press(bare, "Enter", zu).sliceDoc(), DOC.replace('lemma="zu">zu</w> ', 'lemma="zu">zu</w><lb/> '));
  // Without the word model as well, in a paragraph of plain text.
  const prose = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body>\n  <p>Hallo Welt</p>\n</body></text></TEI>\n';
  const plainView = stateWith(prose, { ...WITHOUT, enterWrites: "element" }).state;
  assert.equal(press(plainView, "Enter", prose.indexOf(" Welt")).sliceDoc(), prose.replace("Hallo Welt", "Hallo<lb/> Welt"));
});

test("TC-EDT-18 an empty word, a part of a contraction, is a box, and a selection of exactly it stays as it is", () => {
  const { state } = stateWith(SPEECH, WITH, "flow");
  const part = SPEECH.indexOf('<w lemma="de"');
  const end = SPEECH.indexOf("/>", part) + 2;
  const s = state.update({ selection: EditorSelection.range(part, end), userEvent: "select" }).state.selection.main;
  assert.deepEqual([s.from, s.to], [part, end]);
});

test("TC-EDT-18 keys beside the empty parts of a contraction leave them, Shift and the arrow keys select both, and a pasted line break inside a word is what Enter writes there", async () => {
  const { state } = stateWith(SPEECH, WITH, "flow");
  const del = textOf("del", SPEECH) + 3;
  const first = SPEECH.indexOf('<w lemma="de"');
  const second = SPEECH.indexOf('<w lemma="el"');
  const end = SPEECH.indexOf("/>", second) + 2;
  assert.equal(edit(state, del, { from: first, to: SPEECH.indexOf("/>", first) + 2 }, "delete.forward").sliceDoc(), SPEECH);
  assert.match(String(await reported()), /leeren Teile des Wortes „del“/);
  assert.equal(edit(state, end, { from: second, to: end }, "delete.backward").sliceDoc(), SPEECH);
  assert.match(String(await reported()), /leeren Teile/);
  const both = state.update({ selection: EditorSelection.range(first, end), userEvent: "select" }).state.selection.main;
  assert.deepEqual([both.from, both.to], [first, end]);
  // A pasted line break inside a word under enterWrites element carries the mark of a break inside a word.
  const lines = stateWith(DOC, { ...WITH, enterWrites: "element" }).state;
  const at = textOf("Januar") + 3;
  const pasted = edit(lines, at, { from: at, insert: "\n" }, "input.paste");
  assert.deepEqual(await reported(), []);
  assert.equal(pasted.sliceDoc(), DOC.replace(">Januar<", '>Jan<lb break="no"/>uar<'));
});

test("TC-EDT-18 the reserved indices beside the document are read only as an object of names to whole numbers or lists of them, within a size limit", () => {
  const ok = readReserved('{"tokens":{"z4":30,"z5":[2,7]},"other":1}', ["tokens"]);
  assert.deepEqual({ ...ok.value }, { z4: 30, z5: [2, 7] });
  assert.equal(ok.why, "");
  // A name the object does not hold reads as no entry, not as a property every object inherits.
  assert.equal(/** @type {any} */ (ok.value).constructor, undefined);
  for (const [text, path, pattern] of /** @type {[string, string[], RegExp][]} */ ([
    ["{", ["tokens"], /kein JSON/],
    ['{"tokens":{"z4":30}}', ["ids"], /ids/],
    ['{"tokens":[1,2]}', ["tokens"], /Zuordnung/],
    ['{"tokens":{"z4":-1}}', ["tokens"], /z4/],
    ['{"tokens":{"z4":1.5}}', ["tokens"], /z4/],
    ['{"tokens":{"z4":"3"}}', ["tokens"], /z4/],
    ['{"tokens":{"z4":[1,"x"]}}', ["tokens"], /z4/],
    [`{"tokens":{"z4":1},"pad":"${"x".repeat(RESERVED_LIMIT)}"}`, ["tokens"], /Grenze/],
  ])) {
    const read = readReserved(text, path);
    assert.equal(read.value, null, text.slice(0, 40));
    assert.match(read.why, pattern, text.slice(0, 40));
  }
});

test("TC-EDT-18 a divided word receives the reserved indices, and an edition function that cannot prove an identifier free refuses the split with the reason", async () => {
  // An edition function that numbers identifiers per zone of the line break, above every index the document or another file uses.
  const zoned = { ...slots.words, newId: (/** @type {any} */ { id, lineBreak, ids, reserved }) => {
    if (!id) return null;
    const zone = (lineBreak?.facs ?? "").replace(/^#/, "");
    if (!zone) return null;
    if (!reserved) return false;
    // The reserved indices give per zone a number, the next free index, or a list of the indices in use.
    const entry = reserved[zone] ?? 0;
    const floor = Array.isArray(entry) ? entry.reduce((m, n) => Math.max(m, n + 1), 0) : entry;
    return `${zone}_${ids.reduce((next, x) => (x.startsWith(`${zone}_`) && /^\d+$/.test(x.slice(zone.length + 1)) ? Math.max(next, Number(x.slice(zone.length + 1)) + 1) : next), floor)}`;
  } };
  const at = textOf("Januar") + 3;
  const known = stateWith(DOC, { ...WITH, words: zoned, reserved: () => ({ value: { z4: 30 }, why: "" }) }).state;
  assert.equal(edit(known, at, { from: at, insert: " " }, "input.type").sliceDoc(), DOC.replace('<w xml:id="w16" lemma="Januar">Januar</w>', '<w xml:id="w16" lemma="Jan">Jan</w> <w xml:id="z4_30" lemma="uar">uar</w>'));
  refusals.length = 0;
  const unknown = stateWith(DOC, { ...WITH, words: zoned, reserved: () => ({ value: null, why: "Die Datei reserved.json lag nicht bei." }) }).state;
  assert.equal(edit(unknown, at, { from: at, insert: " " }, "input.type").sliceDoc(), DOC);
  assert.deepEqual(await reported(), ["Nichts geschrieben: Für den zweiten Teil von „Januar“ steht keine Kennung fest, die frei ist. Die Datei reserved.json lag nicht bei."]);
});

test("TC-EDT-18 Enter right before or after a line break inside a word is refused with the reason, as is a pasted line break there", async () => {
  const { state } = stateWith();
  const before = DOC.indexOf('gro<lb n="2"') + 3;
  const after = DOC.indexOf(">ße</w>") + 1;
  refusals.length = 0;
  for (const at of [before, after]) assert.equal(press(state, "Enter", at).sliceDoc(), DOC);
  assert.deepEqual(await reported(), [LABELS["words.enterBreak"], LABELS["words.enterBreak"]]);
  const bare = stateWith(DOC, { ...WITH, enterWrites: "element" }).state;
  assert.equal(edit(bare, before, { from: before, insert: "\n" }, "input.paste").sliceDoc(), DOC);
  assert.deepEqual(await reported(), [LABELS["words.enterBreak"]]);
  // A line break written with an end tag is a break as well, before its start tag and after its end tag.
  const paired = DOC.replace('break="no"/>ße', 'break="no"></lb>ße');
  const pairedState = stateWith(paired).state;
  for (const at of [paired.indexOf('gro<lb n="2"') + 3, paired.indexOf("</lb>ße") + 5]) assert.equal(press(pairedState, "Enter", at).sliceDoc(), paired);
  assert.deepEqual(await reported(), [LABELS["words.enterBreak"], LABELS["words.enterBreak"]]);
  // One character further in, the break the edition marks is written.
  assert.equal(press(state, "Enter", before - 1).sliceDoc(), DOC.replace('gro<lb n="2"', 'gr<lb break="no"/>o<lb n="2"'));
});

test("TC-EDT-18 a document of an opened folder is opened with the file of reserved indices beside it, without a handle to write it", async () => {
  const { filesToOpen } = await import("../../docs/core/js/folder.js");
  const files = { "buch/a.xml": "<TEI/>", "buch/reserved.json": '{"tokens":{"w":40}}', "reserved.json": "{}" };
  const folder = {
    top: [],
    get: async (/** @type {string} */ path) => (path in files ? { path, file: async () => new File([files[/** @type {keyof typeof files} */ (path)]], path.split("/").pop() ?? ""), handle: { name: path } } : undefined),
  };
  const picked = await filesToOpen(folder, "buch/a.xml", false, "reserved.json");
  assert.deepEqual(await Promise.all(picked.map(async (p) => [p.file.name, await p.file.text(), !!p.handle])), [["a.xml", "<TEI/>", true], ["reserved.json", '{"tokens":{"w":40}}', false]]);
  assert.equal((await filesToOpen(folder, "buch/a.xml", false)).length, 1);
});

test("TC-EDT-18 words.breakInside: true inserts a bare line break inside a word honouring writeEmpty, and false refuses", async () => {
  const bareWords = { ...slots.words, breakInside: true };
  const { state } = stateWith(DOC, { ...WITH, words: bareWords });
  const at = textOf("Januar") + 3;
  assert.equal(press(state, "Enter", at).sliceDoc(), DOC.replace(">Januar<", ">Jan<lb/>uar<"));
  // With writeEmpty: "as-file" on a file using <lb></lb>, Enter inserts <lb></lb>.
  const paired = DOC.replace(/<lb([^>]*)\/>/g, "<lb$1></lb>");
  const pairedState = stateWith(paired, { ...WITH, writeEmpty: "as-file", words: bareWords }).state;
  const atPaired = textOf("Januar", paired) + 3;
  assert.equal(press(pairedState, "Enter", atPaired).sliceDoc(), paired.replace(">Januar<", ">Jan<lb></lb>uar<"));
  // Pasted newline inside a word under enterWrites: "element" inserts a bare break too.
  const pasteState = stateWith(DOC, { ...WITH, enterWrites: "element", words: bareWords }).state;
  refusals.length = 0;
  assert.equal(edit(pasteState, at, { from: at, insert: "\n" }, "input.paste").sliceDoc(), DOC.replace(">Januar<", ">Jan<lb/>uar<"));
  assert.deepEqual(await reported(), []);
  // Adjacent to an existing in-word break, Enter is still refused.
  const beforeExisting = DOC.indexOf('gro<lb n="2"') + 3;
  assert.equal(press(state, "Enter", beforeExisting).sliceDoc(), DOC);
  assert.deepEqual(await reported(), [LABELS["words.enterBreak"]]);
  // breakInside: false refuses Enter inside a word.
  const offState = stateWith(DOC, { ...WITH, words: { ...slots.words, breakInside: false } }).state;
  assert.equal(press(offState, "Enter", at).sliceDoc(), DOC);
  assert.deepEqual(await reported(), [LABELS["words.enterInside"]]);
});

test("TC-EDT-18 words.splitReset resets diverging attributes to each split part, keeps readings strict, and joins cleanly", async () => {
  // Attribute in both readings and splitReset: diverging value resets to each part's text while other attributes copy in order.
  const resetLemma = { ...slots.words, splitReset: ["lemma"] };
  const { state } = stateWith(SPEECH, { ...WITH, words: resetLemma }, "flow");
  const vino = textOf("vino", SPEECH) + 2;
  const splitVino = edit(state, vino, { from: vino, insert: " " }, "input.type");
  assert.match(splitVino.sliceDoc(), /<w xml:id="s3" lemma="vi" pos="VERB" msd="Mood=Ind\|Tense=Past">vi<\/w>\n {8}<w xml:id="w1" lemma="no" pos="VERB" msd="Mood=Ind\|Tense=Past">no<\/w>/);
  assert.equal(undo(splitVino).sliceDoc(), SPEECH);

  // Separate readings (strict) and splitReset (resets on split): diverging splitReset passes, diverging reading still refuses.
  const doc = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body><p><w xml:id="w1" orig=\'hauß\' norm="Haus" pos="N">hauß</w> <w xml:id="w2" orig="alt" norm="Alt" pos="A">neu</w></p></body></text></TEI>\n';
  const mixed = { ...slots.words, readings: ["orig"], splitReset: ["norm"] };
  const mixedState = stateWith(doc, { ...WITH, words: mixed }, "flow").state;
  const hauss = textOf("hauß", doc) + 2;
  const splitHauss = edit(mixedState, hauss, { from: hauss, insert: " " }, "input.type");
  assert.equal(
    splitHauss.sliceDoc(),
    doc.replace(
      '<w xml:id="w1" orig=\'hauß\' norm="Haus" pos="N">hauß</w>',
      '<w xml:id="w1" orig=\'ha\' norm="ha" pos="N">ha</w> <w xml:id="w3" orig=\'uß\' norm="uß" pos="N">uß</w>',
    ),
  );
  // Diverging reading (orig="alt" vs "neu") is still refused even though norm is in splitReset.
  refusals.length = 0;
  const neu = textOf("neu", doc) + 1;
  assert.equal(edit(mixedState, neu, { from: neu, insert: " " }, "input.type").sliceDoc(), doc);
  assert.match(String(await reported()), /orig „alt“/);

  // Joining two words that share a splitReset attribute (not in readings) joins them cleanly.
  const pairDoc = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body><p><w xml:id="w1" norm="ha" pos="N">ha</w> <w xml:id="w2" norm="uß" pos="N">uß</w></p></body></text></TEI>\n';
  const onlyReset = { ...slots.words, readings: [], splitReset: ["norm"] };
  const pairState = stateWith(pairDoc, { ...WITH, words: onlyReset }, "flow").state;
  const second = pairDoc.indexOf('<w xml:id="w2"');
  const joined = edit(pairState, second, { from: second - 1, to: second }, "delete.backward");
  assert.equal(joined.sliceDoc(), pairDoc.replace('<w xml:id="w1" norm="ha" pos="N">ha</w> <w xml:id="w2" norm="uß" pos="N">uß</w>', '<w xml:id="w1" norm="hauß" pos="N">hauß</w>'));
  assert.equal(undo(joined).sliceDoc(), pairDoc);

  // Joining is still refused when only the second word carries the splitReset attribute, or on unshared other attributes.
  const missingFirst = pairDoc.replace(' norm="ha"', "");
  const mState = stateWith(missingFirst, { ...WITH, words: onlyReset }, "flow").state;
  refusals.length = 0;
  const s2 = missingFirst.indexOf('<w xml:id="w2"');
  assert.equal(edit(mState, s2, { from: s2 - 1, to: s2 }, "delete.backward").sliceDoc(), missingFirst);
  assert.match(String(await reported()), /norm/);

  const diffPos = pairDoc.replace('pos="N">uß<', 'pos="V">uß<');
  const dState = stateWith(diffPos, { ...WITH, words: onlyReset }, "flow").state;
  refusals.length = 0;
  const s3 = diffPos.indexOf('<w xml:id="w2"');
  assert.equal(edit(dState, s3, { from: s3 - 1, to: s3 }, "delete.backward").sliceDoc(), diffPos);
  assert.match(String(await reported()), /pos=„V“/);
});
