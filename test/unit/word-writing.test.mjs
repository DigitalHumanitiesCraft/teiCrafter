// How the word model writes where an edition configures more than the words
// slot of the trial edition: a split that keeps a diverging reading
// (words.splitKeep), elements a word never loses (words.keep), marks on some
// letters of a word (where in the action registry) and the written form of a
// new element (writtenForm). Every text is made up for the cases.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { actionProblem, loadActions, standsHere, tags, unwrapChanges, withAttributes, wrapChanges } from "../../docs/core/js/actions.js";
import { checkEdition, withDefaults } from "../../docs/core/js/edition-check.js";
import { sameLineBreaks } from "../../docs/core/js/editor.js";
import { elementsAround } from "../../docs/core/js/around.js";
import { isMark, markName, textView } from "../../docs/core/js/textview.js";
import { addedFindings, addedLines } from "../../docs/core/js/placement.js";
import { planWordAttributeEdit } from "../../docs/core/js/wordfield.js";
import { asTextLike, insideWord, wordLines } from "../../docs/core/js/words.js";
import { EditorSelection, EditorState, EditorView, history, historyKeymap } from "../../docs/core/vendor/codemirror/codemirror.js";
import edition from "../editions/words/edition/edition.js";

const SCHEMA = JSON.parse(readFileSync(new URL("../../docs/core/edition.schema.json", import.meta.url), "utf8"));
const LABELS = JSON.parse(readFileSync(new URL("../../docs/core/labels/de.json", import.meta.url), "utf8"));
const slots = withDefaults(edition);
/** @type {string[]} */
const refusals = [];
/** @type {string[]} */
const notes = [];
/** How often an edit of words said that what was said before no longer holds. */
let ended = 0;
/** @type {any} */
let place = null;
const hooks = {
  openWork: () => [],
  onRefuse: (/** @type {string} */ m) => refusals.push(m),
  onNote: (/** @type {string} */ m, /** @type {any} */ at) => (m ? ((place = at), notes.push(m)) : ended++),
  onPage: () => {},
  onMarkKey: () => {},
};
const settled = () => new Promise((resolve) => queueMicrotask(() => resolve(undefined)));
const body = (/** @type {string} */ content) => `<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body><p>${content}</p></body></text></TEI>\n`;

/** A state in the text view under a word model. @param {string} doc @param {any} words @param {any} [view] */
function open(doc, words, view = {}) {
  refusals.length = 0;
  notes.length = 0;
  const tv = textView({ ...slots.textView, ...view, words: { ...slots.words, ...words } }, hooks, "lines");
  return { tv, state: EditorState.create({ doc, extensions: [sameLineBreaks, history(), tv.extension] }) };
}
const edit = (/** @type {EditorState} */ state, /** @type {number} */ caret, /** @type {any} */ changes, /** @type {string} */ userEvent) =>
  state.update({ selection: EditorSelection.cursor(caret) }).state.update({ changes, userEvent }).state;
const space = (/** @type {EditorState} */ state, /** @type {number} */ at) => edit(state, at, { from: at, insert: " " }, "input.type");
/** Backspace at the start of the word whose start tag begins at `at`. @param {EditorState} state @param {number} at */
const backspaceBefore = (state, at) => edit(state, at, { from: at - 1, to: at }, "delete.backward");
const UNDO = /** @type {(view: any) => boolean} */ (historyKeymap.find((b) => b.key === "Mod-z")?.run);
function undo(/** @type {EditorState} */ state) {
  let next = state;
  UNDO({ state, dispatch: (/** @type {any} */ tr) => { next = tr.state; } });
  return next;
}
const VIEW = { lineBreak: "lb", blocks: ["div", "p", "l", "note"], root: "body" };

// words.splitKeep

const KEEP = { readings: ["orig"], splitKeep: ["norm"] };

test("TC-EDT-18 words.splitKeep leaves a diverging attribute whole on the first part and gives the second part its own text", async () => {
  const doc = body(`<w xml:id="w1" orig="ſtraze" norm='Straße' pos="N">ſtraze</w>`);
  const at = doc.indexOf(">ſtraze") + 2;
  const { state } = open(doc, KEEP);
  const split = space(state, at);
  assert.equal(split.sliceDoc(), body(`<w xml:id="w1" orig="ſ" norm='Straße' pos="N">ſ</w> <w xml:id="w2" orig="traze" norm='traze' pos="N">traze</w>`));
  await settled();
  assert.deepEqual(refusals, []);
  assert.equal(notes.length, 1, "the person reads that the reading stays whole");
  assert.match(notes[0], /norm „Straße“/);
  assert.equal(undo(split).sliceDoc(), doc);
});

test("TC-EDT-18 words.splitKeep divides an attribute that equalled the text like the text, and says nothing", async () => {
  const doc = body('<w xml:id="w1" norm="abend">abend</w>');
  const { state } = open(doc, KEEP);
  assert.equal(space(state, doc.indexOf(">abend") + 3).sliceDoc(), body('<w xml:id="w1" norm="ab">ab</w> <w xml:id="w2" norm="end">end</w>'));
  await settled();
  assert.deepEqual([refusals, notes], [[], []]);
});

test("TC-EDT-18 words.splitKeep admits a diverging reading that would otherwise refuse the split, and splitReset still resets", () => {
  const doc = body('<w xml:id="w1" orig="alt" norm="jung">neu</w>');
  const at = doc.indexOf(">neu") + 2;
  assert.equal(space(open(doc, { readings: ["orig"], splitKeep: ["orig", "norm"] }).state, at).sliceDoc(), body('<w xml:id="w1" orig="alt" norm="jung">n</w> <w xml:id="w2" orig="eu" norm="eu">eu</w>'));
  assert.equal(space(open(doc, { readings: ["orig"], splitReset: ["norm"], splitKeep: ["orig"] }).state, at).sliceDoc(), body('<w xml:id="w1" orig="alt" norm="n">n</w> <w xml:id="w2" orig="eu" norm="eu">eu</w>'));
  assert.equal(space(open(doc, { readings: ["orig"], splitKeep: ["norm"] }).state, at).sliceDoc(), doc, "a diverging reading outside the list still refuses");
});

test("TC-EDT-18 a join after a split with words.splitKeep restores the reading of the whole word at every place of the split", async () => {
  const doc = body('<w xml:id="w1" orig="ſtraze" norm="Straße">ſtraze</w>');
  const text = doc.indexOf(">ſtraze") + 1;
  for (let i = 1; i < 6; i++) {
    const { state } = open(doc, KEEP);
    const split = space(state, text + i);
    assert.notEqual(split.sliceDoc(), doc);
    const joined = backspaceBefore(split, split.sliceDoc().indexOf('<w xml:id="w2"'));
    assert.equal(joined.sliceDoc(), doc, `split after ${i} letters`);
    await settled();
    assert.equal(notes.length, 2);
    assert.match(notes[1], /norm bleibt „Straße“/, "the person reads what the joined word holds");
  }
});

