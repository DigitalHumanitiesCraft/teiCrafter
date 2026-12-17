// TC-REG-03 and TC-REG-04 on the trial edition test/editions/register: a
// register file of the data, read with the field names and kinds the edition
// gives, a new entry written into it so that the file changes by the entry
// alone, and the references of a document counted by the forms the action
// registry gives, in rs/@ref and in the handbook form ref/@target, nested
// ones each on their own.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadActions } from "../../docs/core/js/actions.js";
import { checkEdition } from "../../docs/core/js/edition-check.js";
import { entryKey, idOfRef, insertEntry, parseRegisterFile, refOf, referenceForms, referencesIn, withEntry } from "../../docs/core/js/register.js";

const REGISTER = readFileSync(new URL("../editions/register/data/register.json", import.meta.url), "utf8");
const LETTER = readFileSync(new URL("../editions/register/data/brief.xml", import.meta.url), "utf8");
const ACTIONS = JSON.parse(readFileSync(new URL("../editions/register/edition/actions.json", import.meta.url), "utf8"));
const { default: edition } = await import("../editions/register/edition/edition.js");
const names = edition.registers.names;

test("TC-REG-04 a register file is read with the field names and kinds of the edition and refused where it cannot be written", () => {
  assert.equal(parseRegisterFile(REGISTER, names).list.length, 3);
  // The same identifier for a person and a place is two entries.
  const twice = REGISTER.replace('"target": "Musterstadt",\n      "label": "Hans', '"target": "Anna_Muster",\n      "label": "Hans');
  assert.throws(() => parseRegisterFile(twice, names), /Anna_Muster/);
  assert.throws(() => parseRegisterFile(REGISTER.replace('"place"', '"folk"'), names), /folk/);
  assert.throws(() => parseRegisterFile("{\"entries\": {}}", names), /Liste/);
  assert.throws(() => parseRegisterFile("{", names), /JSON/);
});

test("TC-REG-04 a new entry changes the register file by the entry alone, in the form of the entries before it", () => {
  const { text, entry } = withEntry(names, REGISTER, { type: "person", target: "Bertha_Probe", label: "Bertha Probe" });
  const added = `,\n    {\n      "type": "person",\n      "target": "Bertha_Probe",\n      "label": "Bertha Probe",\n      "gnd": ""\n    }`;
  const at = REGISTER.lastIndexOf("}", REGISTER.lastIndexOf("]")) + 1;
  assert.equal(text, REGISTER.slice(0, at) + added + REGISTER.slice(at));
  assert.deepEqual([entry.id, entry.name, entry.kind], ["Bertha_Probe", "Bertha Probe", "person"]);
  // Line endings, a list on one line and an empty list keep their form.
  const crlf = REGISTER.replace(/\n/g, "\r\n");
  assert.equal(withEntry(names, crlf, { type: "place", target: "Probe", label: "Probe" }).text.replace(/\r\n/g, "\n"), withEntry(names, REGISTER, { type: "place", target: "Probe", label: "Probe" }).text);
  assert.equal(insertEntry('{"entries": [{"id": "a"}, {"id": "b"}]}', { id: "c" }), '{"entries": [{"id": "a"}, {"id": "b"}, {"id":"c"}]}');
  assert.equal(insertEntry('{\n  "entries": []\n}\n', { id: "a" }), '{\n  "entries": [\n    {\n      "id": "a"\n    }\n  ]\n}\n');
  // A bracket inside a string is no bracket.
  assert.equal(insertEntry('{"note": "a ] b [", "entries": [{"id": "x]"}]}', { id: "y" }), '{"note": "a ] b [", "entries": [{"id": "x]"}, {"id":"y"}]}');
});

