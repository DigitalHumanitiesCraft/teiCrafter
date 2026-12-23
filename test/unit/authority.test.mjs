// The search in authorities (js/authority.js and template/edition/authorities.js,
// TC-REG-05) against recorded answers of both services for general names,
// never the network: what a request holds, the order, dates and descriptions
// of the hits, and what a person reads when no answer or another one comes.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { afterEach, test } from "node:test";
import { checkEdition } from "../../docs/core/js/edition-check.js";
import { askAuthority } from "../../docs/core/js/authority.js";
import { fold, updateEntry } from "../../docs/core/js/register.js";
import { gnd, gndPattern, wikidata, wikidataPattern } from "../../template/edition/authorities.js";

const read = async (/** @type {string} */ path) => JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));
const GND = await read("authority-answers/gnd.json");
const WIKIDATA = await read("authority-answers/wikidata.json");

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});
/** Answers every request by `answer` and records the requests. @param {(url: URL, options: any) => any} answer */
function network(answer) {
  /** @type {{ url: URL, options: any }[]} */
  const asked = [];
  globalThis.fetch = /** @type {any} */ (
    async (/** @type {string} */ address, /** @type {any} */ options) => {
      const url = new URL(address);
      asked.push({ url, options });
      const out = await answer(url, options);
      return out instanceof Response ? out : new Response(typeof out === "string" ? out : JSON.stringify(out));
    }
  );
  return asked;
}
const ask = (/** @type {any} */ a, /** @type {string} */ name, /** @type {string} */ type, limit = 1000) => askAuthority(a, name, type, { fold, limit });

test("the GND is asked for the name and the kind alone, and the entry named as asked comes first with years and description", async () => {
  const asked = network(() => GND.goethe);
  const { hits, total } = await ask(gnd, "Johann (Goethe) OR *", "Person");
  assert.equal(asked.length, 1);
  assert.equal(asked[0].url.host, "lobid.org");
  assert.deepEqual([...asked[0].url.searchParams], [["q", "Johann Goethe"], ["filter", "type:Person"], ["size", "20"], ["format", "json"]]);
  assert.equal(asked[0].options.credentials, "omit");
  assert.equal(asked[0].options.referrerPolicy, "no-referrer");
  assert.equal(total, 1530);
  assert.equal(hits.length, 8);
  // The answer opens with relatives whose description names the poet.
  assert.equal(GND.goethe.member[0].preferredName, "Goethe, Cornelia");
  assert.ok(hits[0].name.includes("Johann"), hits[0].name);
  const poet = hits.find((h) => h.id === "118540238");
  assert.deepEqual([poet?.name, poet?.dates], ["Goethe, Johann Wolfgang von", "1749 bis 1832"]);
  assert.ok(poet?.info);
  assert.equal(hits.find((h) => h.id === "121488624")?.dates, "ab 1913");
});

test("places and peoples of the GND come with what the entry has, and years before our era are named", async () => {
  network((url) => (url.searchParams.get("q") === "Wien" ? GND.wien : url.searchParams.get("q") === "Goten" ? GND.goten : GND.caesar));
  const wien = (await ask(gnd, "Wien", "PlaceOrGeographicName")).hits[0];
  assert.deepEqual([wien.id, wien.name, wien.dates], ["4066009-6", "Wien", ""]);
  assert.ok((wien.info ?? "").length <= 162 && wien.info?.endsWith(" …"));
  const goten = (await ask(gnd, "Goten", "EthnographicName")).hits;
  assert.deepEqual(goten.slice(0, 2).map((h) => [h.name, h.info]), [["Goten", "Asien, Europa"], ["Westgoten", "Einer der beiden großen Stämme der Goten"]]);
  assert.equal((await ask(gnd, "Gaius Julius Caesar", "Person")).hits.find((h) => h.id === "118518275")?.dates, "100 v. Chr. bis 44 v. Chr.");
});

test("Wikidata puts the hits of the kind first, takes dates from a second request and does without it where it fails", async () => {
  const asked = network((url) => (url.searchParams.get("action") === "wbsearchentities" ? WIKIDATA.search : WIKIDATA.entities));
  const { hits } = await ask(wikidata, "Goethe", "person");
  assert.equal(asked[0].url.searchParams.get("origin"), "*");
  assert.equal(asked[0].url.searchParams.get("search"), "Goethe");
  assert.equal(asked[1].url.searchParams.get("ids"), WIKIDATA.search.search.map((/** @type {any} */ h) => h.id).join("|"));
  assert.equal(asked.some((r) => r.url.searchParams.get("ids")?.includes("Goethe")), false);
  assert.deepEqual([hits[0].id, hits[0].name, hits[0].dates], ["Q5879", "Johann Wolfgang von Goethe", "1749 bis 1832"]);
  const persons = new Set(Object.values(WIKIDATA.entities.entities).filter((/** @type {any} */ e) => e.claims.P31?.some((/** @type {any} */ c) => c.mainsnak.datavalue?.value.id === "Q5")).map((/** @type {any} */ e) => e.id));
  const kinds = hits.map((h) => persons.has(h.id));
  assert.deepEqual(kinds, [...kinds].sort((a, b) => Number(b) - Number(a)), "persons before the rest");

  // Asked again the answers are kept; another name asks again, here with a second request that fails.
  await ask(wikidata, "Goethe", "person");
  assert.equal(asked.length, 2);
  network((url) => (url.searchParams.get("action") === "wbsearchentities" ? { search: WIKIDATA.search.search.slice(0, 1) } : new Response("", { status: 429 })));
  const plain = (await ask(wikidata, "Goethe ", "person")).hits;
  assert.deepEqual([plain[0].id, plain[0].dates], ["Q5879", ""]);
});

