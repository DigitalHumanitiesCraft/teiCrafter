// The search in the text of one document (js/foldertext.js) and its worker
// (js/folder-worker.js): words by what is written and by their normalised
// reading, across line breaks, marks and several words, and the places of
// stretches.

import assert from "node:assert/strict";
import { test } from "node:test";
import { indexText, placesIn, searchIndex, termsOf } from "../../docs/core/js/foldertext.js";
import { withDefaults } from "../../docs/core/js/edition-check.js";
import { handleRequest } from "../../docs/core/js/folder-worker.js";
import manuscript from "../editions/manuscript/edition/edition.js";

const VIEW = withDefaults(manuscript).textView;
const LETTERS = { ſ: "s", ů: "uo", æ: "e" };
const WORDS = { view: VIEW, words: { element: "w", firstChild: ["choice"], normalised: { attribute: "norm", letters: LETTERS } } };
const TEXT = `<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/>
<text><body><pb n="1r"/><p><lb n="1"/><w norm="das">daſ</w> <w norm="Haus">h<hi rend="red">u</hi>ſ</w>
<lb n="2"/><w norm="Muster">můſ<lb n="3" break="no"/>ter</w><pc>.</pc> <w norm="Straße">ſtraze</w> <!-- huſ -->
<lb n="4"/><w norm="klein"><choice><abbr>kl.</abbr><expan>klein</expan></choice></w> <w>huſ</w></p></body></text></TEI>`;

/** The hits of a query as the written text, the reading and the place. @param {string} query @param {boolean} [exact] @param {any} [reading] */
const find = (query, exact = false, reading = WORDS, text = TEXT) => {
  const { count, hits } = searchIndex(indexText(text, reading), termsOf(query, exact, reading.words?.normalised?.letters ?? {}), { exact, skip: 0, limit: 50 });
  assert.equal(count, hits.length);
  return hits.map((h) => [h.word, h.reading]);
};

test("a word is found by its special letters, their plain form and its normalised reading, across a mark and a line break", () => {
  assert.deepEqual(find("huſ").map((h) => h[0]), ["huſ", "huſ"]);
  assert.deepEqual(find("hus").map((h) => h[0]), ["huſ", "huſ"]);
  assert.deepEqual(find("Haus"), [["huſ", "Haus"]]);
  assert.deepEqual(find("muoster").map((h) => h[0]), ["můſter"]);
  assert.deepEqual(find("strasse").map((h) => h[0]), find("Straße").map((h) => h[0]));
  assert.deepEqual(find("kl").map((h) => h[0]), ["kl."]);
  assert.deepEqual(find("nirgends"), []);
});

test("the exact search takes the letters as written and no reading", () => {
  assert.deepEqual(find("huſ", true).map((h) => h[0]), ["huſ", "huſ"]);
  assert.deepEqual(find("hus", true), []);
  assert.deepEqual(find("Haus", true), []);
});

test("several words are found in sequence, the first by its end and the last by its beginning", () => {
  assert.deepEqual(find("das hus muo").map((h) => h[0]), ["daſ huſ můſter"]);
  assert.deepEqual(find("as hus").map((h) => h[0]), ["daſ huſ"]);
  assert.deepEqual(find("das muoster"), []);
});

test("an edition without words as elements is searched by its text, joined at a break that says so", () => {
  const plain = { view: VIEW, words: null };
  const text = `<text><body><p>Das Hau<lb break="no"/>s ist <hi>k</hi>lein.<lb/>Ende</p><p>Neu</p></body></text>`;
  assert.deepEqual(find("haus", false, plain, text).map((h) => h[0]), ["Haus"]);
  assert.deepEqual(find("klein ende", false, plain, text).map((h) => h[0]), ["klein. Ende"]);
  assert.deepEqual(find("endeneu", false, plain, text), []);
});

test("a hit names page and line, the words around it and the stretch of the text", () => {
  const index = indexText(TEXT, WORDS);
  const [hit] = searchIndex(index, termsOf("muoster", false, LETTERS), { exact: false, skip: 0, limit: 5 }).hits;
  assert.match(hit.place, /1r.*2/);
  assert.match(hit.before, /huſ$/);
  assert.equal(TEXT.slice(hit.from, hit.to).startsWith(hit.raw), true);
  const at = TEXT.indexOf("ſtraze");
  assert.deepEqual(placesIn(index, [{ from: at, to: at + 6 }]).map((p) => [p.word, p.from]), [["ſtraze", at]]);
});

test("the worker keeps a document by its state, asks for the text it lacks, and counts offsets with single line breaks", async () => {
  const ask = { path: "folder:1/a.xml", only: "folder:1/", reading: WORDS, kind: "search", query: "hus", exact: false, skip: 0, limit: 5 };
  assert.deepEqual(await handleRequest({ ...ask, stamp: "1" }), { need: true });
  const file = new File([TEXT.replaceAll("\n", "\r\n")], "a.xml");
  const first = await handleRequest({ ...ask, stamp: "1", source: file });
  assert.equal(first.count, 2);
  assert.equal(first.hits[1].from >= TEXT.indexOf("<w>huſ"), true);
  assert.equal(TEXT.slice(first.hits[1].from).startsWith(first.hits[1].raw), true);
  assert.deepEqual(await handleRequest({ ...ask, stamp: "1" }), first);
  assert.deepEqual(await handleRequest({ ...ask, stamp: "2" }), { need: true });
});

test("the worker reads the links of a text with the files it names, and says that a faulty text may hide some", async () => {
  const question = { names: ["rs"], attributes: ["ref"] };
  const links = (/** @type {string} */ source) => handleRequest({ kind: "links", source, question });
  assert.equal((await links('<p><rs ref="A">a</rs></p>')).elements.length, 1);
  assert.equal((await links('<p><rs ref="A">a</rs></p>')).broken, false);
  assert.equal((await links('<p><rs ref="A">a</p>')).broken, true);
  assert.deepEqual((await links('<p xmlns:xi="http://www.w3.org/2001/XInclude"><xi:include href="b.xml"/></p>')).includes, ["b.xml"]);
});
