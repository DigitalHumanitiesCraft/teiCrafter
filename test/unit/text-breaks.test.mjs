// What a correction of letters in the text view does to markup it does not
// show as such: a line break tied to the image or to a pointer stays, a mark
// the edition draws as plain text ends with its letters, and a passage of
// another file is named only at the words it covers. Every text is made up.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { companionOf, bordersPassage } from "../../docs/core/js/companions.js";
import { withDefaults } from "../../docs/core/js/edition-check.js";
import { sameLineBreaks } from "../../docs/core/js/editor.js";
import { textView } from "../../docs/core/js/textview.js";
import { EditorSelection, EditorState, history, historyKeymap, keymap } from "../../docs/core/vendor/codemirror/codemirror.js";
import comments from "../editions/comments/edition/edition.js";
import edition from "../editions/words/edition/edition.js";

const slots = withDefaults(edition);
/** @type {string[]} */
const refusals = [];
/** @type {string[]} */
const notes = [];
const hooks = {
  openWork: () => [],
  onRefuse: (/** @type {string} */ m) => refusals.push(m),
  onNote: (/** @type {string} */ m) => m && notes.push(m),
  onPage: () => {},
  onMarkKey: () => {},
};
const settled = () => new Promise((resolve) => queueMicrotask(() => resolve(undefined)));
const body = (/** @type {string} */ content) => `<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body><p>${content}</p></body></text></TEI>\n`;

/** A state in the text view. @param {string} doc @param {any} [view] @param {"lines" | "flow"} [layout] */
function open(doc, view = {}, layout = "lines") {
  refusals.length = 0;
  notes.length = 0;
  const tv = textView({ ...slots.textView, columnBreak: "cb", words: slots.words, ...view }, hooks, layout);
  return EditorState.create({ doc, extensions: [sameLineBreaks, history(), tv.extension] });
}
const caretTo = (/** @type {EditorState} */ state, /** @type {number} */ at) => state.update({ selection: EditorSelection.cursor(at), filter: false }).state;
/** Presses a key as the page does: the first binding that takes it, else the change the browser would report. @param {EditorState} state @param {string} key */
function press(state, key) {
  let next = state;
  const view = { state, dispatch: (/** @type {any} */ ...specs) => { next = specs[0]?.state ?? state.update(...specs).state; } };
  for (const b of state.facet(keymap).flat()) if (b.key === key && b.run?.(/** @type {any} */ (view))) return next;
  const at = state.selection.main.head;
  const back = key === "Backspace";
  return state.update({ changes: { from: back ? at - 1 : at, to: back ? at : at + 1 }, userEvent: back ? "delete.backward" : "delete.forward" }).state;
}
const picked = (/** @type {EditorState} */ state, /** @type {number} */ from, /** @type {number} */ to) => state.update({ selection: EditorSelection.range(from, to), filter: false }).state;
const over = (/** @type {EditorState} */ state, /** @type {number} */ from, /** @type {number} */ to, insert = "", userEvent = insert ? "input.type" : "delete.selection") =>
  picked(state, from, to).update({ changes: { from, to, insert }, userEvent }).state;
const type = (/** @type {EditorState} */ state, /** @type {number} */ at, /** @type {string} */ insert) => caretTo(state, at).update({ changes: { from: at, insert }, selection: EditorSelection.cursor(at + insert.length), userEvent: "input.type" }).state;
const UNDO = /** @type {(view: any) => boolean} */ (historyKeymap.find((b) => b.key === "Mod-z")?.run);
function undo(/** @type {EditorState} */ state) {
  let next = state;
  UNDO({ state, dispatch: (/** @type {any} */ tr) => { next = tr.state; } });
  return next;
}
const breaks = (/** @type {string} */ s) => (s.match(/<[lpc]b\b[^>]*>/g) ?? []).join("");

const LINES = body(`
  <lb facs="#z1" xml:id="l1"/><w>alt</w> <w>haus</w>
  <lb facs="#z2" xml:id="l2"/><w>am</w> <w>see</w><pc>.</pc>
  <lb facs="#z3" xml:id="l3"/><w>dort</w>
`);

