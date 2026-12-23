// Paired readings (js/pairs.js): an abbreviation with its expansion and an
// error with its correction, set, changed and removed as text, with the
// reading of the word that follows the second one (words.normalised). The
// texts are made up for the cases.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { actionProblem, asks, checkAgainstSchema, loadActions, wrapping } from "../../docs/core/js/actions.js";
import { checkEdition } from "../../docs/core/js/edition-check.js";
import { scan } from "../../docs/core/js/lib/xmlscan.js";
import { changePair, idsOutside, pairAt, pairTarget, readingIn, removePair, setPair, suggestSecond } from "../../docs/core/js/pairs.js";
import { schemaReader } from "../../docs/core/js/schema.js";
import { settle, wordModel } from "../../docs/core/js/words.js";
import edition from "../editions/words/edition/edition.js";

const SCHEMA = JSON.parse(readFileSync(new URL("../../docs/core/edition.schema.json", import.meta.url), "utf8"));
const LABELS = JSON.parse(readFileSync(new URL("../../docs/core/labels/de.json", import.meta.url), "utf8"));

const WORDS = {
  element: "w",
  punctuation: "pc",
  readings: ["orig"],
  firstChild: ["choice"],
  keep: ["lb", "anchor"],
  normalised: { attribute: "norm", letters: { ſ: "s" } },
};
const VIEW = { lineBreak: "lb", blocks: ["p", "ab"], root: "body" };
const ABBR = { element: "abbr", within: "choice", pair: { element: "expan", label: "Auflösung" } };
const SIC = { element: "sic", within: "choice", pair: { element: "corr", label: "Berichtigung", empty: true } };
const block = { words: WORDS, view: VIEW, block: true };
const inline = { ...block, block: false };

const like = (/** @type {string} */ s) => ({ length: s.length, sliceString: (/** @type {number} */ a, /** @type {number} */ b) => s.slice(a, b) });
/** @param {string} text @param {{ from: number, to: number, insert: string }[]} changes */
function applied(text, changes) {
  let out = "";
  let at = 0;
  for (const c of [...changes].sort((a, b) => a.from - b.from || a.to - b.to)) {
    assert.ok(c.from >= at, "changes overlap");
    out += text.slice(at, c.from) + c.insert;
    at = c.to;
  }
  return out + text.slice(at);
}
const doc = (/** @type {string} */ lines) => `<TEI>\n  <text>\n    <body>\n      <p>\n${lines}      </p>\n    </body>\n  </text>\n</TEI>\n`;
/** The document after setting a pair on the passage [[…]] of a text. @param {string} marked @param {any} action @param {string} value @param {any} [context] */
function set(marked, action, value, context = block) {
  const from = marked.indexOf("[[");
  const to = marked.indexOf("]]") - 2;
  const text = marked.replace("[[", "").replace("]]", "");
  const target = pairTarget(like(text), from, to, action, context);
  if ("refused" in target) return { text, refused: target.refused, out: text, outcome: /** @type {any} */ (null) };
  const outcome = setPair(like(text), target, action, value, context);
  return { text, refused: "refused" in outcome ? outcome.refused : "", out: "changes" in outcome ? applied(text, outcome.changes) : text, outcome: /** @type {any} */ (outcome) };
}
const found = (/** @type {string} */ text, /** @type {any} */ action, /** @type {string} */ at = `<${action.element}`) => /** @type {any} */ (pairAt(like(text), text.indexOf(at) + 1, action));

const LETTERS = doc(`        <w norm="sinn\u0113" orig="\u017finn\u0113" xml:id="w1">\u017finn[[\u0113]]</w>\n`);
const LETTERS_SET = doc(`        <w norm="sinnen" orig="\u017finn\u0113" xml:id="w1">\u017finn<choice>
            <abbr>\u0113</abbr>
            <expan>en</expan>
          </choice>
        </w>\n`);
const WHOLE = doc(`        <w norm="v\u0304" orig="v\u0304">[[v\u0304]]</w>\n        <w norm="der" orig="der">der</w>\n`);
const WHOLE_SET = doc(`        <w norm="vnd" orig="v\u0304">
          <choice>
            <abbr>v\u0304</abbr>
            <expan>vnd</expan>
          </choice>
        </w>\n        <w norm="der" orig="der">der</w>\n`);