test("no hit, no network, a slow, a refused, a failed and a changed answer are each said in plain words", async () => {
  network(() => ({ totalItems: 0, member: [] }));
  assert.deepEqual(await ask(gnd, "Xqzt", "Person"), { hits: [], total: 0 });
  /** @type {[string, () => any, RegExp][]} */
  const cases = [
    ["a", () => { throw new TypeError("Failed to fetch"); }, /lobid\.org hat keine Antwort gegeben/],
    ["b", () => new Response("", { status: 429 }), /keine weiteren Anfragen/],
    ["c", () => new Response("", { status: 503 }), /Fehler \(Status 503\)/],
    ["d", () => "<html>", /unbekannten Form/],
    ["e", () => ({ results: [] }), /unbekannten Form/],
    ["f", () => ({ totalItems: 1, member: [{ gndIdentifier: "neu:1", preferredName: "Goethe" }] }), /unbekannten Form/],
  ];
  for (const [name, answer, said] of cases) {
    network(answer);
    await assert.rejects(ask(gnd, name, "Person"), said, name);
  }
  network((_url, options) => new Promise((_, fail) => options.signal.addEventListener("abort", () => fail(options.signal.reason))));
  // The limit of the signal does not keep Node running by itself.
  const awake = setTimeout(() => {}, 5000);
  await assert.rejects(ask(gnd, "g", "Person", 20), /nicht rechtzeitig/);
  clearTimeout(awake);
});

test("a search asks no host but the one its authority names, and an edition's own reason is passed on", async () => {
  const asked = network(() => ({}));
  const other = { ...gnd, search: (/** @type {string} */ _q, /** @type {string} */ _t, /** @type {any} */ { json }) => json("https://example.org/?q=x") };
  await assert.rejects(ask(other, "x", ""), /lobid\.org.*example\.org/);
  await assert.rejects(ask({ ...gnd, search: (/** @type {string} */ _q, /** @type {string} */ _t, /** @type {any} */ { json }) => json("http://lobid.org/") }, "x", ""));
  assert.equal(asked.length, 0);
  await assert.rejects(ask({ ...gnd, search: async () => { throw new Error("Eigener Grund."); } }, "x", ""), /^Error: Eigener Grund\.$/);
});

const NAMES = {
  label: "Register", local: "register.json", fields: { id: "target", name: "label" },
  kinds: { field: "type", attribute: "type", values: [{ value: "person", label: "Person" }] },
  newEntry: [{ field: "type", label: "Art" }, { field: "target", label: "Kennung" }, { field: "label", label: "Name" }, { field: "gnd", label: "GND", pattern: gndPattern, required: false }, { field: "wikidata", label: "Wikidata", pattern: wikidataPattern, required: false }],
};

test("an identifier goes into its field of the entry, which is added where the entry lacks it, and every other byte stays", () => {
  const before = '{\r\n  "entries": [\r\n    { "type": "person", "target": "A", "label": "Anna", "gnd": "" },\r\n    {\r\n      "type": "person",\r\n      "target": "B",\r\n      "label":  "Berta"\r\n    }\r\n  ]\r\n}\r\n';
  const set = (/** @type {string} */ id, /** @type {string} */ name, /** @type {Record<string, string>} */ others) => updateEntry(before, NAMES, "person", id, name, others);
  assert.equal(set("A", "Anna", { gnd: "118540238", wikidata: "Q5879" }).text, before.replace('"gnd": ""', '"gnd": "118540238", "wikidata": "Q5879"'));
  const b = set("B", "Berta", { gnd: "118540238", wikidata: "" });
  assert.equal(b.text, before.replace('"label":  "Berta"', '"label":  "Berta",\r\n      "gnd":  "118540238"'));
  assert.equal(b.entry.gnd, "118540238");
  assert.equal(set("A", "Anna", { gnd: "", wikidata: "" }).text, before);
  assert.throws(() => set("A", "Anna", { gnd: "Goethe" }), /hat nicht die Form von „GND“/);
  assert.throws(() => updateEntry(before.replace('"gnd": ""', '"gnd": 5'), NAMES, "person", "A", "Anna", { gnd: "118540238" }), /ließ sich nicht ändern/);
});

test("the search of a register needs an authority with search and host, a file to write into and the field in its form", async () => {
  const schema = await read("../../docs/core/edition.schema.json");
  const edition = (/** @type {any} */ r = {}, /** @type {any} */ a = {}) => ({ name: "Test", authorities: { gnd: { ...gnd, ...a } }, registers: { names: { ...NAMES, authorities: [{ authority: "gnd", field: "gnd", types: { person: "Person" } }], ...r } } });
  const reasons = (/** @type {any} */ e) => checkEdition(e, schema).map((p) => p.reason);
  assert.deepEqual(reasons(edition()), []);
  assert.match(reasons(edition({ authorities: [{ authority: "viaf", field: "gnd" }] }))[0], /viaf/);
  assert.match(reasons(edition({ authorities: [{ authority: "gnd", field: "viaf" }] }))[0], /viaf/);
  assert.match(reasons(edition({ authorities: [{ authority: "gnd", field: "gnd", types: { place: "x" } }] }))[0], /place/);
  assert.match(reasons(edition({ newEntry: undefined, local: undefined, file: "r.json" }))[0], /local/);
});
