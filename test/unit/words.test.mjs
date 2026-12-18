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
import { asTextLike, hasPointerIn, lineBreakBeforeIn, readReserved, remove, RESERVED_LIMIT, unitAround, unitsAround, windowedJoin, windowedRemove, windowedSettle, wordModel } from "../../docs/core/js/words.js";
import { scan } from "../../docs/core/js/lib/xmlscan.js";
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
  assert.match(said[0], /einzige Wort in „Auszeichnung“/);
  assert.ok(!/<hi>/.test(said[0]), "no raw tag in onlyWord refusal");
  assert.match(said[1], /enthält einen Zeilenumbruch/);
  assert.ok(!/<lb>/.test(said[1]), "no raw tag in keptBreak refusal");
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
  // Identical refusal on Delete/Backspace beside contraction parts is throttled within REFUSAL_PAUSE on the same tv; fresh state reports it too.
  const fresh = stateWith(SPEECH, WITH, "flow").state;
  assert.equal(edit(fresh, end, { from: second, to: end }, "delete.backward").sliceDoc(), SPEECH);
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
  for (const at of [before, after]) {
    const s = stateWith().state;
    assert.equal(press(s, "Enter", at).sliceDoc(), DOC);
  }
  assert.deepEqual(await reported(), [LABELS["words.enterBreak"], LABELS["words.enterBreak"]]);
  const bare = stateWith(DOC, { ...WITH, enterWrites: "element" }).state;
  assert.equal(edit(bare, before, { from: before, insert: "\n" }, "input.paste").sliceDoc(), DOC);
  assert.deepEqual(await reported(), [LABELS["words.enterBreak"]]);
  // A line break written with an end tag is a break as well, before its start tag and after its end tag.
  const paired = DOC.replace('break="no"/>ße', 'break="no"></lb>ße');
  for (const at of [paired.indexOf('gro<lb n="2"') + 3, paired.indexOf("</lb>ße") + 5]) {
    const pairedState = stateWith(paired).state;
    assert.equal(press(pairedState, "Enter", at).sliceDoc(), paired);
  }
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

test("TC-EDT-18 per-unit remove preserves comments and line breaks standing between deleted units, and distinguishes onlyMark from onlyWord", async () => {
  const doc = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body><p><w xml:id="w1">eins</w><!-- note --><lb n="2"/><w xml:id="w2">zwei</w> <w xml:id="w3">drei</w></p></body></text></TEI>\n';
  const { state } = stateWith(doc);
  const from = doc.indexOf('<w xml:id="w1"');
  const to = doc.indexOf("</w>", doc.indexOf("zwei")) + 4;
  const removed = state.update({ selection: EditorSelection.range(from, to) }).state.update({ changes: { from, to }, userEvent: "delete.selection" }).state;
  assert.ok(removed.sliceDoc().includes("<!-- note -->"), "comment between deleted units is preserved");
  assert.ok(removed.sliceDoc().includes('<lb n="2"/>'), "line break between deleted units is preserved");
  assert.ok(!removed.sliceDoc().includes(">eins<") && !removed.sliceDoc().includes(">zwei<"));
  assert.ok(removed.sliceDoc().includes(">drei<"));

  // Punctuation as the sole unit of a non-block mark refuses with words.onlyMark ("einzige Zeichen").
  const markDoc = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body><p><w xml:id="w1">eins</w><supplied><pc xml:id="p1">,</pc></supplied></p></body></text></TEI>\n';
  const mState = stateWith(markDoc).state;
  const pFrom = markDoc.indexOf('<pc xml:id="p1"');
  const pTo = markDoc.indexOf("</pc>") + 5;
  refusals.length = 0;
  assert.equal(mState.update({ selection: EditorSelection.range(pFrom, pTo) }).state.update({ changes: { from: pFrom, to: pTo }, userEvent: "delete.selection" }).state.sliceDoc(), markDoc);
  const msg = String((await reported())[0]);
  assert.match(msg, /einzige Zeichen/);
  assert.ok(!/<supplied>/.test(msg), "no raw tag syntax in onlyMark refusal");
});