test("a pair on letters or on a whole word stands in the written form, and removing it gives the bytes back", () => {
  for (const [marked, expected, value] of [[LETTERS, LETTERS_SET, "en"], [WHOLE, WHOLE_SET, "vnd"]]) {
    const { text, out, outcome } = set(marked, ABBR, value);
    assert.equal(out, expected);
    assert.equal(outcome.kept, undefined);
    const removed = /** @type {any} */ (removePair(like(out), found(out, ABBR), block));
    assert.equal(applied(out, removed.changes), text);
  }
});

test("a word chosen by its element gets the pair inside it, as a word chosen by its text", () => {
  const marked = WHOLE.replace("[[", "").replace("]]", "").replace('<w norm="v', '[[<w norm="v').replace("</w>", "</w>]]");
  assert.equal(set(marked, ABBR, "vnd").out, WHOLE_SET);
});

test("without lines of their own the tags stand in the line", () => {
  const { text, out } = set(LETTERS, ABBR, "en", inline);
  assert.equal(out, text.replace('norm="sinn\u0113"', 'norm="sinnen"').replace("nn\u0113<", "nn<choice><abbr>\u0113</abbr><expan>en</expan></choice><"));
  assert.equal(applied(out, /** @type {any} */ (removePair(like(out), found(out, ABBR), inline)).changes), text);
});

test("a pair before letters and one in a mark inside the word keep the letters beside them on their line", () => {
  const { text, out } = set(doc(`        <w orig="Bzu">[[Bz]]u</w>\n`), SIC, "z");
  assert.equal(out, doc(`        <w orig="Bzu">
          <choice>
            <sic>Bz</sic>
            <corr>z</corr>
          </choice>u</w>\n`));
  assert.equal(applied(out, /** @type {any} */ (removePair(like(out), found(out, SIC), block)).changes), text);
  const inMark = set(doc(`        <w orig="ab">a<hi>[[b]]</hi></w>\n`), SIC, "c");
  assert.equal(inMark.out, doc(`        <w orig="ab">a<hi>
            <choice>
              <sic>b</sic>
              <corr>c</corr>
            </choice>
          </hi></w>\n`));
  assert.equal(applied(inMark.out, /** @type {any} */ (removePair(like(inMark.out), found(inMark.out, SIC), block)).changes), inMark.text);
});

test("a pair around several words takes lines of its own and leaves their readings", () => {
  const { text, out } = set(doc(`        [[<w norm="" orig="C">C</w>\n        <w norm="" orig="M">M</w>]]\n`), ABBR, "Caput");
  assert.equal(out, doc(`        <choice>
          <abbr>
        <w norm="" orig="C">C</w>\n        <w norm="" orig="M">M</w>
          </abbr>
          <expan>Caput</expan>
        </choice>\n`));
  assert.equal(applied(out, /** @type {any} */ (removePair(like(out), found(out, ABBR), block)).changes), text);
});

test("a normalised reading a person wrote stays and is named, one that is right already stays without a word", () => {
  const own = set(LETTERS.replace('norm="sinn\u0113"', 'norm="Sinne"'), ABBR, "en");
  assert.ok(own.out.includes('norm="Sinne"'));
  assert.deepEqual(own.outcome.kept, { value: "Sinne", expected: "sinnen" });
  const right = set(LETTERS.replace('norm="sinn\u0113"', 'norm="sinnen"'), ABBR, "en");
  assert.ok(right.out.includes('norm="sinnen"'));
  assert.equal(right.outcome.kept, undefined);
  assert.equal(right.outcome.reads, undefined);
  const none = set(LETTERS.replace('norm="sinn\u0113" ', ""), ABBR, "en");
  assert.ok(!none.out.includes("norm="));
});

test("a hyphen inside the word is no part of the normalised reading where it was none before", () => {
  const { out } = set(doc(`        <w norm="landmann" orig="landmann">land<pc>-</pc>[[mann]]</w>\n`), SIC, "leute");
  assert.ok(out.includes('norm="landleute"'));
  assert.ok(set(doc(`        <w norm="land-mann" orig="landmann">land<pc>-</pc>[[mann]]</w>\n`), SIC, "leute").out.includes('norm="land-leute"'));
});

test("changing writes the text of the second reading alone, the same reading nothing", () => {
  const text = LETTERS_SET;
  const same = /** @type {any} */ (changePair(like(text), found(text, ABBR), ABBR, "en", block));
  assert.deepEqual(same.changes, []);
  const changed = /** @type {any} */ (changePair(like(text), found(text, ABBR), ABBR, "e & m", block));
  assert.equal(applied(text, changed.changes), text.replace(">en<", ">e &amp; m<").replace('norm="sinnen"', 'norm="sinne &amp; m"'));
  assert.equal(changed.reads, "sinne & m");
});

