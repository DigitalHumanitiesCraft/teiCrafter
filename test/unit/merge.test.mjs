// Own changes on top of a newer state (js/merge.js, TC-COL-01): what comes
// together, what stops and with which places, on the examples of the core.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { mergeFiles } from "../../docs/core/js/merge.js";
import wordsEdition from "../editions/words/edition/edition.js";
import codexEdition from "../editions/codex/edition/edition.js";

const file = (/** @type {string} */ path) => readFileSync(fileURLToPath(new URL(`../editions/${path}`, import.meta.url)), "utf8").replace(/\r\n/g, "\n");
const WORDS = file("words/data/words.tei.xml");
const words = wordsEdition.words;
const apparatus = codexEdition.apparatus;

/** A text after replacements, each of which must fit exactly once. @param {string} text @param {[string, string][]} pairs */
function edit(text, pairs) {
  let out = text;
  for (const [a, b] of pairs) {
    assert.equal(out.split(a).length, 2, `${a} stands once`);
    out = out.replace(a, () => b);
  }
  return out;
}
/** @param {string} base @param {[string, string][]} mine @param {[string, string][]} latest @param {any} [more] */
const merge = (base, mine, latest, more = {}) => mergeFiles({ files: [{ name: "a.xml", base, mine: edit(base, mine), latest: edit(base, latest) }], words, ...more });
/** @param {any} r */
const text = (r) => (r.ok ? r.texts["a.xml"] : assert.fail(JSON.stringify(r.stops, null, 1)));
/** @param {any} r */
const kinds = (r) => (r.ok ? [] : r.stops.map((/** @type {any} */ s) => `${s.kind} ${s.id}`));

const karl = `<w xml:id="w3" lemma="Karl">karl</w>`;
const der = `<w xml:id="w4" lemma="der">der</w>`;
const sprach = `<w xml:id="w2" lemma="sprechen">ſprach</w>`;
const nizza = `<w xml:id="w13" lemma="Nizza">Nizza</w>`;

test("changes at different places come together and every other byte stays", () => {
  const mine = /** @type {[string, string][]} */ ([[">karl<", ">Karl<"], [`lemma="4."`, `lemma="vier"`]]);
  const latest = /** @type {[string, string][]} */ ([[">ſprach<", ">sprach<"], [">Nizza</w>", ">Nitza</w>"]]);
  assert.equal(text(merge(WORDS, mine, latest)), edit(WORDS, [...mine, ...latest]));
  // The same with line ends of two characters.
  const crlf = WORDS.replace(/\n/g, "\r\n");
  assert.equal(text(merge(crlf, mine, latest)), edit(crlf, [...mine, ...latest]));
});

test("a side that changed nothing gives the other side's text to the byte", () => {
  const changed = edit(WORDS, [[">karl<", ">Karl<"], [der, ""]]);
  for (const [mine, latest] of [[changed, WORDS], [WORDS, changed], [changed, changed]]) assert.equal(text(mergeFiles({ files: [{ name: "a.xml", base: WORDS, mine, latest }], words })), changed);
});

test("the same word changed by both stops with both versions, also when one changed the letters and the other the reading", () => {
  const r = merge(WORDS, [[">karl<", ">Karl<"]], [[`lemma="Karl"`, `lemma="Carl"`]]);
  assert.deepEqual(kinds(r), ["word w3"]);
  if (r.ok) return;
  const [s] = r.stops;
  assert.deepEqual([s.base, s.mine, s.latest], [karl, `<w xml:id="w3" lemma="Karl">Karl</w>`, `<w xml:id="w3" lemma="Carl">karl</w>`]);
  assert.equal(edit(WORDS, [[">karl<", ">Karl<"]]).slice(s.mineAt?.from, s.mineAt?.to), s.mine);
  assert.equal(edit(WORDS, [[`lemma="Karl"`, `lemma="Carl"`]]).slice(s.latestAt?.from, s.latestAt?.to), s.latest);
});

test("a decision settles a stopped word for one side and leaves the other changes of the loser alone", () => {
  const mine = /** @type {[string, string][]} */ ([[">karl<", ">Karl<"], [">Nizza</w>", ">Nitza</w>"]]);
  const latest = /** @type {[string, string][]} */ ([[">karl<", ">Carl<"], [">ſprach<", ">sprach<"]]);
  const r = merge(WORDS, mine, latest);
  const key = r.ok ? "" : r.stops[0].key;
  assert.equal(text(merge(WORDS, mine, latest, { decisions: { [key]: "mine" } })), edit(WORDS, [...mine, latest[1]]));
  assert.equal(text(merge(WORDS, mine, latest, { decisions: { [key]: "latest" } })), edit(WORDS, [mine[1], ...latest]));
});