test("TC-EDT-18 split right before a line break inside a word keeps the break between both words and reads the second part's line break for newId", () => {
  const doc = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body><p><lb n="1" facs="#z1"/><w xml:id="w1" lemma="große">gro<lb n="2" facs="#z2" break="no"/>ße</w></p></body></text></TEI>\n';
  /** @type {Record<string, string> | null} */
  let seenLb = null;
  const cfg = {
    ...WITH,
    words: {
      ...slots.words,
      newId: (/** @type {any} */ ctx) => {
        seenLb = ctx.lineBreak;
        return "w2";
      },
    },
  };
  const { state } = stateWith(doc, cfg);
  const at = doc.indexOf('<lb n="2"');
  const split = edit(state, at, { from: at, insert: " " }, "input.type");
  assert.equal(
    split.sliceDoc(),
    doc.replace(
      '<w xml:id="w1" lemma="große">gro<lb n="2" facs="#z2" break="no"/>ße</w>',
      '<w xml:id="w1" lemma="gro">gro</w><lb n="2" facs="#z2" break="no"/><w xml:id="w2" lemma="ße">ße</w>',
    ),
  );
  assert.deepEqual(seenLb, { n: "2", facs: "#z2", break: "no" });
});

test("TC-EDT-18 nested word element is drawn once, typing updates outer readings, space inside is refused, and Delete removes outer and inner cleanly", async () => {
  const doc = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body><p><w xml:id="w1" lemma="ab">a<w xml:id="w2">b</w></w> <w xml:id="w3" lemma="c">c</w></p></body></text></TEI>\n';
  const { tv, state } = stateWith(doc, WITH, "flow");
  assert.equal(tv.drawn(state).trim(), "ab c");

  // Typing inside outer or inner updates outer lemma in step.
  const bPos = doc.indexOf(">b<") + 2;
  const typed = edit(state, bPos, { from: bPos, insert: "x" }, "input.type");
  assert.equal(typed.sliceDoc(), doc.replace('lemma="ab">a<w xml:id="w2">b</w>', 'lemma="abx">a<w xml:id="w2">bx</w>'));

  // Space anywhere inside nested <w> is refused.
  refusals.length = 0;
  const aPos = doc.indexOf(">a<") + 2;
  assert.equal(edit(state, aPos, { from: aPos, insert: " " }, "input.type").sliceDoc(), doc);
  assert.equal((await reported()).length, 1);

  // Delete removes outer and inner cleanly.
  const from = doc.indexOf('<w xml:id="w1"');
  const to = doc.indexOf("</w> </w>".slice(0, 4), doc.indexOf("</w>") + 4) + 4;
  const removed = state.update({ selection: EditorSelection.range(from, to) }).state.update({ changes: { from, to }, userEvent: "delete.selection" }).state;
  assert.equal(removed.sliceDoc(), doc.replace('<w xml:id="w1" lemma="ab">a<w xml:id="w2">b</w></w> ', ""));
});

