// Which faults were there when the files opened (js/faults.js), on made-up
// texts: the baseline comes from the opened texts and not from the moment a
// check answers, damaged files give theirs once they can be read, and the
// key of a fault outlasts a save under new names and a repair beside it.

import "./german.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createOpenedFaults } from "../../docs/core/js/faults.js";
import { crossFileFindings } from "../../docs/core/js/includes.js";
import { referenceProblems } from "../../docs/core/js/tei.js";

const tei = (/** @type {string} */ content) => `<TEI xmlns="http://www.tei-c.org/ns/1.0"><text>${content}</text></TEI>`;

/** The baseline of a document and companions given as texts, with the answers of the checks in a map. @param {string} doc @param {{ name: string, doc: string }[]} [files] */
function opened(doc, files = []) {
  const editor = { doc, files };
  /** @type {Map<string, boolean>} */
  const answers = new Map();
  const read = (/** @type {any} */ texts) => [...referenceProblems(texts.doc), ...crossFileFindings(texts.doc, texts.files.map((/** @type {any} */ f) => ({ name: f.name, text: f.doc })))];
  const faults = createOpenedFaults({
    now: () => ({ ...editor }),
    readable: (texts) => {
      const said = [texts.doc, ...texts.files.map((f) => f.doc)].map((text) => answers.get(text));
      return said.includes(false) ? false : said.includes(undefined) ? null : true;
    },
    read,
  });
  faults.opening();
  const label = () => {
    faults.settle();
    return faults.label(read(editor));
  };
  return { editor, answers, label, known: () => label().map((f) => f.inherited) };
}

test("TC-SAV-04 the faults are read from the opened text, also where its check answers after an edit", () => {
  const one = tei('<p facs="#a"/>');
  const two = tei('<p facs="#a"/><p facs="#b"/>');
  const { editor, answers, label, known } = opened(one);
  assert.deepEqual(known(), [true], "before an edit everything was there");
  editor.doc = two;
  assert.deepEqual(known(), [false, false], "until the check answers nothing passes as known");
  answers.set(two, true);
  assert.deepEqual(known(), [false, false]);
  answers.set(one, true);
  assert.deepEqual(label().map((f) => [f.inherited, f.message.replace(/^.*für /, "")]), [[false, "#b. Seit dem Öffnen hinzugekommen."], [true, "#a. Beim Öffnen vorhanden."]]);
});

test("TC-SAV-04 a damaged document or companion gives the faults of the first state that can be read, whose origin is not claimed", () => {
  const whole = tei('<p facs="#a"/>');
  for (const damagedCompanion of [false, true]) {
    const { editor, answers, label, known } = opened(damagedCompanion ? whole : "<TEI><", [{ name: "b.xml", doc: damagedCompanion ? "<standOff><" : "<standOff/>" }]);
    for (const [text, answer] of /** @type {[string, boolean][]} */ ([[whole, true], ["<TEI><", false], ["<standOff/>", true], ["<standOff><", false]])) answers.set(text, answer);
    label();
    editor.doc = whole;
    editor.files = [{ name: "b.xml", doc: "<standOff/>" }];
    assert.deepEqual(label().map((f) => f.message.replace(/^.*für /, "")), ["#a. Ob das schon beim Öffnen vorhanden war, ist nicht bekannt."]);
    assert.deepEqual(known(), [true]);
    editor.doc = tei('<p facs="#a"/><p facs="#b"/>');
    assert.deepEqual(known(), [false, true]);
  }
});

test("TC-SAV-04 one repaired target of several leaves the others known, and one added is the only new one", () => {
  const start = tei('<p facs="#a #b"/>');
  const { editor, answers, label } = opened(start);
  answers.set(start, true);
  label();
  editor.doc = tei('<p facs="#b"/>');
  assert.deepEqual(label().map((f) => [f.inherited, f.message.replace(/^.*für /, "")]), [[true, "#b. Beim Öffnen vorhanden."]]);
  editor.doc = tei('<p facs="#a #b #c"/>');
  assert.deepEqual(label().map((f) => [f.inherited, f.message.replace(/^.*für /, "")]), [[false, "#a, #b, #c. Davon seit dem Öffnen hinzugekommen: #c."]]);
});

test("TC-SAV-04 TC-SAV-08 a fault between the files stays known under new file names, and one more declaration of an identifier is new", () => {
  const xi = (/** @type {string} */ name) => `<xi:include xmlns:xi="http://www.w3.org/2001/XInclude" href="${name}"/>`;
  const start = tei(xi("b.xml") + xi("b.xml") + xi("c.xml") + '<p xml:id="x"/>');
  const app = '<standOff xml:id="x"><note target="#weg"/></standOff>';
  const { editor, answers, label, known } = opened(start, [{ name: "b.xml", doc: app }, { name: "c.xml", doc: "<standOff/>" }]);
  for (const text of [start, app, "<standOff/>"]) answers.set(text, true);
  assert.deepEqual(known(), [true, true, true]);
  editor.doc = start.replaceAll('"b.xml"', '"neu.b.xml"');
  editor.files = [{ name: "neu.b.xml", doc: app }, { name: "neu.c.xml", doc: "<standOff/>" }];
  assert.deepEqual(known(), [true, true, true]);
  editor.files = [editor.files[0], { name: "neu.c.xml", doc: '<standOff xml:id="x"/>' }];
  const fresh = label().filter((f) => !f.inherited);
  assert.ok(fresh.length === 1 && fresh[0].message.includes("Die Kennung x"), String(fresh.map((f) => f.message)));
});

test("TC-SAV-04 a page break with two targets knows each of them", () => {
  const start = tei('<pb facs="#a #b"/>');
  const { editor, answers, label, known } = opened(start);
  answers.set(start, true);
  label();
  editor.doc = tei('<pb facs="#b"/>');
  assert.deepEqual(known(), [true]);
  editor.doc = tei('<pb facs="#c"/>');
  assert.deepEqual(known(), [false]);
});

test("TC-SAV-04 of an identifier declared too often on opening only the file added since is said to be new", () => {
  const xi = (/** @type {string} */ name) => `<xi:include xmlns:xi="http://www.w3.org/2001/XInclude" href="${name}"/>`;
  const start = tei(xi("b.xml") + xi("c.xml") + '<p xml:id="x"/>');
  const { editor, answers, label } = opened(start, [{ name: "b.xml", doc: '<standOff xml:id="x"/>' }, { name: "c.xml", doc: "<standOff/>" }]);
  for (const text of [start, '<standOff xml:id="x"/>', "<standOff/>"]) answers.set(text, true);
  label();
  editor.files = [editor.files[0], { name: "c.xml", doc: '<standOff xml:id="x"/>' }];
  assert.match(label()[0].message, /Davon ist eine Datei seit dem Öffnen hinzugekommen\.$/);
});