test("TC-EDT-18 splitting a word and joining it again invents no reading, however far the kept one is from the text, also when the file was opened anew between the two", async () => {
  for (const [text, norm] of [["zuhant", "sogleich"], ["mm", ""], ["vntz", "bis"], ["etc", "und so weiter"], ["jr", "ihr"], ["abc", "ab c"]]) {
    const doc = body(`<w xml:id="w1" orig="${text}" norm="${norm}">${text}</w>`);
    for (let i = 1; i < text.length; i++) {
      const split = space(open(doc, KEEP).state, doc.indexOf(`>${text}<`) + 1 + i).sliceDoc();
      assert.notEqual(split, doc);
      await settled();
      const again = open(split, KEEP).state;
      const joined = backspaceBefore(again, split.indexOf('<w xml:id="w2"'));
      assert.equal(joined.sliceDoc(), doc, `${text} ${norm} after ${i}`);
      await settled();
      assert.equal(notes.length, 1);
      assert.ok(notes[0].includes(`„${norm}“`), notes[0]);
    }
  }
  // Joined after every split into single letters as well, from either end.
  const doc = body('<w xml:id="w1" orig="abc" norm="Xyz">abc</w>');
  const one = space(open(doc, KEEP).state, doc.indexOf(">abc") + 2);
  const two = space(one, one.sliceDoc().indexOf(">bc<") + 2);
  for (const order of [["w2", "w3"], ["w3", "w2"]]) {
    let s = two;
    for (const id of order) s = backspaceBefore(s, s.sliceDoc().indexOf(`<w xml:id="${id}"`));
    assert.equal(s.sliceDoc(), doc, order.join());
  }
});

test("TC-EDT-18 a join under words.splitKeep puts the readings of two words together, and says what the attribute holds where it differs from the text", async () => {
  const pair = (/** @type {string} */ a, /** @type {string} */ b) => body(`<w xml:id="w1"${a}</w> <w xml:id="w2"${b}</w>`);
  const cases = [
    // A reading of the first word alone looks like one a split left there, so it stays, and the person reads that nothing was added.
    [pair(' norm="un">vn', ' norm="d">d'), body('<w xml:id="w1" norm="un">vnd</w>'), /norm bleibt „un“.*„d“/],
    [pair(' norm="ge">ge', ' norm="tan">than'), body('<w xml:id="w1" norm="getan">gethan</w>'), /norm ist jetzt „getan“/],
    // Both diverge: no reading is dropped, also where the first is as long as the whole.
    [pair(' norm="Straße">ſ', ' norm="Trasse">traze'), body('<w xml:id="w1" norm="StraßeTrasse">ſtraze</w>'), /„StraßeTrasse“/],
    // An empty reading a person left is one as well.
    [pair(' norm="">m', ' norm="m">m'), body('<w xml:id="w1" norm="">mm</w>'), /norm bleibt „“/],
    // The second word has no such attribute, and its text counts for it.
    [pair(' norm="Straße">ſ', ">traze"), body('<w xml:id="w1" norm="Straße">ſtraze</w>'), /norm bleibt „Straße“/],
  ];
  for (const [before, after, note] of /** @type {[string, string, RegExp][]} */ (cases)) {
    const { state } = open(before, KEEP);
    assert.equal(backspaceBefore(state, before.indexOf('<w xml:id="w2"')).sliceDoc(), after);
    await settled();
    assert.equal(notes.length, 1, after);
    assert.match(notes[0], note);
  }
  // Two readings that equal their texts are put together, with the value named, since one of them may be a kept reading that happens to equal the first part.
  const level = pair(' norm="ab">ab', ' norm="end">end');
  assert.equal(backspaceBefore(open(level, KEEP).state, level.indexOf('<w xml:id="w2"')).sliceDoc(), body('<w xml:id="w1" norm="abend">abend</w>'));
  await settled();
  assert.equal(notes.length, 1);
  assert.match(notes[0], /norm ist jetzt „abend“/);
  // Only the second word has the attribute: the join is refused, as for a reading.
  const lost = pair(">ge", ' norm="tan">than');
  assert.equal(backspaceBefore(open(lost, KEEP).state, lost.indexOf('<w xml:id="w2"')).sliceDoc(), lost);
});

test("the edition check refuses an attribute that words.splitKeep and words.splitReset both name", () => {
  const with_ = (/** @type {any} */ words) => checkEdition({ name: "x", words: { element: "w", ...words } }, SCHEMA);
  assert.deepEqual(with_({ splitKeep: ["norm"], splitReset: ["orig"] }), []);
  const problems = with_({ splitKeep: ["norm"], splitReset: ["norm"] });
  assert.equal(problems.length, 1);
  assert.equal(problems[0].slot, "words.splitKeep");
  assert.match(problems[0].reason, /norm/);
});

// words.keep

const NOTE = { keep: ["lb", "anchor", "note"], readings: ["orig"] };
const HELD = body('<w xml:id="w1" orig="vor">vor</w> <w xml:id="w2" orig="dem"><note type="hint">d</note>em</w> <w xml:id="w3" orig="tor">tor</w>');

test("TC-EDT-18 a word that holds an element of words.keep with content stays under delete, cut, typing and pasting over it, alone and among other words", async () => {
  const spans = [
    [HELD.indexOf('<w xml:id="w2"'), HELD.indexOf(' <w xml:id="w3"')],
    [HELD.indexOf('<w xml:id="w1"'), HELD.indexOf("</p>")],
  ];
  for (const [from, to] of spans) {
    for (const [userEvent, insert] of [["delete.selection", ""], ["delete.cut", ""], ["delete.backward", ""], ["delete.forward", ""], ["input.type", "x"], ["input.paste", "neu"], ["input.drop", "neu"]]) {
      const selected = open(HELD, NOTE).state.update({ selection: EditorSelection.range(from, to) }).state;
      assert.equal(selected.update({ changes: { from, to, insert }, userEvent }).state.sliceDoc(), HELD, userEvent);
      await settled();
      assert.equal(refusals.length, 1, userEvent);
      assert.match(refusals[0], /„dem“ enthält/, userEvent);
    }
  }
});

test("TC-EDT-18 a selection of letters that reaches over an element of words.keep removes nothing, and letters beside it are free", async () => {
  const doc = body('<w xml:id="w1" orig="abcd">a<note>b</note>cd</w> <w xml:id="w2">e<anchor xml:id="k"/>fg</w>');
  const over = (/** @type {string} */ part, /** @type {string} */ insert) => {
    const from = doc.lastIndexOf(part);
    const to = from + part.length;
    return open(doc, NOTE).state.update({ selection: EditorSelection.range(from, to) }).state.update({ changes: { from, to, insert }, userEvent: insert ? "input.type" : "delete.selection" }).state.sliceDoc();
  };
  for (const part of ["a<note>b</note>c", 'e<anchor xml:id="k"/>f', '<anchor xml:id="k"/>f']) {
    for (const insert of ["", "x"]) {
      assert.equal(over(part, insert), doc, part);
      await settled();
      assert.equal(refusals.length, 1, part);
    }
  }
  assert.equal(over("cd", "x"), doc.replace("cd</w>", "x</w>").replace('orig="abcd"', 'orig="abx"'));
});

test("TC-EDT-18 a word is not reduced to an element of words.keep, by deleting its letters or by a split", async () => {
  const { state } = open(HELD, NOTE);
  const em = HELD.indexOf("em</w>");
  assert.equal(edit(state, em + 2, { from: em + 1, to: em + 2 }, "delete.backward").sliceDoc(), HELD.replace("em</w>", "e</w>").replace('orig="dem"', 'orig="de"'));
  const picked = state.update({ selection: EditorSelection.range(em, em + 2) }).state;
  assert.equal(picked.update({ changes: { from: em, to: em + 2 }, userEvent: "delete.selection" }).state.sliceDoc(), HELD);
  await settled();
  assert.match(refusals.join(), /„dem“/);
  for (const at of [em, HELD.indexOf("</note>")]) {
    refusals.length = 0;
    assert.equal(space(state, at).sliceDoc(), HELD, "the note would be alone in the first part");
    await settled();
    assert.equal(refusals.length, 1);
  }
  // Inside the kept element the split would cut it.
  const cut = body('<w xml:id="w1">ab<note>cd</note>ef</w>');
  assert.equal(space(open(cut, NOTE).state, cut.indexOf("cd") + 1).sliceDoc(), cut);
  // With letters of its own on both sides the element stays whole on its side.
  assert.equal(space(open(cut, NOTE).state, cut.indexOf("ab") + 1).sliceDoc(), body('<w xml:id="w1">a</w> <w xml:id="w2">b<note>cd</note>ef</w>'));
  assert.equal(space(open(cut, NOTE).state, cut.indexOf("<note>")).sliceDoc(), body('<w xml:id="w1">ab</w> <w xml:id="w2"><note>cd</note>ef</w>'));
});