test("equal changes count once, and white space inside a word or the writing of a tag is no change of the word", () => {
  assert.equal(text(merge(WORDS, [[">karl<", ">Karl<"]], [[">karl<", ">Karl<"], [">Nizza</w>", ">Nitza</w>"]])), edit(WORDS, [[">karl<", ">Karl<"], [">Nizza</w>", ">Nitza</w>"]]));
  const broken = `<lb n="2" facs="#z2" break="no"/>`;
  assert.equal(text(merge(WORDS, [[`gro${broken}ße`, `gro\n        ${broken}ße`]], [["ße</w>", "ẞe</w>"]])), edit(WORDS, [[`gro${broken}ße`, `gro\n        ${broken}ẞe`]]));
  assert.equal(text(merge(WORDS, [[`<w xml:id="w3" lemma="Karl">`, `<w lemma='Karl' xml:id="w3">`]], [[">karl<", ">Karl<"]])), edit(WORDS, [[karl, `<w lemma='Karl' xml:id="w3">Karl</w>`]]));
});

test("a word removed by one and changed by the other stops, removed by both it is gone", () => {
  assert.deepEqual(kinds(merge(WORDS, [[`${der}`, ""]], [[">der<", ">dér<"]])), ["word w4"]);
  assert.equal(text(merge(WORDS, [[` ${der}`, ""]], [[` ${der}`, ""], [">karl<", ">Karl<"]])), edit(WORDS, [[` ${der}`, ""], [">karl<", ">Karl<"]]));
});

test("both split different words: the own new identifier moves on, with its pointers", () => {
  const mine = /** @type {[string, string][]} */ ([[nizza, `<w xml:id="w13" lemma="Nizza">Niz</w> <w xml:id="w18">za</w>`], [`<pc>.</pc></p>\n    </body>`, `<pc>.</pc><ref target="#w18">x</ref></p>\n    </body>`]]);
  const latest = /** @type {[string, string][]} */ ([[karl, `<w xml:id="w3" lemma="Karl">ka</w> <w xml:id="w18">rl</w>`]]);
  const r = merge(WORDS, mine, latest);
  assert.deepEqual(r.ok && r.renamed, { w18: "w19" });
  assert.equal(text(r), edit(WORDS, [[mine[0][0], mine[0][1].replace("w18", "w19")], [mine[1][0], mine[1][1].replace("w18", "w19")], ...latest]));
});

test("the same word split by both alike is one split, split differently it stops", () => {
  const split = (/** @type {string} */ a, /** @type {string} */ b) => /** @type {[string, string][]} */ ([[karl, `<w xml:id="w3" lemma="Karl">${a}</w> <w xml:id="w18">${b}</w>`]]);
  assert.equal(text(merge(WORDS, split("ka", "rl"), split("ka", "rl"))), edit(WORDS, split("ka", "rl")));
  assert.deepEqual(kinds(merge(WORDS, split("ka", "rl"), split("kar", "l"))), ["word w3"]);
});

test("a name link of one side goes around words the other side changed or split", () => {
  const link = /** @type {[string, string][]} */ ([[karl, `<persName>${karl}</persName>`]]);
  assert.equal(text(merge(WORDS, link, [[">karl<", ">Karl<"]])), edit(WORDS, [[karl, `<persName>${karl.replace(">karl<", ">Karl<")}</persName>`]]));
  const split = `<w xml:id="w3" lemma="Karl">ka</w> <w xml:id="w18">rl</w>`;
  assert.equal(text(merge(WORDS, link, [[karl, split]])), edit(WORDS, [[karl, `<persName>${split}</persName>`]]));
  assert.equal(text(merge(WORDS, [[karl, split]], link)), edit(WORDS, [[karl, `<persName>${split}</persName>`]]));
});

test("a word removed under a new link stops, since the link would be left empty or smaller than meant", () => {
  assert.deepEqual(kinds(merge(WORDS, [[karl, `<persName>${karl}</persName>`]], [[` ${karl}`, ""]])), ["removedUnder w3"]);
  assert.deepEqual(kinds(merge(WORDS, [[` ${karl}`, ""]], [[`${sprach} ${karl}`, `<seg>${sprach} ${karl}</seg>`]])), ["removedUnder w3"]);
});

