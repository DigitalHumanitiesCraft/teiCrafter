// The action registry, its check against the schema, and the date parser of
// the date action, each without a browser.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkAgainstSchema, holdsOne, loadActions, markerDetectors, serializeRegistry, stripMarker, withAttributes, wrap } from "../../docs/core/js/actions.js";
import { dateContext, isIsoDate, parseDate, unreadPart } from "../../docs/core/js/dates.js";
import { schemaReader } from "../../docs/core/js/schema.js";
import { readable } from "../../docs/core/js/settings.js";
import source from "../editions/szd/edition/edition.js";

const FILE = new URL("../editions/szd/edition/actions.json", import.meta.url);
const text = readFileSync(FILE, "utf8");
const registry = JSON.parse(text);
const byId = (/** @type {string} */ id) => registry.actions.find((/** @type {any} */ a) => a.id === id);
const reader = schemaReader(readFileSync(new URL(`../../docs/${source.schemas.at(-1).url}`, import.meta.url), "utf8"));
const { problem } = reader;

test("the registry loads, and the schema knows every action", () => {
  const actions = checkAgainstSchema(loadActions(registry), problem);
  assert.deepEqual(
    actions.map((a) => `${a.id}:${a.element}:${a.refused}`),
    ["person:persName:", "place:placeName:", "organisation:orgName:", "date:date:", "del:del:", "unclear:unclear:", "add:add:", "dateline:dateline:", "salutation:salute:", "greeting:salute:", "signature:signed:"],
  );
});

test("an element or attribute the schema does not know is refused with a reason", () => {
  const extra = [
    { ...byId("del"), id: "foo", key: "f", element: "foobar" },
    { ...byId("del"), id: "bar", key: "b", fixed: { type: "x" }, attributes: [{ name: "bogus" }] },
  ];
  const actions = checkAgainstSchema(loadActions({ actions: [...registry.actions, ...extra] }), problem);
  assert.equal(actions.find((a) => a.id === "foo")?.refused, "Das Schema kennt kein Element <foobar>.");
  assert.equal(actions.find((a) => a.id === "bar")?.refused, "Das Schema erlaubt an <del> kein @bogus.");
  // Two entries for one element must differ in fixed values; the second, as accurate as the first, is refused.
  const twin = loadActions({ actions: [byId("del"), { ...byId("del"), id: "del2", key: "q" }] });
  assert.match(twin[1].refused, /dieselben Auszeichnungen <del>/);
});

test("the key roman of an attribute reaches its field, and one that maps a letter to no numeral is refused", () => {
  const entry = (/** @type {any} */ roman) => loadActions({ actions: [{ id: "number", label: "Zahl", key: "n", element: "num", attributes: [{ name: "value", roman }], views: ["text"], enabled: true }] })[0];
  assert.equal(entry(true).fields[0].roman, true);
  assert.deepEqual(entry({ letters: { U: "V" }, skip: ["cap"] }).fields[0].roman, { letters: { U: "V" }, skip: ["cap"] });
  for (const wrong of [false, "yes", { letters: { U: "W" } }, { skip: "cap" }, { words: [] }]) assert.match(entry(wrong).refused, /roman von @value/, JSON.stringify(wrong));
});

test("malformed entries, duplicate ids and keys are refused, not thrown", () => {
  const actions = loadActions({
    actions: [
      { ...byId("del"), element: "a b" },
      { ...byId("del") },
      { ...byId("unclear"), key: "s" },
      { ...byId("unclear"), dialog: "macro" },
      { ...byId("unclear"), id: "u2", key: "y", attributes: [{ name: "reason", kind: "colour" }] },
    ],
  });
  assert.match(actions[0].refused, /XML-Name/);
  assert.equal(actions[1].refused, "");
  assert.match(actions[2].refused, /Taste s/);
  // A key the core does not read is refused, so a misspelt rule does not switch off unnoticed.
  assert.match(actions[3].refused, /Schlüssel „dialog“ ist unbekannt/);
  assert.match(actions[4].refused, /colour/);
});