test("TC-EDT-18 no key and no selection of the text view removes an element of words.keep, but Backspace and Delete still take the line break beside them", () => {
  const doc = body(
    '<lb n="1"/><w xml:id="w1">ab</w> <w xml:id="w2" orig="cde"><note type="hint">c</note>de</w><anchor xml:id="k1"/> <w xml:id="w3">f<anchor xml:id="k2"/>g</w> <hi><w xml:id="w4">h<note>i</note></w></hi><note>top</note><w xml:id="w5">j<lb n="2" break="no"/>k</w><pc>.</pc>',
  );
  const count = (/** @type {string} */ s) => [s.match(/<note/g)?.length, s.match(/<anchor/g)?.length, s.match(/<\/note>/g)?.length].join();
  const lines = (/** @type {string} */ s) => s.match(/<lb /g)?.length;
  const lo = doc.indexOf("<body>");
  const hi = doc.indexOf("</body>");
  let tried = 0;
  for (const view of [{}, { blocks: slots.textView.blocks.filter((/** @type {string} */ b) => b !== "note"), marks: { note: "Notiz", hi: "Hervorhebung" } }]) {
    const { state } = open(doc, NOTE, view);
    for (let from = lo; from < hi; from++) {
      for (const [back, a] of /** @type {[boolean, number][]} */ ([[true, from - 1], [false, from]])) {
        const next = edit(state, from, { from: a, to: a + 1 }, back ? "delete.backward" : "delete.forward").sliceDoc();
        assert.equal(count(next), count(doc), `key at ${from}: ${next}`);
      }
      for (let to = from + 1; to < hi; to += 3) {
        const selected = state.update({ selection: EditorSelection.range(from, to), filter: false }).state;
        for (const [userEvent, insert] of [["delete.selection", ""], ["input.type", "x"]]) {
          const next = selected.update({ changes: { from, to, insert }, userEvent }).state.sliceDoc();
          tried++;
          if (count(next) !== count(doc) && !/<w /.test(doc.slice(from, to)) && doc.slice(from, to).includes("top")) continue;
          assert.equal(count(next), count(doc), `${userEvent} over ${doc.slice(from, to)}`);
          assert.doesNotMatch(next, /<note[^>]*><\/note>/, `${userEvent} over ${doc.slice(from, to)}`);
        }
      }
    }
    const k = doc.indexOf("k</w>");
    assert.equal(lines(edit(state, k, { from: k - 1, to: k }, "delete.backward").sliceDoc()), 1, "the line break inside a word is taken by the key beside it");
  }
  assert.ok(tried > 1000);
});

test("TC-EDT-18 letters of an element of words.keep that the text view draws as a block belong to the word around it", () => {
  assert.ok(slots.textView.blocks.includes("note"));
  const { state } = open(HELD, NOTE);
  const d = HELD.indexOf(">d<") + 1;
  assert.equal(edit(state, d + 1, { from: d + 1, insert: "e" }, "input.type").sliceDoc(), HELD.replace(">d<", ">de<").replace('orig="dem"', 'orig="deem"'));
  assert.equal(state.update({ selection: EditorSelection.range(d, d + 1), filter: false }).state.update({ changes: { from: d, to: d + 1, insert: "t" }, userEvent: "input.type" }).state.sliceDoc(), HELD.replace(">d<", ">t<").replace('orig="dem"', 'orig="tem"'));
  // A note beside the words stays outside every word.
  const beside = body('<w xml:id="w1">ab</w><note>cd <w xml:id="w2">ef</w></note>');
  const c = beside.indexOf("cd");
  assert.equal(edit(open(beside, NOTE).state, c, { from: c, insert: "x" }, "input.type").sliceDoc(), beside);
});

test("TC-EDT-18 typing over a selected word that holds a kept element names that element, also where the browser reports only the drawn text as replaced", async () => {
  const from = HELD.indexOf('<w xml:id="w2"');
  const to = HELD.indexOf("</w>", from) + 4;
  const d = HELD.indexOf(">d<") + 1;
  for (const end of [to - 4, HELD.indexOf(">tor<") + 1]) {
    const selected = open(HELD, NOTE).state.update({ selection: EditorSelection.range(from, to), filter: false }).state;
    assert.equal(selected.update({ changes: { from: d, to: end, insert: "x" }, userEvent: "input.type" }).state.sliceDoc(), HELD);
    await settled();
    assert.match(refusals.at(-1) ?? "", /„dem“ enthält/);
  }
});

test("TC-EDT-18 typing over selected words writes over them alone, also where the browser reports the space and the tags behind them as replaced", () => {
  const at = (/** @type {string} */ s) => INDENTED.indexOf(s);
  const typed = (/** @type {[number, number]} */ [from, to], /** @type {any} */ changes, userEvent = "input.type") =>
    open(INDENTED, NOTE).state.update({ selection: EditorSelection.range(from, to), filter: false }).state.update({ changes, userEvent }).state.sliceDoc();
  const first = /** @type {[number, number]} */ ([at("<w "), at("</w>") + 4]);
  const text = INDENTED.slice(INDENTED.indexOf(">", first[0]) + 1, first[1] - 4);
  const behind = INDENTED.indexOf(">", INDENTED.indexOf("<w ", first[1])) + 1;
  const wanted = INDENTED.replace(`>${text}</w>`, ">x</w>").replace(`orig="${text}"`, 'orig="x"');
  assert.notEqual(wanted, INDENTED);
  const start = INDENTED.indexOf(">", first[0]) + 1;
  assert.equal(typed(first, { from: start, to: behind, insert: "x" }), wanted);
  assert.equal(typed(first, { from: first[0], to: first[1], insert: "x" }), wanted);
  // A change that reaches the letters of the next word was not meant for the selected one alone and stays refused.
  assert.equal(typed(first, { from: start, to: at("z</hi>") + 1, insert: "x" }), INDENTED);
});

/** What a browser reports for typing over a selection: the smallest difference between the source and what it left, as the editor component reads it. @param {string} old @param {string} now */
function difference(old, now) {
  let from = 0;
  while (from < Math.min(old.length, now.length) && old[from] === now[from]) from++;
  let toA = old.length;
  let toB = now.length;
  while (toA > 0 && toB > 0 && old[toA - 1] === now[toB - 1]) toA--, toB--;
  if (toA < from && old.length < now.length) [toA, toB] = [from, from + toB - toA];
  else if (toB < from) [toA, toB] = [from + toA - toB, from];
  return { from, to: toA, insert: now.slice(from, toB) };
}