test("TC-EDT-18 Mod-Backspace/Mod-Delete crossing a word boundary refuse with words.groupDelete and never join; Tab/Shift-Tab refuse with words.tab", async () => {
  const { tv, state } = stateWith();
  const karl = textOf("karl");
  const der = textOf("der");
  refusals.length = 0;
  // Programmatic delete.backward crossing into karl refuses with words.groupDelete and never joins.
  const crossed = edit(state, der, { from: karl, to: der }, "delete.backward");
  assert.equal(crossed.sliceDoc(), DOC);
  const msg = String((await reported())[0]);
  assert.equal(msg, LABELS["words.groupDelete"]);
  assert.ok(!/Auswahl|selection/i.test(msg), "groupDelete must not mention Auswahl/selection");

  // Keymap bindings for Mod-Backspace, Mod-Delete, Tab, Shift-Tab under config.words.
  const bindings = state.facet(keymap).flat();
  const runKey = (/** @type {string} */ key, /** @type {number} */ pos, shift = false) => {
    const b = bindings.find((x) => x?.key === key);
    assert.ok(b, `missing keymap for ${key}`);
    const s = state.update({ selection: EditorSelection.cursor(pos) }).state;
    const view = { state: s, dispatch: () => {} };
    return (shift ? /** @type {any} */ (b).shift : /** @type {any} */ (b).run)(view);
  };
  refusals.length = 0;
  assert.equal(runKey("Tab", der), true);
  assert.match(String(refusals[0]), /Escape, dann Tab/);
  // Fresh tv for Shift-Tab so throttle doesn't hide identical message.
  const fresh = stateWith();
  const freshBindings = fresh.state.facet(keymap).flat();
  refusals.length = 0;
  assert.equal(/** @type {any} */ (freshBindings.find((x) => x?.key === "Tab")).shift({ state: fresh.state, dispatch: () => {} }), true);
  assert.match(String(refusals[0]), /Escape, dann Tab/);
  refusals.length = 0;
  assert.equal(/** @type {any} */ (freshBindings.find((x) => x?.key === "Mod-Backspace")).run({ state: fresh.state.update({ selection: EditorSelection.cursor(der) }).state, dispatch: () => {} }), true);
  assert.equal(refusals[0], LABELS["words.groupDelete"]);
});

test("TC-EDT-18 backward pointer drag from word textFrom snaps anchor to u.to and head to u.from across multi-step moves", () => {
  const { state } = stateWith();
  const da = textOf("Da");
  const karl = textOf("karl");
  const der = textOf("der");
  const derEnd = DOC.indexOf("</w>", der) + 4;
  const karlStart = DOC.indexOf('<w xml:id="w3"');
  const daStart = DOC.indexOf('<w xml:id="w1"');

  // Step 1: backward drag starting right at der.textFrom into karl.
  const step1 = state.update({ selection: EditorSelection.range(der, karl + 2), userEvent: "select.pointer" }).state;
  assert.deepEqual([step1.selection.main.anchor, step1.selection.main.head], [derEnd, karlStart]);
  assert.ok(step1.selection.main.head < step1.selection.main.anchor, "preserves backward direction");

  // Step 2: drag continues further left into Da; anchor stays at derEnd.
  const step2 = step1.update({ selection: EditorSelection.range(step1.selection.main.anchor, da + 1), userEvent: "select.pointer" }).state;
  assert.deepEqual([step2.selection.main.anchor, step2.selection.main.head], [derEnd, daStart]);
  assert.ok(step2.selection.main.head < step2.selection.main.anchor, "still backward after multi-step drag");
});

test("TC-EDT-18 restPlace allows ArrowUp onto pb/cb and Ctrl+Home to rest outside any word, and typing there refuses with words.noWord", async () => {
  const doc = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body><pb n="1r"/>\n<p><lb/><w xml:id="w1" lemma="Erstes">Erstes</w></p></body></text></TEI>\n';
  const { state } = stateWith(doc);
  const pbPos = doc.indexOf('<pb n="1r"/>');
  const atPb = state.update({ selection: EditorSelection.cursor(pbPos), userEvent: "select" }).state;
  assert.equal(atPb.selection.main.head, pbPos, "ArrowUp onto pb rests outside first word");
  const atStart = state.update({ selection: EditorSelection.cursor(0), userEvent: "select" }).state;
  assert.equal(atStart.selection.main.head, 0, "Ctrl+Home rests at 0 outside first word");

  refusals.length = 0;
  assert.equal(atPb.update({ changes: { from: pbPos, to: pbPos, insert: "X" }, userEvent: "input.type" }).state.sliceDoc(), doc);
  assert.equal((await reported())[0], LABELS["words.noWord"]);

  const fresh = stateWith(doc).state;
  refusals.length = 0;
  assert.equal(fresh.update({ changes: { from: 0, to: 0, insert: "X" }, userEvent: "input.type" }).state.sliceDoc(), doc);
  assert.equal((await reported())[0], LABELS["words.noWord"]);
});

