// The proposals from links that stand already (js/linkhistory.js): how a
// spelling is compared, which entries come first, and what an edit changes
// before the document is read again.

import assert from "node:assert/strict";
import { test } from "node:test";
import { ChangeSet, Text } from "../../docs/core/vendor/codemirror/codemirror.js";
import { handleRequest } from "../../docs/core/js/check-worker.js";
import { createLinkHistory, likeness, linkElements, plainText, spellingOf } from "../../docs/core/js/linkhistory.js";

const REGISTER = { label: "Names", local: "names.json", kinds: { field: "type", attribute: "type", values: [{ value: "person", label: "Person" }, { value: "place", label: "Place" }], caseInsensitive: true } };
const FORMS = ["person", "place"].map((type) => ({ element: "rs", fixed: { type }, attribute: "ref" }));
const entry = (/** @type {string} */ kind, /** @type {string} */ id, name = id) => ({ kind, id, name, search: name.toLowerCase() });
const ENTRIES = [entry("person", "Anna1", "Anna Muster"), entry("person", "Anna2", "Anna Beispiel"), entry("place", "Probstadt"), entry("person", "Johannes"), entry("person", "Fremd", "Xerxes")];
const link = (/** @type {string} */ id, /** @type {string} */ text, type = "person") => `<rs type="${type}" ref="${id}">${text}</rs>`;

/** A history over a document that is read as the worker reads it. @param {string} source */
async function history(source) {
  const state = { doc: Text.of(source.split("\n")), reads: 0 };
  const h = createLinkHistory({
    registers: { names: /** @type {any} */ (REGISTER) },
    forms: () => FORMS,
    doc: () => state.doc,
    ask: async (q) => (state.reads++, linkElements(state.doc.toString(), q)),
  });
  await h.opened();
  const at = (/** @type {string} */ text, from = state.doc.toString().lastIndexOf(text)) => ({ from, to: from + text.length, text });
  const ids = (/** @type {any[]} */ list) => list.map((p) => p.entry.id);
  return { h, state, at, ids, ask: (/** @type {any} */ sel) => h.proposals([{ key: "names", entries: ENTRIES }], sel) };
}

test("a spelling is compared without case, marks, spaces, line breaks and hyphens, with the meant reading of a choice and without notes", () => {
  const written = 'Jo<lb n="2"/>\n   han<choice><abbr>ē</abbr><expan>nes</expan></choice><note>a hand</note>';
  assert.equal(plainText(written, "w"), "Jo hannes");
  assert.equal(plainText(`<w>${written}</w>\n<w>Probe</w>`, "w"), "Johannes Probe");
  assert.equal(spellingOf(plainText(written)), "johannes");
  assert.equal(spellingOf("ſa⸗lomön"), spellingOf("SALOMÖN"));
  assert.equal(plainText("<choice><corr>right</corr><sic>wrong</sic></choice>"), "right");
  assert.equal(plainText("<choice><seg>one</seg><seg>two</seg></choice>"), "two");
  // A part cut out of a document may begin and end inside an element.
  assert.equal(plainText("na</rs> and <hi>Ber"), "na and Ber");
});

test("the entry linked to the spelling before comes first, with how often, and namesakes with the nearest first", async () => {
  const { ask, at, ids } = await history(`<p>${link("Anna1", "Anna")} ${link("Anna1", "ANNA")} ${link("Anna1", "An<lb/>na")} ${link("Anna2", "Anna")} and Anna</p>`);
  const { same, similar, recent } = ask(at("Anna"));
  assert.deepEqual(ids(same), ["Anna2", "Anna1"]);
  assert.deepEqual(same.map((p) => p.here), [1, 3]);
  assert.deepEqual([similar, recent], [[], []]);
});

test("the link a selection stands in proposes nothing, and an identifier without an entry is not proposed", async () => {
  const { ask, at } = await history(`<p>${link("Gone", "Berta")} ${link("Anna1", "Zeno")}</p>`);
  assert.deepEqual(ask(at("Berta")).same, []);
  assert.deepEqual(ask(at("Zeno")).same, []);
});

