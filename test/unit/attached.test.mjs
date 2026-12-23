// The attached document (js/attached.js) on the trial edition of drawings:
// its entries are read with their fields and passages, an edit touches only
// what it changes, a new entry takes the form of its template, and a pointer
// that names nothing is told apart from one that names no word yet.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fieldEdits, fieldsOf, newEntryEdits, nextId, originalOf, passageEdits, passageOf, placeRange, placesOf, rangesIn, readAttached, regionAt, surfacesOf, titleOf, withEdits, wordsAt, wordsNamed } from "../../docs/core/js/attached.js";
import { checkEdition } from "../../docs/core/js/edition-check.js";
import edition from "../editions/drawings/edition/edition.js";

const read = (/** @type {string} */ path) => readFileSync(new URL(path, import.meta.url), "utf8");
const TEXT = read("../editions/drawings/data/drawings.xml");
const DOC = read("../editions/drawings/data/garden-1.xml");
const SCHEMA = JSON.parse(read("../../docs/core/edition.schema.json"));
const slot = /** @type {import("../../docs/core/js/attached.js").Slot} */ (/** @type {any} */ (edition.attached));
const [TITLE, DESCRIPTION, GERMAN, DRAWN] = slot.kinds[0].fields;
const [, SHOWS] = slot.kinds[1].fields;
const model = (text = TEXT) => readAttached(slot, text);
const entry = (/** @type {string} */ zone, m = model()) => /** @type {import("../../docs/core/js/attached.js").Entry} */ (m.byZone.get(zone));
const show = (/** @type {string} */ zone, m = model()) => fieldsOf(slot, m, entry(zone, m)).map((f) => [f.slot.label, f.value, f.editable]);
const MARK = '<note type="relation"/>';

test("the entries of each list are read with their region, and a repeated figure leads to the entry it names", () => {
  const m = model();
  assert.deepEqual(m.entries.map((e) => [e.id, e.kind, e.zone, e.same]), [["plant_01", 0, "z_rose", ""], ["plant_02", 0, "z_beetle", ""], ["plant_03", 0, "z_tree", ""], ["plant_04", 0, "z_barrel", ""], ["margin_1", 1, "z_mark_1", ""], ["margin_2", 1, "z_mark_2", "margin_1"]]);
  assert.equal(originalOf(m, entry("z_mark_2", m))?.id, "margin_1");
  assert.equal(titleOf(slot, m, entry("z_rose", m)), "The rose & its wall");
});

test("fields show a wrapped text closed up, name what the template offers, and leave markup alone", () => {
  assert.deepEqual(show("z_rose"), [["Title", "The rose & its wall", true], ["Description", "A rose in full bloom before a wall of 'red' bricks. Its leaves are green.", true], ["Description in German", "", true], ["Drawn with", "ink", true]]);
  assert.deepEqual(show("z_tree")[1], ["Description", "A leaning tree.", false]);
  // The marks in the margin have no description in their template.
  assert.deepEqual(show("z_mark_1"), [["Title", "A pointing hand", true], ["Shows", "", true]]);
  const twice = TEXT.replace("<head>A beetle</head>", "<head>A beetle</head><head>A bug</head>");
  assert.deepEqual(show("z_beetle", model(twice))[0], ["Title", "A beetle; A bug", false]);
});

test("a changed word changes that word alone; the wrap and the references around it keep their bytes, and an unchanged text writes nothing", () => {
  const m = model();
  const e = entry("z_rose", m);
  const now = "A rose in full bloom before a wall of 'red' bricks. Its leaves are green.";
  assert.deepEqual(fieldEdits(slot, m, e, DESCRIPTION, now), []);
  assert.deepEqual(fieldEdits(slot, m, e, DESCRIPTION, ` ${now.replace("before", "\n before")} `), []);
  const edits = fieldEdits(slot, m, e, DESCRIPTION, now.replace("green", "dark <green>"));
  assert.equal(withEdits(TEXT, edits), TEXT.replace("are green", "are dark &lt;green&gt;"));
  assert.equal(withEdits(TEXT, fieldEdits(slot, m, e, DESCRIPTION, now.replace(" before a wall", ""))), TEXT.replace("before a wall of", "of"));
  assert.throws(() => fieldEdits(slot, m, e, TITLE, "a\u0001"), /U\+0001/);
  assert.throws(() => fieldEdits(slot, m, entry("z_tree", m), DESCRIPTION, "x"));
});

