import assert from "node:assert/strict";
import { deleteEntry, entryReferences } from "../../docs/js/editor/entry-model.js";
import { deleteEntity } from "../../docs/js/editor/standoff.js";
import { parseDocument, teiElementsByLocal } from "../../docs/js/editor/tei-document.js";
import { deleteWitness, updateWitness, updateWitnessXml, witnessReferenceUses } from "../../docs/js/editor/witness-model.js";
import { incomingReferences } from "../../docs/js/editor/xml-records.js";
import { localReferenceIssue } from "../../docs/js/editor/project-references.js";
import { XmlDocument } from "../../docs/vendor/libxml2-wasm/lib/index.mjs";

const wrap = (record, outside = "", header = "") => parseDocument(
  `<TEI xmlns="http://www.tei-c.org/ns/1.0">${header}<text><body>${record}${outside}</body></text></TEI>`,
);
const ptr = (value) => `<ptr target="${value.replaceAll('"', '&quot;')}"/>`;
const entry = '<entry xml:id="term"><sense xml:id="detail"><ref target="#detail"/></sense></entry>';
const person = '<person xml:id="person"><persName xml:id="detail">Example</persName></person>';
const register = `<standOff><listPerson>${person}</listPerson></standOff>`;
const witness = '<witness xml:id="A">Alpha <hi xml:id="detail">detail</hi></witness>';
const list = `<listWit xml:id="group">${witness}<witness xml:id="B">Beta</witness></listWit>`;

for (const value of ["#detail", "#element(detail)", "#missing #d%65tail", "#missing #range(missing, detail) #other",
  "#range(detail,missing)", "#xpointer(id('detail'))", '#xpointer(id("detail"))',
  "#xpointer%28id%28%27detail%27%29%29", "#range%28missing%2Cdetail%29"]) {
  const document = wrap(entry, ptr(value));
  const [reference, ...others] = entryReferences(document, "term");
  assert.equal(others.length, 0, value);
  assert.equal(reference.value, value);
  assert.deepEqual(reference.targets, ["detail"], value);
  assert.throws(() => deleteEntry(document, "term"), /Deletion is blocked/, value);
  assert.throws(() => deleteEntity(wrap("", ptr(value), register), "person"), /referenced/, value);
  assert.throws(() => deleteWitness(wrap(list, ptr(value)), "A"), /referenced/, value);
}

const external = ptr("other.xml#d%65tail");
assert.throws(() => deleteEntry(wrap(entry, external), "term"), /Deletion is blocked/);
assert.throws(() => deleteWitness(wrap(list, external), "A"), /referenced/);
assert.equal(deleteEntity(wrap("", external, register), "person").raw, wrap("", external, register.replace(person, "")).raw);
assert.throws(() => deleteEntry(wrap(entry, ptr("#detail/path")), "term"), /Deletion is blocked/);
assert.throws(() => deleteEntry(wrap(entry, ptr("#detail%zz")), "term"), /Deletion is blocked/);

const unlinked = ptr("#detail-other other.xml #xpointer(string-range(detail))");
assert.equal(deleteEntry(wrap(entry, unlinked), "term").raw, wrap("", unlinked).raw);
const internalWitness = witness.replace("</witness>", '<ptr target="#detail"/></witness>');
assert.equal(deleteWitness(wrap(list.replace(witness, internalWitness)), "A").raw, wrap(list.replace(witness, "")).raw);
assert.throws(() => deleteWitness(wrap(list, ptr("#xpointer(id('group'))")), "A"), /referenced witness group/);
assert.throws(() => updateWitness(wrap(list, ptr("#range(A,B)")), "A", { id: "new" }), /referenced/);

const wellFormed = (xml) => {
  const doc = XmlDocument.fromString(xml);
  doc.dispose();
  return { ok: true };
};
const linked = wrap(list, ptr("#xpointer(id('detail'))"));
assert.throws(() => updateWitnessXml(linked, "A", witness.replace('xml:id="detail"', 'xml:id="new"'), wellFormed), /referenced outside/);
const changed = updateWitnessXml(linked, "A", witness.replace("Alpha", "Changed"), wellFormed);
const reopened = parseDocument(changed.serialize());
assert.equal(reopened.raw, linked.raw.replace("Alpha", "Changed"));
assert.throws(() => deleteWitness(reopened, "A"), /referenced/);

const ambiguous = wrap(entry, `<seg xml:id="detail"/>${ptr("#detail")}`);
assert.deepEqual(localReferenceIssue(ambiguous), { attribute: "target", id: "detail", reason: "ambiguous" });
assert.deepEqual(localReferenceIssue(wrap(entry, ptr("#detail #l%6Fst"))),
  { attribute: "target", id: "lost", reason: "missing" });
assert.equal(localReferenceIssue(wrap(entry, ptr("#detail other.xml#lost https://example.org/#lost"))), null);
assert.equal(localReferenceIssue(wrap(entry, '<seg xml:base="other.xml"><ptr target="#lost"/></seg>')), null);
assert.equal(localReferenceIssue(wrap(entry, '<ptr xmlns="urn:other" target="#lost"/>')), null);
assert.equal(localReferenceIssue(wrap(entry, '<ptr xmlns:x="urn:other" x:target="#lost"/>')), null);
assert.throws(() => deleteEntry(ambiguous, "term"), /Deletion is blocked/);
assert.throws(() => deleteEntry(wrap(entry, entry), "term"), /ambiguous/);
assert.throws(() => deleteWitness(wrap(list, '<seg xml:id="A"/>'), "A"), /unambiguous/);
assert.throws(() => deleteEntity(wrap("", "", register.replace(person, person + person)), "person"), /unique xml:id/);

const ordered = wrap(list, '<p xmlns:x="urn:example" x:custom="#detail #A" corresp="#group"/>');
const [node] = teiElementsByLocal(ordered.root, "witness");
const [group] = teiElementsByLocal(ordered.root, "listWit");
const [link] = teiElementsByLocal(ordered.root, "p");
const [attribute] = link.attrs.filter((attr) => attr.name === "x:custom");
let reads = 0;
const value = attribute.value;
Object.defineProperty(attribute, "value", { get() { reads++; return value; } });
assert.deepEqual(witnessReferenceUses(ordered, node).map((use) => [use.attribute.name, use.target]), [["x:custom", "detail"], ["x:custom", "A"]]);
assert.ok(reads > 0);
const initialReads = reads;
assert.deepEqual(incomingReferences(ordered, group, { targetId: "group" }).map((use) => use.target), ["group"]);
assert.equal(reads, initialReads, "Group lookup reuses the incoming index.");
assert.throws(() => incomingReferences(parseDocument(ordered.raw), node), /document changed/);
console.log("Reference integrity passed for register, entry and witness guards, including exact XML and reopening.");