test("a new spelling proposes close names and close linked spellings, and without any the entries linked last", async () => {
  const { ask, at, ids } = await history(`<p>${link("Fremd", "Kunrat")} ${link("Probstadt", "Probstadt", "place")} Yohanes Cunradt Qqqq</p>`);
  assert.deepEqual(ids(ask(at("Yohanes")).similar), ["Johannes"]);
  const [first] = ask(at("Cunradt")).similar;
  assert.deepEqual([first.entry.id, first.written], ["Fremd", "Kunrat"]);
  const none = ask(at("Qqqq"));
  assert.deepEqual([none.similar, ids(none.recent)], [[], ["Probstadt", "Fremd"]]);
  assert.ok(likeness("philipp", "filip") === 1 && likeness("anna", "xerxes") === 0);
});

test("an edit moves the links, a link written counts at once, and one taken out is gone, before the document is read again", async () => {
  const { h, state, ask, at, ids } = await history(`<p>${link("Anna1", "Anna")} Berta and Berta and Yohan</p>`);
  const edit = (/** @type {any[]} */ changes) => {
    const set = ChangeSet.of(changes, state.doc.length);
    state.doc = set.apply(state.doc);
    h.changed(set);
  };
  const from = state.doc.toString().indexOf("Berta");
  edit([{ from, insert: '<rs type="person" ref="Anna2">' }, { from: from + 5, insert: "</rs>" }]);
  assert.deepEqual(ids(ask(at("Berta")).same), ["Anna2"]);
  edit([{ from: 0, insert: "\n\n" }]);
  assert.equal(ask(at("Berta")).same[0].nearest, state.doc.toString().indexOf("Berta"));
  const next = state.doc.toString().indexOf("Yohan");
  edit([{ from: next, insert: '<rs type="person" ref="Johannes">' }, { from: next + 5, insert: "</rs>" }]);
  assert.deepEqual(ids(ask(at("Qqqq", 0)).recent), ["Johannes", "Anna2", "Anna1"], "the entry linked last stands first");
  const open = state.doc.toString().indexOf('<rs type="person" ref="Anna2">');
  edit([{ from: open, to: open + 30 }, { from: open + 35, to: open + 40 }]);
  assert.deepEqual(ask(at("Berta")).same, []);
  assert.equal(state.reads, 1);
});

test("the other documents of a folder count apart, the open one among them not twice", async () => {
  const { h, ask, at } = await history(`<p>${link("Anna1", "Anna")} Anna</p>`);
  const q = /** @type {any} */ (h.question());
  h.other("a.xml", "First", linkElements(`<p>${link("Anna1", "Anna")}</p>`, q));
  h.other("b.xml", "Second", linkElements(`<p>${link("Anna2", "Anna")}${link("Anna2", "anna")}</p>`, q));
  h.setOwn("a.xml");
  assert.deepEqual(ask(at("Anna")).same.map((p) => [p.entry.id, p.here, p.elsewhere, p.documents]), [["Anna1", 1, 0, []], ["Anna2", 0, 2, ["Second"]]]);
  assert.deepEqual([...(h.spellings("names").get("person\nAnna2") ?? [])], [["anna", "Anna"]]);
});

test("the worker answers for its copy of the document and says when the copy is old", async () => {
  const question = { names: ["rs"], attributes: ["ref"] };
  const text = `<p>${link("Anna1", "Anna")}</p>`;
  const from = text.indexOf("Anna</");
  const expected = [{ name: "rs", values: { ref: "Anna1" }, at: 3, from, to: from + 4, text: "Anna" }];
  assert.deepEqual(await handleRequest({ id: 1, kind: "open", version: 1, text, question }), expected);
  assert.deepEqual(await handleRequest({ id: 2, kind: "links", version: 1, question }), expected);
  assert.deepEqual(await handleRequest({ id: 3, kind: "links", version: 2, question }), { stale: true });
  assert.deepEqual(await handleRequest({ id: 4, kind: "links", text: "<p/>", question }), []);
});
