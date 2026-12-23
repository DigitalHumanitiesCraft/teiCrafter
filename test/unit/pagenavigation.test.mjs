// TC-FAC-07: a page found by the label a person types, the columns of a page
// with the place where each begins, and the place kept in the hash of the
// address, which leaves a hash of another meaning alone.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ChangeSet, Text } from "../../docs/core/vendor/codemirror/codemirror.js";
import { checkEdition, withDefaults } from "../../docs/core/js/edition-check.js";
import { columnsAfter, columnsIn, hashOfPlace, pagesLabelled, placeOfHash } from "../../docs/core/js/pagenavigation.js";

const SCHEMA = JSON.parse(readFileSync(new URL("../../docs/core/edition.schema.json", import.meta.url), "utf8"));

test("TC-FAC-07 a page is found by its label, by the label with the words around it, and in any letter case", () => {
  const labels = ["1r", "1v", "2r", "11", "1.1", "2r"];
  for (const typed of ["1v", " 1V ", "fol. 1v", "fol 1v", "Fol.1v"]) assert.deepEqual(pagesLabelled(labels, typed, "fol. {n}"), [1], typed);
  assert.deepEqual(pagesLabelled(labels, "2r", "fol. {n}"), [2, 5], "a label given twice names both pages");
  assert.deepEqual(pagesLabelled(labels, "11", "fol. {n}"), [3]);
  assert.deepEqual(pagesLabelled(labels, "1.1", "fol. {n}"), [4]);
  assert.deepEqual(pagesLabelled(labels, "9r", "fol. {n}"), []);
  assert.deepEqual(pagesLabelled(labels, "fol.", "fol. {n}"), []);
  assert.deepEqual(pagesLabelled(["a", "A"], "A", "Page {n}"), [1], "the exact label comes before one of another letter case");
  assert.deepEqual(pagesLabelled(["fol. 1r", "fol. 1v"], "1v", "fol. {n}"), [1], "a label that already carries the words is found without them");
});

test("TC-FAC-07 each column break begins a column at its first text, and one before any text begins at the page break", () => {
  const page = '<pb n="1r"/>\n<cb/>\n<fw><lb/>Kopf</fw><p><lb/>eins <!-- <cb/> --><cb></cb>\n<lb/><w>zwei</w></p>';
  const columns = columnsIn(page, "cb");
  assert.deepEqual(columns.map((c) => c.letter), ["a", "b"]);
  assert.deepEqual(columns.map((c) => c.target), [page.indexOf("Kopf"), page.indexOf("zwei")]);
  assert.deepEqual(columns.map((c) => c.from), [0, page.indexOf("<cb></cb>")]);
  // Text before the first column break belongs to no column.
  const late = '<pb/>Vorspann <cb/>eins<cb/>';
  assert.deepEqual(columnsIn(late, "cb").map((c) => [c.from, c.target]), [[late.indexOf("<cb/>"), late.indexOf("eins")], [late.lastIndexOf("<cb/>"), late.length]]);
  assert.deepEqual(columnsIn("<pb/>ohne", "cb"), []);
});

test("TC-FAC-07 the hash keeps page and column, and one of another meaning is no place", () => {
  assert.equal(hashOfPlace({ page: "5v", column: "b" }), "#page=5v&column=b");
  assert.equal(hashOfPlace({ page: "5v", column: "" }), "#page=5v");
  assert.equal(hashOfPlace({ page: "", column: "" }), "");
  for (const place of [{ page: "5v", column: "b" }, { page: "S. 3 & 4 #ä", column: "" }]) assert.deepEqual(placeOfHash(hashOfPlace(place)), place);
  assert.deepEqual(placeOfHash(""), { page: "", column: "" });
  for (const other of ["#stelle", "#page=5v&view=2", "#column=b", "#/data/a.xml"]) assert.equal(placeOfHash(other), null, other);
});

test("TC-FAC-07 the page navigation is off unless the edition names it", () => {
  const edition = { name: "Probe", storageKey: "probe" };
  assert.equal(withDefaults(edition).pageNavigation, null);
  assert.deepEqual(checkEdition({ ...edition, pageNavigation: {} }, SCHEMA), []);
  assert.deepEqual(checkEdition({ ...edition, pageNavigation: { label: "Folio" } }, SCHEMA), []);
  assert.deepEqual(checkEdition({ ...edition, pageNavigation: { field: true } }, SCHEMA).map((p) => p.slot), ["pageNavigation.field"]);
});

test("TC-FAC-07 the columns of a page follow an edit without another reading unless it touches a break, and are then those of a new reading", () => {
  const front = '<pb n="0v"/><cb/>davor';
  const text = `${front}\n<pb n="1r"/>\n<fw>Kopf</fw><cb n="a"/>\n<p rend="x"><w>eins</w> <w n="x">zwei</w></p><cb n="b"/>\n<p><w>drei</w> <!-- <cb/> --></p>\n<pb n="1v"/><cb/>danach`;
  const at = text.indexOf('<pb n="1r"');
  const pageOf = (/** @type {string} */ s) => s.slice(s.indexOf('<pb n="1r"'), s.indexOf('<pb n="1v"'));
  /** @param {number} from @param {number} to @param {string} insert */
  const after = (from, to, insert) => {
    const doc = Text.of(text.split("\n"));
    const changes = ChangeSet.of({ from, to, insert }, doc.length);
    const next = changes.apply(doc);
    return { next: next.toString(), columns: columnsAfter(columnsIn(pageOf(text), "cb"), at, changes, doc, next, ["pb", "cb"]) };
  };
  // Typing in a word, before the page, behind it and in an attribute reads nothing again.
  for (const place of ["wei</w>", "rei</w>", "avor", "anach", 'x">zwei']) {
    const p = text.indexOf(place);
    const { next, columns } = after(p, p, "m");
    assert.deepEqual(columns, columnsIn(pageOf(next), "cb"), place);
  }
  // Any other edit is followed or read again, and never followed wrongly.
  let followed = 0;
  for (let from = 0; from <= text.length; from++) {
    for (const [length, insert] of /** @type {[number, string][]} */ ([[0, "m"], [0, " "], [1, ""], [3, ""], [1, "n"], [0, "<cb/>"], [0, '"'], [0, "-->"]])) {
      if (from + length > text.length) continue;
      const { next, columns } = after(from, from + length, insert);
      if (!columns || next.indexOf('<pb n="1r"') < 0 || next.indexOf('<pb n="1v"') < 0) continue;
      followed++;
      assert.deepEqual(columns, columnsIn(pageOf(next), "cb"), `${from} +${length} ${insert}`);
    }
  }
  assert.ok(followed > 100, String(followed));
  // A column without text takes its place from the text that is written into it.
  const empty = Text.of(["<pb/><cb/><p></p>"]);
  const typed = ChangeSet.of({ from: 13, insert: "x" }, empty.length);
  assert.equal(columnsAfter(columnsIn(empty.toString(), "cb"), 0, typed, empty, typed.apply(empty), ["pb", "cb"]), null);
});