test("two marks: apart and in each other they stand, equal they count once, crossed or of one kind on one passage they stop", () => {
  const both = `${sprach} ${karl} ${der}`;
  const wrap = (/** @type {string} */ name, /** @type {string} */ inner) => /** @type {[string, string][]} */ ([[inner, `<${name}>${inner}</${name}>`]]);
  assert.equal(text(merge(WORDS, wrap("persName", karl), wrap("placeName", nizza))), edit(WORDS, [...wrap("persName", karl), ...wrap("placeName", nizza)]));
  const nested = edit(WORDS, [[both, `<seg>${sprach} <persName>${karl}</persName> ${der}</seg>`]]);
  assert.equal(text(merge(WORDS, wrap("persName", karl), wrap("seg", both))), nested);
  assert.equal(text(merge(WORDS, wrap("seg", both), wrap("persName", karl))), nested);
  assert.equal(text(merge(WORDS, wrap("persName", karl), wrap("persName", karl))), edit(WORDS, wrap("persName", karl)));
  assert.match(kinds(merge(WORDS, wrap("seg", `${sprach} ${karl}`), wrap("persName", `${karl} ${der}`)))[0], /^mark/);
  assert.match(kinds(merge(WORDS, wrap("persName", karl), wrap("persName", `${karl} ${der}`)))[0], /^mark/);
});

test("something added inside a passage the other side removed stops", () => {
  const passage = `${karl} ${der}<anchor xml:id="c1"/>`;
  assert.deepEqual(kinds(merge(WORDS, [[passage, ""]], [[`${karl} `, `${karl} <pc>:</pc> `]])).map((k) => k.split(" ")[0]), ["removed"]);
});

test("a pointer to what the other side removed stops, a fault that was there before does not", () => {
  const point = /** @type {[string, string][]} */ ([[nizza, `<w xml:id="w13" lemma="Nizza" corresp="#w4">Nizza</w>`]]);
  assert.deepEqual(kinds(merge(WORDS, point, [[` ${der}`, ""]])), ["lostPointer w4"]);
  assert.deepEqual(kinds(merge(WORDS, [[` ${der}`, ""]], point)), ["lostPointer w4"]);
  // The line breaks point to zones no file here holds, and one identifier stands twice from the start.
  const faulty = edit(WORDS, [[`xml:id="w17"`, `xml:id="w16"`]]);
  assert.equal(text(merge(faulty, [[">karl<", ">Karl<"]], [[">der<", ">dér<"]])), edit(faulty, [[">karl<", ">Karl<"], [">der<", ">dér<"]]));
  // A fault the others brought in is not this person's either.
  const theirs = /** @type {[string, string][]} */ ([[nizza, `<w xml:id="w13" lemma="Nizza" corresp="#nowhere">Nizza</w>`]]);
  assert.equal(text(merge(WORDS, [[">karl<", ">Karl<"]], theirs)), edit(WORDS, [[">karl<", ">Karl<"], ...theirs]));
});

test("a text that cannot be read stops and says whose it is", () => {
  const r = merge(WORDS, [["</hi>", ""]], []);
  assert.deepEqual(r.ok ? [] : r.stops.map((s) => [s.kind, s.by]), [["unreadable", "mine"]]);
});

// The word text with an apparatus whose entries lead to anchors it does not hold, so the faults of the data are part of the case.
const BOOK = WORDS;
const APP = file("codex/data/kodex-kommentar.app.xml");
const LIST = "</listApp>";
/** The document and its apparatus with a comment around a stretch. @param {string} key @param {string} stretch @param {string} [doc] @param {string} [app] */
function comment(key, stretch, doc = BOOK, app = APP) {
  return [edit(doc, [[stretch, `<anchor xml:id="start_${key}"/>${stretch}<anchor xml:id="end_${key}"/>`]]), app.replace(LIST, `  <app from="#start_${key}" to="#end_${key}"><note xml:lang="de">${key}</note></app>\n    ${LIST}`)];
}
/** @param {string[]} mine @param {string[]} latest @param {any} [more] */
const pair = (mine, latest, more = {}) => mergeFiles({ files: [{ name: "a.xml", base: BOOK, mine: mine[0], latest: latest[0] }, { name: "a.app.xml", base: APP, mine: mine[1], latest: latest[1] }], words, apparatus, ...more });