test("an unchanged registry is written back byte-identical, a toggle changes one value", () => {
  const actions = loadActions(registry);
  assert.equal(serializeRegistry(registry.$comment, actions), text);
  actions[3].enabled = false;
  const toggled = serializeRegistry(registry.$comment, actions);
  const changed = toggled.split("\n").filter((l, i) => l !== text.split("\n")[i]);
  assert.deepEqual(changed, ['      "enabled": false']);
  assert.equal(serializeRegistry(registry.$comment, actions, "\r\n").split("\r\n").length, toggled.split("\n").length);
});

test("markers are declarative patterns: detection, stripping and wrapping", () => {
  const actions = loadActions(registry);
  const del = /** @type {any} */ (actions.find((a) => a.id === "del"));
  assert.equal(stripMarker(del, "~~amb~~"), "amb");
  assert.equal(stripMarker(del, "Wort"), "Wort");
  assert.equal(wrap(del, stripMarker(del, "~~amb~~")), "<del>amb</del>");
  const unclear = /** @type {any} */ (actions.find((a) => a.id === "unclear"));
  assert.equal(stripMarker(unclear, "H~~amb~~[?]"), "H~~amb~~");
  // A switched-off action still counts its markers, but offers no action.
  del.enabled = false;
  const detector = markerDetectors(actions).find((d) => d.key === "del");
  assert.deepEqual(detector?.find("a ~~b~~ c"), [{ from: 2, to: 7 }]);
  assert.equal(detector?.action, undefined);
});

test("attributes are set, replaced and removed on an opening tag", () => {
  assert.equal(withAttributes('<persName ref="a">', { ref: "b" }).tag, '<persName ref="b">');
  assert.equal(withAttributes("<placeName>", { ref: "http://d-nb.info/gnd/1" }).tag, '<placeName ref="http://d-nb.info/gnd/1">');
  assert.equal(withAttributes("<date when='1935' type=\"x\">", { when: null, from: "1935", to: "1936" }).tag, '<date type="x" from="1935" to="1936">');
  assert.equal(withAttributes("<date>", { when: 'a"<b' }).tag, '<date when="a&quot;&lt;b">');
});

test("dates in German text become ISO values", () => {
  const cases = {
    "4.Januar 1935": { form: "when", when: "1935-01-04" },
    "4. Januar 1935": { form: "when", when: "1935-01-04" },
    "Mai 1924": { form: "when", when: "1924-05" },
    1935: { form: "when", when: "1935" },
    "4.1.1935": { form: "when", when: "1935-01-04" },
    "1924–1926": { form: "range", from: "1924", to: "1926" },
    "4.–6. Mai 1935": { form: "range", from: "1935-05-04", to: "1935-05-06" },
  };
  for (const [input, expected] of Object.entries(cases)) {
    const { at, ...value } = /** @type {any} */ (parseDate(String(input)));
    assert.deepEqual(value, expected, input);
  }
});

test("the date part of a selection with words around it is located", () => {
  const sel = "Nizza, den 4.Januar 1935.";
  const parsed = /** @type {any} */ (parseDate(sel));
  assert.equal(sel.slice(parsed.at.from, parsed.at.to), "4.Januar 1935");
});

test("no date, and an impossible one, propose nothing", () => {
  assert.equal(parseDate("Hotel Westminster"), null);
  assert.equal(parseDate("31.2.1935"), null);
  assert.equal(parseDate("Maier"), null);
});

test("the icons a registry entry may name are symbols of the core, money and goods among them", () => {
  const shell = readFileSync(new URL("../../docs/core/shell.html", import.meta.url), "utf8");
  // The names the Action typedef of js/actions.js documents.
  for (const name of ["person", "place", "org", "date", "del", "add", "unclear", "money", "goods"]) {
    assert.match(shell, new RegExp(`<symbol id="i-${name}" viewBox="0 0 24 24">`), name);
  }
});

test("English month-first dates with the ordinals d and hyphens or a dash before the year", () => {
  const cases = {
    "Monday Sept. 22d 1828": "1828-09-22",
    "Dec. 3d 1828": "1828-12-03",
    "Monday September-15th-1828": "1828-09-15",
    "Nov 10 - 1828": "1828-11-10",
    "Oct. 29th 1828": "1828-10-29",
  };
  for (const [input, expected] of Object.entries(cases)) {
    assert.equal(/** @type {any} */ (parseDate(input))?.when, expected, input);
  }
});