test("TC-EDT-18 input.replace.all skips hidden attribute matches inside root, updates readings in one undo step, and reports unchanged hidden matches", async () => {
  const doc = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body><p><w xml:id="w1" lemma="got" norm="got">got</w> <w xml:id="w2" lemma="Herr" norm="got">Herr</w></p></body></text></TEI>\n';
  /** @type {string[]} */
  const notes = [];
  const tv = textView(WITH, { openWork: () => [], onRefuse: (m) => refusals.push(m), onNote: (m) => notes.push(m), onPage: () => {}, onMarkKey: () => {} }, "flow");
  const state = EditorState.create({ doc, extensions: [history(), tv.extension] });
  const hits = [...doc.matchAll(/got/g)].map((m) => ({ from: m.index ?? 0, to: (m.index ?? 0) + 3, insert: "Got" }));
  assert.equal(hits.length, 4, "3 hidden attribute matches + 1 visible word match");
  const replaced = state.update({ changes: hits, userEvent: "input.replace.all" }).state;
  await Promise.resolve();
  // Visible word text updated AND lemma reading updated in step; @norm attributes stayed untouched.
  assert.equal(
    replaced.sliceDoc(),
    doc.replace('<w xml:id="w1" lemma="got" norm="got">got</w>', '<w xml:id="w1" lemma="Got" norm="got">Got</w>'),
  );
  // Single undo step reverts both visible text and updated reading.
  assert.equal(undo(replaced).sliceDoc(), doc);
  assert.equal(notes.length, 1);
  assert.match(notes[0], /unverändert/);
});

test("unitsAround finds a unit whose start tag straddles to, and windowedSettle refuses edits touching the start tag with words.across", () => {
  const cfg = { element: "w", punctuation: "pc", readings: ["lemma"] };
  const view = { lineBreak: "lb", blocks: ["p"], root: "body" };
  const xml = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body><p><w xml:id="w1" lemma="Haus">Haus</w> <w xml:id="w2" lemma="Hof">Hof</w></p></body></text></TEI>\n';
  const doc = asTextLike(xml);
  const u = unitAround(doc, xml.indexOf(">Haus<") + 1, cfg, view);
  assert.ok(u);

  const hitAtStart = unitsAround(doc, u.from, u.from + 2, cfg, view);
  assert.equal(hitAtStart.length, 1);
  assert.equal(hitAtStart[0].from, u.from);

  const hitAcrossStart = unitsAround(doc, u.from - 1, u.from + 2, cfg, view);
  assert.equal(hitAcrossStart.length, 1);
  assert.equal(hitAcrossStart[0].from, u.from);

  const res = windowedSettle(doc, [{ from: u.from, to: u.from + 2, insert: "" }], cfg, view);
  assert.ok("refused" in res);
  assert.equal(res.refused, LABELS["words.across"]);

  // Also when a > 2 KiB start tag straddles `to` in a larger document (partial window must expand).
  const bigPad = "a".repeat(3000);
  const lead = "<p>padding</p>\n".repeat(300);
  const bigXml = `<TEI><text><body>${lead}<p><w xml:id="wbig" data-pad="${bigPad}" lemma="Haus">Haus</w></p>${lead}</body></text></TEI>`;
  const bigDoc = asTextLike(bigXml);
  const bigFrom = bigXml.indexOf('<w xml:id="wbig"');
  const bigHit = unitsAround(bigDoc, bigFrom - 1, bigFrom + 2, cfg, view);
  assert.equal(bigHit.length, 1);
  assert.equal(bigHit[0].from, bigFrom);
  const bigRes = windowedSettle(bigDoc, [{ from: bigFrom, to: bigFrom + 2, insert: "" }], cfg, view);
  assert.ok("refused" in bigRes);
  assert.equal(bigRes.refused, LABELS["words.across"]);
});

