// Setting, moving and removing the beginnings of counted passages
// (js/numbering.js) on the trial edition under test/editions/counted: the
// bytes an edit writes, what it refuses and why, the number expected next and
// what stands out in the numbers. Every edit is compared with the whole
// document, so a change beside the boundary fails the case.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { checkEdition, withDefaults } from "../../docs/core/js/edition-check.js";
import * as numbering from "../../docs/core/js/numbering.js";

const { applied, endPassage, expectedAt, gapsIn, itemsIn, moveBoundary, numberingRules, onlyBoundaries, passageAt, readNumbering, removeBoundary, renumber, rowsOf, sectionsOf, setBoundary } = numbering;
const COUNTED = join(import.meta.dirname, "..", "editions", "counted");
const { default: edition } = await import("../editions/counted/edition/edition.js");
const full = withDefaults(edition);
const rules = numberingRules(full.numbering, full.textView, full.words);
const bach = await readFile(join(COUNTED, "data", "bach.xml"), "utf8");
const berg = await readFile(join(COUNTED, "data", "berg.xml"), "utf8");

const read = (/** @type {string} */ text) => readNumbering(text, rules);
/** The place of a word by its identifier. @param {string} text @param {string} id */
const word = (text, id) => text.indexOf(`<w xml:id="${id}"`);
/** @param {numbering.Model} m @param {string} id */
const passage = (m, id) => {
  const all = m.parts.flatMap((p) => p.children).flatMap((c) => [c, ...c.children]);
  return /** @type {numbering.Node} */ (all.find((n) => n.id === id));
};
/** The text after an edit, which may change nothing but boundaries. @param {string} text @param {numbering.Result} result */
function done(text, result) {
  assert.ok("changes" in result, "reason" in result ? result.reason : "");
  const after = applied(text, result.changes);
  assert.equal(onlyBoundaries(read(text), read(after)), true, "nothing but boundaries changes");
  return after;
}
const reason = (/** @type {numbering.Result} */ result) => ("reason" in result ? result.reason : "");
/** Sets a beginning with the number expected at the word. @param {string} text @param {string} id */
function setNext(text, id) {
  const m = read(text);
  const expected = /** @type {{ level: number, label: string }} */ (expectedAt(m, word(text, id)));
  return done(text, setBoundary(m, word(text, id), expected));
}

test("the slot is checked: two levels at most, one place for the number", async () => {
  const schema = JSON.parse(await readFile(join(import.meta.dirname, "../../docs/core/edition.schema.json"), "utf8"));
  const slots = (/** @type {object} */ change) => checkEdition({ ...edition, numbering: { ...edition.numbering, ...change } }, schema).map((p) => p.slot);
  assert.deepEqual(slots({}), []);
  assert.deepEqual(slots({ levels: [...edition.numbering.levels, { element: "seg", label: "Teil" }] }), ["numbering.levels"]);
  assert.deepEqual(slots({ form: "{parent}" }), ["numbering.form"]);
  assert.deepEqual(slots({ leads: [{ element: "anchor", attribute: "xml:id", pattern: "(" }] }), ["numbering.leads[0].pattern"]);
  assert.deepEqual(slots({ counts: { Bach: ["5"] } }), ["numbering.counts.Bach[0]"]);
});

test("the first beginning of an uncounted book opens a chapter and its first verse", () => {
  const text = setNext(berg, "w1");
  assert.ok(
    text.includes(`      <div type="book" xml:id="Berg">
        <div xml:id="Berg.1">
        <p>
          <l xml:id="Berg.1.1">
          <pb n="1r"/>
          <cb/>
          <lb/>
          <w xml:id="w1">Der</w>`),
    text.slice(600, 1000),
  );
  assert.ok(text.endsWith("<pc>.</pc>\n          </l>\n        </p>\n        </div>\n      </div>\n    </body>\n  </text>\n</TEI>\n"), text.slice(-200));
});

test("verses and a chapter are set one after another, and the count of the edition leads to the next chapter", () => {
  let text = setNext(berg, "w1");
  for (const id of ["w7", "w18", "w26", "w29"]) text = setNext(text, id);
  const m = read(text);
  assert.deepEqual(m.parts[0].children.map((c) => [c.id, ...c.children.map((v) => v.id)]), [
    ["Berg.1", "Berg.1.1", "Berg.1.2", "Berg.1.3"],
    ["Berg.2", "Berg.2.1", "Berg.2.2"],
  ]);
  // The paragraph is divided with the chapter, and the line break before the word goes with it.
  assert.ok(/<pc>\.<\/pc>\n +<\/l>\n +<\/p>\n +<\/div>\n +<div xml:id="Berg\.2">\n +<p>\n +<l xml:id="Berg\.2\.1">\n +<w xml:id="w26">/.test(text));
  // Taking all of them away again gives the bytes of the file.
  for (const id of ["Berg.2.2", "Berg.2", "Berg.1.4", "Berg.1.3", "Berg.1.2", "Berg.1"]) {
    const now = read(text);
    text = done(text, removeBoundary(now, passage(now, id)));
  }
  assert.equal(text, berg);
});