test("TC-EDT-18 Delete behind the last word of a line and Backspace before the first one of the next leave a line break tied to the image, and the status says so", async () => {
  const last = LINES.indexOf(" <w>haus</w>");
  const deleted = over(open(LINES), last + 1, last + " <w>haus</w>".length);
  assert.equal(deleted.sliceDoc(), LINES.replace(" <w>haus</w>", ""));
  await settled();
  assert.equal(deleted.selection.main.head, LINES.indexOf("</w>") + 4);
  for (const state of [deleted, caretTo(open(deleted.sliceDoc()), deleted.selection.main.head)]) {
    refusals.length = 0;
    assert.equal(press(state, "Delete").sliceDoc(), deleted.sliceDoc());
    await settled();
    assert.match(refusals.join(), /Die Zeile der Handschrift bleibt/);
  }
  const mark = LINES.indexOf("</pc>");
  for (const at of [mark, mark + 5]) {
    assert.equal(press(caretTo(open(LINES), at), "Delete").sliceDoc(), LINES, `Delete behind a sign at ${at}`);
    await settled();
    assert.match(refusals.join(), /Die Zeile der Handschrift bleibt/);
  }
  const third = LINES.indexOf("<w>dort");
  for (const at of [third, LINES.indexOf('<lb facs="#z3"')]) {
    const after = press(caretTo(open(LINES), at), "Backspace").sliceDoc();
    assert.equal(breaks(after), breaks(LINES), `Backspace at ${at}`);
  }
});

test("TC-EDT-18 no key, deletion, cut or typing over a selection loses a break tied to the image or to a pointer, in any layout, with and without a word model", async () => {
  const plain = body('<pb n="1" facs="#p1"/>\n  <lb facs="#z1"/>alt haus\n  <lb facs="#z2"/>am see<cb facs="#c1"/><lb facs="#z3"/>dort <hi>und</hi><lb facs="#z4"/><lb facs="#z5"/>hier');
  const inside = LINES.replace("<w>haus</w>", '<w>ha<lb facs="#z9"/>us</w>').replace("\n  <lb facs=\"#z3\"", '\n  <cb facs="#c1"/><lb facs="#z6"/><lb facs="#z3"');
  // The same with an end tag for each break and every word on a line of its own.
  const paired = inside.replace(/(<([lc]b)[^>]*)\/>/g, "$1></$2>").replace(/(<\/w>) ?(?=<[wp])/g, "$1\n  ");
  let tried = 0;
  for (const [doc, view] of /** @type {[string, any][]} */ ([[plain, { words: null }], [inside, {}], [paired, {}]])) {
    for (const layout of /** @type {const} */ (["lines", "flow"])) {
      const state = open(doc, view, layout);
      const lines = (/** @type {string} */ s) => (s.match(/<lb /g) ?? []).length;
      const from = doc.indexOf("<p>") + 3;
      const to = doc.indexOf("</p>");
      const cuts = (/** @type {number} */ p) => doc.lastIndexOf("<", p - 1) > doc.lastIndexOf(">", p - 1);
      for (let a = from; a <= to; a++) {
        if (cuts(a)) continue;
        const at = state.update({ selection: EditorSelection.cursor(a) }).state;
        for (const key of ["Backspace", "Delete"]) assert.equal(lines(press(at, key).sliceDoc()), lines(doc), `${layout} ${key} at ${doc.slice(a - 15, a)}|${doc.slice(a, a + 15)}`);
        for (let b = a + 1; b <= to; b++) {
          if (cuts(b)) continue;
          for (const [insert, event] of [["", "delete.selection"], ["", "delete.cut"], ["x", "input.type"]]) {
            tried++;
            const next = over(state, a, b, insert, event).sliceDoc();
            assert.equal(lines(next), lines(doc), `${layout} ${event} over ${doc.slice(a, b)}`);
            if (view.words !== null && doc.slice(a, b).replace(/<[^>]*>/g, "").trim()) assert.equal(breaks(next), breaks(doc), `${layout} ${event} over ${doc.slice(a, b)}`);
          }
        }
      }
    }
  }
  assert.ok(tried > 5000);
  // Without a word model a drawn column break goes with a selection over it, and the status says so.
  notes.length = 0;
  const gone = over(open(plain, { words: null }), plain.indexOf("see"), plain.indexOf("dort") + 2);
  await settled();
  assert.doesNotMatch(gone.sliceDoc(), /<cb/);
  assert.match(gone.sliceDoc(), /<lb facs="#z3"\/>rt/);
  assert.match(notes.join(""), /Spaltenumbruch ist entfernt/);
  // What is typed on stands behind the first letter, not behind the break.
  const typed = over(open(plain, { words: null }), plain.indexOf("us\n"), plain.indexOf("am see") + 2, "x");
  assert.match(type(typed, typed.selection.main.head, "y").sliceDoc(), /alt haxy\n  <lb facs="#z2"\/> see/);
  // Many breaks with identifiers, of which a pointer names one.
  const many = body(Array.from({ length: 60 }, (_, i) => `<lb xml:id="m${i}"/>wort `).join("") + '<ref target="#m31">s</ref>');
  assert.deepEqual(over(open(many, { words: null }), many.indexOf("wort"), many.indexOf(" <ref")).sliceDoc().match(/<lb[^>]*>/g), ['<lb xml:id="m0"/>', '<lb xml:id="m31"/>']);
});