test("an error without a correction gets one, and an empty correction stays an element of two tags", () => {
  const alone = doc(`        <w orig="dder">\n          <choice>\n            <sic>dder</sic>\n          </choice>\n        </w>\n`);
  const pair = found(alone, SIC);
  assert.equal(readingIn(like(alone), pair.second), "");
  assert.equal(applied(alone, /** @type {any} */ (changePair(like(alone), pair, SIC, "der", block)).changes), alone.replace("</sic>", "</sic>\n            <corr>der</corr>"));
  assert.ok(set(doc(`        <w orig="dder">[[d]]der</w>\n`), SIC, "").out.includes("<corr></corr>"));
  const empty = doc(`        <w orig="dder">\n          <choice>\n            <sic>d</sic>\n            <corr/>\n          </choice>der</w>\n`);
  assert.equal(applied(empty, /** @type {any} */ (changePair(like(empty), found(empty, SIC), SIC, "e", block)).changes), empty.replace("<corr/>", "<corr>e</corr>"));
});

test("a second reading with marks is changed in the text, one that is a word keeps its readings in step", () => {
  const marks = doc(`        <w orig="ab">\n          <choice>\n            <sic>ab</sic>\n            <corr>a<pc>-</pc>c</corr>\n          </choice>\n        </w>\n`);
  assert.match(/** @type {any} */ (changePair(like(marks), found(marks, SIC), SIC, "ac", block)).refused, /Berichtigung/);
  const word = doc(`        <choice>\n          <sic>\n            <w norm="ir" orig="ir">ir</w>\n          </sic>\n          <corr>\n            <w norm="i\u017f" orig="i\u017f">i\u017f</w>\n          </corr>\n        </choice>\n`);
  const changed = applied(word, /** @type {any} */ (changePair(like(word), found(word, SIC), SIC, "in", block)).changes);
  assert.ok(changed.includes('orig="in">in</w>'));
});

test("nothing is written over a pair, across the edge of a word or with a character that cannot stand", () => {
  const inside = LETTERS_SET.replace(">en<", ">[[e]]n<");
  assert.match(set(inside, ABBR, "x").refused, /schon eine zweite Lesung/);
  assert.match(set(LETTERS_SET.replace("        <w ", "        [[<w ").replace("</w>", "</w>]]"), ABBR, "x").refused, /schon eine zweite Lesung/);
  assert.match(set(LETTERS, ABBR, " ").refused, /Auflösung/);
  assert.match(set(LETTERS, ABBR, "\u0001").refused, /U\+0001/);
  // The whole word with its abbreviation may be an error as a whole.
  const error = set(LETTERS_SET.replace("        <w ", "        [[<w ").replace("</w>", "</w>]]"), SIC, "sinne");
  assert.ok(error.out.includes("<sic>\u017finn<choice>") && error.out.includes('norm="sinne"'), error.refused);
  assert.equal(applied(error.out, /** @type {any} */ (removePair(like(error.out), found(error.out, SIC), block)).changes), error.text);
  // An abbreviation inside the erroneous reading is another pair and may stand there.
  const nested = LETTERS_SET.replaceAll("abbr>", "sic>").replaceAll("expan>", "corr>").replace("<sic>\u0113", "<sic>[[\u0113]]");
  assert.equal(set(nested, ABBR, "en").refused, "");
});

test("a pair is found on its tags and its readings, and only by the entry that writes it", () => {
  const text = LETTERS_SET;
  for (const at of ["<choice", "<abbr", "\u0113</abbr", "en</expan", "</choice"]) assert.equal(found(text, ABBR, at)?.openFrom, text.indexOf("<choice"), at);
  assert.equal(found(text, SIC, "<abbr"), null);
  assert.equal(found(text, ABBR, "sinn\u0113"), null);
  assert.equal(found(`<!-- <choice><abbr>a</abbr><expan>b</expan></choice> -->${text}`, ABBR)?.openFrom, undefined);
});