test("TC-REG-04 a new entry is refused where its identifier stands for that kind already, breaks the pattern of its field or lacks a required field", () => {
  assert.throws(() => withEntry(names, REGISTER, { type: "person", target: "Anna_Muster", label: "Anna" }), /Anna_Muster/);
  assert.doesNotThrow(() => withEntry(names, REGISTER, { type: "place", target: "Anna_Muster", label: "Anna" }));
  assert.throws(() => withEntry(names, REGISTER, { type: "person", target: "Anna Muster", label: "Anna" }), /Kennung/);
  assert.throws(() => withEntry(names, REGISTER, { type: "person", target: "Bertha", label: "" }), /Bezeichnung/);
  assert.throws(() => withEntry(names, REGISTER, { type: "folk", target: "Bertha", label: "Bertha" }), /type|Art/);
  assert.throws(() => withEntry(names, REGISTER, { type: "person", target: "Bertha", label: "Bertha", gnd: "abc" }), /GND/);
  // Without a pattern an identifier with a space is still refused, since a reference reads it as two pointers.
  const open = { ...names, newEntry: names.newEntry.map((/** @type {any} */ x) => ({ ...x, pattern: undefined })) };
  assert.throws(() => withEntry(open, REGISTER, { type: "person", target: "Bertha Probe", label: "Bertha" }), /Leerzeichen/);
});

test("TC-REG-04 a form of new entries without the file it writes into, without the field of the identifier or with a broken pattern is refused with the edition", () => {
  const schema = JSON.parse(readFileSync(new URL("../../docs/core/edition.schema.json", import.meta.url), "utf8"));
  assert.deepEqual(checkEdition(edition, schema), []);
  const broken = { ...edition, registers: { names: { ...names, local: undefined, newEntry: [{ field: "label", label: "Bezeichnung", pattern: "(" }] } } };
  delete broken.registers.names.local;
  const reasons = checkEdition(broken, schema).map((p) => `${p.slot}: ${p.reason}`);
  assert.equal(reasons.length, 4, reasons.join("\n"));
  assert.match(reasons.join("\n"), /local/);
  assert.match(reasons.join("\n"), /„target“/);
  assert.match(reasons.join("\n"), /„type“/);
  assert.match(reasons.join("\n"), /newEntry\.label: Das Muster/);
});

test("TC-REG-03 the references of a document are counted by the forms of the registry, by kind and identifier, nested ones each", () => {
  const forms = referenceForms(loadActions(ACTIONS), "names");
  assert.deepEqual(forms.map((f) => `${f.element}/@${f.attribute}`), ["rs/@ref", "ref/@target"]);
  const found = referencesIn(LETTER, names, forms);
  const count = (/** @type {string} */ kind, /** @type {string} */ id) => found.get(entryKey(kind, id))?.length ?? 0;
  assert.equal(count("person", "Anna_Muster"), 2);
  assert.equal(count("place", "Musterstadt"), 2);
  assert.equal(count("person", "Musterstadt"), 1);
  assert.equal(count("person", "Hans_Beispiel"), 1);
  // Another pointer of the handbook form, an address or a pointer into the document, names no entry of the register.
  const others = referencesIn(LETTER.replace("Bertha Probe", '<ref target="https://example.org/a">Bertha</ref> <ref target="#note1">Probe</ref>'), names, forms);
  assert.deepEqual([...others.keys()].sort(), [...found.keys()].sort());
  // Each reference holds the content of its element, the outer one of a nesting around the inner.
  const [outer] = found.get(entryKey("person", "Musterstadt")) ?? [];
  assert.equal(LETTER.slice(outer.from, outer.to), 'Hans von <rs type="place" ref="Musterstadt">Musterstadt</rs>');
});

test("TC-REG-04 a register file reads bare identifiers and a register of the document #id, unless the edition names the prefix", () => {
  assert.equal(refOf(names, "Anna_Muster"), "Anna_Muster");
  assert.equal(idOfRef(names, "Anna_Muster"), "Anna_Muster");
  assert.equal(idOfRef({ element: "person" }, "#lucy"), "lucy");
  assert.equal(idOfRef({ element: "person" }, "lucy"), "");
  assert.equal(refOf({ local: "r.json", prefix: "#" }, "a"), "#a");
  assert.equal(idOfRef({ local: "r.json", prefix: "#" }, "a"), "");
  assert.equal(idOfRef(names, "https://example.org/a"), "");
  assert.equal(idOfRef(names, "#note1"), "");
});