test("TC-EDT-18 removing a line break leaves a space between its words whatever markup stands between them, and undo ends the memory of Enter", () => {
  for (const [from, to] of [
    ['<w>a</w><anchor xml:id="q"/>\n<lb/><w>b</w>', '<w>a</w><anchor xml:id="q"/> <w>b</w>'],
    ["<w>a</w><!-- c -->\n<lb/><w>b</w>", "<w>a</w><!-- c --> <w>b</w>"],
    ['<w>a</w>\n<lb/><anchor xml:id="q"/><w>b</w>', '<w>a</w> <anchor xml:id="q"/><w>b</w>'],
    ["<w>a</w>\n<lb/><hi><w>b</w></hi>", "<w>a</w> <hi><w>b</w></hi>"],
    ["<w>a</w>\n<lb/><pc>.</pc>", "<w>a</w><pc>.</pc>"],
  ]) {
    const doc = body(from);
    const next = press(caretTo(open(doc), doc.indexOf("\n<lb")), "Delete").sliceDoc();
    assert.equal(next, body(to));
  }
  const own = body('<w>a</w><anchor xml:id="q"/> <w>b</w>');
  const entered = press(caretTo(open(own), own.indexOf("b</w>")), "Enter");
  assert.notEqual(entered.sliceDoc(), own);
  assert.equal(press(entered, "Backspace").sliceDoc(), own);
  const kept = body("<w>v</w><lb/><w>b</w>");
  const undone = undo(press(caretTo(open(kept, { enterWrites: "element" }), kept.indexOf("v<") + 1), "Enter"));
  assert.equal(undone.sliceDoc(), kept);
  assert.match(press(caretTo(undone, kept.indexOf("b</w>")), "Backspace").sliceDoc(), /<w>v<lb\/>b<\/w>/);
});

