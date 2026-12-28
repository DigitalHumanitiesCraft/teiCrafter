// Parts that take the place of a whole paragraph, on the letter o_szd.1207:
// the tags of the paragraph become those of the part inside its parent, which
// is created or joined, and only tags change; restoring a part takes an empty
// parent with it. A selection that leaves text of the paragraph out is refused.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadActions, entryFor } from "../../docs/core/js/actions.js";
import { PARTS, paragraphAt, partChanges, restoreAt } from "../../docs/core/js/parts.js";

const LETTER = readFileSync(new URL("../editions/szd/data/korrespondenzen/o_szd.1207.tei.xml", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const SHAPES = [
  { element: "dateline", within: "opener" },
  { element: "salute", within: "opener" },
  { element: "salute", within: "closer" },
  { element: "signed", within: "closer" },
];

/** @param {string} text @param {{ from: number, to: number, insert: string }[]} changes */
const applied = (text, changes) => [...changes].sort((a, b) => b.from - a.from).reduce((t, c) => t.slice(0, c.from) + c.insert + t.slice(c.to), text);
const withoutTags = (/** @type {string} */ t) => t.replace(/<[^>]*>/g, "");

/** Marks the paragraph whose text is the needle as a part. @param {string} text @param {string} needle @param {{ element: string, within: string }} part */
function mark(text, needle, part) {
  const from = text.indexOf(needle);
  const at = paragraphAt(text, from, from + needle.length, ["p"]);
  assert.ok(at && !("reason" in at), needle);
  return applied(text, partChanges(text, /** @type {any} */ (at), part));
}

test("the date line becomes <dateline> in a new <opener>, and the salutation joins that <opener>, the text keeping every byte", () => {
  const dated = mark(LETTER, "11 Portland Place                                London, den 30.Juni 1934.", SHAPES[0]);
  assert.ok(dated.includes("<opener><dateline>\n        <lb/>11 Portland Place                                London, den 30.Juni 1934.\n      </dateline></opener>\n      <p>"));
  const both = mark(dated, "Liebe Frau Meingast!", SHAPES[1]);
  assert.ok(both.includes("</dateline>\n      <salute>\n        <lb/>Liebe Frau Meingast!\n      </salute></opener>"));
  assert.equal((both.match(/<opener>/g) ?? []).length, 1);
  assert.equal(withoutTags(both), withoutTags(LETTER));
});

test("a part joins a parent that stands directly after it, keeping its start tag", () => {
  const signed = mark(LETTER, "Stefan Zweig", SHAPES[3]);
  const both = mark(signed, "Mit den besten Grüssen Ihr", SHAPES[2]);
  assert.ok(both.includes("<closer><salute>\n        <lb/>Mit den besten Grüssen Ihr\n      </salute>\n      <signed>\n        <lb/>Stefan Zweig\n      </signed></closer>"));
  assert.equal(withoutTags(both), withoutTags(LETTER));
});

test("a selection that leaves text of the paragraph out is refused with its reason, and one outside a paragraph is no part", () => {
  const from = LETTER.indexOf("Liebe Frau");
  const at = paragraphAt(LETTER, from, from + "Liebe Frau".length, ["p"]);
  assert.match(String(at && "reason" in at && at.reason), /ganzen Text des Absatzes/);
  assert.equal(paragraphAt(LETTER, LETTER.indexOf("<body"), LETTER.indexOf("<body") + 3, ["p"]), null);
  // A paragraph of several lines is whole when its lines are selected with the breaks between them.
  const start = LETTER.indexOf("Ich schulde");
  const end = LETTER.indexOf("</p>", start);
  const whole = LETTER.slice(start, end).trimEnd();
  const ok = paragraphAt(LETTER, start, start + whole.length, ["p"]);
  assert.ok(ok && !("reason" in ok));
});

test("restoring turns a part back into its paragraph, taking an empty parent with it and leaving a parent with other parts", () => {
  const dated = mark(LETTER, "11 Portland Place                                London, den 30.Juni 1934.", SHAPES[0]);
  const both = mark(dated, "Liebe Frau Meingast!", SHAPES[1]);
  const at = both.indexOf("Liebe Frau");
  const second = restoreAt(both, at, at, SHAPES, "p");
  assert.ok(second && "changes" in second);
  assert.equal(applied(both, second.changes), dated);
  const first = restoreAt(dated, dated.indexOf("11 Portland"), dated.indexOf("11 Portland"), SHAPES, "p");
  assert.ok(first && "changes" in first);
  assert.equal(applied(dated, first.changes), LETTER);
  // The first of two parts moves the parent after it.
  const a = both.indexOf("11 Portland");
  const head = restoreAt(both, a, a, SHAPES, "p");
  assert.ok(head && "changes" in head);
  assert.equal(applied(both, head.changes), mark(LETTER, "Liebe Frau Meingast!", SHAPES[1]));
  assert.equal(restoreAt(LETTER, LETTER.indexOf("Liebe"), LETTER.indexOf("Liebe"), SHAPES, "p"), null);
});

test("an entry names the parent of its part, and the parent decides which entry a mark belongs to", () => {
  const part = (/** @type {string} */ id, /** @type {string} */ key, /** @type {string} */ within) => ({ id, label: id, key, element: "salute", replaces: ["p"], within, views: ["xml", "text"], enabled: true });
  const loaded = loadActions({ actions: [part("anrede", "a", "opener"), part("gruss", "r", "closer")] });
  assert.deepEqual(loaded.map((a) => a.refused), ["", ""]);
  assert.equal(entryFor(loaded, "salute", {}, "closer")?.id, "gruss");
  assert.equal(entryFor(loaded, "salute", {}, "opener")?.id, "anrede");
  assert.equal(entryFor(loaded, "salute", {}, "p"), undefined);
  const twice = loadActions({ actions: [part("anrede", "a", "opener"), part("noch", "n", "opener")] });
  assert.match(twice[1].refused, /gleich genau/);
  assert.match(loadActions({ actions: [{ ...part("x", "x", "opener"), within: undefined }] })[0].refused, /braucht sein Elternelement/);
  assert.match(loadActions({ actions: [{ ...part("x", "x", "opener"), fixed: { type: "a" } }] })[0].refused, /nur seine Tags/);
});

test("the four letter parts of the SZD registry pass the check against TEI All", async () => {
  const { schemaReader } = await import("../../docs/core/js/schema.js");
  const { checkAgainstSchema } = await import("../../docs/core/js/actions.js");
  const reader = schemaReader(readFileSync(new URL("../../docs/core/schemas/tei-p5-4.11.0/tei_all.rng", import.meta.url), "utf8"));
  const loaded = checkAgainstSchema(loadActions(JSON.parse(readFileSync(new URL("../editions/szd/edition/actions.json", import.meta.url), "utf8"))), reader);
  assert.deepEqual(
    loaded.filter((a) => a.replaces).map((a) => [a.id, a.refused]),
    [["dateline", ""], ["salutation", ""], ["greeting", ""], ["signature", ""]],
  );
  assert.deepEqual(loaded.filter((a) => a.refused).map((a) => a.id), []);
});

test("a refused part names the order that works: the parts before it from the front, the parts after it, as the greeting of a closer, from the back", () => {
  const greeting = PARTS.refused("Gruß", "closer", ["Gruß", "Unterschrift"]);
  assert.match(greeting, /Absatz danach auch in <closer>, zeichne die Teile von hinten aus \(Unterschrift, dann Gruß\)/);
  assert.doesNotMatch(greeting, /von vorn/);
  const salute = PARTS.refused("Anrede", "opener", ["Ort und Datum", "Anrede"]);
  assert.match(salute, /Absatz davor auch in <opener>, zeichne die Teile von vorn aus \(Ort und Datum, dann Anrede\)/);
  assert.doesNotMatch(salute, /von hinten/);
  assert.match(PARTS.refused("B", "x", ["A", "B", "C"]), /von vorn aus \(A, dann B\).*von hinten aus \(C, dann B\)/);
  assert.match(PARTS.refused("A", "x", ["A"]), /Vermutlich steht vor oder nach dem Absatz etwas, neben dem <x> nicht stehen darf/);
});

test("a part between two parents joins the second only where that loses no attribute, and restoring keeps those of the parent", () => {
  const between = '<div><opener><dateline>A</dateline></opener><p>B</p><opener n="2"><salute>C</salute></opener></div>';
  assert.equal(mark(between, "B", SHAPES[0]), '<div><opener><dateline>A</dateline><dateline>B</dateline></opener><opener n="2"><salute>C</salute></opener></div>');
  const only = '<div><opener n="2"><salute>C</salute></opener></div>';
  const at = only.indexOf("C");
  const found = restoreAt(only, at, at + 1, SHAPES, "p");
  assert.match(String(found && "reason" in found && found.reason), /Attribute/);
});

test("a part whose only attribute says who proposed and reviewed it becomes a paragraph again", () => {
  const proposed = '<div><opener><salute resp="#a #b">C</salute></opener></div>';
  const at = proposed.indexOf("C<");
  const found = restoreAt(proposed, at, at + 1, SHAPES, "p", "#a #b");
  assert.ok(found && "changes" in found);
  const others = restoreAt(proposed, at, at + 1, SHAPES, "p", "#c #d");
  assert.match(String(others && "reason" in others && others.reason), /Attribute/, "a responsibility the editor did not write is kept");
  assert.equal(applied(proposed, found.changes), "<div><p>C</p></div>");
});

test("a part is written with the start tag it is given", () => {
  const text = "<div><p>C</p></div>";
  const at = paragraphAt(text, 8, 9, ["p"]);
  assert.equal(applied(text, partChanges(text, /** @type {any} */ (at), { ...SHAPES[1], open: '<salute resp="#a">' })), '<div><opener><salute resp="#a">C</salute></opener></div>');
});