test("comments of both sides stand side by side in the companion file, each with its anchors", () => {
  const all = [...BOOK.matchAll(/<w [^>]*>[^<]*<\/w>/g)].map((m) => m[0]);
  const [first, second] = [all[0], all[all.length - 1]];
  const r = pair(comment("x1", first), comment("x2", second));
  assert.ok(r.ok, JSON.stringify(r));
  if (!r.ok) return;
  for (const key of ["x1", "x2"]) {
    assert.equal(r.texts["a.xml"]?.split(`xml:id="start_${key}"`).length, 2);
    assert.equal(r.texts["a.app.xml"]?.split(`from="#start_${key}"`).length, 2);
  }
  assert.equal(r.texts["a.xml"], comment("x2", second, comment("x1", first)[0])[0]);
});

test("both comment on the same word: both stay, properly around the word", () => {
  const word = /** @type {RegExpMatchArray} */ (BOOK.match(/<w [^>]*>[^<]*<\/w>/))[0];
  const r = pair(comment("x1", word), comment("x2", word));
  assert.ok(r.ok, JSON.stringify(r));
  const around = r.ok ? String(r.texts["a.xml"]) : "";
  assert.ok(around.indexOf("start_x1") < around.indexOf(word) && around.indexOf("start_x2") < around.indexOf(word) && around.indexOf("end_x1") > around.indexOf(word) && around.indexOf("end_x2") > around.indexOf(word));
});

test("a comment on a word the other side removed stops, on a word it changed the comment is named for review", () => {
  const word = /** @type {RegExpMatchArray} */ (BOOK.match(/<w [^>]*>[^<]*<\/w>/))[0];
  const id = /** @type {RegExpMatchArray} */ (word.match(/xml:id="([^"]+)"/))[1];
  const gone = [edit(BOOK, [[word, ""]]), APP];
  for (const r of [pair(comment("x1", word), gone), pair(gone, comment("x1", word))]) assert.deepEqual(r.ok ? [] : r.stops.map((s) => [s.kind, s.id, s.entry]), [["removedUnder", id, "start_x1"]]);
  const changed = [edit(BOOK, [[word, word.replace(/>([^<]*)</, ">$1x<")]]), APP];
  const r = pair(comment("x1", word), changed);
  assert.deepEqual(r.ok && r.reviews, [{ file: "a.xml", id, entry: "start_x1", by: "latest" }]);
});

test("the same identifier for two new comments: the own one moves on in both files", () => {
  const all = [...BOOK.matchAll(/<w [^>]*>[^<]*<\/w>/g)].map((m) => m[0]);
  const r = pair(comment("7", all[0]), comment("7", all[1]));
  assert.ok(r.ok, JSON.stringify(r));
  if (!r.ok) return;
  assert.deepEqual(Object.keys(r.renamed).sort(), ["end_7", "start_7"]);
  for (const now of Object.values(r.renamed)) {
    assert.equal(r.texts["a.xml"]?.split(`xml:id="${now}"`).length, 2);
    assert.equal(r.texts["a.app.xml"]?.split(`"#${now}"`).length, 2);
  }
});

// Cases the simulation of several persons found (handin-simulation.mjs), each by itself.
const [vier, januar, jahr] = [`<w xml:id="w15" lemma="4.">4.</w>`, `<w xml:id="w16" lemma="Januar">Januar</w>`, `<w xml:id="w17" lemma="1935">1935</w>`];
const [janu, ar] = [`<w xml:id="w16" lemma="Janu">Janu</w>`, `<w xml:id="w18" lemma="ar">ar</w>`];
const around = (/** @type {string} */ name, /** @type {string} */ key, /** @type {string} */ inner) => `<${name} key="${key}">${inner}</${name}>`;

test("a mark that begins or ends at a part of a split word crosses or surrounds the other side's mark on the whole word", () => {
  // The own mark begins at the second part, the other one ends behind the whole word: they cross.
  const stop = (/** @type {any} */ r) => kinds(r).map((/** @type {string} */ k) => k.split(" ")[0]);
  assert.deepEqual(stop(merge(WORDS, [[`${januar} ${jahr}`, `${janu} ${around("placeName", "b", `${ar} ${jahr}`)}`]], [[`${vier} ${januar}`, around("placeName", "a", `${vier} ${januar}`)]])), ["mark"]);
  assert.deepEqual(stop(merge(WORDS, [[`${vier} ${januar}`, `${around("placeName", "b", `${vier} ${janu}`)} ${ar}`]], [[januar, around("persName", "a", januar)]])), ["mark"]);
  assert.ok(text(merge(WORDS, [[`${januar} ${jahr}`, `${janu} ${around("placeName", "b", `${ar} ${jahr}`)}`]], [[jahr, around("persName", "a", jahr)]])).includes(`${janu} ${around("placeName", "b", `${ar} ${around("persName", "a", jahr)}`)}`));
});

