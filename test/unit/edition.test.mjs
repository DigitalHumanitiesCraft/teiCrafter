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