test("TC-EDT-18 a mark drawn as plain text goes when a word in it is deleted, stays where something points to it, and a drawn space parts a place from its edge", async () => {
  const words = body('<hi rend="joined"><w>a</w> <w>b</w> <w>c</w></hi>');
  assert.equal(over(open(words, PLAIN), words.indexOf("<w>b"), words.indexOf("<w>b") + 8).sliceDoc(), body("<w>a</w> <w>c</w>"));
  const free = { ...PLAIN, words: null };
  const named = body('a<hi rend="joined" xml:id="h1">be</hi>r <ref target="#h1">s</ref>');
  const at = named.indexOf("be<");
  notes.length = 0;
  assert.equal(type(open(named, free), at + 1, "x").sliceDoc(), named.replace("be<", "bxe<"));
  assert.equal(over(open(named, free), at, at + 2).sliceDoc(), named.replace("be<", "<"));
  await settled();
  assert.equal(notes.filter((n) => /„be“ bleibt als .*gekennzeichnet/.test(n)).length, 2);
  const spaced = body('a<hi rend="joined"> be </hi>r');
  for (const [place, text] of /** @type {[number, string][]} */ ([[spaced.indexOf("be"), "a xbe r"], [spaced.indexOf("be") + 2, "a bex r"]])) assert.equal(type(open(spaced, free), place, "x").sliceDoc(), body(text));
  // Many changes at once are read in one pass, with the same result as each alone.
  const many = body(Array.from({ length: 40 }, () => 'o<hi rend="joined">be</hi><hi rend="red">be</hi> ').join(""));
  const all = [...many.matchAll(/be/g)].map((m) => ({ from: m.index, to: m.index + 1, insert: "h" }));
  notes.length = 0;
  assert.equal(open(many, free).update({ changes: all, userEvent: "input.replace.all" }).state.sliceDoc(), many.replaceAll('<hi rend="joined">be</hi>', "he").replaceAll("be<", "he<"));
  await settled();
  assert.match(notes.join(""), /37 weitere Stellen/);
});

test("TC-EDT-18 a deletion over the end of a line takes the letters and spaces, keeps the break and its line in the file, and says so", async () => {
  const plain = body('<lb facs="#z1"/>alt haus \n  <lb facs="#z2"/>am see');
  const cut = over(open(plain, { words: null }), plain.indexOf("haus"), plain.indexOf(" see"), "", "delete.cut");
  assert.equal(cut.sliceDoc(), plain.replace("haus ", "").replace("am", ""));
  await settled();
  assert.deepEqual(refusals, []);
  assert.match(notes.join(), /Die Zeile der Handschrift bleibt/);
  assert.equal(undo(cut).sliceDoc(), plain);
  // Typed over, the text stands before the break.
  assert.equal(over(open(plain, { words: null }), plain.indexOf("haus"), plain.indexOf(" see"), "x").sliceDoc(), plain.replace("haus ", "x").replace("am", ""));
  // Under the word model whole words go, and one word selected with the end of its line is typed over.
  const from = LINES.indexOf("<w>haus");
  assert.equal(breaks(over(open(LINES), from, LINES.indexOf(" <w>see")).sliceDoc()), breaks(LINES));
  await settled();
  assert.match(notes.join(), /Die Zeile der Handschrift bleibt/);
  assert.equal(over(open(LINES), from, LINES.indexOf("<w>am"), "x").sliceDoc(), LINES.replace("haus", "x"));
  // The break alone.
  assert.equal(over(open(LINES), LINES.indexOf("<lb", from), LINES.indexOf("<w>am")).sliceDoc(), LINES);
  await settled();
  assert.match(refusals.join(), /Die Zeile der Handschrift bleibt/);
});

test("TC-EDT-18 an emptied line stays while its break is tied, and the keys on it say so", async () => {
  const from = LINES.indexOf("<w>am");
  for (const key of ["Backspace", "Delete"]) {
    const emptied = over(open(LINES), from, LINES.indexOf("</pc>") + 5);
    assert.equal(breaks(emptied.sliceDoc()), breaks(LINES));
    assert.equal(press(emptied, key).sliceDoc(), emptied.sliceDoc(), key);
    await settled();
    assert.match(refusals.join(), /Die Zeile der Handschrift bleibt/, key);
  }
});