test("removing a verse and setting it again gives the bytes back, in every case the text holds", () => {
  for (const id of ["Bach.1.2", "Bach.1.4", "Bach.1.5", "Bach.2.3"]) {
    // The reference to a verse stands against its removal, so the case works on the document without it.
    const text = bach.replace("#Bach.1.2", "#w17");
    const m = read(text);
    const n = passage(m, id);
    const first = itemsIn(m, m.tokens[n.index].to, m.tokens[m.match[n.index]].from).items.find((x) => x.kind === "word");
    const without = done(text, removeBoundary(m, n));
    assert.equal(without.includes(`xml:id="${id}"`), false);
    const at = /** @type {string} */ (/xml:id="(w\d+)"/.exec(text.slice(first?.from))?.[1]);
    const back = done(without, setBoundary(read(without), word(without, at), { level: 1, label: n.label }));
    assert.equal(back, text, id);
  }
});

test("the line break and the start anchor go with the first word, the end anchor and the running head do not", () => {
  const m = read(bach);
  const text = done(bach, setBoundary(m, word(bach, "w39"), { level: 1, label: "6" }));
  assert.ok(text.includes(`<anchor xml:id="end_k2"/>
            </l>
            <l xml:id="Bach.1.6">
              <lb/>
              <w xml:id="w39">`));
  const anchored = done(bach, setBoundary(m, word(bach, "w29"), { level: 1, label: "4b" }));
  assert.ok(anchored.includes(`<pc>:</pc>
            </l>
            <l xml:id="Bach.1.4b">
              <anchor xml:id="start_k1"/>
              <w xml:id="w29">`));
});

test("what a boundary would divide is refused with its words", () => {
  const m = read(bach);
  const at = (/** @type {string} */ id) => reason(setBoundary(m, word(bach, id), { level: 1, label: "3" }));
  assert.equal(at("w21"), "Das Wort steht mitten in der Auszeichnung „Wer bist du , Bach“, die ein Anfang teilen würde. Wähle ihr erstes Wort oder nimm die Auszeichnung zuerst weg.");
  assert.match(at("f1"), /^Diese Stelle gehört nicht zum laufenden Text/);
  assert.equal(at("w26"), "Hier beginnt schon Vers 4.");
  // The first word of a mark takes the whole mark along.
  const text = done(bach, setBoundary(m, word(bach, "w20"), { level: 1, label: "3" }));
  assert.ok(text.includes(`<l xml:id="Bach.1.3">
              <persName>
                <w xml:id="w20">`));
  assert.match(reason(setBoundary(m, bach.indexOf("Keine"), { level: 1, label: "3" })), /außerhalb/);
  assert.match(reason(setBoundary(m, bach.indexOf("<pc>:") - 3, { level: 1, label: "3" })), /kein Wort/);
});

test("a number in use is refused, or the following are counted on", () => {
  const m = read(bach);
  const twice = setBoundary(m, word(bach, "w31"), { level: 1, label: "5" });
  assert.deepEqual(twice, { reason: "Vers 5 gibt es hier schon.", taken: true });
  const text = done(bach, setBoundary(m, word(bach, "w31"), { level: 1, label: "5", shift: true }));
  assert.deepEqual(passage(read(text), "Bach.1").children.map((v) => v.label), ["1", "2", "4", "5", "6"]);
  assert.match(reason(setBoundary(m, word(bach, "w31"), { level: 1, label: "vier" })), /keine Nummer/);
  // A part and a joined verse are numbers of their own.
  assert.ok("changes" in setBoundary(m, word(bach, "w31"), { level: 1, label: "4b" }));
  assert.equal(reason(setBoundary(m, word(bach, "w31"), { level: 1, label: "4-6" })), "Vers 4 gibt es hier schon.");
});