test("a new word under the identifier of a word removed since the state fetched gets a free one", () => {
  // Joining removed w17, and a numbering by the highest number gave w17 again when another word was split.
  const mine = /** @type {[string, string][]} */ ([[`${januar} ${jahr}`, `<w xml:id="w16" lemma="Januar1935">Januar1935</w>`], [nizza, `<w xml:id="w13" lemma="Niz">Niz</w> <w xml:id="w17" lemma="za">za</w>`]]);
  for (const latest of [[], [[">karl<", ">Karl<"]]]) {
    const r = merge(WORDS, mine, /** @type {[string, string][]} */ (latest));
    assert.ok(text(r).includes(`<w xml:id="w18" lemma="za">za</w>`));
    assert.deepEqual(r.ok && r.renamed, { w17: "w18" });
    // A note of others on the removed word goes to the word it became part of and never to the new one.
    assert.deepEqual(r.ok && r.follow.mine("w17", "w17"), { from: "w16", to: "w16" });
  }
  // The same word at another place keeps its identifier.
  assert.deepEqual(kinds(merge(WORDS, [[`${der}<anchor`, "<anchor"], [nizza, `${der} ${nizza}`]], [[">karl<", ">Karl<"]])), []);
});

test("what is left of a removed word belongs to that word and never to the one before it", () => {
  // Others left "er" of "der" under a new identifier: a name around "karl" does not grow over it.
  const er = `<w xml:id="w18" lemma="er">er</w>`;
  assert.ok(text(merge(WORDS, [[karl, around("persName", "a", karl)]], [[der, er]])).includes(`${around("persName", "a", karl)} ${er}`));
});

// What an independent reading of the merge found (journal, 2026-12-22).
const es = `<w xml:id="w10" lemma="es">es</w>`;
const horte = `<w xml:id="w11" lemma="hören">hoͤrte</w>`;
const PLAIN = "<TEI><text><body><p>Er kam nach Wien und blieb dort lange.</p></body></text></TEI>";
/** @param {[string, string][]} mine @param {[string, string][]} latest @param {any} [more] */
const plain = (mine, latest, more = {}) => merge(PLAIN, mine, latest, { words: null, ...more });

test("two different insertions at one place stop, and a decision takes one of them", () => {
  const add = (/** @type {string} */ x) => /** @type {[string, string][]} */ ([["kam nach", `kam ${x} nach`]]);
  const r = plain(add("nicht"), add("niemals"));
  assert.ok(!r.ok);
  assert.deepEqual(r.stops.map((s) => [s.kind, s.mine, s.latest, s.choice]), [["place", "nicht", "niemals", true]]);
  for (const [side, word] of /** @type {const} */ ([["mine", "nicht"], ["latest", "niemals"]])) assert.equal(text(plain(add("nicht"), add("niemals"), { decisions: { [r.stops[0].key]: side } })), edit(PLAIN, add(word)));
  // For another version the decision does not count.
  assert.ok(!plain(add("nicht"), add("nie"), { decisions: { [r.stops[0].key]: "mine" } }).ok);
  assert.equal(text(plain(add("nicht"), add("nicht"))), edit(PLAIN, add("nicht")));
  const word = (/** @type {string} */ x) => /** @type {[string, string][]} */ ([[karl, `<w xml:id="w18" lemma="${x}">${x}</w> ${karl}`]]);
  assert.deepEqual(kinds(merge(WORDS, word("und"), word("vnd"))).map((k) => k.split(" ")[0]), ["place"]);
  assert.deepEqual(kinds(merge(WORDS, [[karl, `<pb n="2"/>${karl}`]], [[karl, `<pb n="3"/>${karl}`]])).map((k) => k.split(" ")[0]), ["place"]);
});

