// Files chosen together (js/files.js): which of them opens as the document
// and what becomes of the attached document of the edition among them. The
// editor and the page are stand-ins that hold a text and take listeners; the
// choice in the browser is checked in test/browser/attached.test.mjs.

import "./german.mjs";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createFiles } from "../../docs/core/js/files.js";
import { EditorState } from "../../docs/core/vendor/codemirror/codemirror.js";

const page = { document: globalThis.document, window: globalThis.window };
before(() => {
  const element = { dataset: {}, addEventListener() {}, toggleAttribute() {} };
  Object.assign(globalThis, { document: { getElementById: () => element, addEventListener() {} }, window: { addEventListener() {} } });
});
after(() => void Object.assign(globalThis, page));

const include = (/** @type {string} */ href) => `<xi:include xmlns:xi="http://www.w3.org/2001/XInclude" href="${href}"/>`;
const GARDEN = "<TEI><text/></TEI>";
const DRAWINGS = "<TEI><standOff/></TEI>";
const FACS = '<facsimile xmlns="http://www.tei-c.org/ns/1.0"/>';

/** The file part of an editor with an attached document and what it did. @param {{ companions?: boolean, side?: boolean }} [slots] */
function editorWith({ companions = false, side = false } = {}) {
  let state = EditorState.create({ doc: "" });
  /** @type {{ taken: string[], notices: string[], reports: string[], beside: string[], side: any }} */
  const did = { taken: [], notices: [], reports: [], beside: [], side: null };
  const files = createFiles({
    editor: /** @type {any} */ ({
      get state() {
        return state;
      },
      get text() {
        return state.doc.toString();
      },
      docText: () => state.doc.toString(),
      setText(/** @type {string} */ text) {
        state = EditorState.create({ doc: text });
        return { separator: "\n", crlf: 0, lf: 0, cr: 0, mixed: false };
      },
    }),
    fallbackName: "",
    report: (_state, message) => did.reports.push(message),
    onOpened: (/** @type {string} */ notice) => did.notices.push(notice),
    companions: companions ? { roles: { facsimile: "Faksimile" }, load: (list) => (did.beside = list.map((f) => f.name)), texts: () => new Map(), rename() {} } : null,
    sideFile: side ? { name: "reserved.json", limit: 1000, take: (found) => (did.side = found) } : null,
    attached: { name: "drawings.xml", take: (from) => void did.taken.push(from.handle?.name ?? "") },
  });
  const pick = (/** @type {[string, string][]} */ ...list) => files.openPicked(list.map(([name, text]) => ({ file: new File([text], name), handle: { name } })));
  return { did, files, pick };
}

test("TC-FAC-06 the attached file chosen with a document goes beside it once the document is open, whatever the order", async () => {
  for (const order of /** @type {[string, string][][]} */ ([[["garden.xml", GARDEN], ["drawings.xml", DRAWINGS]], [["drawings.xml", DRAWINGS], ["garden.xml", GARDEN]]])) {
    const { did, files, pick } = editorWith();
    assert.equal(await pick(...order), "");
    assert.deepEqual([files.name, did.taken, did.notices], ["garden.xml", ["drawings.xml"], [""]]);
  }
  // Also where both name the same facsimile, and beside a file for the identifiers in use.
  const { did, files, pick } = editorWith({ companions: true, side: true });
  const both = (/** @type {string} */ text) => text.replace("<TEI>", `<TEI>${include("facs.xml")}`);
  await pick(["drawings.xml", both(DRAWINGS)], ["facs.xml", FACS], ["reserved.json", "{}"], ["garden.xml", both(GARDEN)]);
  assert.deepEqual([files.name, did.beside, did.side, did.taken], ["garden.xml", ["facs.xml"], { text: "{}" }, ["drawings.xml"]]);
});

test("TC-FAC-06 the attached file chosen alone, with the file of the identifiers in use or with its own companions opens as the document", async () => {
  const own = DRAWINGS.replace("<TEI>", `<TEI>${include("facs.xml")}`);
  for (const [chosen, beside] of /** @type {[[string, string][], string[]][]} */ ([
    [[["drawings.xml", DRAWINGS]], []],
    [[["drawings.xml", DRAWINGS], ["reserved.json", "{}"]], []],
    [[["drawings.xml", own], ["facs.xml", FACS]], ["facs.xml"]],
    [[["facs.xml", FACS], ["reserved.json", "{}"], ["drawings.xml", own]], ["facs.xml"]],
  ])) {
    const { did, files, pick } = editorWith({ companions: true, side: true });
    assert.equal(await pick(...chosen), "");
    assert.deepEqual([files.name, did.beside, did.taken], ["drawings.xml", beside, []], chosen.map(([name]) => name).join(", "));
  }
});

test("TC-FAC-06 the attached file is not taken where no document opened, with a reason or while a save runs", async () => {
  const { did, files, pick } = editorWith();
  assert.match(await pick(["garden.xml", "<!DOCTYPE html><html></html>"], ["drawings.xml", DRAWINGS]), /^Nicht geöffnet/);
  assert.deepEqual([files.name, did.taken], ["", []]);
  await files.alone(async () => void (await pick(["garden.xml", GARDEN], ["drawings.xml", DRAWINGS])));
  assert.deepEqual([files.name, did.taken, did.notices], ["", [], []]);
});

test("TC-FAC-06 an attached file with unsaved work stays when it is chosen again, and the notice of the opened document says so", async () => {
  const { did, files, pick } = editorWith();
  let held = "";
  let typed = false;
  const from = { file: async () => new File([DRAWINGS], "drawings.xml") };
  await files.openData("drawings.xml", () => {}, from, { load: (/** @type {string} */ text) => (held = text), text: () => held, settle: () => !typed });
  await pick(["garden.xml", GARDEN], ["drawings.xml", DRAWINGS]);
  assert.deepEqual([did.taken, did.notices], [["drawings.xml"], [""]]);
  const said = /^drawings\.xml enthält neue Einträge, die noch nicht gespeichert sind/;
  // A text that could not be written into the file yet counts as well.
  for (const change of [() => (typed = true), () => ((typed = false), (held = DRAWINGS.replace("<standOff/>", "<standOff>x</standOff>")))]) {
    did.taken = [];
    change();
    assert.equal(await pick(["garden.xml", GARDEN], ["drawings.xml", DRAWINGS]), "");
    assert.deepEqual(did.taken, []);
    assert.match(/** @type {string} */ (did.notices.at(-1)), said);
    assert.match(/** @type {string} */ (did.reports.at(-1)), said);
  }
});