test("hasPointerIn catches a > 400 B pointer tag crossing a 256 KiB chunk boundary and ignores #id inside a comment crossing that boundary", () => {
  const cfg = { element: "w", punctuation: "pc", readings: ["lemma"] };
  const view = { lineBreak: "lb", blocks: ["p"], root: "body" };
  const prefix = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body><p><w xml:id="w1" lemma="vor">vor</w> <w xml:id="w2" lemma="her">her</w></p><p>';
  const boundary = 262144;

  // Case 1: > 400 B pointer tag crossing the 256 KiB boundary (neither chunk's 256 B pad sees both `<anchor` and `#w2`) must refuse join.
  const padToTag = "x".repeat(boundary - prefix.length - 270);
  const longTag = `<anchor xml:id="a1" data-pad="${"p".repeat(520)}" corresp="#w2"/>`;
  const docWithPointer = `${prefix}${padToTag}${longTag}</p></body></text></TEI>`;
  assert.ok(docWithPointer.indexOf("<anchor") < boundary - 256 && docWithPointer.indexOf("#w2") > boundary + 256, "tag crosses 256 KiB boundary beyond old 256 B pad");
  const ptrDoc = asTextLike(docWithPointer);
  assert.equal(hasPointerIn(ptrDoc, "w2"), true);
  const w2Ptr = unitAround(ptrDoc, docWithPointer.indexOf(">her<") + 1, cfg, view);
  assert.ok(w2Ptr);
  const refusedJoin = windowedJoin(ptrDoc, w2Ptr, true, cfg, view);
  assert.ok(refusedJoin && "refused" in refusedJoin, "join must be refused when pointer tag crosses 256 KiB boundary");
  assert.match(refusedJoin.refused, /w2/);

  // Case 2: comment crossing the 256 KiB boundary containing #w2 must allow join.
  const padToComment = "x".repeat(boundary - prefix.length - 5000);
  const crossComment = `<!-- ${"c".repeat(5200)}<anchor corresp="#w2"/>${"c".repeat(500)} -->`;
  const docWithComment = `${prefix}${padToComment}${crossComment}</p></body></text></TEI>`;
  assert.ok(docWithComment.indexOf("<!--") < boundary && docWithComment.indexOf("#w2") > boundary, "comment crosses 256 KiB boundary");
  const cmtDoc = asTextLike(docWithComment);
  assert.equal(hasPointerIn(cmtDoc, "w2"), false);
  const w2Cmt = unitAround(cmtDoc, docWithComment.indexOf(">her<") + 1, cfg, view);
  assert.ok(w2Cmt);
  const allowedJoin = windowedJoin(cmtDoc, w2Cmt, true, cfg, view);
  assert.ok(allowedJoin && "changes" in allowedJoin, "join must be allowed when #w2 is only in a cross-boundary comment");
});