test("TC-EDT-18 a line break made with Enter goes with Backspace or Delete, with an identifier of its own as well, and the status says so; one something points to stays", async () => {
  let n = 0;
  const words = { ...slots.words, newBreakId: () => `new_${++n}` };
  const doc = body('<lb facs="#z1"/><w>alt</w> <w>haus</w> <w>am</w>');
  const at = doc.indexOf("haus") + 4;
  const entered = press(caretTo(open(doc, { words }), at), "Enter");
  assert.match(entered.sliceDoc(), /<lb xml:id="new_\d+"\/>/);
  const start = entered.sliceDoc().indexOf("<w>am");
  const end = entered.sliceDoc().indexOf("haus</w>") + 8;
  for (const [key, place] of /** @type {[string, number][]} */ ([["Backspace", start], ["Delete", entered.selection.main.head], ["Delete", end], ["Delete", end - 4]])) {
    notes.length = 0;
    assert.equal(press(caretTo(entered, place), key).sliceDoc(), doc, `${key} at ${place}`);
    await settled();
    assert.match(notes.join(), /Zeilenumbruch ist entfernt/, key);
  }
  // With an end tag, on a line of its own between words on theirs.
  const own = body('\n  <lb facs="#z1"></lb><w>alt</w>\n  <w>haus</w>\n  <w>am</w>\n');
  const paired = press(caretTo(open(own, { words, writeEmpty: "as-file" }), own.indexOf("haus") + 4), "Enter");
  assert.match(paired.sliceDoc(), /<lb xml:id="new_\d+"><\/lb>/);
  for (const [key, place] of /** @type {[string, number][]} */ ([["Delete", paired.selection.main.head], ["Backspace", paired.sliceDoc().indexOf("am</w>")], ["Delete", paired.sliceDoc().indexOf("haus</w>") + 4], ["Delete", paired.sliceDoc().indexOf("haus</w>") + 8]])) {
    assert.equal(press(caretTo(paired, place), key).sliceDoc(), own, `${key} at ${place}`);
  }
  // A break Enter wrote inside a word goes as well.
  const inWord = press(caretTo(open(own, { words, writeEmpty: "as-file" }), own.indexOf("haus") + 2), "Enter");
  assert.equal(press(inWord, "Backspace").sliceDoc(), own);
  const tied = entered.sliceDoc().replace("<w>alt", '<w corresp="#new_1">alt');
  const shift = tied.length - entered.sliceDoc().length;
  assert.equal(press(caretTo(open(tied, { words }), end + shift), "Delete").sliceDoc(), tied);
  const other = { words, pointedFrom: (/** @type {string} */ id) => (id.startsWith("new_") ? ["bilder.xml"] : []) };
  assert.equal(press(caretTo(open(entered.sliceDoc(), other), end), "Delete").sliceDoc(), entered.sliceDoc());
});

// Marks the view draws as plain text

const PLAIN = { marks: { hi: { label: "Hervorhebung", attribute: "rend", except: ["joined"] }, del: "Streichung" } };
const JOINED = body('<w lemma="aber">a<hi rend="joined">be</hi>r</w> <w lemma="rot">r<hi rend="red">ot</hi></w>');

test("TC-EDT-18 a letter typed, changed or deleted in a mark drawn as plain text ends the mark in the same undo step, and the status names it", async () => {
  const e = JOINED.indexOf("be</hi>") + 1;
  /** @type {[string, (state: EditorState) => EditorState, string][]} */
  const cases = [
    ["typed between", (s) => type(s, e, "o"), "aboer"],
    ["changed", (s) => over(s, e, e + 1, "o"), "abor"],
    ["deleted", (s) => press(caretTo(s, e + 1), "Backspace"), "abr"],
    ["both changed", (s) => over(s, e - 1, e + 1, "x"), "axr"],
  ];
  for (const [name, act, word] of cases) {
    const after = act(open(JOINED, PLAIN));
    assert.equal(after.sliceDoc(), JOINED.replace('<w lemma="aber">a<hi rend="joined">be</hi>r</w>', `<w lemma="${word}">${word}</w>`), name);
    await settled();
    assert.deepEqual(refusals, [], name);
    assert.ok(notes.length === 1 && notes[0].includes("„be“") && notes[0].includes("Hervorhebung") && notes[0].includes("joined"), `${name}: ${notes}`);
    assert.equal(undo(after).sliceDoc(), JOINED, name);
  }
  assert.equal(type(open(JOINED, PLAIN), e, "o").selection.main.head, body('<w lemma="aboer">abo').indexOf("</p>"));
  // Also far behind the start tag, where the tags before it are read in parts.
  const long = body(`<w>a</w> <hi rend="joined">${"<w>be</w> ".repeat(900)}</hi> <w>r</w>`);
  const near = long.lastIndexOf("e</w>");
  assert.equal(type(open(long, PLAIN), near, "o").sliceDoc(), (long.slice(0, near) + "o" + long.slice(near)).replace(/<\/?hi[^>]*>/g, ""));
  // The same without a word model.
  const plain = body('a<hi rend="joined">be</hi>r');
  assert.equal(type(open(plain, { ...PLAIN, words: null }), plain.indexOf("e</hi>"), "o").sliceDoc(), body("aboer"));
});