test("a stop shows everything its decision takes back, and a change of any of it asks again", () => {
  const mine = /** @type {[string, string][]} */ ([["nach Wien und blieb dort", "heim"]]);
  const latest = /** @type {[string, string][]} */ ([["Wien", "Graz"], ["dort", "da"]]);
  const r = plain(mine, latest);
  assert.ok(!r.ok);
  assert.deepEqual(r.stops.map((s) => [s.base, s.mine, s.latest]), [["nach Wien und blieb dort", "heim", "nach Graz und blieb da"]]);
  const decisions = { [r.stops[0].key]: "mine" };
  assert.equal(text(plain(mine, latest, { decisions })), edit(PLAIN, mine));
  assert.equal(text(plain(mine, latest, { decisions: { [r.stops[0].key]: "latest" } })), edit(PLAIN, latest));
  assert.ok(!plain(mine, [["Wien", "Graz"], ["dort", "hier"]], { decisions }).ok);
  assert.ok(!plain(mine, [["Wien", "Graz"], ["und", "und froh"], ["dort", "da"]], { decisions }).ok);
});

test("what one side moved and the other removed or changed stops, and no side can simply win", () => {
  const swap = /** @type {[string, string][]} */ ([[`${es} ${horte}`, `${horte} ${es}`]]);
  const gone = /** @type {[string, string][]} */ ([[`${es} `, ""]]);
  for (const r of [merge(WORDS, swap, gone), merge(WORDS, gone, swap), merge(WORDS, swap, [[">es<", ">ez<"]])]) assert.deepEqual(r.ok ? [] : r.stops.map((s) => [s.kind, s.id, s.choice]), [["word", "w10", false]]);
  // A whole paragraph moved.
  const second = /** @type {RegExpMatchArray} */ (WORDS.match(/<p><lb n="3"[\s\S]*?<\/p>/))[0];
  const moved = edit(WORDS, [[second, ""]]).replace("<body>", () => `<body>${second}`);
  for (const [mine, latest] of [[moved, edit(WORDS, gone)], [edit(WORDS, gone), moved]]) assert.deepEqual(kinds(mergeFiles({ files: [{ name: "a.xml", base: WORDS, mine, latest }], words })), ["word w10"]);
  // The same in a text without identifiers.
  const r = plain([["nach Wien und", "und nach Wien"]], [[" und", ""]]);
  assert.deepEqual(r.ok ? [] : r.stops.map((s) => [s.kind, s.choice]), [["place", false]]);
});

test("a paragraph both moved to the same place stands once", { todo: "stops as damaged, which loses nothing: a run that begins or ends within an element is not known as the same on both sides" }, () => {
  const second = /** @type {RegExpMatchArray} */ (WORDS.match(/<p><lb n="3"[\s\S]*?<\/p>/))[0];
  const moved = edit(WORDS, [[second, ""]]).replace("<body>", () => `<body>${second}`);
  const latest = edit(moved, [[">Nizza</w>", ">Nitza</w>"]]);
  assert.equal(text(mergeFiles({ files: [{ name: "a.xml", base: WORDS, mine: moved, latest }], words })), latest);
});

test("a page break moved by both to different places stops, and moved alike it stands once", () => {
  const base = edit(WORDS, [[karl, `<pb n="2"/>${karl}`]]);
  const to = (/** @type {string} */ word) => /** @type {[string, string][]} */ ([[`<pb n="2"/>`, ""], [word, `<pb n="2"/>${word}`]]);
  assert.deepEqual(kinds(merge(base, to(sprach), to(der))).map((k) => k.split(" ")[0]), ["place"]);
  assert.equal(text(merge(base, to(sprach), to(sprach))), edit(base, to(sprach)));
});