test("TC-EDT-18 typing over a selected word writes what was typed, also where it begins, ends or agrees with the word or the next one and the browser reports only the difference", async () => {
  const cases = /** @type {[string, string, string][]} */ ([
    ["haus", "hof", "h"], ["haus", "hof", "s"], ["haus", "hof", "hs"], ["haus", "hof", "haus"], ["haus", "hof", "hausx"], ["haus", "hof", "xhaus"], ["haus", "hof", "hhaus"], ["haus", "hof", "x"],
    ["haus", "aus", "h"], ["haus", "haus", "h"], ["haus", "haus", "haus"], ["aha", "ahaha", "a"], ["h", "h", "h"], ["haus", "hof", "<"], ["haus", "hof", ">"], ["haus", "hof", "&"], ["a&amp;b", "hof", "a"], ["a&amp;b", "hof", "a&"],
    ["\u{1f600}", "hof", "\u{1f603}"],
  ]);
  for (const [word, next, typed] of cases) {
    const source = body(`\n  <w xml:id="w1" orig="${word}">${word}</w>\n  <w xml:id="w2" orig="${next}">${next}</w>\n`);
    const from = source.indexOf("<w ");
    const to = source.indexOf("</w>") + 4;
    const text = source.indexOf(`>${word}<`) + 1;
    const behind = source.indexOf(">", source.indexOf("<w ", to)) + 1;
    // The browser removes the drawn word, with or without its first tag and with the space and the tags behind it.
    for (const [a, b] of [[text, behind], [text, to], [text, to - 4], [from, behind]]) {
      const selected = open(source, NOTE).state.update({ selection: EditorSelection.range(from, to), filter: false }).state;
      const left = source.slice(0, a) + typed + source.slice(b);
      if (left === source) continue;
      const change = difference(source, left);
      const after = selected.update({ changes: change, userEvent: "input.type" }).state;
      const written = typed.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
      const got = after.sliceDoc();
      const at = `${word} | ${next} | ${typed} | ${a - from},${b - from}`;
      assert.equal(/<w xml:id="w1" orig="[^"]*">([^]*?)<\/w>/.exec(got)?.[1].replace("&gt;", ">"), written.replace("&gt;", ">"), at);
      assert.equal(/orig="([^"]*)"/.exec(got)?.[1].replace("&gt;", ">"), written.replace("&gt;", ">"), at);
      assert.equal(got.slice(got.indexOf("</w>")), source.slice(source.indexOf("</w>")), at);
      assert.equal(after.selection.main.head, got.indexOf("</w>"), at);
      await settled();
      assert.deepEqual(refusals, [], at);
      assert.equal(undo(after).sliceDoc(), source, at);
    }
  }
});

test("TC-EDT-18 a deletion the browser reports as typing stays a deletion", async () => {
  const from = HELD.indexOf('<w xml:id="w1"');
  const to = HELD.indexOf("</w>") + 4;
  const text = HELD.indexOf(">vor<") + 1;
  const selected = open(HELD, NOTE).state.update({ selection: EditorSelection.range(from, to), filter: false }).state;
  assert.equal(selected.update({ changes: { from: text, to: text + 3 }, userEvent: "input.type" }).state.sliceDoc(), HELD, "a word keeps a letter");
  await settled();
  assert.equal(refusals.length, 1);
});

test("TC-EDT-18 a kept element is not emptied where a comment or a value beside its text holds >, and a CDATA section counts as its text", async () => {
  const held = (/** @type {string} */ inside, /** @type {string} */ part) => {
    const doc = body(`<w>a<note>${inside}</note>b</w> <w>y</w>`);
    const from = doc.indexOf(`${part}</`) < 0 ? doc.indexOf(`${part}<!`) : doc.indexOf(`${part}</`);
    const picked = open(doc, { keep: ["note"], readings: [] }).state.update({ selection: EditorSelection.range(from, from + part.length), filter: false }).state;
    return [doc, picked.update({ changes: { from, to: from + part.length }, userEvent: "delete.selection" }).state.sliceDoc()];
  };
  for (const inside of ["<!-- a > b -->x", "<hi rend='a>b'>x</hi>", "<hi>x</hi>", "<?p a > b?>x"]) {
    const [doc, after] = held(inside, "x");
    assert.equal(after, doc, inside);
    await settled();
    assert.match(refusals.join(), /bliebe ohne Text/, inside);
  }
  const [doc, after] = held("x<![CDATA[q]]>", "x");
  assert.equal(after, doc.replace("x<![", "<!["));
});

test("TC-EDT-18 without words.keep the line break alone is kept: letters selected across it stay, and the key beside it still takes it", async () => {
  const doc = body('<w xml:id="w1" orig="vorher">vor<lb/>her</w> <w xml:id="w2">x</w>');
  const { state } = open(doc, { keep: undefined, readings: ["orig"] });
  const from = doc.indexOf("r<lb/>h");
  const picked = state.update({ selection: EditorSelection.range(from, from + 7), filter: false }).state;
  assert.equal(picked.update({ changes: { from, to: from + 7 }, userEvent: "delete.selection" }).state.sliceDoc(), doc);
  await settled();
  assert.match(refusals.join(), /Zeilenumbruch/);
  const h = doc.indexOf("her</w>");
  assert.equal(edit(state, h, { from: h - 1, to: h }, "delete.backward").sliceDoc(), doc.replace("<lb/>", ""));
});

test("TC-EDT-18 a refusal names a kept element by the label of the edition, else by its element name, and never as a mark", async () => {
  const said = async (/** @type {any} */ view) => {
    const from = HELD.indexOf('<w xml:id="w2"');
    const to = HELD.indexOf(' <w xml:id="w3"');
    const { state } = open(HELD, NOTE, view);
    const picked = state.update({ selection: EditorSelection.range(from, to), filter: false }).state;
    picked.update({ changes: { from, to }, userEvent: "delete.selection" }).state;
    picked.update({ changes: { from, to, insert: "x" }, userEvent: "input.type" }).state;
    const em = HELD.indexOf("em</w>");
    space(state, em);
    const d = HELD.indexOf(">d<") + 1;
    state.update({ selection: EditorSelection.range(d, d + 1), filter: false }).state.update({ changes: { from: d, to: d + 1 }, userEvent: "delete.selection" }).state;
    state.update({ selection: EditorSelection.range(em, em + 2), filter: false }).state.update({ changes: { from: em, to: em + 2 }, userEvent: "delete.selection" }).state;
    await settled();
    assert.equal(refusals.length, 5);
    return refusals.map((m) => m);
  };
  for (const m of await said({ marks: null })) assert.match(m, /„note“/);
  for (const m of await said({ marks: { note: "Notiz" } })) assert.match(m, /„Notiz“/);
  const titleOf = (/** @type {string} */ name, /** @type {string} */ attrs) => (name === "note" && attrs.includes('type="hint"') ? "Hinweis" : "");
  for (const m of await said({ marks: null, titleOf })) assert.match(m, /„Hinweis“/);
});

test("TC-EDT-18 joining a word that holds an element of words.keep carries the element along", () => {
  const { state } = open(HELD, NOTE);
  assert.equal(backspaceBefore(state, HELD.indexOf('<w xml:id="w2"')).sliceDoc(), body('<w xml:id="w1" orig="vordem">vor<note type="hint">d</note>em</w> <w xml:id="w3" orig="tor">tor</w>'));
  assert.equal(backspaceBefore(state, HELD.indexOf('<w xml:id="w3"')).sliceDoc(), body('<w xml:id="w1" orig="vor">vor</w> <w xml:id="w2" orig="demtor"><note type="hint">d</note>emtor</w>'));
});

// Marks inside a word

const PLAIN = { id: "mark", label: "Mark", key: "m", element: "hi", views: ["xml", "text"], enabled: true };

