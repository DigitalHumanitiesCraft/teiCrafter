import assert from "node:assert/strict";
import { test } from "node:test";
import { editCellCore, editCellReadings } from "../../docs/js/editor/edition.js";
import { resolvedSpanGroups } from "../../docs/js/editor/span-projection.js";
import { getUnqualifiedAttr, getXmlId, teiElementsByLocal } from "../../docs/js/editor/tei-document.js";
import { assertExactBytes, openEditionBytes, serializeEditionBytes } from "../harness/_edition_bytes.mjs";

const original = "caf&#xE9;";
const lineLead = " \t";
const lineTail = "  ";

// Build expected bytes from fixture parts, independently of parser offsets and escaping.
function fixture({ prefix = "", bom = false, eol = "\n", word = original, line = original, tail = lineTail } = {}) {
  const q = prefix ? `${prefix}:` : "";
  const ns = prefix ? `xmlns:${prefix}` : "xmlns";
  return Buffer.from((bom ? "\uFEFF" : "") + [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<?test preserve?>",
    `<${q}TEI ${ns}='http://www.tei-c.org/ns/1.0' xmlns:x="urn:foreign">`,
    "  <!-- untouched \u{10348} &#xE9; -->",
    `  <${q}standOff><${q}spanGrp xml:id="group" type="test"><${q}span from='#left' to="#right"/></${q}spanGrp></${q}standOff>`,
    `  <${q}text><${q}body><${q}p>`,
    `    <x:anchor xml:id="foreign"/><${q}anchor xml:id='left' />`,
    `    <${q}w xml:id="word">${word}</${q}w><${q}seg xml:id='line'>${lineLead}${line}${tail}</${q}seg>`,
    `    <${q}anchor xml:id="right"/><${q}ref target='#word #line'>${original}</${q}ref>`,
    `  </${q}p></${q}body></${q}text>`,
    `</${q}TEI>`,
    "",
  ].join(eol), "utf-8");
}

function assertReferences(state) {
  const anchors = teiElementsByLocal(state.doc.root, "anchor");
  assert.deepEqual(anchors.map(getXmlId), ["left", "right"]);
  const [group] = resolvedSpanGroups(state.doc);
  assert.equal(group.id, "group");
  assert.equal(group.ranges.length, 1);
  const [range] = group.ranges;
  assert.equal(getXmlId(range.from), "left");
  assert.equal(getXmlId(range.to), "right");

  const [ref] = teiElementsByLocal(state.doc.root, "ref");
  assert.equal(getUnqualifiedAttr(ref, "target"), "#word #line");
  for (const id of ["word", "line"]) {
    const cell = state.cellById.get(id);
    assert.ok(cell && range.start <= cell.start && cell.end <= range.end, `${id} must stay inside the anchor range`);
    assert.equal(getXmlId(cell.node.parent), id);
  }
}

test("successive text corrections change only their intended UTF-8 bytes", () => {
  const corrections = [
    ["x", "x"],
    ["\u96EA\u{10348}<&>", "\u96EA\u{10348}&lt;&amp;&gt;"],
    ["cafe\u0301", "cafe\u0301"],
  ];
  for (const prefix of ["", "alt"]) {
    for (const bom of [false, true]) {
      for (const eol of ["\n", "\r\n"]) {
        const format = { prefix, bom, eol };
        const input = fixture(format);
        const opened = openEditionBytes(input);
        assertExactBytes(serializeEditionBytes(opened.state, opened.bom), input, "no-op");
        for (const [text, xml] of corrections) {
          const label = JSON.stringify({ ...format, text });
          const wordEdited = editCellCore(opened.state, "word", text);
          const firstBytes = serializeEditionBytes(wordEdited, opened.bom);
          assertExactBytes(firstBytes, fixture({ ...format, word: xml }), `${label}: word edit`);

          const reopened = openEditionBytes(firstBytes);
          assert.equal(reopened.state.cellById.get("word").text, text, label);
          assertReferences(reopened.state);

          const lineEdited = editCellCore(reopened.state, "line", text);
          const secondBytes = serializeEditionBytes(lineEdited, reopened.bom);
          assertExactBytes(secondBytes, fixture({ ...format, word: xml, line: xml }), `${label}: text-run edit`);
          const final = openEditionBytes(secondBytes);
          assert.equal(final.state.cellById.get("line").text, lineLead + text + lineTail, label);
          assertReferences(final.state);
          assertExactBytes(serializeEditionBytes(final.state, final.bom), secondBytes, `${label}: reopen`);
          assertExactBytes(serializeEditionBytes(opened.state, opened.bom), input, `${label}: original state`);
        }
      }
    }
  }
});

test("line and dual reading edits preserve literal and encoded edge whitespace", () => {
  for (const tail of ["\r\n  ", "&#x20;&#13;\n", "\r", "&#x9;"]) {
    const format = { eol: "\r\n", tail, word: tail + original + tail };
    const { state, bom } = openEditionBytes(fixture(format));
    const edited = editCellCore(state, "line", "fixed");
    const actual = serializeEditionBytes(edited, bom);
    assertExactBytes(actual, fixture({ ...format, line: "fixed" }), "text-run edge whitespace");
    const dual = editCellReadings(state, "word", { core: "a & b" });
    assertExactBytes(serializeEditionBytes(dual, bom),
      fixture({ ...format, word: tail + "a &amp; b" + tail }), "word edge whitespace");
  }
});