test("TC-EDT-18 a letter typed at the edge of a mark drawn as plain text stands outside it, from either side of its tag", async () => {
  const open_ = JOINED.indexOf("<hi");
  const first = JOINED.indexOf("be</hi>");
  for (const [at, wanted] of /** @type {[number, string][]} */ ([
    [open_, 'ao<hi rend="joined">be</hi>r'], [first, 'ao<hi rend="joined">be</hi>r'],
    [first + 2, 'a<hi rend="joined">be</hi>or'], [first + 7, 'a<hi rend="joined">be</hi>or'],
  ])) {
    const after = type(open(JOINED, PLAIN), at, "o");
    assert.ok(after.sliceDoc().includes(`>${wanted}</w>`), `${at}: ${after.sliceDoc()}`);
    await settled();
    assert.deepEqual([refusals, notes], [[], []]);
  }
  // At the edge of a word and at the start of a source line as well.
  const alone = body('\n<w><hi rend="joined">be</hi></w>\n');
  const b = alone.indexOf("be<");
  assert.ok(type(open(alone, PLAIN), b, "o").sliceDoc().includes('<w>o<hi rend="joined">be</hi></w>'));
  assert.ok(type(open(alone, PLAIN), b + 2, "o").sliceDoc().includes('<w><hi rend="joined">be</hi>o</w>'));
});

test("TC-EDT-18 a mark the view draws keeps the letters typed in it and at its end, and an edit beside a mark drawn as plain text leaves that one", async () => {
  const t = JOINED.indexOf("ot</hi>") + 1;
  assert.ok(type(open(JOINED, PLAIN), t, "x").sliceDoc().includes('<hi rend="red">oxt</hi>'));
  assert.ok(type(open(JOINED, PLAIN), t + 1, "x").sliceDoc().includes('<hi rend="red">otx</hi>'));
  const r = JOINED.indexOf("r</w>");
  assert.ok(over(open(JOINED, PLAIN), r, r + 1, "x").sliceDoc().includes('a<hi rend="joined">be</hi>x</w>'));
  await settled();
  assert.deepEqual(notes, []);
});

// Passages of another file

test("TC-EDT-18 a passage of another file is named at the words it begins, ends or is cut at, and not at a word beside it", async () => {
  const doc = body('<w>vor</w> <anchor xml:id="s"/><w>eher</w> <w>rot</w><anchor xml:id="e"/> <w>nach</w> <w>in<anchor xml:id="m"/>nen</w>');
  const app = companionOf({ name: "apparat.xml", role: "", text: '<standOff><listApp><app from="#s" to="#e"/><app from="#m" to="#m"></app></listApp></standOff>' });
  const pointedFrom = (/** @type {string} */ id, /** @type {"start" | "end" | undefined} */ side) => (!side || bordersPassage(app, /** @type {any} */ (comments.apparatus), id, side) ? ["apparat.xml"] : []);
  for (const [word, count] of /** @type {[string, number][]} */ ([["vor", 0], ["eher", 1], ["rot", 1], ["nach", 0], ["nen", 1]])) {
    const at = doc.indexOf(`${word}</w>`) + 1;
    type(open(doc, { passageAnchor: "anchor", pointedFrom }), at, "x");
    await settled();
    assert.equal(notes.length, count, `${word}: ${notes}`);
  }
});