test("TC-EDT-02 an action declares with where whether it stands around words, inside a word or both, and any other value is refused", () => {
  for (const where of [undefined, "around", "inside", "both"]) assert.equal(actionProblem(where ? { ...PLAIN, where } : PLAIN), "");
  for (const where of ["words", "", true, null]) assert.equal(actionProblem({ ...PLAIN, where }), LABELS["registry.where"].replace("{allowed}", "around, inside, both"));
  assert.equal(actionProblem({ ...PLAIN, where: "inside", wraps: false, attributes: [{ name: "rend" }] }), LABELS["registry.wherePlain"]);
  assert.equal(actionProblem({ ...PLAIN, where: "around", replaces: ["p"], within: "div" }), LABELS["registry.wherePlain"]);
  const [a] = loadActions({ actions: [{ ...PLAIN, where: "both" }] });
  assert.equal(a.refused, "");
  // around whole words, inside a word, and inside through a selection of letters
  const fits = (/** @type {any} */ where) => [standsHere({ ...PLAIN, where }, false), standsHere({ ...PLAIN, where }, true), standsHere({ ...PLAIN, where }, true, true)];
  assert.deepEqual(fits(undefined), [true, true, false], "without where an action is offered as before, and not for selected letters");
  assert.deepEqual(fits("around"), [true, false, false]);
  assert.deepEqual(fits("inside"), [false, true, true]);
  assert.deepEqual(fits("both"), [true, true, true]);
});

const LETTERS = body('<w xml:id="w1" orig="haus" norm="Haus">haus</w> <w xml:id="w2">ho\u0364f</w> <w xml:id="w3">a<hi rend="x">b</hi>c</w>');
/** The state after the letter command of the view. @param {any} tv @param {EditorState} state @param {number} dir @param {number} [times] */
function letters(tv, state, dir, times = 1) {
  let next = state;
  let ran = true;
  for (let i = 0; i < times; i++) ran = tv.selectLetters({ state: next, dispatch: (/** @type {any} */ spec) => { next = next.update(spec).state; } }, dir) && ran;
  return { ran, state: next, text: next.sliceDoc(next.selection.main.from, next.selection.main.to), on: tv.letters(next) };
}
const at = (/** @type {EditorState} */ state, /** @type {number} */ anchor, head = anchor) => state.update({ selection: EditorSelection.range(anchor, head), filter: false }).state;

test("TC-EDT-18 the keyboard selects letters inside one word where an action stands there, and stops at the edge of the word", () => {
  const { tv, state } = open(LETTERS, {}, { letters: () => true });
  const h = LETTERS.indexOf(">haus") + 1;
  const one = letters(tv, at(state, h), 1);
  assert.deepEqual([one.ran, one.text, one.on], [true, "h", true]);
  assert.equal(letters(tv, at(state, h), 1, 9).text, "haus");
  assert.equal(letters(tv, at(state, h + 2), -1).text, "a");
  // From a word selected whole, the letters shrink from its end.
  const whole = at(state, LETTERS.indexOf('<w xml:id="w1"'), LETTERS.indexOf(' <w xml:id="w2"'));
  assert.equal(letters(tv, whole, -1).text, "hau");
  // A letter with the sign above it is one letter.
  const o = LETTERS.indexOf("o\u0364");
  assert.equal(letters(tv, at(state, o), 1).text, "o\u0364");
  assert.equal(letters(tv, at(state, o + 2), -1).text, "o\u0364");
  // At the end of a word the next one begins.
  assert.equal(letters(tv, at(state, h + 4), 1).text, "h");
  // Any other move of the caret ends the selection of letters.
  assert.equal(tv.letters(one.state.update({ selection: { anchor: h + 1 } }).state), false);
});

test("TC-EDT-18 without an action for the inside of a word the letter keys do nothing, and the normal selection still covers whole words", () => {
  const off = open(LETTERS, {});
  const h = LETTERS.indexOf(">haus") + 1;
  assert.equal(letters(off.tv, at(off.state, h), 1).ran, false);
  for (const { state } of [off, open(LETTERS, {}, { letters: () => true })]) {
    const s = state.update({ selection: EditorSelection.range(h + 1, h + 2), userEvent: "select.pointer" }).state.selection.main;
    assert.equal(LETTERS.slice(s.from, s.to), '<w xml:id="w1" orig="haus" norm="Haus">haus</w>');
  }
});

test("TC-EDT-18 letters over two words are widened to whole words, as every other selection", () => {
  const { tv, state } = open(LETTERS, {}, { letters: () => true });
  const h = LETTERS.indexOf(">haus") + 1;
  const o = LETTERS.indexOf("ho\u0364f");
  const drag = (/** @type {number} */ a, /** @type {number} */ b) => state.update({ selection: EditorSelection.range(a, b), userEvent: "select.pointer.letters" }).state;
  const inWord = drag(h + 1, h + 3);
  assert.deepEqual([inWord.sliceDoc(inWord.selection.main.from, inWord.selection.main.to), tv.letters(inWord)], ["au", true]);
  const beyond = drag(h + 1, h + 9);
  assert.equal(beyond.sliceDoc(beyond.selection.main.from, beyond.selection.main.to), "aus", "the space beside the word belongs to no other word");
  for (const both of [drag(h + 1, o + 1), drag(o + 1, h + 1)]) {
    assert.equal(both.sliceDoc(both.selection.main.from, both.selection.main.to), '<w xml:id="w1" orig="haus" norm="Haus">haus</w> <w xml:id="w2">ho\u0364f</w>');
    assert.equal(tv.letters(both), false);
  }
});

test("TC-EDT-18 a mark on letters leaves the attributes of the word, and removing it restores the bytes", () => {
  const { tv, state } = open(LETTERS, {}, { letters: () => true });
  const picked = letters(tv, at(state, LETTERS.indexOf(">haus") + 1), 1).state;
  const { from, to } = picked.selection.main;
  assert.equal(insideWord(picked.doc, from, to, slots.words, VIEW), true);
  const marked = picked.update({ changes: wrapChanges(from, to, tags({ element: "hi", fixed: { rend: "initial" } })), userEvent: "input.app" }).state;
  // The application writes with its own user event, which the view passes.
  const written = picked.update({ changes: wrapChanges(from, to, tags({ element: "hi", fixed: { rend: "initial" } })), userEvent: "app" }).state;
  assert.equal(marked.sliceDoc(), LETTERS, "only the application writes tags");
  assert.equal(written.sliceDoc(), LETTERS.replace(">haus<", '><hi rend="initial">h</hi>aus<'));
  const mark = tv.info(written)?.marks.find((/** @type {any} */ m) => m.attrs.includes("initial"));
  const removal = [{ from: mark.closeFrom, to: mark.closeTo, insert: "" }, { from: mark.openFrom, to: mark.openTo, insert: "" }];
  assert.equal(written.update({ changes: removal, userEvent: "app" }).state.sliceDoc(), LETTERS);
});

test("TC-EDT-18 insideWord tells the letters of one word from whole words and from several", () => {
  const doc = asTextLike(LETTERS);
  const inside = (/** @type {number} */ a, /** @type {number} */ b) => insideWord(doc, a, b, slots.words, VIEW);
  const w1 = LETTERS.indexOf('<w xml:id="w1"');
  const h = LETTERS.indexOf(">haus") + 1;
  assert.equal(inside(h, h + 1), true);
  assert.equal(inside(h, h + 4), true, "every letter of a word, between its tags");
  assert.equal(inside(w1, LETTERS.indexOf(' <w xml:id="w2"')), false);
  assert.equal(inside(w1, LETTERS.indexOf(' <w xml:id="w3"')), false);
});

// The written form of a new element

test("TC-EDT-02 writtenForm.attributeOrder alphabetical orders the attributes of a new element by name, fixed values among them", () => {
  const a = { element: "rs", fixed: { type: "person" } };
  assert.equal(tags(a, { ref: "#a", cert: "low" }).open, '<rs type="person" ref="#a" cert="low">', "as before without the option");
  assert.equal(tags(a, { ref: "#a", cert: "low", "xml:id": "r1" }, "alphabetical").open, '<rs cert="low" ref="#a" type="person" xml:id="r1">');
});