test("a text or value that is not there yet gets its element where the template has it, and an emptied value goes", () => {
  const m = model();
  assert.equal(withEdits(TEXT, fieldEdits(slot, m, entry("z_rose", m), GERMAN, "Eine Rose.")), TEXT.replace('xml:lang="de"></note>', 'xml:lang="de">Eine Rose.</note>'));
  const german = withEdits(TEXT, fieldEdits(slot, m, entry("z_beetle", m), GERMAN, "Ein Käfer."));
  assert.equal(german, TEXT.replace("A beetle on a leaf.</note>", 'A beetle on a leaf.</note>\n        <note type="description" xml:lang="de">Ein Käfer.</note>'));
  // After an element of the template that comes later, the earlier one still goes before it.
  const drawn = withEdits(german, fieldEdits(slot, model(german), entry("z_beetle", model(german)), DRAWN, "chalk"));
  assert.match(drawn, /Ein Käfer\.<\/note>\n        <material function="chalk"><\/material>\n        <note n="#from\(w8\)/);
  assert.equal(withEdits(TEXT, fieldEdits(slot, m, entry("z_rose", m), DRAWN, "")), TEXT.replace(' function="ink"', ""));
  assert.equal(withEdits(TEXT, fieldEdits(slot, m, entry("z_rose", m), TITLE, "")), TEXT.replace("The rose &amp; its wall", ""));
});

test("a field of several values gives each an element of its own and keeps the others as they are", () => {
  const set = (/** @type {string} */ text, /** @type {string[]} */ values) => {
    const m = model(text);
    return withEdits(text, fieldEdits(slot, m, entry("z_mark_1", m), SHOWS, values));
  };
  const HEAD = "<head>A pointing hand</head>";
  const kinds = (/** @type {string[]} */ ...values) => TEXT.replace(HEAD, [HEAD, ...values.map((v) => (v ? `<objectType>${v}</objectType>` : "<objectType></objectType>"))].join("\n        "));
  assert.equal(set(TEXT, []), TEXT);
  assert.equal(set(TEXT, ["hand"]), kinds("hand"));
  assert.equal(set(TEXT, ["hand", "letter"]), kinds("hand", "letter"));
  assert.equal(set(kinds("hand"), ["hand", "letter", "animal"]), kinds("hand", "letter", "animal"));
  assert.equal(set(kinds("hand", "letter", "animal"), ["hand", "animal"]), kinds("hand", "animal"));
  assert.equal(set(kinds("hand", "letter"), []), kinds(""));
  assert.equal(set(kinds(""), ["letter"]), kinds("letter"));
  assert.equal(set(kinds("letter", "hand"), ["hand", "letter"]), kinds("letter", "hand"), "the order of the file stays");
  assert.deepEqual(show("z_mark_1", model(kinds("hand", "letter")))[1], ["Shows", "hand; letter", true]);
});

test("passages are read in the form of the slot, with white space as the file writes it", () => {
  assert.deepEqual(rangesIn(slot.kinds[0].passage, "#from(w1) #to(w6) #from( w8 )#to(w9)"), [{ first: "w1", last: "w6" }, { first: "w8", last: "w9" }]);
  const comma = { ...slot.kinds[0].passage, form: "#range({first},{last})" };
  assert.deepEqual(["#range(a,b)", "#range(a, b)", "#range(,)", "#range(a,)", ""].map((v) => rangesIn(comma, v)), [[{ first: "a", last: "b" }], [{ first: "a", last: "b" }], [], [{ first: "a", last: "" }], []]);
  const m = model();
  assert.equal(passageOf(slot, m, entry("z_beetle", m)).note, "see the next page");
  assert.deepEqual([...wordsNamed(slot, m)], ["w1", "w6", "w8", "w9", "w11", "w99", "v2", "v3"]);
});

test("a passage is linked, taken back and said not to be there in the element the entry has", () => {
  const m = model();
  const rose = entry("z_rose", m);
  assert.equal(withEdits(TEXT, passageEdits(slot, m, rose, { first: "w1", last: "w9" })), TEXT.replace("#to(w6)", "#to(w9)"));
  assert.deepEqual(passageEdits(slot, m, rose, { first: "w1", last: "w6" }), []);
  const spaced = model(TEXT.replace("#from(w1) #to(w6)", "#from( w1 )  #to(w6)"));
  assert.deepEqual(passageEdits(slot, spaced, entry("z_rose", spaced), { first: "w1", last: "w6" }), []);
  assert.equal(withEdits(TEXT, passageEdits(slot, m, rose, null)), TEXT.replace("#from(w1) #to(w6)", "#from() #to()"));
  // The text a person wrote beside the passage stays.
  assert.equal(withEdits(TEXT, passageEdits(slot, m, entry("z_beetle", m), null)), TEXT.replace("#from(w8) #to(w9)", "#from() #to()"));

  const none = withEdits(TEXT, passageEdits(slot, m, entry("z_mark_1", m), "none"));
  assert.equal(none, TEXT.replace(MARK, '<note type="relation">Examined, no relation to the text.</note>'));
  const said = model(none);
  assert.equal(passageOf(slot, said, entry("z_mark_1", said)).none, true);
  assert.equal(passageOf(slot, m, entry("z_mark_1", m)).none, false);
  const linked = withEdits(none, passageEdits(slot, said, entry("z_mark_1", said), { first: "w3", last: "w3" }));
  assert.equal(linked, TEXT.replace(MARK, '<note type="relation" n="#from(w3) #to(w3)"></note>'));
  assert.equal(withEdits(none, passageEdits(slot, said, entry("z_mark_1", said), { first: "w3", last: "w3" }, "alphabetical")), TEXT.replace(MARK, '<note n="#from(w3) #to(w3)" type="relation"></note>'));
  assert.equal(withEdits(none, passageEdits(slot, said, entry("z_mark_1", said), null)), TEXT.replace(MARK, '<note type="relation"></note>'));

  const bare = TEXT.replace(`\n        ${MARK}`, "");
  const b = model(bare);
  assert.equal(withEdits(bare, passageEdits(slot, b, entry("z_mark_1", b), { first: "w2", last: "w3" })), TEXT.replace(MARK, '<note type="relation" n="#from(w2) #to(w3)"></note>'));
  const several = model(TEXT.replace("#to(w6)", "#to(w6) #from(w8) #to(w9)"));
  assert.throws(() => passageEdits(slot, several, entry("z_rose", several), null));
});

test("a new entry takes the next number and stands in the order of the pages", () => {
  const m = model();
  const pages = /** @type {Record<string, number>} */ ({ z_rose: 0, z_beetle: 0, z_tree: 1 });
  const pageOf = (/** @type {string} */ z) => pages[z] ?? -1;
  assert.equal(nextId(slot.kinds[0], m), "plant_05");
  assert.equal(nextId(slot.kinds[1], m), "margin_3");
  const { edits, id } = newEntryEdits(slot, m, 0, { zone: "z_new", page: 0, label: 'p. "1"' }, pageOf);
  const text = withEdits(TEXT, edits);
  assert.equal(id, "plant_05");
  const beetle = TEXT.slice(entry("z_beetle", m).from, entry("z_beetle", m).to);
  assert.equal(
    text,
    TEXT.replace(beetle, `${beetle}
      <object corresp="#z_new" xml:id="plant_05">
        <head></head>
        <note type="description" xml:lang="en"></note>
        <note type="description" xml:lang="de"></note>
        <material></material>
        <note n="#from() #to()" type="relation"></note>
        <ref type="page">p. &quot;1&quot;</ref>
      </object>`),
  );
  assert.equal(entry("z_new", model(text)).id, "plant_05");
  assert.throws(() => newEntryEdits(slot, m, 0, { zone: "z_rose", page: 0, label: "" }, pageOf));
  const first = withEdits(TEXT, newEntryEdits(slot, m, 0, { zone: "z_new", page: 0, label: "" }, (z) => (z === "z_rose" ? 1 : -1)).edits);
  assert.deepEqual(readAttached(slot, first).entries.slice(0, 2).map((e) => e.id), ["plant_05", "plant_01"]);
  const empty = TEXT.replace(/(<listObject type="margins">)[\s\S]*?(\n {4}<\/listObject>)/, "$1$2");
  const filled = model(withEdits(empty, newEntryEdits(slot, model(empty), 1, { zone: "z_x", page: 0, label: "" }, () => -1).edits));
  assert.deepEqual(filled.entries.filter((e) => e.kind === 1).map((e) => e.id), ["margin_1"]);
});

test("each end of a passage is told: found, not in the text, no word, empty, twice, or before its start", () => {
  const all = (/** @type {string} */ text, /** @type {string} */ a, /** @type {string} */ b) => placeRange({ first: a, last: b }, placesOf(text, new Set([a, b]), "w"));
  const { from, to, ...state } = all(DOC, "w1", "w3");
  assert.equal(DOC.slice(from, to), '<w xml:id="w1">The</w> <w xml:id="w2">rose</w> <w xml:id="w3">stands</w>');
  assert.deepEqual([state.first, state.last, state.reversed], ["found", "found", false]);
  const missing = all(DOC, "w11", "w99");
  assert.deepEqual([missing.first, missing.last, DOC.slice(missing.from, missing.to)], ["found", "missing", '<w xml:id="w11">The</w>']);
  assert.deepEqual([all(DOC, "s1", "").first, all(DOC, "s1", "").last, all(DOC, "s1", "").from], ["noWord", "empty", -1]);
  assert.equal(all(DOC, "w3", "w1").reversed, true);
  assert.equal(all(DOC.replace('xml:id="w2"', 'xml:id="w1"'), "w1", "w3").first, "twice");
  assert.equal(all(DOC.replace('<w xml:id="w1">The</w>', '<!-- <w xml:id="w1">The</w> -->'), "w1", "w3").first, "missing");
});

test("a selection names the words it touches, and a caret its word", () => {
  const at = (/** @type {string} */ s, d = 0) => DOC.indexOf(s) + d;
  assert.deepEqual(wordsAt(DOC, at("rose</w>", 2), at("by</w>", 1), "w").map((x) => x.id), ["w2", "w3", "w4"]);
  assert.deepEqual(wordsAt(DOC, at("rose</w>"), at("rose</w>", 4), "w").map((x) => x.id), ["w2"]);
  assert.deepEqual(wordsAt(DOC, at("rose</w>", 2), at("rose</w>", 2), "w").map((x) => x.id), ["w2"]);
  assert.deepEqual(wordsAt(DOC, at("</p>"), at("</p>"), "w"), []);
});

test("a click takes the smallest region, the same spot again the next larger one, and then the smallest again", () => {
  const ids = ["small", "middle", "large"];
  const spot = { x: 5, y: 5 };
  assert.equal(regionAt(ids, spot, null), "small");
  assert.equal(regionAt(ids, { x: 6, y: 5 }, { ...spot, id: "small" }), "middle");
  assert.equal(regionAt(ids, spot, { ...spot, id: "large" }), "small");
  assert.equal(regionAt(ids, { x: 50, y: 5 }, { ...spot, id: "small" }), "small");
  assert.equal(regionAt([], spot, null), "");
});

test("the page of a region is the surface that holds it", () => {
  assert.deepEqual([...surfacesOf(DOC, new Set(["z_new", "z_tree"]))], [["z_new", "s1"], ["z_tree", "s2"]]);
});

test("a file that is not well nested gives a problem and no entries", () => {
  const broken = model(TEXT.replace("</standOff>", ""));
  assert.ok(broken.problem);
  assert.equal(broken.entries.length, 0);
});

test("what the file says beside a value or a passage is never copied, overwritten or dropped", () => {
  const HEAD = "<head>A pointing hand</head>";
  const marked = TEXT.replace(HEAD, `${HEAD}\n        <objectType xml:id="ot1" cert="high">hand</objectType>`);
  const m = model(marked);
  assert.equal(withEdits(marked, fieldEdits(slot, m, entry("z_mark_1", m), SHOWS, ["hand", "letter"])), marked.replace("hand</objectType>", "hand</objectType>\n        <objectType>letter</objectType>"));

  // With an attribute as the value, an element that says more stays without the value.
  const inks = structuredClone(slot);
  inks.kinds[0].fields[3].many = true;
  const said = TEXT.replace(">brown ink<", ">red, from Siena<");
  const n = readAttached(inks, said);
  assert.equal(withEdits(said, fieldEdits(inks, n, entry("z_rose", n), inks.kinds[0].fields[3], ["chalk"])), said.replace('function="ink"', 'function="chalk"'));
  assert.match(withEdits(said, fieldEdits(inks, n, entry("z_rose", n), inks.kinds[0].fields[3], ["ink", "chalk"])), /from Siena<\/material>\n        <material function="chalk"><\/material>/);

  const passage = (/** @type {string} */ note, /** @type {any} */ range) => {
    const text = TEXT.replace(MARK, note);
    const x = model(text);
    return withEdits(text, passageEdits(slot, x, entry("z_mark_1", x), range));
  };
  const range = { first: "w3", last: "w6" };
  assert.throws(() => passage('<note type="relation"><!-- check --></note>', "none"), /more than text/);
  assert.throws(() => passage('<note type="relation" n="#w1 #w2"/>', range), /#w1 #w2/);
  assert.throws(() => passage(`${MARK}${MARK}`, range), /several|more than one/i);
  assert.equal(passage('<note type="relation" n="#from(w1) #to(w2) other.xml#k7"/>', range), TEXT.replace(MARK, '<note type="relation" n="#from(w3) #to(w6) other.xml#k7"/>'));
});

test("a text whose kept parts would close to the end of a CDATA section is written so that the file stays readable", () => {
  const text = TEXT.replace("A pointing hand", "a[b[1]] > c");
  const m = model(text);
  const next = withEdits(text, fieldEdits(slot, m, entry("z_mark_1", m), slot.kinds[1].fields[0], "a[b[1]]> c"));
  assert.ok(!next.includes("]]>"));
  assert.equal(show("z_mark_1", model(next))[0][1], "a[b[1]]> c");
});

test("a template keeps its places filled in either quote and in an element that joins an older entry", () => {
  const own = structuredClone(slot);
  own.kinds[0].template = own.kinds[0].template.map((l) => l.replace('<note type="description" xml:lang="de">', '<note type="description" xml:lang="de" xml:id="{id}_de" corresp="#{zone}" n=\'{page}\'>'));
  const m = readAttached(own, TEXT);
  const next = withEdits(TEXT, fieldEdits(own, m, entry("z_beetle", m), own.kinds[0].fields[2], "Ein Käfer.", "given", "1'"));
  assert.match(next, /<note type="description" xml:lang="de" xml:id="plant_02_de" corresp="#z_beetle" n='1&apos;'>Ein Käfer\.<\/note>/);
  const added = newEntryEdits(own, m, 0, { zone: "z_new", page: 0, label: "1'" }, () => -1);
  assert.equal(readAttached(own, withEdits(TEXT, added.edits)).problem, "");
});

test("a new entry takes a number no identifier of the file has, and stands behind the heading of an empty list", () => {
  const taken = TEXT.replace("</standOff>", '<listObject type="other"><object xml:id="plant_07"/></listObject></standOff>');
  assert.equal(nextId(slot.kinds[0], model(taken)), "plant_08");
  const empty = TEXT.replace(/(<listObject type="plants">)[\s\S]*?(\n    <\/listObject>)/, "$1\n      <head>Plants</head>$2");
  const m = model(empty);
  const next = withEdits(empty, newEntryEdits(slot, m, 0, { zone: "z_new", page: 0, label: "1" }, () => 0).edits);
  assert.match(next, /<head>Plants<\/head>\n      <object corresp="#z_new" xml:id="plant_01">[\s\S]*?<\/object>\n    <\/listObject>/);
});

test("a pointer to several regions or into a named file leads to its entry", () => {
  const m = model(TEXT.replace('corresp="#z_rose"', 'corresp="#z_rose garden-1.xml#z_new"'));
  assert.equal(entry("z_new", m)?.id, "plant_01");
});

test("the slot is checked before the editor starts", () => {
  assert.deepEqual(checkEdition(edition, SCHEMA), []);
  const [plant, mark] = slot.kinds;
  const wrong = { ...edition, attached: { ...slot, kinds: [{ ...plant, passage: { ...plant.passage, form: "#from({first})" }, id: "plant", zones: { type: "Drawing", subtype: "other" }, template: ["<object/>"] }, { ...mark, template: mark.template.filter((l) => !l.includes("relation")) }] } };
  assert.deepEqual(checkEdition(wrong, SCHEMA).map((p) => p.slot), ["attached.kinds[0].passage.form", "attached.kinds[0].zones", "attached.kinds[0].id", "attached.kinds[0].template", "attached.kinds[1].template"]);
});
