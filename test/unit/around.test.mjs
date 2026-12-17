// The elements around a place whose attributes the registry edits.

import "./german.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { actionProblem, entryFor, loadActions, wrapping } from "../../docs/core/js/actions.js";
import { elementsAround, valuesShown } from "../../docs/core/js/around.js";

const entry = (/** @type {object} */ more) => ({ id: "row", label: "Buchung", key: "b", element: "row", wraps: false, attributes: [{ name: "ana", label: "Art", values: [{ value: "bk:entry", label: "Eintrag" }, "bk:total"] }], views: ["xml", "text"], enabled: true, ...more });
const noMark = () => false;
const TABLE = '<table><row n="1" ana="bk:entry"><cell>Tea</cell><cell>2 <measure>lb</measure></cell></row><row><cell><table><row><cell>inner</cell></row></table></cell></row></table>';
const at = (/** @type {string} */ needle, more = 0) => TABLE.indexOf(needle) + more;

test("the innermost element around a caret or a selection over several cells is found with its values", () => {
  const actions = loadActions({ actions: [entry({})] });
  const [first] = elementsAround(TABLE, at("Tea"), at("lb") + 2, actions, noMark);
  assert.equal(TABLE.slice(first.openFrom, first.openTo), '<row n="1" ana="bk:entry">');
  assert.equal(TABLE.slice(first.closeFrom, first.closeTo), "</row>");
  assert.equal(valuesShown(first), "Eintrag");
  const inner = elementsAround(TABLE, at("inner", 2), at("inner", 2), actions, noMark);
  assert.equal(inner.length, 1, "one element for each entry");
  assert.equal(inner[0].openFrom, TABLE.lastIndexOf("<row>"));
  assert.equal(valuesShown(inner[0]), "");
  assert.deepEqual(elementsAround(TABLE, at("Tea"), at("inner"), actions, noMark), [], "no row holds a selection over two rows");
  assert.deepEqual(elementsAround(TABLE, at('ana="bk'), at('ana="bk'), actions, noMark), [], "a caret inside a tag stands in no content");
});

test("fixed values, the parent, the switch and a mark decide whether an element is offered", () => {
  const found = (/** @type {object} */ more, isMark = noMark) => elementsAround(TABLE, at("Tea"), at("Tea"), loadActions({ actions: [entry(more)] }), isMark).length;
  assert.equal(found({ fixed: { n: "1" } }), 1);
  assert.equal(found({ fixed: { n: "2" } }), 0);
  assert.equal(found({ within: "table" }), 1);
  assert.equal(found({ within: "list" }), 0);
  assert.equal(found({ enabled: false }), 0);
  assert.equal(found({}, () => true), 0, "an element drawn as a mark has its card");
  assert.equal(found({ wraps: true }), 1, "an entry that wraps serves the elements already there as well");
  assert.equal(found({ wraps: true, attributes: undefined }), 0, "without an attribute there is nothing to set");
});

test("a comment or an attribute value holding tags moves nothing, and a text that cannot be read gives none", () => {
  const actions = loadActions({ actions: [entry({})] });
  const text = '<table><!-- <row ana="x"> --><row n="&lt;/row>"><cell>a</cell></row></table>';
  const [one] = elementsAround(text, text.indexOf(">a<") + 1, text.indexOf(">a<") + 1, actions, noMark);
  assert.equal(text.slice(one.openFrom, one.openTo), '<row n="&lt;/row>">');
  assert.deepEqual(elementsAround("<table><row><cell>a</cell></row", 18, 18, actions, noMark), []);
  // A start tag typed and not yet closed: its row must not reach to the end of the table.
  const crossed = '<table><row n="1"><cell>a</cell><p></row><cell>c</cell></table>';
  assert.deepEqual(elementsAround(crossed, crossed.indexOf("c</cell></table>"), crossed.indexOf("c</cell></table>"), actions, noMark), []);
});

test("the most specific entry describes an element, also where it is switched off", () => {
  const entries = (/** @type {boolean} */ enabled) => loadActions({ actions: [entry({}), entry({ id: "total", key: "t", label: "Summe", fixed: { n: "1" }, enabled })] });
  const ids = (/** @type {boolean} */ enabled) => elementsAround(TABLE, at("Tea"), at("Tea"), entries(enabled), noMark).map((a) => a.entry.id);
  assert.deepEqual(ids(true), ["total"]);
  assert.deepEqual(ids(false), []);
});

test("an entry that wraps nothing needs an attribute, takes no marker and writes no proposal", () => {
  assert.equal(actionProblem(entry({})), "");
  assert.match(actionProblem(entry({ wraps: "no" })), /weder true noch false/);
  assert.match(actionProblem(entry({ attributes: [] })), /mindestens ein Attribut/);
  assert.match(actionProblem(entry({ suggest: "x" })), /kein suggest/);
  const actions = loadActions({ actions: [entry({})] });
  assert.equal(entryFor(actions, "row", {})?.id, "row");
  assert.equal(entryFor(wrapping(actions), "row", {}), undefined);
});