test("TC-EDT-02 under writtenForm.attributeOrder an attribute added to a tag takes its place in the order and moves no other byte", () => {
  const add = (/** @type {string} */ tag, /** @type {any} */ changes) => withAttributes(tag, changes, "alphabetical").tag;
  assert.equal(add(`<rs type='place'  xml:id="r">`, { ref: "a&b" }), `<rs ref="a&amp;b" type='place'  xml:id="r">`);
  assert.equal(add('<rs cert="low">', { ref: "#a" }), '<rs cert="low" ref="#a">');
  assert.equal(add("<rs>", { type: "x", ref: "#a" }), '<rs ref="#a" type="x">');
  assert.equal(add(`<rs type='place' ref="#a">`, { ref: "#b" }), `<rs type='place' ref="#b">`, "an attribute the tag has stays where it is");
  assert.equal(add('<rs ref="#a" type="x">', { ref: null }), '<rs type="x">');
  assert.equal(withAttributes(`<rs type="x">`, { ref: "#a" }).tag, '<rs type="x" ref="#a">', "as before without the option");
  const tag = '<w orig="a" xml:id="w1">';
  const planned = (/** @type {any} */ order) => {
    const { change } = planWordAttributeEdit(tag, 0, "norm", "b", order);
    return tag.slice(0, change?.from) + change?.insert + tag.slice(change?.to);
  };
  assert.equal(planned("alphabetical"), '<w norm="b" orig="a" xml:id="w1">');
  assert.equal(planned(undefined), '<w orig="a" xml:id="w1" norm="b">');
});

const INDENTED = `<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body>
  <p>
    <lb n="1"/>
    <w xml:id="w1">eins</w>
    <w xml:id="w2">
      <hi>z</hi>wei</w>
    <pc>,</pc>
    <w xml:id="w3">drei</w> <w xml:id="w4">vier</w>
    text
    <w xml:id="w5">acht</w>
  </p>
</body></text></TEI>
`;
const OPEN = tags({ element: "rs", fixed: {} }, { ref: "#a" });
/** @param {string} doc @param {string} from @param {string} to the last element of the passage */
function blockOf(doc, from, to) {
  const a = doc.indexOf(from);
  const b = doc.indexOf(to, a) + to.length;
  return { a, b, lines: wordLines(asTextLike(doc), a, b, slots.words, VIEW) };
}
const applied = (/** @type {string} */ doc, /** @type {any[]} */ changes) => EditorState.create({ doc, extensions: [EditorState.lineSeparator.of(doc.includes("\r\n") ? "\r\n" : "\n"), sameLineBreaks] }).update({ changes }).state.sliceDoc();

test("TC-EDT-03 writtenForm.block puts the tags around words on lines of their own with the indentation of the words, and unwrapping restores the bytes", () => {
  for (const eol of ["\n", "\r\n"]) {
    const { a, b, lines } = blockOf(INDENTED, '<w xml:id="w1"', "<pc>,</pc>");
    assert.ok(lines);
    const source = INDENTED.replaceAll("\n", eol);
    const after = applied(source, wrapChanges(a, b, OPEN, undefined, lines));
    const expected = INDENTED.replace('<w xml:id="w1"', '<rs ref="#a">\n    <w xml:id="w1"').replace("<pc>,</pc>", "<pc>,</pc>\n    </rs>").replaceAll("\n", eol);
    assert.equal(after, expected);
    const text = after.replaceAll("\r\n", "\n");
    const open = text.indexOf("<rs");
    const close = text.indexOf("</rs>");
    const removal = [{ from: close, to: close + 5, insert: "" }, { from: open, to: text.indexOf(">", open) + 1, insert: "" }];
    assert.equal(applied(after, unwrapChanges(asTextLike(text), removal)), source);
  }
});

test("TC-EDT-03 writtenForm.block takes the white space around the words of a selection of whole lines out of the element", () => {
  const { lines } = blockOf(INDENTED, '\n    <w xml:id="w1"', "</w>\n");
  assert.deepEqual(lines && INDENTED.slice(lines.from, lines.to), '<w xml:id="w1">eins</w>');
});

test("TC-EDT-03 writtenForm.block gives the tags lines of their own around a punctuation mark alone as well", () => {
  const { a, b, lines } = blockOf(INDENTED, "<pc>,</pc>", "</pc>");
  assert.equal(applied(INDENTED, wrapChanges(a, b, OPEN, undefined, lines)), INDENTED.replace("<pc>,</pc>", '<rs ref="#a">\n    <pc>,</pc>\n    </rs>'));
});

test("TC-EDT-03 the tags stay inline where the words share a line with something else, where other text is wrapped and where a marker is replaced", () => {
  assert.equal(blockOf(INDENTED, '<w xml:id="w3"', "drei</w>").lines, null, "another word follows on the line");
  assert.equal(blockOf(INDENTED, '<w xml:id="w4"', "vier</w>").lines, null, "another word stands before it");
  assert.equal(blockOf(INDENTED, '<w xml:id="w3"', "acht</w>").lines, null, "text outside words");
  assert.equal(blockOf(INDENTED, '<hi>z', "</hi>").lines, null, "part of a word");
  assert.equal(blockOf(INDENTED, 'text', "text").lines, null);
  const { a, b, lines } = blockOf(INDENTED, '<w xml:id="w1"', "eins</w>");
  assert.deepEqual(wrapChanges(a, b, OPEN, [2, b - a - 2], lines), wrapChanges(a, b, OPEN, [2, b - a - 2]));
});

test("TC-EDT-03 unwrapping takes the lines of the tags only where they are what the block form writes", () => {
  const same = (/** @type {string} */ text) => {
    const open = text.indexOf("<rs>");
    const close = text.indexOf("</rs>");
    const removal = [{ from: close, to: close + 5, insert: "" }, { from: open, to: open + 4, insert: "" }];
    assert.deepEqual(unwrapChanges(asTextLike(text), removal), removal, text);
  };
  same("  <rs><w>a</w></rs>\n");
  same("  <rs>\n    <w>a</w>\n  </rs>\n");
  same("  <w>x</w> <rs>\n  <w>a</w>\n  </rs>\n");
  same("  <rs>\n  <w>a</w></rs>\n");
  same("  <rs>\n  </rs>\n");
  // The end tag does not end its line, so its line break is the only space between two words.
  same("  <rs>\n  <w>a</w>\n  </rs><w>b</w>\n");
  same("  <rs>\n  <w>a</w>\n  </rs><!-- c -->\n");
  same("  <rs>\n  text\n  </rs>more");
  const spaced = "  <rs>\n  <w>a</w>\n  </rs>  \n  <w>b</w>\n";
  const removal = [{ from: spaced.indexOf("</rs>"), to: spaced.indexOf("</rs>") + 5, insert: "" }, { from: 2, to: 6, insert: "" }];
  assert.equal(applied(spaced, unwrapChanges(asTextLike(spaced), removal)), "  <w>a</w>  \n  <w>b</w>\n");
});

test("TC-EDT-03 a finding that stood in the document before the tags took lines of their own counts as no new one, and a finding about the new element does", () => {
  const { a, b, lines } = blockOf(INDENTED, '<w xml:id="w1"', "<pc>,</pc>");
  const added = addedLines(INDENTED, wrapChanges(a, b, OPEN, undefined, lines));
  assert.deepEqual(added, [{ line: 4, count: 1 }, { line: 7, count: 1 }]);
  const finding = (/** @type {number} */ line, message = "old") => /** @type {any} */ ({ line, message });
  const before = [3, 4, 5, 7, 8, 10].map((n) => finding(n));
  const after = [3, 5, 6, 8, 10, 12].map((n) => finding(n));
  assert.deepEqual(addedFindings(before, after, added), []);
  assert.deepEqual(addedFindings(before, [...after, finding(4, "rs")], added), [finding(4, "rs")]);
  assert.equal(addedFindings(before, after).length > 0, true, "without the added lines the old findings would count as new");
});

