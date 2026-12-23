// The boundary between the core and an edition: the slot check names each
// problem with slot, reason and hint, an absent slot switches its feature
// off, and the open work of an edition reaches the worker as data.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadActions } from "../../docs/core/js/actions.js";
import { checkEdition, TEI_ALL, withDefaults } from "../../docs/core/js/edition-check.js";
import { openWorkFor } from "../../docs/core/js/openwork.js";
import defaultEdition from "../../docs/edition/edition.js";
import szd from "../editions/szd/edition/edition.js";

const SCHEMA = JSON.parse(readFileSync(new URL("../../docs/core/edition.schema.json", import.meta.url), "utf8"));

test("the default edition and the SZD edition pass the slot check", () => {
  assert.deepEqual(checkEdition(defaultEdition, SCHEMA), []);
  assert.deepEqual(checkEdition(szd, SCHEMA), []);
});

test("a problem of an edition names its slot, the reason and what is expected", () => {
  const problems = checkEdition(
    {
      name: "",
      actoins: "edition/actions.json",
      schemas: [{ url: "core/schemas/x.rng" }],
      titleParts: "title",
      openWork: { patterns: [{ key: "gap", label: "Lücke", pattern: "[", flags: "g" }] },
      textView: { marks: { persName: 3 } },
    },
    SCHEMA,
  );
  const bySlot = Object.fromEntries(problems.map((p) => [p.slot, p]));
  assert.deepEqual(Object.keys(bySlot).sort(), ["actoins", "name", "openWork.patterns[0].pattern", "schemas[0].label", "textView.marks.persName", "titleParts"]);
  assert.match(bySlot.actoins.reason, /kein bekannter Slot/);
  assert.match(bySlot.actoins.hint, /\bactions\b/);
  assert.match(bySlot.name.reason, /leer/);
  assert.match(bySlot["schemas[0].label"].reason, /fehlt/);
  assert.match(bySlot.titleParts.reason, /keine Funktion/);
  assert.match(bySlot.titleParts.hint, /\(title: string\)/);
  assert.match(bySlot["openWork.patterns[0].pattern"].reason, /kein gültiger regulärer Ausdruck/);
  assert.match(bySlot["textView.marks.persName"].hint, /Zeichenkette/);
  for (const p of problems) assert.ok(p.slot && p.reason && p.hint, JSON.stringify(p));
});

test("the footer takes only web addresses as links and files of the edition as images", () => {
  const slots = (/** @type {any} */ footer) => checkEdition({ name: "x", footer }, SCHEMA).map((p) => p.slot);
  assert.deepEqual(slots([{ label: "Logo", href: "https://example.org", image: "edition/logo.png" }, { label: "Code", href: "https://example.org/code", icon: "github" }]), []);
  assert.deepEqual(slots([{ label: "x", href: "javascript:alert(1)" }]), ["footer[0].href"]);
  assert.deepEqual(slots([{ label: "x", href: "https://example.org", image: "https://example.org/track.png" }]), ["footer[0].image"]);
  assert.deepEqual(slots([{ label: "x", href: "https://example.org", icon: "unknown" }]), ["footer[0].icon"]);
});

test("a pattern is compiled with the flags beside it", () => {
  const pattern = (flags) => ({ name: "x", openWork: { patterns: [{ key: "k", label: "L", pattern: "\\p{L}{", flags }] } });
  assert.deepEqual(checkEdition(pattern("g"), SCHEMA), []);
  assert.equal(checkEdition(pattern("gu"), SCHEMA).length, 1);
});

test("an edition that exports no object is named as such", () => {
  assert.deepEqual(
    checkEdition(undefined, SCHEMA).map((p) => p.slot),
    ["edition.js"],
  );
});

