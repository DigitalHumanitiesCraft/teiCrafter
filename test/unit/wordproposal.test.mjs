// The proposed value of the word field (js/wordproposal.js, TC-EDT-18): the
// table of letters, the words it leaves to a person, and which words of an
// open document receive a proposal: changed and new ones, never the others
// and never one a person has given a value since.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { EditorState, history, historyKeymap } from "../../docs/core/vendor/codemirror/codemirror.js";
import { checkEdition } from "../../docs/core/js/edition-check.js";
import { readWordAttributeIn } from "../../docs/core/js/wordfield.js";
import { replaceLetters, spellLetters } from "../../docs/core/js/lib/letters.js";
import { createChangedWords, proposedValue, proposing } from "../../docs/core/js/wordproposal.js";
import { learn, measure, wordsOf } from "../../tools/letter-table.mjs";

const LETTERS = { ſ: "s", ʒ: "z", "v̆": "v", ŏ: "ŏ", ł: "" };
const WORDS = { element: "w", punctuation: "pc", firstChild: ["choice"], readings: ["orig"] };
const PROPOSE = { letters: LETTERS, except: ["note"] };
const value = (/** @type {string} */ word) => proposedValue(word, WORDS, PROPOSE);

test("a table of letters replaces what it names, keeps plain letters and proposes nothing for a sign it does not know", () => {
  assert.equal(replaceLetters("waſʒer", LETTERS), "waszer");
  // A letter with its mark counts as one, composed or not, and one that stays keeps its form.
  assert.equal(replaceLetters("v̆ber", LETTERS), "vber");
  assert.equal(replaceLetters("go\u0306t", LETTERS), "go\u0306t");
  assert.equal(replaceLetters("g\u014ft", LETTERS), "g\u014ft");
  assert.equal(replaceLetters("łuſt", LETTERS), "ust");
  for (const unsure of ["vō", "h\u035bre", "⁊c", "Cᵐ", "a b", "a;"]) assert.equal(replaceLetters(unsure, LETTERS), "", unsure);
  // The reading that follows an expansion keeps such a sign, since a person wrote it.
  assert.equal(spellLetters("v̆ō\ue000ſ", LETTERS), "vō\ue000s");
});

test("the proposal reads the word without its markup and leaves abbreviations and named elements to the person", () => {
  assert.equal(value('<w orig="waſʒer">wa<hi>ſ</hi>ʒer</w>'), "waszer");
  assert.equal(value('<w>wa<pc>-</pc>\n   <lb n="2"/>ſʒer</w>'), "waszer");
  assert.equal(value("<w><pc>ł</pc></w>"), "");
  assert.equal(value("<w><choice><abbr>uñ</abbr><expan>unde</expan></choice></w>"), "");
  assert.equal(value("<w><choice><abbr>dc</abbr><expan>daz</expan></choice></w>"), "");
  assert.equal(value("<w><note>w</note>aſʒer</w>"), "");
  assert.equal(value("<w/>"), "");
});

const DOC = '<TEI><text><body><p><w xml:id="a" orig="huſ" norm="hus">huſ</w> <w xml:id="b" orig="faſt" norm="VAST">faſt</w> <w xml:id="c" orig="iſt" norm="iſt">iſt</w></p></body></text></TEI>';

/** An editor state that follows its changed words as the page does. */
function session() {
  let state = EditorState.create({ doc: DOC, extensions: [history()] });
  const words = createChangedWords({ config: WORDS, attribute: "norm", view: { lineBreak: "", blocks: ["p"], root: "body" } });
  const take = (/** @type {any} */ tr) => {
    words.note(tr.changes, tr.startState.doc, tr.state.doc);
    state = tr.state;
  };
  const text = () => state.doc.toString();
  const replace = (/** @type {string} */ from, /** @type {string} */ to) => {
    const at = text().indexOf(from);
    assert.ok(at >= 0, from);
    // The smallest change, as the editor writes it.
    let a = 0;
    while (a < Math.min(from.length, to.length) && from[a] === to[a]) a++;
    let b = 0;
    while (b < Math.min(from.length, to.length) - a && from.at(-1 - b) === to.at(-1 - b)) b++;
    take(state.update({ changes: { from: at + a, to: at + from.length - b, insert: to.slice(a, to.length - b) }, userEvent: "input" }));
  };
  const undo = () => historyKeymap.find((k) => k.key === "Mod-z")?.run?.(/** @type {any} */ ({ state, dispatch: take }));
  const proposal = (/** @type {string} */ content) => {
    const at = text().indexOf(`>${content}<`) + 1;
    const w = readWordAttributeIn({ length: state.doc.length, sliceString: (a, b) => state.sliceDoc(a, b) }, at, at, { element: "w", attribute: "norm", punctuation: "pc" });
    return w && words.waits(w.from, w.word, w.value) ? value(state.sliceDoc(w.from, w.to)) : "";
  };
  return { text, replace, undo, proposal };
}

