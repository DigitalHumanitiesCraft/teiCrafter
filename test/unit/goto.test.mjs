// The passages the field „go to a passage“ finds (js/goto.js): every element
// with its identifier read by the scanner, the caret placed at its first
// character of text, and nothing found inside a comment or an attribute value.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { passagesIn } from "../../docs/core/js/goto.js";
import edition from "../editions/books/edition/edition.js";

const CODEX = readFileSync(new URL("../editions/books/data/kodex.xml", import.meta.url), "utf8");

test("every line of the codex is a passage whose target is its first character of text", () => {
  const { passages, reason } = passagesIn(CODEX, "l", "xml:id");
  assert.equal(reason, "");
  assert.deepEqual(passages.map((p) => p.value), ["Anf.1.1", "Anf.1.2", "Anf.2.1", "Weg.1.1", "Weg.1.2"]);
  const third = passages[2];
  assert.ok(CODEX.slice(third.target).startsWith("Mit der dritten Zeile"));
});

test("text inside nested markup, a comment or an attribute value is read as a parser reads it", () => {
  const text = '<TEI><!-- <l xml:id="x"/> --><l xml:id="a" n="&lt;l xml:id=&quot;y&quot;>">\n  <w>Wort</w></l><l xml:id="b"/><l xml:id="c&amp;d"> </l></TEI>';
  const { passages } = passagesIn(text, "l", "xml:id");
  assert.deepEqual(passages.map((p) => p.value), ["a", "b", "c&d"]);
  assert.ok(text.slice(passages[0].target).startsWith("Wort"), "the target lies past the tags before the first word");
  assert.equal(text.slice(passages[1].target - 2, passages[1].target), "/>", "an empty element is gone to after its tag");
  assert.equal(text[passages[2].target - 1], ">", "an element without text is gone to after its start tag");
});

test("the trial edition reads a citation of book, chapter and line as the identifier of the line", () => {
  assert.equal(edition.goTo.identifier("Anf 2,1"), "Anf.2.1");
  assert.equal(edition.goTo.identifier("Anf.2.1"), null);
});