test("quiet.unsure expands past a > 64 KiB comment in enclosingParentIn, unitAround, and lineBreakBeforeIn", () => {
  const cfg = { element: "w", punctuation: "pc", readings: ["lemma"] };
  const view = { lineBreak: "lb", blocks: ["p"], root: "body", labels: { hi: "Auszeichnung" } };
  const padSide = "<p>Fülltext.</p>\n".repeat(4000);
  // Comment exceeding QUIET_REACH (65536) containing tag-like text near its end so backward walk hits at < quiet.unsure.
  const hugeComment = `<!-- ${"x".repeat(70000)}<lb n="fake"/><w>fake</w> -->`;

  // 1. enclosingParentIn / windowedRemove must still see <hi> across the > 64 KiB comment and refuse deleting the sole word.
  const hiXml = `<TEI><text><body>${padSide}<p><hi>${hugeComment}<w xml:id="w1">eins</w></hi></p>${padSide}</body></text></TEI>`;
  const hiDoc = asTextLike(hiXml);
  const w1 = unitAround(hiDoc, hiXml.indexOf(">eins<") + 1, cfg, view);
  assert.ok(w1);
  const rem = windowedRemove(hiDoc, w1.from, w1.to, cfg, view);
  assert.ok(rem && "refused" in rem, "deleting sole word of <hi> behind > 64 KiB comment must be refused");
  assert.match(rem.refused, /einzige Wort/);

  // 2. unitAround must find an outer <w> across a > 64 KiB comment.
  const nestedXml = `<TEI><text><body>${padSide}<p><w xml:id="outer">vor${hugeComment}<w xml:id="inner">her</w></w></p>${padSide}</body></text></TEI>`;
  const nestedDoc = asTextLike(nestedXml);
  const foundOuter = unitAround(nestedDoc, nestedXml.indexOf(">her<") + 1, cfg, view);
  assert.ok(foundOuter);
  assert.equal(foundOuter.from, nestedXml.indexOf('<w xml:id="outer"'));

  // 3. lineBreakBeforeIn must find <lb n="7"/> across a > 64 KiB comment.
  const lbXml = `<TEI><text><body>${padSide}<p><lb n="7"/>${hugeComment}<w xml:id="w2">zwei</w></p>${padSide}</body></text></TEI>`;
  const lbDoc = asTextLike(lbXml);
  const lb = lineBreakBeforeIn(lbDoc, lbXml.indexOf(">zwei<"), "lb");
  assert.ok(lb);
  assert.equal(lb.attrs?.n, "7");
});

test("TC-EDT-18 pair-form empty <lb></lb> at end of word places Ctrl+End after </lb>, and typing there refuses with words.noWord", async () => {
  const doc = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body><l><seg><lb facs="#l0"></lb><w xml:id="w1" lemma="eins">eins</w> <w xml:id="w2"><pc>=</pc><lb facs="#l1"></lb></w></seg></l></body></text></TEI>\n';
  const cfg = { ...WITH, blocks: ["p", "l"], lineNumbers: {} };
  const afterLb = doc.indexOf("</lb>", doc.indexOf("#l1")) + "</lb>".length;

  for (const layout of /** @type {const} */ (["lines", "flow"])) {
    const { tv, state } = stateWith(doc, cfg, layout);
    const atEnd = state.update({ selection: EditorSelection.cursor(doc.length), userEvent: "select" }).state;
    assert.equal(atEnd.selection.main.head, afterLb, `${layout}: Ctrl+End must land after </lb>, not inside <lb></lb>`);

    refusals.length = 0;
    const typed = atEnd.update({ changes: { from: afterLb, to: afterLb, insert: "xy" }, userEvent: "input.type" }).state;
    assert.equal(typed.sliceDoc(), doc, `${layout}: typing on empty last line must leave document byte-identical`);
    assert.equal((await reported())[0], LABELS["words.noWord"]);

    const freshSpace = stateWith(doc, cfg, layout).state;
    refusals.length = 0;
    const spaced = freshSpace.update({ selection: EditorSelection.cursor(afterLb), userEvent: "select" }).state.update({ changes: { from: afterLb, to: afterLb, insert: " " }, userEvent: "input.type" }).state;
    assert.equal(spaced.sliceDoc(), doc, `${layout}: space on empty last line must leave document byte-identical`);
    assert.equal((await reported())[0], LABELS["words.noWord"]);

    if (layout === "lines") {
      // Line number widget for the trailing pair-form <lb></lb> stands after </lb>, never between <lb> and </lb>.
      const built = /** @type {any} */ (tv.info(state));
      /** @type {number[]} */
      const linePts = [];
      built.deco.between(0, doc.length, (/** @type {number} */ from, /** @type {number} */ _to, /** @type {any} */ d) => {
        if (d.spec.widget?.cls?.startsWith("tv-line")) linePts.push(from);
      });
      assert.equal(linePts.at(-1), afterLb);
    }
  }
});