test("only a changed or a new word waits for a value, and undoing the change ends that", () => {
  const s = session();
  for (const word of ["huſ", "faſt", "iſt"]) assert.equal(s.proposal(word), "", `${word} is not touched`);
  s.replace(">faſt<", ">faſte<");
  assert.equal(s.proposal("faſte"), "faste");
  assert.equal(s.proposal("huſ"), "");
  assert.equal(s.proposal("iſt"), "");
  s.undo();
  assert.equal(s.text(), DOC);
  assert.equal(s.proposal("faſt"), "");
  // Words before it move the word, and the note of it moves with it.
  s.replace(">iſt<", ">biſt<");
  s.replace(">huſ<", ">huſes<");
  assert.equal(s.proposal("biſt"), "bist");
  assert.equal(s.proposal("huſes"), "huses");
});

test("a value a person has given since is left alone until the word changes again, and an undo of the value brings the proposal back", () => {
  const s = session();
  s.replace(">huſ<", ">huſe<");
  s.replace('norm="hus"', 'norm="haus"');
  assert.equal(s.proposal("huſe"), "");
  s.undo();
  assert.equal(s.proposal("huſe"), "huse");
  s.replace('norm="hus"', 'norm="haus"');
  s.replace(">huſe<", ">huſes<");
  assert.equal(s.proposal("huſes"), "huses");
  s.replace(">huſes<", ">huſe<");
  assert.equal(s.proposal("huſe"), "", "the reading the person gave the value for");
});

test("a divided word asks for both parts, a word an undo brings back for none, and deleting a word leaves its neighbour alone", () => {
  const s = session();
  s.replace(">iſt<", '>iſ</w> <w orig="ſt" norm="ſt">ſt<');
  assert.equal(s.proposal("iſ"), "is");
  assert.equal(s.proposal("ſt"), "st");
  s.undo();
  s.replace('<w xml:id="b" orig="faſt" norm="VAST">faſt</w> ', "");
  assert.equal(s.proposal("iſt"), "");
  assert.equal(s.proposal("huſ"), "");
  s.undo();
  assert.equal(s.text(), DOC);
  assert.equal(s.proposal("faſt"), "");
});

test("the slot takes a letter with its marks as a key and refuses anything longer", () => {
  const schema = JSON.parse(readFileSync(new URL("../../docs/core/edition.schema.json", import.meta.url), "utf8"));
  const edition = (/** @type {Record<string, string>} */ letters) => ({ name: "Test", words: { element: "w", field: { attribute: "norm", label: "Norm" }, normalised: { attribute: "norm", letters } } });
  assert.deepEqual(checkEdition(edition(LETTERS), schema), []);
  assert.deepEqual(checkEdition(edition({ ſt: "st" }), schema).map((p) => p.slot), ["words.normalised.letters.ſt"]);
  assert.deepEqual(proposing(edition(LETTERS).words)?.letters, LETTERS);
  assert.equal(proposing({ field: { attribute: "lemma" }, normalised: { attribute: "norm", letters: LETTERS } }), null);
});

test("the table is learnt from the words that carry a value and measured on words it has not seen", () => {
  const word = (/** @type {string} */ text, /** @type {string} */ norm) => `<w norm="${norm}">${text}</w>`;
  const part = (/** @type {string} */ id, /** @type {string} */ words) => `<div xml:id="${id}">${words}</div>`;
  const learnt = part("a", word("huſ", "hus").repeat(5) + word("uñ", "und").repeat(5) + word("g\u014ft", "g\u014ft").repeat(5) + word("ʒv", "zv"));
  const all = wordsOf(`<body>${learnt}${part("b", word("laſt", "last") + word("laſ", "laſ") + word("ʒe", "ze") + word("got", "got"))}</body>`, WORDS, "norm", "div", []);
  const table = learn(all.filter((w) => w.part === "a"));
  // ʒ was seen once only, and uñ and und have no letters that answer each other.
  assert.deepEqual(table, { ſ: "s", ŏ: "ŏ" });
  const { words, unchanged, right, none, wrong } = measure(all.filter((w) => w.part === "b"), table);
  assert.deepEqual({ words, unchanged, right, none, wrong }, { words: 4, unchanged: 2, right: 2, none: 0, wrong: ["laſ: las, recorded laſ", "ʒe: ʒe, recorded ze"] });
});