test("only ISO dates that exist pass", () => {
  for (const ok of ["1935", "1935-01", "1935-01-04", "1936-02-29"]) assert.ok(isIsoDate(ok), ok);
  for (const bad of ["35", "1935-13", "1935-02-29", "1935-1-4", "4.1.1935", ""]) assert.ok(!isIsoDate(bad), bad);
});

test("dates of the working set in German, English, French and Roman forms", () => {
  const value = (/** @type {string} */ t, /** @type {any} */ ctx = null) => {
    const p = parseDate(t, ctx);
    return p && (p.form === "when" ? p.when : p.form === "range" ? `${p.from}/${p.to}` : `${p.notBefore}..${p.notAfter}`) + (p.inferred ? " inferred" : "");
  };
  // Forms with their year, from the bodies of the working set.
  assert.equal(value("3 Juni 1936"), "1936-06-03");
  assert.equal(value("10 Juillet 1939"), "1939-07-10");
  assert.equal(value("June 6th. 1944"), "1944-06-06");
  assert.equal(value("October 31, 1938"), "1938-10-31");
  assert.equal(value("29th June, 1934"), "1934-06-29");
  assert.equal(value("18.VI.1930"), "1930-06-18");
  assert.equal(value("1906-11-23"), "1906-11-23");
  assert.equal(value("Spring 1944"), "1944-03..1944-05");
  assert.equal(value("1.-10. März\n        <lb/>1938"), "1938-03-01/1938-03-10");
  // Incomplete forms need the document date and are reported as inferred.
  const letter = dateContext("1935-01-04");
  assert.equal(value("am 10."), null);
  assert.equal(value("am 10.", letter), "1935-01-10 inferred");
  assert.equal(value("8.Oktober", letter), "1935-10-08 inferred");
  assert.equal(value("27.6.44", dateContext("1944-06-27")), "1944-06-27 inferred");
  assert.equal(value("6.I.36", dateContext("1936")), "1936-01-06 inferred");
  assert.equal(value("im Herbst", letter), "1935-09..1935-11 inferred");
  assert.equal(value("über den Winter", letter), "1935-12..1936-02 inferred");
  assert.equal(value("gestern", letter), "1935-01-03 inferred");
  assert.equal(value("gestern", dateContext("1935")), null);
  assert.equal(value("vom 5. ds.", dateContext("1938-03-02")), "1938-03-05 inferred");
});

test("the document date comes from the title, and „o. D.“ names none", () => {
  const doc = (/** @type {string} */ title) => `<TEI><teiHeader><fileDesc><titleStmt><title>${title}</title></titleStmt></fileDesc></teiHeader></TEI>`;
  assert.equal(source.documentDate(doc("Brief an Anna Meingast vom 4. Januar 1935, SZ-SAM/B7.52"), { parseDate }), "1935-01-04");
  assert.equal(source.documentDate(doc("Postkarte, 1906-11-23, Palermo"), { parseDate }), "1906-11-23");
  assert.equal(source.documentDate(doc('Deckblatt "Copyr. Bureau Korresp. 1939", o. D.'), { parseDate }), null);
});

test("the settings view shows a marker pattern as a person writes the marker", () => {
  const markers = JSON.parse(readFileSync(new URL("../editions/szd/edition/actions.json", import.meta.url), "utf8")).actions.flatMap((a) => (a.resolves ? [readable(a.resolves.marker)] : []));
  assert.deepEqual(markers, ["~~…~~", "…[?]", "{…}"]);
});

test("a month range with one year and a slash year are read as ranges", () => {
  const read = (/** @type {string} */ t) => {
    const { at, ...value } = /** @type {any} */ (parseDate(t));
    return value;
  };
  assert.deepEqual(read("Mai bis Juli 1934"), { form: "range", from: "1934-05", to: "1934-07" });
  assert.deepEqual(read("May–July 1934"), { form: "range", from: "1934-05", to: "1934-07" });
  assert.deepEqual(read("1934/35"), { form: "range", from: "1934", to: "1935" });
  assert.deepEqual(read("1934/1935"), { form: "range", from: "1934", to: "1935" });
  assert.equal(parseDate("1935/34"), null);
});

