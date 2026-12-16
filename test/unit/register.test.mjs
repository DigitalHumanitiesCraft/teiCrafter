// The register search on the real person index, with fetch answered from the
// file, since Node's fetch does not read file URLs; the registers read from a
// document; and the rules that values from outside the dialog pass.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkAgainstSchema, loadActions } from "../../docs/core/js/actions.js";
import { documentEntries, searchEntries, searchRegister } from "../../docs/core/js/register.js";
import { schemaReader } from "../../docs/core/js/schema.js";
import { listValue, referenceProblem, valuesProblem } from "../../docs/core/js/valueeditors.js";

const INDEX = readFileSync(new URL("../editions/szd/edition/register/szd-persons.json", import.meta.url), "utf8");
globalThis.fetch = /** @type {any} */ (async () => new Response(INDEX, { status: 200 }));

test("names beginning with the query come first", async () => {
  const hits = await searchRegister("persons.json", "Fuchs");
  assert.ok(hits.length > 0);
  assert.match(hits[0].name, /^Fuchs/);
  const firstOther = hits.findIndex((p) => !/^Fuchs/.test(p.name));
  const lastFuchs = hits.findLastIndex((p) => /^Fuchs/.test(p.name));
  assert.ok(firstOther === -1 || firstOther > lastFuchs, "no other name before a Fuchs");
});

test("forms of address are ignored", async () => {
  const hits = await searchRegister("persons.json", "Herr Fuchs", ["Herr"]);
  assert.match(hits[0].name, /^Fuchs/);
});

test("person references use the form of the holdings and read the older full URI", async () => {
  const { default: source } = await import("../editions/szd/edition/edition.js");
  const persons = source.registers.persons;
  assert.equal(persons.ref("SZDPER.2188"), "#SZDPER.2188");
  assert.equal(persons.idOf("#SZDPER.2188"), "SZDPER.2188");
  assert.equal(persons.idOf("https://gams.uni-graz.at/o:szd.personen#SZDPER.2188"), "SZDPER.2188");
  assert.equal(persons.idOf("http://d-nb.info/gnd/118636758"), "");
});

test("place references hold the GND and GeoNames, organisations their index URI or GND", async () => {
  const { default: source } = await import("../editions/szd/edition/edition.js");
  const { gnd, geonames } = source.authorities;
  // A GND hit brings the GeoNames id its record links to, and each identifier becomes its reference.
  const choice = gnd.choiceOf({ id: "4066009-6", geonames: "2761367" });
  assert.equal(choice, "4066009-6 gn:2761367");
  const ref = choice.split(" ").map((id) => [gnd, geonames].find((a) => a.isId(id))?.ref(id)).join(" ");
  assert.equal(ref, "http://d-nb.info/gnd/4066009-6 http://www.geonames.org/2761367");
  assert.equal(gnd.idOf("http://d-nb.info/gnd/4066009-6"), "4066009-6");
  assert.equal(geonames.idOf("http://www.geonames.org/2761367"), "gn:2761367");
  const organisations = source.registers.organisations;
  assert.equal(organisations.ref("SZDORG.2"), "https://gams.uni-graz.at/o:szd.organisation#SZDORG.2");
  assert.equal(organisations.choiceOf({ id: "SZDORG.61", gnd: "10102943-3" }), "10102943-3");
  assert.equal(organisations.choiceOf({ id: "SZDORG.9", gnd: "" }), "SZDORG.9");
});

const POEM = `<TEI><standOff><listPerson><person xml:id="lucy"><persName>Lucy</persName></person><person xml:id="w"><persName>William <hi>W.</hi></persName></person></listPerson></standOff>
<text><body><l><persName ref="#lucy">Lucy</persName></l></body></text></TEI>`;

