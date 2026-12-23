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
import {
  canonicalKind,
  editLocalEntry,
  entryKey,
  idOfRef,
  insertEntry,
  parseRegisterFile,
  refOf,
  referenceForms,
  referencesIn,
  registerEntries,
  registerEntry,
  updateEntry,
  useLocalRegisters,
  withEntry,
} from "../../docs/core/js/register.js";
import { identify, referenceProblem } from "../../docs/core/js/valueeditors.js";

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

test("TC-REG-03 TC-REG-04 a register whose identifiers may hold spaces reads an attribute as one reference, wherever a reference is shown, checked, counted or added", async () => {
  const spaced = { ...names, spacedIds: true, isId: () => true, newEntry: names.newEntry.map((/** @type {any} */ x) => ({ ...x, pattern: undefined })) };
  const added = withEntry(spaced, REGISTER, { type: "person", target: "Bertha Probe", label: "Bertha" });
  assert.match(added.text, /"target": ?"Bertha Probe"/);
  assert.throws(() => withEntry(spaced, REGISTER, { type: "person", target: "Bertha\tProbe", label: "Bertha" }), /Leerzeichen/);

  const field = /** @type {any} */ ({ name: "ref", several: true, registers: ["names"], authorities: {} });
  const sources = (/** @type {any} */ r) => /** @type {any} */ ({ registers: { names: r }, authorities: {}, docText: () => LETTER });
  assert.equal(await identify(field, "Bertha Probe", sources(spaced)), "Bertha Probe");
  assert.equal(await identify(field, "Bertha Probe", sources({ ...spaced, spacedIds: undefined })), "Bertha Probe");
  assert.equal(referenceProblem({ ...field, several: false }, "Bertha Probe", sources(spaced)), "");

  const found = referencesIn('<TEI><rs type="person" ref="Bertha Probe">Bertha</rs></TEI>', spaced, [{ element: "rs", attribute: "ref", fixed: {} }]);
  assert.deepEqual([...found.keys()], [entryKey("person", "Bertha Probe")]);

  // Where the attribute may name two registers, one with spaces keeps the value whole for both, as the card shows it.
  const actions = [{ element: "rs", fields: [{ name: "ref", registers: ["names", "spaced"] }] }];
  const both = { names, spaced };
  for (const key of /** @type {("names" | "spaced")[]} */ (["names", "spaced"])) {
    const keys = [...referencesIn('<TEI><rs type="person" ref="Bertha Probe">Bertha</rs></TEI>', { ...both[key], isId: () => true }, referenceForms(actions, key, both)).keys()];
    assert.deepEqual(keys, [entryKey("person", "Bertha Probe")], key);
  }

  // A no-break space is refused for what it is, since an ordinary space is allowed here.
  assert.throws(() => withEntry(spaced, REGISTER, { type: "person", target: "Bertha\u00a0Probe", label: "Bertha" }), /geschütztes/);

  const schema = JSON.parse(readFileSync(new URL("../../docs/core/edition.schema.json", import.meta.url), "utf8"));
  assert.deepEqual(checkEdition({ ...edition, registers: { names: spaced } }, schema), []);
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

test("updateEntry replaces only the matching entry name string in the raw JSON and preserves all untouched bytes", () => {
  const { text, entry } = updateEntry(REGISTER, names, "person", "Musterstadt", "Johann von Musterstadt");
  assert.equal(text, REGISTER.replace('"Hans von Musterstadt"', '"Johann von Musterstadt"'));
  assert.deepEqual([entry.id, entry.name, entry.kind], ["Musterstadt", "Johann von Musterstadt", "person"]);
  // The place with the same identifier stays untouched.
  assert.match(text, /"label": "Musterstadt an der Probe"/);

  // CRLF line endings stay intact across the whole file.
  const crlf = REGISTER.replace(/\n/g, "\r\n");
  const updatedCrlf = updateEntry(crlf, names, "place", "Musterstadt", "Musterstadt am Fluss");
  assert.equal(updatedCrlf.text, crlf.replace('"Musterstadt an der Probe"', '"Musterstadt am Fluss"'));
  assert.equal(updatedCrlf.text.includes("\r\n"), true);
  assert.equal(updatedCrlf.text.replace(/\r\n/g, "").includes("\n"), false);

  // Escaped characters in both the existing value and the replacement are handled without disturbing other bytes.
  const escaped = '{\r\n  "entries": [\r\n    {"type": "person", "target": "A", "label": "Anna \\"Alt\\" \\\\ \\u00dcber [1]", "meta": {"label": "nested"}}\r\n  ]\r\n}\r\n';
  const nextName = 'Anna "Neu" \\ Pfad\t[2]';
  const updatedEscaped = updateEntry(escaped, names, "person", "A", nextName);
  assert.equal(
    updatedEscaped.text,
    `{\r\n  "entries": [\r\n    {"type": "person", "target": "A", "label": ${JSON.stringify(nextName)}, "meta": {"label": "nested"}}\r\n  ]\r\n}\r\n`,
  );
  assert.equal(updatedEscaped.entry.name, nextName);

  // Nested objects with the same property name before the entry's own name field do not confuse the span lookup.
  const nestedBefore = '{"persons":[{"meta":{"name":"nested"},"id":"p1","name":"Old Name","extra":[1,true,null]}]}';
  const simple = { label: "Persons", local: "persons.json" };
  const updatedNested = updateEntry(nestedBefore, simple, undefined, "p1", "New Name");
  assert.equal(updatedNested.text, '{"persons":[{"meta":{"name":"nested"},"id":"p1","name":"New Name","extra":[1,true,null]}]}');

  // An unchanged name returns the exact original string untouched.
  assert.equal(updateEntry(REGISTER, names, "person", "Anna_Muster", "Anna Muster").text, REGISTER);
});

test("updateEntry refuses empty or whitespace-only names, outer spaces and missing entries with a reason", () => {
  assert.throws(() => updateEntry(REGISTER, names, "person", "Anna_Muster", ""), /Bezeichnung/);
  assert.throws(() => updateEntry(REGISTER, names, "person", "Anna_Muster", "   \t "), /Bezeichnung/);
  assert.throws(() => updateEntry(REGISTER, names, "person", "Anna_Muster", " Anna Muster "), /Leerzeichen/);
  assert.throws(() => updateEntry(REGISTER, names, "person", "Unbekannt", "Neu"), /register\.notFound|Unbekannt/);
  // Existing id under another kind is refused as missing.
  assert.throws(() => updateEntry(REGISTER, names, "place", "Anna_Muster", "Neu"), /register\.notFound|Anna_Muster/);
  assert.throws(() => updateEntry("{", names, "person", "Anna_Muster", "Neu"), /JSON/);
});

test("editLocalEntry updates an open local register through the registered store and refreshes registerEntries", async () => {
  /** @type {Record<string, string>} */
  const store = { "register.json": REGISTER };
  try {
    useLocalRegisters(
      (name) => store[name] ?? null,
      (name, text) => {
        store[name] = text;
      },
    );
    const { text, entry } = editLocalEntry(names, "person", "Anna_Muster", "Anna Muster-Neu");
    assert.equal(store["register.json"], text);
    assert.equal(entry.name, "Anna Muster-Neu");
    const entries = await registerEntries(names);
    assert.equal(entries.find((e) => e.id === "Anna_Muster")?.name, "Anna Muster-Neu");
  } finally {
    useLocalRegisters(() => null);
  }
});

test("kinds.caseInsensitive resolves mixed-case kinds to the canonical value while strict matching stays default", async () => {
  const ci = { ...names, kinds: { ...names.kinds, caseInsensitive: true } };
  assert.equal(canonicalKind(names, "Person"), "Person");
  assert.equal(canonicalKind(ci, "Person"), "person");
  assert.equal(canonicalKind(ci, "PLACE"), "place");
  assert.equal(canonicalKind(ci, "other"), "other");
  assert.equal(canonicalKind(ci, undefined), undefined);

  const forms = referenceForms(loadActions(ACTIONS), "names");
  const mixedLetter = LETTER
    .replace('<rs type="person" ref="Anna_Muster">', '<rs type="Person" ref="Anna_Muster">')
    .replace('<rs type="place" ref="Musterstadt">', '<rs type="PLACE" ref="Musterstadt">');

  // Strict default: mixed-case @type does not match canonical lowercase kind keys.
  const strictFound = referencesIn(mixedLetter, names, forms);
  assert.equal(strictFound.get(entryKey("person", "Anna_Muster"))?.length ?? 0, 1);
  assert.equal(strictFound.get(entryKey("Person", "Anna_Muster"))?.length ?? 0, 1);
  assert.equal(strictFound.get(entryKey("place", "Musterstadt"))?.length ?? 0, 1);
  assert.equal(strictFound.get(entryKey("PLACE", "Musterstadt"))?.length ?? 0, 1);

  // Case-insensitive: mixed-case @type resolves to canonical keys.
  const ciFound = referencesIn(mixedLetter, ci, forms);
  assert.equal(ciFound.get(entryKey("person", "Anna_Muster"))?.length ?? 0, 2);
  assert.equal(ciFound.get(entryKey("place", "Musterstadt"))?.length ?? 0, 2);
  assert.equal(ciFound.has(entryKey("Person", "Anna_Muster")), false);

  // Fixed-attribute forms also match case-insensitively on the kind attribute when enabled.
  const fixedForm = [{ element: "rs", fixed: { type: "person" }, attribute: "ref" }];
  assert.equal(referencesIn('<TEI><rs type="Person" ref="Anna_Muster">Anna</rs></TEI>', names, fixedForm).size, 0);
  assert.equal(referencesIn('<TEI><rs type="Person" ref="Anna_Muster">Anna</rs></TEI>', ci, fixedForm).get(entryKey("person", "Anna_Muster"))?.length, 1);

  // Local register entries, lookup and newly written entries: mixed-case accepted only when enabled, written canonically.
  const mixedReg = REGISTER.replace('"type": "person"', '"type": "Person"');
  assert.throws(() => parseRegisterFile(mixedReg, names), /Person/);
  assert.equal(parseRegisterFile(mixedReg, ci).list.length, 3);
  const dupMixed = mixedReg.replace('"target": "Musterstadt",\n      "label": "Hans', '"target": "Anna_Muster",\n      "label": "Hans');
  assert.throws(() => parseRegisterFile(dupMixed, ci), /Anna_Muster/);

  const added = withEntry(ci, REGISTER, { type: "Person", target: "Clara_Neu", label: "Clara Neu" });
  assert.match(added.text, /"type": "person",\n\s+"target": "Clara_Neu"/);
  assert.equal(added.entry.kind, "person");
  assert.throws(() => withEntry(names, REGISTER, { type: "Person", target: "Clara_Neu", label: "Clara Neu" }), /type|Art/);

  // registerEntry and updateEntry resolve mixed-case kinds when caseInsensitive is true.
  try {
    useLocalRegisters((name) => (name === "register.json" ? mixedReg : null));
    assert.equal((await registerEntry(ci, "Anna_Muster", "PERSON"))?.name, "Anna Muster");
    assert.equal((await registerEntry(ci, "Anna_Muster", "person"))?.kind, "person");
  } finally {
    useLocalRegisters(() => null);
  }
  const ciUpdated = updateEntry(mixedReg, ci, "PERSON", "Anna_Muster", "Anna Geändert");
  assert.equal(ciUpdated.text, mixedReg.replace('"Anna Muster"', '"Anna Geändert"'));
  assert.equal(ciUpdated.entry.kind, "person");
});

test("registerEntries preserves empty rawName so renaming an unnamed entry to its id is not skipped", async () => {
  const emptyNameReg = '{"entries":[{"id":"P1","name":""}]}';
  const simple = { label: "Persons", local: "persons.json" };
  try {
    useLocalRegisters((name) => (name === "persons.json" ? emptyNameReg : null));
    const [entry] = await registerEntries(simple);
    assert.equal(entry.id, "P1");
    assert.equal(entry.name, "P1");
    assert.equal(entry.rawName, "");
    const updated = updateEntry(emptyNameReg, simple, undefined, "P1", "P1");
    assert.equal(updated.text, '{"entries":[{"id":"P1","name":"P1"}]}');
    assert.equal(updated.entry.rawName, "P1");
  } finally {
    useLocalRegisters(() => null);
  }
});