test("what a selection holds beyond the words its date was read from is named, apart from words that say nothing about a date", () => {
  const unread = (/** @type {string} */ t) => unreadPart(t, /** @type {any} */ (parseDate(t)).at);
  for (const [text, rest] of [
    ["30/6/1934", "30 6"],
    ["30 giugno 1934", "30 giugno"],
    ["XXX. Junius 1734", "XXX Junius"],
    ["3 Non. Iul. 1534", "3 Non Iul"],
    ["um 1934", "um"],
    ["Pfingsten 1934", "Pfingsten"],
    ["am 4. Januar 1935", ""],
    ["den 4.Januar 1935.", ""],
    ["Mai bis Juli 1934", ""],
    ["the 29th of June, 1934", ""],
  ]) assert.equal(unread(text), rest, text);
});

test("an edition adds month names of a further language as data", () => {
  const months = { giugno: 6, "lug.": 7 };
  const { at, ...value } = /** @type {any} */ (parseDate("30 giugno 1934", null, months));
  assert.deepEqual(value, { form: "when", when: "1934-06-30" });
  assert.equal(/** @type {any} */ (parseDate("3 lug. 1934", null, months)).when, "1934-07-03");
  // Without them the core reads the year alone, and its own names stay as they were.
  assert.equal(/** @type {any} */ (parseDate("30 giugno 1934")).when, "1934");
  assert.equal(/** @type {any} */ (parseDate("4. Juni 1934", null, months)).when, "1934-06-04");
});

test("TC-EDT-02 a list marked open stays a suggestion, a schema that closes it closes it all the same, and open without values is refused", () => {
  const entry = (/** @type {any} */ attribute, element = "damage") => ({ actions: [{ id: "a", label: "A", key: "a", element, attributes: [attribute], views: ["text"], enabled: true }] });
  const field = (/** @type {any} */ attribute, element = "damage") => {
    const [action] = checkAgainstSchema(loadActions(entry(attribute, element)), reader);
    assert.equal(action.refused, "");
    return action.fields[0];
  };
  const values = ["water", { value: "fire", label: "Brand" }];
  assert.equal(field({ name: "agent", values }).closed, true);
  const open = field({ name: "agent", values, open: true });
  assert.deepEqual([open.closed, open.open, open.values.map((v) => v.label)], [false, true, ["water", "Brand"]]);
  // TEI All admits only its own values of @full.
  assert.equal(field({ name: "full", values: ["yes", "abb"], open: true }, "persName").closed, true);
  assert.match(loadActions(entry({ name: "agent", open: true }))[0].refused, /keine Werte/);
  assert.match(loadActions(entry({ name: "agent", values, open: "yes" }))[0].refused, /open/);
});

test("TC-EDT-02 holds asks for exactly one element of a name and no text beside it", () => {
  for (const one of ["<pc>.</pc>", " <pc>.</pc>\n", "<pc/>", '<hi rend="x"><pc>.</pc></hi>', "<!-- a --><pc>.</pc>", "<pc><pc>.</pc></pc>"]) assert.equal(holdsOne(one, "pc"), true, one);
  for (const other of ["", ".", "<w>a</w>", "<pc>.</pc><pc>,</pc>", "<w>a</w><pc>.</pc>", "<pc>.</pc> a", "<pc>.", ".</pc>", ".</pc><pc>,", "<pc>.</pc><![CDATA[a]]>"]) assert.equal(holdsOne(other, "pc"), false, other);
  const entry = (/** @type {any} */ more) => loadActions({ actions: [{ id: "a", label: "A", key: "a", element: "add", views: ["text"], enabled: true, ...more }] })[0].refused;
  assert.equal(entry({ holds: "pc" }), "");
  assert.match(entry({ holds: "a b" }), /XML-Name/);
  assert.match(entry({ holds: "pc", replaces: ["p"], within: "body" }), /kein holds/);
});
