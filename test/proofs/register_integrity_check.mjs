import assert from "node:assert/strict";
import { parseDocument } from "../../docs/js/editor/tei-document.js";
import { deleteEntity, setAuthority, updateEntity } from "../../docs/js/editor/standoff.js";

const source = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><standOff><listPlace><place xml:id="city">'
  + '<placeName xml:id="label">Wien</placeName><idno xml:id="code" type="local">W</idno>'
  + '</place></listPlace></standOff><text><body><p><anchor xml:id="a"/>Wien'
  + '<ptr target="#a #%6Cabel #code"/></p></body></text></TEI>';
const doc = parseDocument(source);
const renamed = updateEntity(doc, "city", { name: "Wien & Umgebung" });
const reopened = parseDocument(renamed.serialize());
assert.equal(reopened.serialize(), source.replace(">Wien<", ">Wien &amp; Umgebung<"));
assert.throws(() => deleteEntity(reopened, "city"), /referenced/);
assert.throws(() => setAuthority(reopened, "city", "local", ""), /referenced/);
const structured = parseDocument(source.replace(">Wien<", '><seg xml:id="part">Wien</seg><'));
assert.throws(() => updateEntity(structured, "city", { name: "Vienna" }), /structured XML/);
assert.equal(updateEntity(structured, "city", { name: "Wien" }), structured);
const empty = parseDocument(source.replace('>Wien</placeName>', '/>'));
assert.equal(updateEntity(empty, "city", { name: "Wien" }).serialize(), source);
const free = parseDocument(source.replace(" #%6Cabel #code", ""));
assert.ok(!deleteEntity(free, "city").serialize().includes('xml:id="city"'));
const variant = (xml) => parseDocument(source.replace(/<place xml:id="city">.*?<\/place>/, xml));
const anonymous = variant("<place><placeName>A</placeName></place><place><placeName>B</placeName></place>");
assert.throws(() => deleteEntity(anonymous, null), /unique xml:id/);
assert.throws(() => deleteEntity(variant('<place xml:id="city"/><place xml:id="city"/>'), "city"), /unique xml:id/);
const repeated = parseDocument(source.replace("</place>", '<idno type="local">V</idno></place>'));
assert.throws(() => setAuthority(repeated, "city", "local", ""), /multiple/);
const blank = variant('<place xml:id="city"/>');
assert.equal(updateEntity(blank, "city", { name: "Wien" }).raw,
  variant('<place xml:id="city"><placeName>Wien</placeName></place>').raw);
for (const pointer of ["#%6Cabel", "#xpointer(id('city'))", "#range(a,label)"]) {
  const linked = parseDocument(source.replace("#%6Cabel #code", pointer));
  assert.throws(() => deleteEntity(linked, "city"), /referenced/, pointer);
}
const external = parseDocument(source.replace("#%6Cabel #code", "other.xml#city"));
assert.notEqual(deleteEntity(external, "city"), external);
console.log("Register edits preserve structured names and referenced identifiers.");