test("TC-EDT-18 the sides of a passage come from the entries of the apparatus, and a pointer of another kind counts on both", () => {
  const text = readFileSync(new URL("../editions/comments/data/garten.app.xml", import.meta.url), "utf8").replace("<listApp>", '<listApp corresp="#other">');
  const c = companionOf({ name: "garten.app.xml", role: "", text });
  const at = (/** @type {string} */ id) => /** @type {const} */ (["start", "end"]).map((side) => bordersPassage(c, /** @type {any} */ (comments.apparatus), id, side));
  assert.deepEqual([at("start_g1"), at("end_g1"), at("other")], [[true, false], [false, true], [true, true]]);
});

/** The text of the paragraph. @param {EditorState} state */
const inside = (state) => state.sliceDoc().slice(body("").indexOf("</p>"), -body("").length + body("").indexOf("</p>"));
const TIED = '<lb facs="#z2"/>';
const FREE = { ...PLAIN, words: null };

test("TC-EDT-18 a key beside two breaks takes the one that is not tied alone, and the other stays in both layouts", async () => {
  const doc = body(`haus\n<lb/>\n${TIED}am`);
  assert.equal(inside(press(caretTo(open(doc, { words: null }), doc.indexOf("haus") + 4), "Delete")), `haus\n${TIED}am`);
  // The flowing layout draws both as one space, so without the tied one nothing would change on the page.
  assert.equal(press(caretTo(open(doc, { words: null }, "flow"), doc.indexOf("haus") + 4), "Delete").sliceDoc(), doc);
  await settled();
  assert.match(refusals.join(""), /Die Zeile der Handschrift bleibt/);
});

test("TC-EDT-18 a tied break inside a word stays where words.keep does not name the line break, and the status says so", async () => {
  const doc = body(`<w>v</w> <w>ha${TIED}us</w> <w>r</w>`);
  const view = { words: { ...slots.words, keep: ["note"] } };
  const [word, a, b] = [doc.indexOf("<w>ha"), doc.indexOf("a<lb"), doc.indexOf("us</w>") + 1];
  for (const [from, to, insert, event] of /** @type {[number, number, string, string][]} */ ([[word, b + 5, "", "delete.selection"], [word, b + 5, "", "delete.cut"], [a, b, "", "delete.selection"], [a, b, "x", "input.type"]])) {
    assert.equal(over(open(doc, view), from, to, insert, event).sliceDoc(), doc);
    await settled();
    assert.match(refusals.join(""), /Die Zeile der Handschrift bleibt/);
    assert.deepEqual(notes, []);
  }
  const free = doc.replace(TIED, "<lb/>");
  assert.equal(inside(over(open(free, view), a, free.indexOf("us</w>") + 1)), "<w>v</w> <w>hs</w> <w>r</w>");
});

test("TC-EDT-18 a mark drawn as plain text around blocks stays whatever number of places changes", () => {
  const doc = body("").replace("<p></p>", `<hi rend="joined">${"<p>be</p>".repeat(30)}</hi>`);
  for (const count of [1, 2, 20, 21, 30]) {
    const changes = [...doc.matchAll(/be/g)].slice(0, count).map((m) => ({ from: m.index, to: m.index + 1, insert: "h" }));
    let left = count;
    assert.equal(open(doc, FREE).update({ changes, userEvent: "input.replace.all" }).state.sliceDoc(), doc.replace(/be/g, (m) => (left-- > 0 ? "he" : m)), `${count}`);
  }
});