test("the edition check admits writtenForm, refuses an unknown order, and refuses the block form without a word model", () => {
  const with_ = (/** @type {any} */ writtenForm, words = /** @type {any} */ ({ element: "w" })) => checkEdition({ name: "x", writtenForm, ...(words ? { words } : {}) }, SCHEMA).map((p) => p.slot);
  assert.deepEqual(with_({ attributeOrder: "alphabetical", block: true }), []);
  assert.deepEqual(with_({ attributeOrder: "alphabetical" }, null), []);
  assert.deepEqual(with_({ attributeOrder: "reverse" }), ["writtenForm.attributeOrder"]);
  assert.deepEqual(with_({ block: true }, null), ["writtenForm.block"]);
});

// Marks that depend on an attribute

const SHAPES = { marks: { persName: "Person", hi: { label: "Hervorhebung", attribute: "rend", except: ["ligature", "kerned"] } } };
const SHAPED = body(
  '<w xml:id="w1"><hi rend="large">h</hi>aus</w> <w xml:id="w2">a<hi rend="ligature">be</hi>r</w> <w xml:id="w3"><hi rend="large red">d<hi rend="ligature">ie</hi>s</hi>e</w> <w xml:id="w4">j<hi>e</hi><hi rend="kerned ligature">tz</hi>t</w> <persName><w xml:id="w5">karl</w></persName>',
);
/** The marks the view draws, as their element and text. @param {any} tv @param {EditorState} state */
const drawnMarks = (tv, state) => tv.info(state).marks.map((/** @type {any} */ m) => `${m.name}:${state.sliceDoc(m.openTo, m.closeFrom).replace(/<[^>]*>/g, "")}`);

test("TC-EDT-05 a mark of textView.marks may except values of an attribute, and the others are drawn with that value for the stylesheet", () => {
  const { tv, state } = open(SHAPED, {}, SHAPES);
  assert.deepEqual(drawnMarks(tv, state), ["hi:h", "hi:dies", "hi:e", "persName:karl"]);
  /** @type {any[]} */
  const shown = [];
  for (const source of state.facet(EditorView.decorations)) {
    const set = /** @type {any} */ (typeof source === "function" ? null : source);
    set?.between(0, SHAPED.length, (/** @type {number} */ from, /** @type {number} */ to, /** @type {any} */ d) => { if (/tv-mark/.test(d.spec.class ?? "")) shown.push([SHAPED.slice(from, to).replace(/<[^>]*>/g, ""), d.spec.attributes["data-value"]]); });
  }
  assert.deepEqual(shown.sort(), [["dies", "large red"], ["e", ""], ["h", "large"], ["karl", undefined]]);
  assert.equal(markName(/** @type {any} */ (SHAPES), "hi"), "Hervorhebung");
  assert.equal(markName(/** @type {any} */ (SHAPES), "persName"), "Person");
  const view = /** @type {any} */ ({ ...slots.textView, ...SHAPES });
  assert.deepEqual([isMark(view, "hi", ' rend="ligature"'), isMark(view, "hi", ' rend="large"'), isMark(view, "hi", ""), isMark(view, "persName", "")], [false, true, true, true]);
});

test("TC-EDT-05 a mark that names an attribute and excepts no value draws every element", () => {
  const all = { marks: { hi: { label: "Hervorhebung", attribute: "rend" } } };
  const { tv, state } = open(SHAPED, {}, all);
  assert.deepEqual(drawnMarks(tv, state).filter((m) => m.startsWith("hi:")), ["hi:h", "hi:be", "hi:ie", "hi:dies", "hi:e", "hi:tz"]);
  assert.deepEqual(checkEdition({ name: "x", textView: all }, SCHEMA), []);
});

test("TC-EDT-05 an edit inside words keeps the excepted and the drawn marks apart, and a changed value draws or hides the mark", () => {
  const { tv, state } = open(SHAPED, {}, SHAPES);
  const typed = edit(state, SHAPED.indexOf("ie</hi>") + 1, { from: SHAPED.indexOf("ie</hi>") + 1, insert: "x" }, "input.type");
  assert.deepEqual(drawnMarks(tv, typed), ["hi:h", "hi:dixes", "hi:e", "persName:karl"]);
  const at = SHAPED.indexOf("ligature");
  const changed = state.update({ changes: { from: at, to: at + 8, insert: "red" }, userEvent: "app" }).state;
  assert.deepEqual(drawnMarks(tv, changed), ["hi:h", "hi:be", "hi:dies", "hi:e", "persName:karl"]);
});

test("TC-EDT-05 an element whose value the marks except keeps its attributes in the menu, and a drawn one has its card", () => {
  const actions = loadActions({ actions: [{ ...PLAIN, attributes: [{ name: "rend" }] }] });
  const view = /** @type {any} */ ({ ...slots.textView, ...SHAPES });
  const always = (/** @type {string} */ name, /** @type {string | undefined} */ attrs) => isMark(view, name, attrs) && (attrs !== undefined || typeof view.marks[name] !== "object");
  const found = (/** @type {string} */ s) => elementsAround(SHAPED, SHAPED.indexOf(s) + 1, SHAPED.indexOf(s) + 1, actions, always).map((x) => x.attrs.rend);
  assert.deepEqual(found("be</hi>"), ["ligature"]);
  assert.deepEqual(found(">h</hi>"), []);
});

test("the edition check admits a mark with excepted values and refuses one without its attribute", () => {
  const with_ = (/** @type {any} */ hi) => checkEdition({ name: "x", textView: { marks: { persName: "Person", hi } } }, SCHEMA).map((p) => p.slot);
  assert.deepEqual(with_(SHAPES.marks.hi), []);
  assert.deepEqual(with_({ label: "x", except: ["y"] }), ["textView.marks.hi.attribute"]);
  assert.deepEqual(with_(3), ["textView.marks.hi"]);
});

// What a split cannot know or keep

test("TC-EDT-18 a split without the indices other files reserve names the identifier it gave and why nobody knows whether it is free, and a join gives none", async () => {
  const doc = body('<w xml:id="w1">abend</w> <w xml:id="w2">rot</w>');
  const at = doc.indexOf(">abend") + 3;
  const why = "Zu diesem Dokument wurde keine Datei reserved.json gelesen.";
  const without = open(doc, {}, { reserved: () => ({ value: null, why }) });
  const split = space(without.state, at);
  assert.match(split.sliceDoc(), /<w xml:id="w3">end<\/w>/);
  await settled();
  assert.equal(notes.length, 1);
  assert.ok(notes[0].includes("w3") && notes[0].includes(why), notes[0]);

  assert.equal(space(open(doc, {}, { reserved: () => ({ value: { w: 9 }, why: "" }) }).state, at).sliceDoc().includes('xml:id="w9"'), true);
  await settled();
  assert.deepEqual(notes, [], "with the indices read nothing is in doubt");

  const joined = backspaceBefore(open(doc, {}, { reserved: () => ({ value: null, why }) }).state, doc.indexOf('<w xml:id="w2"'));
  assert.equal(joined.sliceDoc(), body('<w xml:id="w1">abendrot</w>'));
  await settled();
  assert.deepEqual(notes, [], "the joined word keeps the identifier of the first, so none is given out");
});