test("an identifier something points to is neither removed nor renumbered, in the document and beside it", () => {
  const m = read(bach);
  assert.match(reason(removeBoundary(m, passage(m, "Bach.1.2"))), /^Auf Bach\.1\.2 verweist/);
  assert.match(reason(renumber(m, passage(m, "Bach.1.2"), "3")), /^Auf Bach\.1\.2 verweist/);
  assert.match(reason(renumber(m, passage(m, "Bach.1.4"), "3", { others: ['<ref target="bach.xml#Bach.1.4"/>'] })), /^Auf Bach\.1\.4 verweist/);
  // A longer identifier is another one.
  assert.ok("changes" in renumber(m, passage(m, "Bach.1.4"), "3", { others: ['<ref target="bach.xml#Bach.1.44"/>'] }));
  // Moving keeps the identifier, so the reference stays right.
  const moved = done(bach, moveBoundary(m, passage(m, "Bach.1.2"), word(bach, "w9")));
  assert.ok(/<pc>,<\/pc>\n +<\/l>\n +<l xml:id="Bach\.1\.2">\n +<w xml:id="w9">/.test(moved));
});

test("a verse moves both ways within its neighbours, and back to the bytes of the file", () => {
  const m = read(bach);
  for (const id of ["w29", "w31", "w9"]) {
    const n = passage(m, id === "w9" ? "Bach.1.2" : "Bach.1.4");
    const away = done(bach, moveBoundary(m, n, word(bach, id)));
    assert.notEqual(away, bach);
    const now = read(away);
    assert.equal(done(away, moveBoundary(now, passage(now, n.id), word(away, id === "w9" ? "w14" : "w26"))), bach, id);
  }
  assert.match(reason(moveBoundary(m, passage(m, "Bach.1.4"), word(bach, "w36"))), /nur zwischen/);
  assert.equal(reason(moveBoundary(m, passage(m, "Bach.1.4"), word(bach, "w26"))), "Hier beginnt schon Vers 4.");
});

test("a chapter that begins inside a verse divides it, and the verses behind are counted from there", () => {
  const text = bach.replace("#Bach.1.2", "#w17").replace(/<div xml:id="Bach\.2">[^]*?<\/div>\s*/, "");
  const m = read(text);
  const divided = done(text, setBoundary(m, word(text, "w31"), { level: 0, label: "2" }));
  assert.deepEqual(read(divided).parts[0].children.map((c) => c.children.map((v) => v.id)), [["Bach.1.1", "Bach.1.2", "Bach.1.4"], ["Bach.2.1", "Bach.2.2"]]);
  // At the beginning of a verse that verse becomes the first.
  const begun = done(text, setBoundary(m, word(text, "w35"), { level: 0, label: "2" }));
  assert.deepEqual(read(begun).parts[0].children.map((c) => c.children.map((v) => v.id)), [["Bach.1.1", "Bach.1.2", "Bach.1.4"], ["Bach.2.1"]]);
  const now = read(begun);
  assert.equal(done(begun, removeBoundary(now, passage(now, "Bach.2"))), text);
});

test("the first chapter stays while it holds more than one verse, and a number in use is not given twice", () => {
  const m = read(bach);
  assert.match(reason(removeBoundary(m, passage(m, "Bach.1"))), /^Vor Kapitel 1/);
  assert.equal(reason(renumber(m, passage(m, "Bach.1.4"), "5")), "Vers 5 gibt es hier schon.");
});

test("a chapter moves with its first verse", () => {
  const text = bach.replace("#Bach.1.2", "#w17");
  const m = read(text);
  const moved = done(text, moveBoundary(m, passage(m, "Bach.2"), word(text, "w44")));
  assert.deepEqual(read(moved).parts[0].children.map((c) => c.children.map((v) => v.id)), [
    ["Bach.1.1", "Bach.1.2", "Bach.1.4", "Bach.1.5"],
    ["Bach.2.1", "Bach.2.3", "Bach.2.2"],
  ]);
  const now = read(moved);
  assert.equal(passageAt(now, word(moved, "w43"))?.id, "Bach.1.5");
  assert.equal(done(moved, moveBoundary(now, passage(now, "Bach.2"), word(moved, "w42"))), text);
});

test("text can stand in no passage, and the next beginning starts from there", () => {
  const m = read(bach);
  const text = done(bach, endPassage(m, word(bach, "w39")));
  assert.ok(/<anchor xml:id="end_k2"\/>\n +<\/l>\n +<lb\/>\n +<w xml:id="w39">/.test(text), "the text behind stands outside");
  assert.equal(passageAt(read(text), word(text, "w40"))?.id, "Bach.1");
  assert.deepEqual(expectedAt(read(text), word(text, "w40")), { level: 0, label: "2", taken: true }, "the count of five verses is reached");
});

test("a verse ended at its own first word loses its tags only, and its words stand in no verse", () => {
  const m = read(bach);
  const text = done(bach, endPassage(m, word(bach, "w35")));
  assert.equal(text, bach.replace(/\n +<l xml:id="Bach\.1\.5">([^]*?)\n +<\/l>/, "$1"));
  assert.equal(passageAt(read(text), word(text, "w35"))?.id, "Bach.1");
});