test("TC-EDT-18 a selection over tied and other breaks says in one sentence which went and which stay", async () => {
  for (const other of ["<lb/>", "<pb/>"]) {
    const doc = body(`eins zwei${other}drei${TIED}vier`);
    assert.equal(inside(over(open(doc, { words: null }), doc.indexOf("ei<"), doc.indexOf("vier") + 2)), `eins zw${TIED}er`);
    await settled();
    assert.match(notes.join(""), /^Entfernt sind nur die Umbrüche, die weder mit dem Bild noch mit einem Verweis verbunden sind\./);
    assert.doesNotMatch(notes.join(""), /Gelöscht sind nur|ist entfernt/);
  }
});

test("TC-EDT-18 a break that divides a word and one between joined words leave no space, and Backspace after Enter gives back what stood there", () => {
  for (const [from, to] of [
    ['<w>ha</w>\n<lb break="no"/><w>us</w>', "<w>ha</w><w>us</w>"],
    ['<w join="right">Haus</w>\n<lb/><w>tuer</w>', '<w join="right">Haus</w><w>tuer</w>'],
    ['<w>Haus</w>\n<lb/><w join="both">tuer</w>', '<w>Haus</w><w join="both">tuer</w>'],
    ["<w>Haus</w>\n<lb/><w>tuer</w>", "<w>Haus</w> <w>tuer</w>"],
  ]) {
    const doc = body(from);
    assert.equal(inside(press(caretTo(open(doc), doc.indexOf("\n<lb")), "Delete")), to);
  }
  for (const text of ['<w join="right">Haus</w><w>tuer</w>', "<w>Haus</w><w>tuer</w>", "<w>Haus</w> <w>tuer</w>", "<w>Haus</w>  <w>tuer</w>"]) {
    const doc = body(text);
    const entered = press(caretTo(open(doc), doc.indexOf("tuer")), "Enter");
    assert.notEqual(entered.sliceDoc(), doc);
    assert.equal(press(entered, "Backspace").sliceDoc(), doc);
  }
});

test("TC-EDT-18 Enter over letters of a mark drawn as plain text ends the mark, and Enter between them leaves it", async () => {
  const doc = body('a <hi rend="joined">bqzy</hi> r');
  const at = doc.indexOf("qz");
  assert.equal(inside(press(picked(open(doc, FREE), at, at + 2), "Enter")), "a b\n<lb/>y r");
  await settled();
  assert.match(notes.join(""), /„bqzy“ ist nicht mehr als/);
  assert.match(inside(press(caretTo(open(doc, FREE), at), "Enter")), /<hi rend="joined">b\n<lb\/>qzy<\/hi>/);
});

test("TC-EDT-18 a selection over a whole mark drawn as plain text is refused where a pointer names it", async () => {
  const doc = body('a<hi rend="joined" xml:id="h1">be</hi>r <ref target="#h1">s</ref>');
  for (const [text, stays] of /** @type {[string, boolean][]} */ ([[doc, true], [doc.replace("#h1", "#h2"), false]])) {
    const [from, to] = [text.indexOf("a<hi"), text.indexOf("</hi>") + 6];
    for (const insert of ["", "x"]) {
      const chosen = open(text, FREE).update({ selection: EditorSelection.range(from, to), userEvent: "select" }).state;
      const { from: a, to: b } = chosen.selection.main;
      assert.deepEqual([a, b], [from, to]);
      const next = chosen.update({ changes: { from: a, to: b, insert }, userEvent: insert ? "input.type" : "delete.selection" }).state;
      assert.equal(next.sliceDoc(), stays ? text : text.slice(0, from) + insert + text.slice(to));
      await settled();
      assert.equal(/ein Verweis zeigt darauf/.test(refusals.join("")), stays);
    }
  }
});

test("TC-EDT-18 a break beside many comments is removed at once", () => {
  const doc = body(`<w>a</w>${"<!-- c -->".repeat(24)}x\n<lb/><w>b</w>`);
  const start = performance.now();
  press(caretTo(open(doc), doc.indexOf("\n<lb")), "Delete");
  assert.ok(performance.now() - start < 1000);
});