test("an absent slot switches its feature off", () => {
  const values = withDefaults({ name: "Minimal" });
  assert.equal(values.documents, null);
  assert.equal(values.actions, null);
  // No register and no lookup: the core knows no authority service of its own.
  assert.deepEqual(values.registers, {});
  assert.deepEqual(values.authorities, {});
  assert.deepEqual(values.footer, []);
  assert.equal(values.searchText("Frau <lb/>Lotte\n Altmann"), "Frau Lotte Altmann");
  assert.equal(values.editorRecord, null);
  assert.equal(values.review, null);
  assert.equal(values.manifestFor({ objectId: "o_szd.1" }), null);
  assert.equal(values.documentDate("<TEI/>", {}), null);
  assert.deepEqual(values.titleParts("Brief, SZ-AAP/B1"), { title: "Brief, SZ-AAP/B1", shelfmark: "" });
  assert.deepEqual(values.schemas, [TEI_ALL]);
  assert.equal(values.textView.marks, null);
  assert.equal(values.textView.lineBreak, "lb");
  assert.deepEqual(openWorkFor([], values.openWork), []);
  // A slot the edition gives replaces the value of the core, property by property for the text view.
  assert.equal(withDefaults({ name: "x", textView: { root: "text" } }).textView.lineBreak, "lb");
});

test("the open work of the SZD edition is data a worker can receive", () => {
  assert.deepEqual(structuredClone(szd.openWork), szd.openWork);
  assert.deepEqual(openWorkFor([], szd.openWork).map((d) => d.key), ["unsure", "gap", "remark", "stray"]);
  // Marks without a required value are found from the registry, last, under the edition's name.
  const actions = loadActions(JSON.parse(readFileSync(new URL("../editions/szd/edition/actions.json", import.meta.url), "utf8")));
  const detectors = openWorkFor(actions, szd.openWork);
  assert.deepEqual(detectors.map((d) => d.key), ["del", "unclear", "add", "unsure", "gap", "remark", "stray", "unlinked"]);
  const missing = /** @type {any} */ (detectors.at(-1));
  assert.equal(missing.label, "Noch nicht verknüpft");
  const text = '<p><persName>A</persName> <persName ref="#SZDPER.1">B</persName> <date>C</date> <date cert="low">D</date> <date when="1935">E</date> <del>F</del></p>';
  assert.deepEqual(missing.find(text).map((/** @type {any} */ r) => text.slice(r.from, r.to)), ["A", "C", "D"]);
});

test("otherElements is on unless an edition switches it off, and month names of an edition are numbers of months", () => {
  assert.equal(withDefaults({ name: "x" }).otherElements, true);
  assert.equal(withDefaults({ name: "x", otherElements: false }).otherElements, false);
  assert.deepEqual(checkEdition({ name: "x", otherElements: "ja" }, SCHEMA).map((p) => p.slot), ["otherElements"]);
  assert.deepEqual(checkEdition({ name: "x", dateWords: { months: { giugno: 6, "lug.": 7 } } }, SCHEMA), []);
  assert.deepEqual(
    checkEdition({ name: "x", dateWords: { months: { giugno: 13, Luglio: 7, agosto: 8.5 } } }, SCHEMA).map((p) => p.slot),
    ["dateWords.months.giugno", "dateWords.months.Luglio", "dateWords.months.agosto"],
  );
});