test("TC-EDT-18 restPlace clamps Home on the first line into the first word while moving past an anchor in a mid-line block gap into the next word", async () => {
  const cfgNoOther = { ...WITH, marks: { hi: "Auszeichnung" }, otherMarks: false };
  const plainDoc = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body>\n<p><lb/><w xml:id="w1" lemma="Erstes">Erstes</w> <w xml:id="w2" lemma="Zweites">Zweites</w></p></body></text></TEI>\n';
  const lineStart = plainDoc.indexOf("<p>");
  const firstTextPos = textOf("Erstes", plainDoc);
  const { state: plainState } = stateWith(plainDoc, cfgNoOther, "lines");
  const atHome = plainState.update({ selection: EditorSelection.cursor(lineStart), userEvent: "select" }).state;
  assert.equal(atHome.selection.main.head, firstTextPos, "Home on the first line clamps into the first word so typing works");

  // Anchor between two words across mid-manuscript-line block tags under numbered lines: cursor after anchor lands at next word, not before anchor.
  const anchorDoc = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body><l><seg><lb n="1"/><w xml:id="w1">der</w></seg></l>\n<anchor xml:id="start_1"></anchor>\n<l><seg><w xml:id="w2">ein</w></seg></l></body></text></TEI>\n';
  const anchor = '<anchor xml:id="start_1"></anchor>';
  const afterAnchor = anchorDoc.indexOf(anchor) + anchor.length + 1;
  const einPos = anchorDoc.indexOf("ein");
  for (const cfg of [{ ...cfgNoOther, blocks: ["p", "l"], lineNumbers: {} }, { ...WITH, blocks: ["p", "l"], lineNumbers: {}, otherMarks: true }]) {
    const { state } = stateWith(anchorDoc, cfg, "lines");
    const landed = state.update({ selection: EditorSelection.cursor(afterAnchor), userEvent: "select" }).state;
    assert.equal(landed.selection.main.head, einPos, "cursor right after anchor must move forward into next word, not backward before anchor");
  }
});

test("TC-EDT-18 remove and windowedRemove delete an outer <w> holding a nested <w> inside <supplied>, while preserving enclosing-mark checks", () => {
  const cfg = { element: "w", punctuation: "pc", readings: ["lemma"] };
  const view = { lineBreak: "lb", blocks: ["p"], root: "body", labels: { supplied: "Ergänzung", hi: "Auszeichnung" } };
  const xml = '<TEI><text><body><p><w xml:id="w0">eins</w> <w xml:id="w1"><supplied><w>abc</w></supplied></w> <w xml:id="w2">zwei</w></p></body></text></TEI>';
  const from = xml.indexOf('<w xml:id="w1"');
  const to = xml.indexOf(" <w xml:id=\"w2\"");

  // 1. windowedRemove deletes the outer <w> cleanly.
  const winRes = windowedRemove(asTextLike(xml), from, to, cfg, view);
  assert.ok(winRes && "changes" in winRes, "windowedRemove must delete outer <w> holding <supplied><w>");
  assert.deepEqual(winRes.changes, [{ from: from - 1, to, insert: "" }]);

  // 2. remove() with both outer and inner <w> units present in model.units filters out the strictly contained inner <w>.
  const model = wordModel(xml, scan(xml).tokens, cfg, view);
  const innerStart = model.tokens.findIndex((tok) => tok.kind === "start" && tok.name === "w" && tok.from > from && tok.to < to);
  const innerEnd = model.match[innerStart];
  const innerUnit = {
    name: "w",
    word: true,
    start: innerStart,
    end: innerEnd,
    from: model.tokens[innerStart].from,
    startTo: model.tokens[innerStart].to,
    endFrom: model.tokens[innerEnd].from,
    to: model.tokens[innerEnd].to,
    textFrom: xml.indexOf("abc"),
    textTo: xml.indexOf("abc") + 3,
  };
  const withNested = { ...model, units: [...model.units, innerUnit].sort((a, b) => a.from - b.from) };
  const directRes = remove(withNested, from, to);
  assert.ok(directRes && "changes" in directRes, "remove must ignore inner <w> strictly contained in deleted outer <w>");
  assert.deepEqual(directRes.changes, [{ from: from - 1, to, insert: "" }]);

  // 3. Deleting all outer <w> units inside a non-block <hi> must still refuse even when each holds a nested <w>.
  const hiXml = '<TEI><text><body><p><hi><w xml:id="w1"><supplied><w xml:id="w1a">a</w></supplied></w> <w xml:id="w2"><supplied><w xml:id="w2a">b</w></supplied></w></hi></p></body></text></TEI>';
  const hiRes = windowedRemove(asTextLike(hiXml), hiXml.indexOf('<w xml:id="w1"'), hiXml.indexOf("</hi>"), cfg, view);
  assert.ok(hiRes && "refused" in hiRes, "deleting all outer <w> units in <hi> must refuse rather than counting nested <w> as remaining");
  assert.match(hiRes.refused, /einzige Wort/);
});