test("the number expected next follows the passage before, and says where it is in use", () => {
  const m = read(bach);
  assert.deepEqual(expectedAt(m, word(bach, "w16")), { level: 1, label: "3", taken: false });
  assert.deepEqual(expectedAt(m, word(bach, "w5")), { level: 1, label: "2", taken: true });
  assert.deepEqual(expectedAt(m, word(bach, "w40")), { level: 0, label: "2", taken: true }, "after the fifth verse the next chapter");
  assert.deepEqual(expectedAt(m, word(bach, "w49")), { level: 1, label: "4", taken: false }, "a verse follows, so the chapter goes on");
  const free = readNumbering(bach, { ...rules, counts: {} });
  assert.deepEqual(expectedAt(free, word(bach, "w40")), { level: 1, label: "6", taken: false }, "without a count the number goes up");
  assert.equal(expectedAt(m, 10), null);
});

test("missing and transposed numbers stand out", () => {
  const m = read(bach);
  const first = gapsIn(m, passage(m, "Bach.1"));
  assert.deepEqual([...first.at].map(([n, g]) => [n.label, g]), [["4", { missing: [3], late: "", beyond: 0 }]]);
  const second = gapsIn(m, passage(m, "Bach.2"));
  assert.deepEqual([...second.at].map(([n, g]) => [n.label, g]), [["2", { missing: [], late: "3", beyond: 0 }]]);
  const few = readNumbering(bach, { ...rules, counts: { Bach: [7, 2] } });
  assert.deepEqual(gapsIn(few, passage(few, "Bach.1")).rest, [6, 7]);
  assert.equal(gapsIn(few, passage(few, "Bach.2")).at.get(passage(few, "Bach.2.3"))?.beyond, 2);
});

test("the rows show the words with their breaks, and likely beginnings only behind the signs of the edition", () => {
  const m = read(bach);
  const [chapter] = sectionsOf(m);
  const rows = rowsOf(m, chapter, 100);
  assert.deepEqual(rows.map((r) => r.passage?.label ?? null), ["1", "2", null, "4", "5"]);
  const shown = (/** @type {numbering.Item[]} */ items) => items.map((x) => (x.kind === "word" ? x.pieces.map((p) => ("text" in p ? p.text : `[${p.sign}]`)).join("") : `<${x.name}>`)).join(" ");
  assert.equal(shown(rows[2].items), "<pb> <cb> <fw>");
  assert.match(shown(rows[3].items), /Was\[lb\]ser <lb> vom Berg/);
  assert.deepEqual(rows[1].items.filter((x) => x.likely).map((x) => bach.slice(x.from, x.from + 16)), ['<w xml:id="w20">']);
  assert.equal(readNumbering("<TEI/>", rules).parts.length, 0);
});

test("text without word elements is counted by its words, inside a line and across a mark", () => {
  const plain = numberingRules({ label: "Abschnitte", within: { element: "div" }, levels: [{ element: "seg", label: "Satz" }], attribute: "n", form: "{n}", likelyAfter: "." }, full.textView, null);
  const text = '<TEI><text><body><div><p>Ein Satz. No<hi>ch</hi> einer.</p></div></body></text></TEI>';
  let m = readNumbering(text, plain);
  const set = (/** @type {number} */ at, /** @type {string} */ label) => {
    const result = setBoundary(m, at, { level: 0, label });
    assert.ok("changes" in result, "reason" in result ? result.reason : "");
    const after = applied(m.text, result.changes);
    m = readNumbering(after, plain);
  };
  set(text.indexOf("Ein"), "1");
  // The place inside the mark belongs to the word that begins before it.
  set(m.text.indexOf("ch</hi>"), "2");
  assert.equal(m.text, '<TEI><text><body><div><p><seg n="1">Ein Satz. </seg><seg n="2">No<hi>ch</hi> einer.</seg></p></div></body></text></TEI>');
  const back = removeBoundary(m, m.parts[0].children[1]);
  assert.ok("changes" in back);
  assert.equal(applied(m.text, back.changes), '<TEI><text><body><div><p><seg n="1">Ein Satz. No<hi>ch</hi> einer.</seg></p></div></body></text></TEI>');
});

test("details of a passage that would be lost with its tags stand against removing it", () => {
  const text = bach.replace('<l xml:id="Bach.1.4">', '<l xml:id="Bach.1.4" rend="indent">');
  const m = read(text);
  assert.equal(reason(removeBoundary(m, passage(m, "Bach.1.4"))), "Zu Vers 4 gehören weitere Angaben (rend), die mit dem Anfang verloren gingen.");
  assert.ok(done(text, moveBoundary(m, passage(m, "Bach.1.4"), word(text, "w29"))).includes('<l xml:id="Bach.1.4" rend="indent">\n              <anchor'));
});