test("the field starts with what the word reads there, then with the most frequent second reading, then with the text", () => {
  const start = (/** @type {string} */ marked) => {
    const text = marked.replace("[[", "").replace("]]", "");
    const target = /** @type {any} */ (pairTarget(like(text), marked.indexOf("[["), marked.indexOf("]]") - 2, ABBR, block));
    return suggestSecond(like(text), target, ABBR, block);
  };
  assert.equal(start(LETTERS.replace('norm="sinn\u0113"', 'norm="sinnen"')), "en");
  assert.equal(start(LETTERS), "\u0113");
  const others = `<w>\n<choice>\n<abbr>\u0113</abbr>\n<expan>em</expan>\n</choice></w>`;
  assert.equal(start(LETTERS.replace("</p>", `${others}${others}${others.replace("em", "en")}</p>`)), "em");
});

test("the identifiers a removal takes away are those outside the first reading", () => {
  const text = `<choice xml:id="c"><abbr xml:id="a">x<pc xml:id="p">.</pc></abbr><expan xml:id="e">y</expan></choice>`;
  assert.deepEqual(idsOutside(like(text), found(text, ABBR)), ["c", "a", "e"]);
});

test("typing in the second reading takes the normalised reading along", () => {
  const text = LETTERS_SET;
  const model = wordModel(text, scan(text).tokens, WORDS, VIEW);
  const at = text.indexOf("en</expan>") + 1;
  const typed = /** @type {any} */ (settle(model, [{ from: at, to: at + 1, insert: "m" }], (/** @type {string} */ s) => scan(s).tokens));
  assert.equal(applied(text, [...typed.changes, { from: at, to: at + 1, insert: "m" }]), text.replace(">en<", ">em<").replace('norm="sinnen"', 'norm="sinnem"'));
});

const ENTRY = { id: "abbreviation", label: "Abkürzung auflösen", key: "a", element: "abbr", within: "choice", pair: { element: "expan", label: "Auflösung" }, views: ["xml", "text"], enabled: true };

test("the registry takes a second reading only with the element around both, and with nothing that writes otherwise", () => {
  assert.equal(actionProblem(ENTRY), "");
  assert.equal(actionProblem({ ...ENTRY, within: undefined }), LABELS["registry.pairWithin"]);
  assert.equal(actionProblem({ ...ENTRY, pair: { ...ENTRY.pair, element: "abbr" } }), LABELS["registry.pairWithin"]);
  assert.match(actionProblem({ ...ENTRY, pair: { ...ENTRY.pair, lable: "x" } }), /lable \(pair\)/);
  for (const pair of [null, "expan", { element: "expan" }, { element: "1", label: "x" }, { ...ENTRY.pair, empty: "yes" }]) assert.equal(actionProblem({ ...ENTRY, pair }), LABELS["registry.pair"]);
  for (const more of [{ fixed: { type: "x" } }, { attributes: [{ name: "resp" }] }, { wraps: false, attributes: [{ name: "resp" }] }, { resolves: { kind: "k", label: "l", marker: "^(.)$" } }]) assert.equal(actionProblem({ ...ENTRY, ...more }), LABELS["registry.pairPlain"]);
  assert.equal(asks(/** @type {any} */ (ENTRY)), true);
  // A proposal writes one element, so it finds no entry that writes three.
  assert.deepEqual(wrapping([/** @type {any} */ (ENTRY)]), []);
});

test("the schema refuses a second reading whose elements it does not know in the element around them", () => {
  const reader = schemaReader(readFileSync(new URL("../../docs/core/schemas/tei-p5-4.11.0/tei_all.rng", import.meta.url), "utf8"));
  const refused = (/** @type {any} */ more) => checkAgainstSchema(loadActions({ actions: [{ ...ENTRY, ...more }] }), reader)[0].refused;
  assert.equal(refused({}), "");
  assert.equal(refused({ element: "sic", pair: { element: "corr", label: "Berichtigung" } }), "");
  assert.notEqual(refused({ pair: { element: "expansion", label: "x" } }), "");
  assert.match(refused({ pair: { element: "body", label: "x" } }), /<body>.*<choice>/);
});

test("an attribute follows the first reading or the second, not both", () => {
  const slots = (/** @type {string[]} */ readings) => checkEdition({ ...edition, words: { ...edition.words, readings, normalised: { attribute: "norm", letters: { ſ: "s" } } } }, SCHEMA).map((/** @type {any} */ p) => p.slot);
  assert.deepEqual(slots(["orig"]), []);
  assert.equal(slots(["orig", "norm"]).length, 1);
});