test("TC-EDT-18 unitAround on a word containing a stray '<' stays local and finds the closing </w>", () => {
  const cfg = { element: "w", punctuation: "pc" };
  const view = { lineBreak: "lb", blocks: ["p"], root: "body" };
  const pad = Array.from({ length: 1500 }, (_, i) => `<p><w xml:id="p${i}">wort${i}</w></p>`).join("\n");
  const xml = `<TEI><text><body>\n${pad}\n<p><w xml:id="w_bad">vo<lkkes</w></p>\n${pad}\n</body></text></TEI>`;
  let readChars = 0;
  const doc = {
    length: xml.length,
    sliceString(/** @type {number} */ a, /** @type {number} */ b) {
      readChars += b - a;
      return xml.slice(a, b);
    },
  };
  const pos = xml.indexOf("vo<lkkes") + 3;
  const u = unitAround(doc, pos, cfg, view, { includeTags: true });
  assert.ok(u, "unitAround still finds the enclosing <w> despite stray '<'");
  assert.equal(u.from, xml.indexOf('<w xml:id="w_bad"'));
  assert.equal(u.to, xml.indexOf("</w>", u.from) + 4);
  assert.ok(readChars < 32_768, `unitAround read ${readChars} chars (must stay local, not whole document)`);
});

test("TC-EDT-18 remove on a line-leading word followed by a comment keeps the space before the comment", () => {
  const cfg = { element: "w", punctuation: "pc" };
  const view = { lineBreak: "lb", blocks: ["p"], root: "body" };
  const xml = '<TEI><text><body><p><hi>\n  <w xml:id="w1">eins</w> <!-- note -->\n  <w xml:id="w2">zwei</w>\n  <w xml:id="w3">drei</w></hi></p></body></text></TEI>';
  const from = xml.indexOf('<w xml:id="w1"');
  const to = xml.indexOf("</w>", xml.indexOf("zwei")) + 4;
  const res = windowedRemove(asTextLike(xml), from, to, cfg, view);
  assert.ok(res && "changes" in res);
  let out = xml;
  for (let i = res.changes.length - 1; i >= 0; i--) {
    const ch = res.changes[i];
    out = out.slice(0, ch.from) + ch.insert + out.slice(ch.to);
  }
  assert.equal(out, '<TEI><text><body><p><hi> <!-- note -->\n  <w xml:id="w3">drei</w></hi></p></body></text></TEI>');
});