test("TC-EDT-18 a split that resets a diverging attribute names the value it gave up and the two words to check", async () => {
  const doc = body('<w xml:id="w1" norm="Straße">ſtraze</w>');
  const at = doc.indexOf(">ſtraze") + 2;
  assert.equal(space(open(doc, { readings: [], splitReset: ["norm"] }).state, at).sliceDoc(), body('<w xml:id="w1" norm="ſ">ſ</w> <w xml:id="w2" norm="traze">traze</w>'));
  await settled();
  assert.equal(notes.length, 1);
  for (const word of ["norm „Straße“", "„ſ“", "„traze“"]) assert.ok(notes[0].includes(word), notes[0]);
  const same = body('<w xml:id="w1" norm="abend">abend</w>');
  space(open(same, { readings: [], splitReset: ["norm"] }).state, same.indexOf(">abend") + 3);
  await settled();
  assert.deepEqual(notes, [], "a value that equalled the text is divided with it");
});

// Words at which a passage of another file ends

const TIED = { passageAnchor: "anchor", pointedFrom: (/** @type {string} */ id) => ({ w2: ["bilder.xml"], a2: ["apparat.xml"] })[id] ?? [] };

test("TC-EDT-18 a word at which a passage of another file ends is deleted, changed or divided with a note naming the word and the file, once while typing in it", async () => {
  const doc = body('<w xml:id="w1">vor</w> <w xml:id="w2">abend</w> <w xml:id="w3">rot</w> <w xml:id="w4">tag</w>');
  const word = doc.indexOf(">abend") + 1;
  const { state } = open(doc, {}, TIED);
  const picked = state.update({ selection: EditorSelection.range(word, word + 5) }).state.update({ changes: { from: word, to: word + 5 }, userEvent: "delete.selection" }).state;
  assert.equal(picked.sliceDoc().includes("w2"), false);
  await settled();
  assert.equal(notes.length, 1);
  assert.ok(notes[0].includes("„abend“") && notes[0].includes("bilder.xml"), notes[0]);

  const typed = open(doc, {}, TIED);
  const once = edit(typed.state, word + 5, { from: word + 5, insert: "s" }, "input.type");
  edit(once, word + 6, { from: word + 6, insert: "t" }, "input.type");
  await settled();
  assert.equal(notes.length, 1, "one note for the word, not one for each letter");
  assert.ok(notes[0].includes("„abend“") && notes[0].includes("bilder.xml"), notes[0]);

  space(open(doc, {}, TIED).state, word + 2);
  await settled();
  assert.ok(notes.length === 1 && notes[0].includes("bilder.xml"), String(notes));

  const free = doc.indexOf(">tag") + 1;
  edit(open(doc, {}, TIED).state, free, { from: free, insert: "s" }, "input.type");
  await settled();
  assert.deepEqual(notes, []);
});

test("TC-EDT-18 a word beside the anchor at which a passage of another file ends is changed with the note, and a word further on is not", async () => {
  const doc = body('<w xml:id="w1">vor</w> <w xml:id="w5">abend</w><anchor xml:id="a2"/> <w xml:id="w3">rot</w> <w xml:id="w4">tag</w>');
  const at = doc.indexOf(">abend") + 3;
  edit(open(doc, {}, TIED).state, at, { from: at, insert: "s" }, "input.type");
  await settled();
  assert.ok(notes.length === 1 && notes[0].includes("apparat.xml"), String(notes));
  const far = doc.indexOf(">tag") + 1;
  edit(open(doc, {}, TIED).state, far, { from: far, insert: "s" }, "input.type");
  await settled();
  assert.deepEqual(notes, []);
});

test("TC-EDT-18 only letters typed on in the same word leave out the note: another word at the same anchor, a deletion repeated after undo and a split after typing say it", async () => {
  const doc = body('<w xml:id="w1">vor</w> <w>abend</w><anchor xml:id="a2"/><w>rot</w> <w xml:id="w4">tag</w>');
  const at = doc.indexOf(">abend") + 3;
  const typed = edit(open(doc, {}, TIED).state, at, { from: at, insert: "s" }, "input.type");
  const next = typed.sliceDoc().indexOf(">rot") + 2;
  edit(typed, next, { from: next, insert: "s" }, "input.type");
  await settled();
  assert.equal(notes.length, 2, String(notes));
  assert.ok(notes[1].includes("„rot“"), notes[1]);

  const second = edit(open(doc, {}, TIED).state, at, { from: at, insert: "s" }, "input.type");
  space(second, at + 1);
  await settled();
  assert.equal(notes.length, 2, "the split after typing");

  const word = doc.indexOf(">abend") + 1;
  const { state } = open(doc, {}, TIED);
  const gone = (/** @type {EditorState} */ s) => s.update({ selection: EditorSelection.range(word, word + 5) }).state.update({ changes: { from: word, to: word + 5 }, userEvent: "delete.selection" }).state;
  gone(undo(gone(state)));
  await settled();
  assert.equal(notes.length, 2, "the deletion after undo");

  const again = open(doc, {}, TIED).state;
  const first = edit(again, at, { from: at, insert: "s" }, "input.type");
  edit(undo(first), at, { from: at, insert: "s" }, "input.type");
  await settled();
  assert.equal(notes.length, 2, "typing after undo");
});

test("TC-EDT-18 letters typed after a split say that they were typed, so their note joins the one that stands, and a join without a note ends it", async () => {
  const doc = body('<w xml:id="w1">vor</w> <w>abend</w><anchor xml:id="a2"/>');
  const at = doc.indexOf(">abend") + 3;
  const divided = space(open(doc, {}, TIED).state, at);
  await settled();
  assert.equal(place.letters, false);
  const later = divided.sliceDoc().indexOf(">end<") + 2;
  edit(divided, later, { from: later, insert: "s" }, "input.type");
  await settled();
  assert.equal(place.letters, true);

  const plain = open(body("<w>vor</w> <w>abend</w>"), {}).state;
  ended = 0;
  backspaceBefore(plain, plain.sliceDoc().indexOf("<w>abend"));
  await settled();
  assert.deepEqual([notes, ended], [[], 1]);
});

test("TC-EDT-18 the anchor of a passage in the next paragraph belongs to no word before it", async () => {
  const doc = body('<w xml:id="w1">vor</w> <w xml:id="w5">abend</w></p><p><anchor xml:id="a2"/><w xml:id="w3">rot</w>');
  for (const [word, count] of /** @type {[string, number][]} */ ([["abend", 0], ["rot", 1]])) {
    const at = doc.indexOf(`>${word}`) + 2;
    edit(open(doc, {}, TIED).state, at, { from: at, insert: "s" }, "input.type");
    await settled();
    assert.equal(notes.length, count, word);
  }
});

test("TC-EDT-18 a replacement of all hits that leaves hidden ones out names them and the passages of other files in one note", async () => {
  const doc = body('<w xml:id="w1" n="abend">vor</w> <w xml:id="w2">abend</w>');
  const hits = [...doc.matchAll(/abend/g)].map((m) => ({ from: m.index, to: m.index + 5, insert: "morgen" }));
  const { state } = open(doc, {}, TIED);
  assert.equal(state.update({ changes: hits, userEvent: "input.replace.all" }).state.sliceDoc(), doc.replace(">abend<", ">morgen<"));
  await settled();
  assert.equal(notes.length, 1, String(notes));
  assert.ok(notes[0].includes("bilder.xml") && notes[0].includes("1"), notes[0]);
});

test("TC-EDT-18 a join that would drop an identifier another file points to is refused with the name of the file", async () => {
  const doc = body('<w xml:id="w1">vor</w> <w xml:id="w2">abend</w> <w xml:id="w3">rot</w>');
  const { state } = open(doc, {}, TIED);
  assert.equal(backspaceBefore(state, doc.indexOf('<w xml:id="w2"')).sliceDoc(), doc);
  await settled();
  assert.ok(refusals.length === 1 && refusals[0].includes("w2") && refusals[0].includes("bilder.xml"), String(refusals));
});