test("0.5 slot extensions validate words.breakInside, words.splitReset, words.field, registers.*.kinds.caseInsensitive and goTo.includeUnidentified", () => {
  const slots = (/** @type {Record<string, unknown>} */ ext) => checkEdition({ name: "x", ...ext }, SCHEMA).map((p) => p.slot);

  // words.breakInside: true, false, { attribute, value } pass; invalid {} or wrong types fail.
  assert.deepEqual(slots({ words: { element: "w", breakInside: true } }), []);
  assert.deepEqual(slots({ words: { element: "w", breakInside: false } }), []);
  assert.deepEqual(slots({ words: { element: "w", breakInside: { attribute: "break", value: "no" } } }), []);
  assert.deepEqual(slots({ words: { element: "w", breakInside: {} } }), ["words.breakInside.attribute", "words.breakInside.value"]);
  assert.deepEqual(slots({ words: { element: "w", breakInside: { attribute: "", value: "no" } } }), ["words.breakInside.attribute"]);
  assert.deepEqual(slots({ words: { element: "w", breakInside: "no" } }), ["words.breakInside"]);

  // words.splitReset
  assert.deepEqual(slots({ words: { element: "w", splitReset: ["lemma", "norm"] } }), []);
  assert.deepEqual(slots({ words: { element: "w", splitReset: "lemma" } }), ["words.splitReset"]);
  assert.deepEqual(slots({ words: { element: "w", splitReset: [""] } }), ["words.splitReset[0]"]);

  // words.field
  assert.deepEqual(slots({ words: { element: "w", field: { attribute: "lemma", label: "Lemma" } } }), []);
  assert.deepEqual(slots({ words: { element: "w", field: {} } }), ["words.field.attribute", "words.field.label"]);
  assert.deepEqual(slots({ words: { element: "w", field: { attribute: "1bad", label: "" } } }), ["words.field.attribute", "words.field.label"]);
  assert.deepEqual(slots({ words: { element: "w", field: { attribute: "lemma", label: "Lemma", extra: true } } }), ["words.field.extra"]);

  // registers.*.kinds.caseInsensitive
  const reg = (/** @type {unknown} */ caseInsensitive) => ({
    registers: {
      names: {
        label: "Register",
        file: "data/register.json",
        kinds: { field: "type", attribute: "type", values: [{ value: "person", label: "Person" }], caseInsensitive },
      },
    },
  });
  assert.deepEqual(slots(reg(true)), []);
  assert.deepEqual(slots(reg(false)), []);
  assert.deepEqual(slots(reg("yes")), ["registers.names.kinds.caseInsensitive"]);

  // goTo.includeUnidentified
  const gt = (/** @type {unknown} */ includeUnidentified) => ({ goTo: { element: "l", attribute: "xml:id", label: "Vers", includeUnidentified } });
  assert.deepEqual(slots(gt(true)), []);
  assert.deepEqual(slots(gt(false)), []);
  assert.deepEqual(slots(gt("yes")), ["goTo.includeUnidentified"]);
});

test("the slot insertions names forms there are, lets typing decide for one form at a place, and needs the word model where a form stands in a word", () => {
  const forms = { mark: { label: "Zeichen", place: "beside", elements: [{ element: "pc" }] }, hyphen: { label: "Trennstrich", place: "inside", elements: [{ element: "pc" }] } };
  const check = (/** @type {any} */ groups, /** @type {any} */ more = {}) => checkEdition({ ...szd, words: { element: "w", punctuation: "pc" }, insertions: { groups, forms }, ...more }, SCHEMA).map((p) => `${p.slot}: ${p.reason}`);
  const signs = (/** @type {any[]} */ ...list) => [{ label: "Zeichen", form: "mark", signs: list }];
  // One sign may be typed for a form beside a word and for one inside it.
  assert.deepEqual(check(signs({ sign: "/", label: "Strich", typed: true }, { sign: "/", label: "Trennstrich", form: "hyphen", typed: true })), []);
  assert.match(check(signs({ sign: "/", label: "Strich", form: "missing" })).join(), /^insertions\.groups\[0\]\.signs\[0\]\.form: /);
  assert.match(check(signs({ sign: "/", label: "Strich", typed: true }, { sign: "/", label: "Komma", typed: true })).join(), /^insertions\.groups\[0\]\.signs\[1\]\.typed: /);
  assert.match(check([{ label: "Buchstaben", signs: [{ sign: "ſ", label: "langes s", typed: true }] }]).join(), /^insertions\.groups\[0\]\.signs\[0\]\.typed: /);
  assert.match(check(signs({ sign: "/", label: "Strich" }), { words: undefined }).join(), /^insertions\.forms\.hyphen: /);
});
