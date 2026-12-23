// The register search on the real person index, with fetch answered from the
// file, since Node's fetch does not read file URLs; the registers read from a
// document; and the rules that values from outside the dialog pass.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkAgainstSchema, loadActions } from "../../docs/core/js/actions.js";
import { parseDate } from "../../docs/core/js/dates.js";
import { describeMark } from "../../docs/core/js/markcard.js";
import { documentEntries, searchEntries, searchRegister } from "../../docs/core/js/register.js";
import { pointsTo } from "../../docs/core/js/tei.js";
import { schemaReader } from "../../docs/core/js/schema.js";
import { identify, listValue, referenceProblem, valuesProblem } from "../../docs/core/js/valueeditors.js";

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
  assert.deepEqual(listValue({ ...f, closed: false }, "Kontoinhaber"), { value: "account", error: "" }, "a label of an open list is not taken for text of its own");
  assert.deepEqual(listValue({ ...f, closed: false, values: [{ value: "a", label: "b", meaning: "" }] }, "b", "b"), { value: "b", error: "" }, "a value of the file stays also where it is the label of another");
});

test("a reference into a register of the document must name an entry the document holds", () => {
  const field = /** @type {any} */ ({ name: "ref", several: true, registers: ["people"], authorities: {} });
  const sources = { registers: { people: { label: "Personen des Dokuments", element: "person", name: "persName" } }, authorities: {}, docText: () => POEM };
  assert.equal(referenceProblem(field, "#lucy", sources), "");
  assert.match(referenceProblem(field, "#nobody", sources), /„#nobody“ in @ref verweist auf keinen Eintrag aus Personen des Dokuments/);
});

test("a reference is named by the register of the document that holds it, also when another one is asked first", async () => {
  const text = POEM.replace("</standOff>", '<listOrg><org xml:id="cash"><orgName>Cash</orgName></org></listOrg></standOff>');
  const registers = { persons: { label: "Persons", element: "person", name: "persName" }, accounts: { label: "Accounts", element: "org", name: "orgName" } };
  const field = /** @type {any} */ ({ name: "ref", registers: ["persons", "accounts"], authorities: {} });
  const sources = /** @type {any} */ ({ registers, authorities: {}, docText: () => text });
  assert.equal(await identify(field, "#cash", sources), "Cash (Kennung cash)");
  assert.equal(await identify(field, "#lucy", sources), "Lucy (Kennung lucy)");
  assert.equal(await identify(field, "#nobody", sources), "nobody");
  assert.equal(await identify(field, "#cash #lucy", sources), "Cash (Kennung cash); Lucy (Kennung lucy)");
  assert.equal(await identify(field, "#cash #nobody", sources), "Cash (Kennung cash); nobody");
});

test("an identifier with a space is one entry, named once where name and identifier are the same, and an unknown one stands as written", async () => {
  const people = { label: "Personen", idOf: (/** @type {string} */ ref) => (/^[a-z]+:/.test(ref) ? "" : ref), element: "person", name: "persName" };
  const text = '<listPerson><person xml:id="Karl der Große"><persName>Karl der Große</persName></person></listPerson>';
  const field = /** @type {any} */ ({ name: "target", registers: ["people"], authorities: { gnd: {} } });
  const sources = /** @type {any} */ ({ registers: { people }, authorities: { gnd: { label: "GND", idOf: (/** @type {string} */ ref) => /^gnd:(\d+)/.exec(ref)?.[1] ?? "" } }, docText: () => text });
  assert.equal(await identify(field, "Karl der Große", sources), "Karl der Große");
  assert.equal(await identify(field, "Otto der Große", sources), "Otto der Große");
  assert.equal(await identify(field, "gnd:1 gnd:2", sources), "GND 1; GND 2");
  // The register that declares such identifiers never reads the parts, and the whole is named in both.
  const named = (/** @type {boolean | undefined} */ spacedIds) => ({ ...sources, registers: { people: { ...people, spacedIds } }, docText: () => '<listPerson><person xml:id="K I"><persName>Karl</persName></person><person xml:id="K"><persName>Konrad</persName></person></listPerson>' });
  for (const spaced of [true, undefined]) assert.equal(await identify(field, "K I", named(spaced)), "Karl (Kennung K I)");
  assert.equal(await identify(field, "K II", named(true)), "K II");
  assert.equal(await identify(field, "K II", named(undefined)), "Konrad (Kennung K); II");
});

test("a mark whose xml:id the document points to is changed and not removed", async () => {
  const text = '<s><w xml:id="w1" lemma="a">a</w><w xml:id="w10">b</w><link target="#w10 #w2"/></s>';
  assert.equal(pointsTo(text, "w10"), true);
  assert.equal(pointsTo(text, "w2"), true);
  assert.equal(pointsTo(text, "w1"), false);
  // Pointer schemes, percent-encoding and character references name an id as well.
  for (const target of ["#range(w1,w10)", "#string-range(w1, 0, 2)", "other.xml#left(w1)", "#%771", "#&#119;1", "#w0 #match(w1,'a')", "#range(a,b) #w1", "#w0&#x20;#w1", "#w0&#xA;#w1", "&#35;w1", "#xpath(id('w1'))"]) assert.equal(pointsTo(`<link target="${target}"/>`, "w1"), true, target);
  for (const target of ["#range(w10,w11)", "#w1.2", "#w1%20", "#50%", "w1"]) assert.equal(pointsTo(`<link target="${target}"/>`, "w1"), false, target);
  assert.equal(pointsTo('<ref target="#stra%C3%9Fe"/>', "straße"), true);
  const entry = /** @type {any} */ ({ label: "Word", element: "w", fixed: {}, fields: [{ name: "lemma", label: "Lemma", kind: "text", values: [], registers: [], authorities: {} }] });
  const mark = (/** @type {string} */ id) => /** @type {any} */ ({ name: "w", attrs: ` xml:id="${id}" lemma="a"` });
  const options = { fallbackTitle: "w", identify: async () => "", pointedAt: (/** @type {string} */ id) => pointsTo(text, id) };
  const held = await describeMark(mark("w10"), entry, options);
  assert.equal(held.removable, false);
  assert.equal(held.changeable, true);
  assert.match(held.note, /w10/);
  assert.equal((await describeMark(mark("w1"), entry, options)).removable, true);
});

test("a month before its day takes the year of the document", () => {
  for (const [text, when] of [["Dec 31", "1896-12-31"], ["Jan 1st", "1896-01-01"], ["March 4th", "1896-03-04"], ["December", "1896-12"]]) assert.equal(parseDate(text, { year: 1896 })?.when, when, text);
  assert.equal(parseDate("Dec 31")?.when, undefined);
});