test("a register read from the document lists its entries with xml:id and finds them by name", () => {
  const entries = documentEntries(POEM, { element: "person", name: "persName" });
  assert.deepEqual(
    entries.map((e) => [e.id, e.name]),
    [
      ["lucy", "Lucy"],
      ["w", "William W."],
    ],
  );
  assert.deepEqual(searchEntries(entries, "will").map((e) => e.id), ["w"]);
  // An empty query lists the whole register of the document.
  assert.equal(searchEntries(entries, "").length, 2);
});

/** The SZD registry completed from TEI All, as the editor loads it. */
async function szdActions() {
  const { default: source } = await import("../editions/szd/edition/edition.js");
  const reader = schemaReader(readFileSync(new URL(`../../docs/${source.schemas.at(-1).url}`, import.meta.url), "utf8"));
  const actions = checkAgainstSchema(loadActions(JSON.parse(readFileSync(new URL("../editions/szd/edition/actions.json", import.meta.url), "utf8"))), reader);
  const sources = { registers: source.registers, authorities: source.authorities, docText: () => POEM };
  const by = (/** @type {string} */ id) => /** @type {any} */ (actions.find((a) => a.id === id));
  /** @param {string} id @param {Record<string, string>} attrs */
  const problem = (id, attrs) => valuesProblem(by(id), attrs, sources, (n, v) => reader.field(by(id).element, n)?.check(v) ?? "");
  return { problem };
}

test("values from outside the dialog pass its rules: closed lists, attributes of the action, reference forms", async () => {
  const { problem } = await szdActions();
  assert.equal(problem("del", { rend: "erased" }), "");
  assert.match(problem("del", { rend: "planet" }), /„planet“ ist kein erlaubter Wert von @rend/);
  assert.match(problem("del", { bogus: "x" }), /@bogus gehört nicht zur Aktion/);
  assert.equal(problem("person", { ref: "#SZDPER.2188" }), "");
  assert.equal(problem("person", { ref: "http://d-nb.info/gnd/118636758" }), "");
  assert.match(problem("person", { ref: "javascript:alert(1)" }), /verweist auf keinen Eintrag aus SZD-Personenindex oder GND/);
  assert.match(problem("person", { ref: "http://d-nb.info/gnd/javascript:x" }), /verweist auf keinen Eintrag/);
  assert.equal(problem("place", { ref: "http://d-nb.info/gnd/4066009-6 http://www.geonames.org/2761367" }), "");
  assert.match(problem("date", { when: "4. Januar" }), /when/);
  assert.equal(problem("date", { when: "1935-01-04", cert: "low" }), "");
});

test("a closed list of several values takes only its values, and a typed label becomes its value", () => {
  const f = /** @type {any} */ ({ name: "role", kind: "list", closed: true, several: true, values: [
    { value: "account", label: "Kontoinhaber", meaning: "" }, { value: "payee", label: "Empfänger", meaning: "" }] });
  assert.deepEqual(listValue(f, "account payee"), { value: "account payee", error: "" });
  assert.deepEqual(listValue(f, "Kontoinhaber"), { value: "account", error: "" });
  assert.deepEqual(listValue(f, "kontoinhaber Empfänger"), { value: "account payee", error: "" });
  assert.match(listValue(f, "Konto").error, /„Konto“ ist kein erlaubter Wert von @role, erlaubt sind account, payee/);
  assert.match(listValue(f, "account clerk").error, /„clerk“/);
  assert.deepEqual(listValue(f, "account old", "old"), { value: "account old", error: "" }, "a value of the file stays unless changed");
  assert.deepEqual(listValue({ ...f, closed: false }, " Konto "), { value: "Konto", error: "" });
});

test("a reference into a register of the document must name an entry the document holds", () => {
  const field = /** @type {any} */ ({ name: "ref", several: true, registers: ["people"], authorities: {} });
  const sources = { registers: { people: { label: "Personen des Dokuments", element: "person", name: "persName" } }, authorities: {}, docText: () => POEM };
  assert.equal(referenceProblem(field, "#lucy", sources), "");
  assert.match(referenceProblem(field, "#nobody", sources), /„#nobody“ in @ref verweist auf keinen Eintrag aus Personen des Dokuments/);
});
