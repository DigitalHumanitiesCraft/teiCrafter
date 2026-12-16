// What the core reads from a RELAX NG schema about an attribute: its kind,
// one value or several, the allowed or suggested values with their meaning,
// the English description, and the check of a value before it is written.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { schemaReader } from "../../docs/core/js/schema.js";

const teiAll = schemaReader(readFileSync(new URL("../../docs/core/schemas/tei-p5-4.11.0/tei_all.rng", import.meta.url), "utf8"));

/** Kind, several and closed of an attribute, in one string. @param {ReturnType<typeof schemaReader>} s @param {string} e @param {string} a */
const shape = (s, e, a) => {
  const f = s.field(e, a);
  return f ? `${f.kind}${f.several ? "[]" : ""}${f.closed ? " closed" : ""}` : "none";
};

test("TEI All gives each attribute the kind of its datatype", () => {
  assert.equal(shape(teiAll, "measure", "quantity"), "number");
  assert.equal(shape(teiAll, "w", "lemma"), "text");
  assert.equal(shape(teiAll, "w", "join"), "list closed");
  assert.equal(shape(teiAll, "persName", "ref"), "reference[]");
  assert.equal(shape(teiAll, "del", "hand"), "reference");
  assert.equal(shape(teiAll, "date", "when"), "date");
  assert.equal(shape(teiAll, "unclear", "reason"), "list[]");
  assert.equal(shape(teiAll, "l", "n"), "text");
  assert.equal(shape(teiAll, "persName", "full"), "list closed", "an attribute whose name is not the first in its tag");
  assert.equal(shape(teiAll, "l", "quantity"), "none");
});

test("a value list from the schema carries the meaning of each value", () => {
  const join = /** @type {any} */ (teiAll.field("w", "join"));
  assert.deepEqual(
    join.values.map((/** @type {any} */ v) => v.value),
    ["no", "left", "right", "both", "overlap"],
  );
  assert.match(join.values.find((/** @type {any} */ v) => v.value === "left").meaning, /left/);
  assert.match(join.description, /whether the/);
  assert.match(teiAll.elementDescription("l"), /line of verse/);
  // A suggested list takes other values; a closed one refuses them with the allowed ones.
  assert.equal(/** @type {any} */ (teiAll.field("unclear", "reason")).check("damage"), "");
  assert.match(join.check("middle"), /erlaubt sind no, left/);
});

test("a number is checked against the datatype of the schema before it is written", () => {
  const quantity = /** @type {any} */ (teiAll.field("measure", "quantity"));
  for (const ok of ["12", "0.5", "-3", "1/2", "2e3"]) assert.equal(quantity.check(ok), "", ok);
  for (const bad of ["zwölf", "12 Stück", ""]) assert.match(quantity.check(bad), /keine Zahl|nur einen Wert/, bad);
  assert.match(/** @type {any} */ (teiAll.field("date", "when")).check("4.1.1935"), /kein Datum/);
  assert.equal(/** @type {any} */ (teiAll.field("date", "when")).check("1935-01"), "");
});

// A project schema generated from an ODD narrows teidata.numeric to a token of
// digits, as the level-2 schema of the ELTeC corpus does. Its datatype is then
// a pattern, not a number type, and still describes a number.
const ELTEC_LIKE = `<grammar xmlns="http://relaxng.org/ns/structure/1.0" xmlns:a="http://relaxng.org/ns/compatibility/annotations/1.0">
  <define name="measure">
    <element name="measure">
      <a:documentation>(measure) contains a word or phrase referring to some quantity of an object or commodity.</a:documentation>
      <ref name="att.measurement.attributes"/>
      <text/>
    </element>
  </define>
  <define name="att.measurement.attributes"><ref name="att.measurement.attribute.quantity"/><ref name="att.measurement.attribute.unit"/></define>
  <define name="att.measurement.attribute.quantity">
    <optional>
      <attribute name="quantity">
        <a:documentation>specifies the number of the specified units that comprise the measurement</a:documentation>
        <data type="token"><param name="pattern">([\\d]+)</param></data>
      </attribute>
    </optional>
  </define>
  <define name="att.measurement.attribute.unit">
    <optional>
      <attribute name="unit">
        <choice><value>pages</value><a:documentation/><value>words</value><a:documentation/></choice>
      </attribute>
    </optional>
  </define>
</grammar>`;

test("a pattern of digits in a project schema reads as a number, not as text", () => {
  const eltec = schemaReader(ELTEC_LIKE);
  assert.equal(shape(eltec, "measure", "quantity"), "number");
  assert.equal(/** @type {any} */ (eltec.field("measure", "quantity")).check("1/2"), "„1/2“ ist keine Zahl, wie @quantity sie verlangt.");
  assert.equal(shape(eltec, "measure", "unit"), "list closed");
  assert.deepEqual(eltec.elementNames(), ["measure"]);
  assert.equal(eltec.problem("persName", []), "Das Schema kennt kein Element <persName>.");
});

test("the elements that may contain an element and those it may contain, read from the references of TEI All", () => {
  const parents = teiAll.parentsOf("salute");
  for (const name of ["opener", "closer", "div"]) assert.ok(parents.includes(name), name);
  assert.ok(!parents.includes("p"), "<salute> stands in no paragraph");
  const children = teiAll.childrenOf("p");
  assert.ok(children.includes("seg") && children.includes("persName"));
  assert.ok(!children.includes("salute"));
  assert.deepEqual(teiAll.parentsOf("nosuchelement"), []);
});