test("what both moved to the same place stands once, also where one of them took away what follows", () => {
  const P = `<pb n="2"/>`;
  const run = (/** @type {string} */ base, /** @type {string} */ mine, /** @type {string} */ latest, /** @type {any} */ slot = null) => mergeFiles({ files: [{ name: "a.xml", base: `<p>${base}</p>`, mine: `<p>${mine}</p>`, latest: `<p>${latest}</p>` }], words: slot });
  const w = (/** @type {string} */ s) => s.replace(/\bw\d+/g, (id) => `<w xml:id="${id}">${id}</w>`).replaceAll("P", P);
  const cases = /** @type {[string, string, string, string, any][]} */ ([
    [`aa ${P}bb dd ee ff gg`, `aa bb dd ${P}ee ff gg`, `aa bb dd ${P}ff gg`, `aa bb dd ${P}ff gg`, null],
    ["aa cc bb dd ee ff gg", "aa bb dd cc ee ff gg", "aa bb dd cc ff gg", "aa bb dd cc ff gg", null],
    [w("w1 P w2 w3 w4 w5"), w("w1 w2 w3 P w4 w5"), w("w1 w2 w3 P w5"), w("w1 w2 w3 P w5"), words],
    [`aa ${P}bb dd ee ff`, `aa bb dd neu ${P}ee ff`, `aa bb dd ${P}ff`, `aa bb dd neu ${P}ff`, null],
    ["aa <q>xx yy</q> bb dd ee ff", "aa bb dd <q>xx yy</q> ee ff", "aa bb dd <q>xx yy</q> ff", "aa bb dd <q>xx yy</q> ff", null],
    [w("w1 w2 w3 xx w4"), w("w2 w3 w1 xx w4"), w("w2 w3 w1 w4"), w("w2 w3 w1 w4"), words],
    [w("w1 w2 w3 xx w4"), w("w2 w3 neu w1 xx w4"), w("w2 w3 w1 w4"), w("w2 w3 neu w1 w4"), words],
    [`aa <q xml:id="q">xx yy</q> bb cc dd gg hh ee ff`, `aa bb cc dd gg hh neu <q xml:id="q">xx yy</q> ee ff`, `aa bb cc dd gg hh <q xml:id="q">xx yy</q> ff`, `aa bb cc dd gg hh neu <q xml:id="q">xx yy</q> ff`, null],
    ["aa bb cc dd", "aa neu cc dd", "aa neu bb cc dd", "aa neu cc dd", null],
    ["aa bb cc dd", "aa neu cc dd", "aa bb neu cc dd", "aa neu cc dd", null],
  ]);
  for (const [base, mine, latest, want, slot] of cases) for (const [a, b] of [[mine, latest], [latest, mine]]) assert.equal(text(run(base, a, b, slot)), `<p>${want}</p>`);
  // The rest of a split word belongs to that word, so an equal word of the others in place of the next one is another.
  const [ab, cd] = [`<w xml:id="w1">ab</w>`, `<w xml:id="w9">cd</w>`];
  assert.deepEqual(kinds(run(`<w xml:id="w1">abcd</w> xx`, `${ab} ${cd} xx`, `<w xml:id="w1">abcd</w> ${cd}`, words)), ["doubleId w9"]);
  // With something of one side between the two nothing says where it belongs.
  assert.deepEqual(kinds(run(`aa ${P}bb dd ee ff`, `aa bb dd ${P} neu ee ff`, `aa bb dd ${P}ff`)).map((k) => k.split(" ")[0]), ["place"]);
});

test("of two insertions with something else beside them no side can simply win", () => {
  const add = (/** @type {string} */ x) => /** @type {[string, string][]} */ ([[karl, `<w xml:id="${x}">${x}</w> ${karl}`]]);
  const choices = (/** @type {any} */ r) => (r.ok ? [] : r.stops.map((/** @type {any} */ s) => [s.kind, s.choice]));
  assert.deepEqual(choices(merge(WORDS, add("w18"), add("w19"))), [["place", true]]);
  for (const side of ["mine", "latest"]) assert.deepEqual(choices(merge(WORDS, add("w18"), add("w19"), { notes: { [side]: [{ id: "n", from: side === "mine" ? "w18" : "w19", to: side === "mine" ? "w18" : "w19" }] } })), [["place", false]]);
  // A mark that begins there would go with the insertion and is not shown.
  const marked = /** @type {[string, string][]} */ ([[karl, `<w xml:id="w18">w18</w> ${around("persName", "a", karl)}`]]);
  for (const r of [merge(WORDS, marked, add("w19")), merge(WORDS, add("w19"), marked)]) assert.deepEqual(choices(r), [["place", false]]);
});

test("a new word that only got the identifier of a removed one is not that word at another place", () => {
  const gone = /** @type {[string, string]} */ ([` ${jahr}`, ""]);
  const r = merge(WORDS, [gone, [nizza, `<w xml:id="w13" lemma="Niz">Niz</w> <w xml:id="w17" lemma="za">za</w>`]], [gone]);
  assert.equal(text(r), edit(WORDS, [gone, [nizza, `<w xml:id="w13" lemma="Niz">Niz</w> <w xml:id="w18" lemma="za">za</w>`]]));
});
