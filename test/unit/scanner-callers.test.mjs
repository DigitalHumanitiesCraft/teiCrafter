// Regression tests for the readers that decide where the editor writes
// (TC-SEC-02, TC-SAV-03): a comment, a document type declaration or an
// attribute value never redirects an edit, and a value is written as given.
// Each expected text is written from the description of the operation, and
// libxml2 confirms where the edit landed.

import assert from "node:assert/strict";
import { test } from "node:test";
import { withAttributes } from "../../docs/core/js/actions.js";
import { declarationEdits } from "../../docs/core/js/proposals.js";
import { acceptanceEdits, storedStatus, withdrawalEdits, workChangeEdits } from "../../docs/core/js/state.js";
import { TEI_NS, withDocument } from "./parsers.mjs";

/** Applies edits that refer to the same starting text. @param {string} text @param {{ from: number, to: number, insert: string }[]} edits */
function apply(text, edits) {
  let out = text;
  for (const e of [...edits].sort((a, b) => b.from - a.from)) out = out.slice(0, e.from) + e.insert + out.slice(e.to);
  return out;
}

const NS = { t: TEI_NS };
const ROLE = { id: "resp-a", xml: '<respStmt xml:id="resp-a"><resp>a</resp><name>A</name></respStmt>' };

const tei = (/** @type {string} */ fileDesc) => `<TEI xmlns="${TEI_NS}">
  <teiHeader>
    <fileDesc>
${fileDesc}      <publicationStmt><p/></publicationStmt>
      <sourceDesc><p/></sourceDesc>
    </fileDesc>
  </teiHeader>
  <text><body><p>x</p></body></text>
</TEI>
`;

test("the role declaration ignores the end of titleStmt inside a comment", () => {
  const text = tei(`      <!-- template: <titleStmt><title/></titleStmt> -->
      <titleStmt>
        <title>Brief</title>
      </titleStmt>
`);
  const expected = tei(`      <!-- template: <titleStmt><title/></titleStmt> -->
      <titleStmt>
        <title>Brief</title>
        <respStmt xml:id="resp-a"><resp>a</resp><name>A</name></respStmt>
      </titleStmt>
`);
  const out = apply(text, declarationEdits(text, [ROLE]).edits);
  assert.equal(out, expected);
  withDocument(out, (doc) => {
    assert.equal(doc.find("/t:TEI/t:teiHeader/t:fileDesc/t:titleStmt/t:respStmt", NS).length, 1);
    assert.equal(doc.find("//comment()").map((c) => c.content).join(), " template: <titleStmt><title/></titleStmt> ");
  });
});

test("the role declaration ignores an identifier in a comment or inside another attribute value", () => {
  const text = tei(`      <titleStmt>
        <!-- <respStmt xml:id="resp-a"/> -->
        <title n="xml:id='resp-a'">Brief</title>
      </titleStmt>
`);
  const expected = tei(`      <titleStmt>
        <!-- <respStmt xml:id="resp-a"/> -->
        <title n="xml:id='resp-a'">Brief</title>
        <respStmt xml:id="resp-a"><resp>a</resp><name>A</name></respStmt>
      </titleStmt>
`);
  const out = apply(text, declarationEdits(text, [ROLE]).edits);
  assert.equal(out, expected);
  withDocument(out, (doc) => assert.equal(doc.find("//t:titleStmt/t:respStmt[@xml:id='resp-a']", NS).length, 1));
  assert.deepEqual(declarationEdits(out, [ROLE]).edits, [], "a declared role is not declared twice");
});

test("an attribute value holding $ is written as given", () => {
  for (const value of ["$&", "$1", "a$$b", "$'", "$`"]) {
    const out = withAttributes('<persName ref="old">', { ref: value }).tag;
    assert.equal(out, `<persName ref="${value.replace(/&/g, "&amp;")}">`);
    withDocument(out.replace(/>$/, "/>"), (doc) => assert.equal(doc.root.attr("ref")?.value, value));
  }
  assert.equal(withAttributes("<date>", { when: "$1" }).tag, '<date when="$1">');
  assert.equal(withAttributes("<date/>", { when: "$&" }).tag, '<date when="$&amp;"/>');
});

test("an attribute name inside another attribute value is not the attribute", () => {
  assert.equal(withAttributes(`<persName n="see ref='a'" ref="b">`, { ref: "c" }).tag, `<persName n="see ref='a'" ref="c">`);
  assert.equal(withAttributes(`<persName n=" ref='a'">`, { ref: "c" }).tag, `<persName n=" ref='a'" ref="c">`);
  assert.equal(withAttributes(`<date n=" when='1'" when="2">`, { when: null }).tag, `<date n=" when='1'">`);
  const out = withAttributes(`<persName n="see ref='a'" ref="b">`, { ref: "c" }).tag;
  withDocument(out.replace(/>$/, "/>"), (doc) => {
    assert.equal(doc.root.attr("n")?.value, "see ref='a'");
    assert.equal(doc.root.attr("ref")?.value, "c");
  });
});

test("the stored status is the status attribute, not text inside another value", () => {
  const wrap = (/** @type {string} */ inner) => `<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader>${inner}</teiHeader></TEI>`;
  const draft = wrap(`<revisionDesc n=" status='approved'" status="draft"/>`);
  assert.equal(storedStatus(draft), "draft");
  withDocument(draft, (doc) => assert.equal(doc.get("/t:TEI/t:teiHeader/t:revisionDesc", { t: "http://www.tei-c.org/ns/1.0" })?.attr("status")?.value, "draft"));
  assert.deepEqual(withdrawalEdits(draft).edits, []);
  const text = wrap(`<revisionDesc n=" status='approved'" status="approved"/>`);
  assert.equal(apply(text, withdrawalEdits(text).edits), draft);
});

test("a revisionDesc inside the document type declaration is not the header's", () => {
  const text = `<!DOCTYPE TEI [<!ENTITY r '<revisionDesc status="approved"/>'>]>\n<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><revisionDesc status="draft"/></teiHeader></TEI>`;
  assert.equal(storedStatus(text), "draft");
  assert.deepEqual(withdrawalEdits(text).edits, []);
  withDocument(text, (doc) => assert.equal(doc.get("/t:TEI/t:teiHeader/t:revisionDesc/@status", { t: "http://www.tei-c.org/ns/1.0" })?.content, "draft"));
});

test("a work record is not suppressed by its values inside another attribute", () => {
  const text = `<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><revisionDesc><change n="when='2026-11-06' who='#editor-E01'">x</change></revisionDesc></teiHeader></TEI>`;
  const out = apply(text, workChangeEdits(text, { date: "2026-11-06", who: "editor-E01", note: "Bearbeitet." }).edits);
  withDocument(out, (doc) => assert.equal(doc.find("//t:change[@when='2026-11-06'][@who='#editor-E01']", { t: "http://www.tei-c.org/ns/1.0" }).length, 1));
});

// A guard: this held before the scanner as well, and must keep holding.
test("guard: an acceptance ignores a revisionDesc inside a CDATA section of the header", () => {
  const text = `<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><fileDesc><![CDATA[<revisionDesc status="draft">]]></fileDesc></teiHeader></TEI>`;
  const out = apply(text, acceptanceEdits(text, { date: "2026-10-30", note: "ok" }).edits);
  withDocument(out, (doc) => {
    const ns = { t: "http://www.tei-c.org/ns/1.0" };
    assert.equal(doc.find("/t:TEI/t:teiHeader/t:revisionDesc[@status='approved']/t:change", ns).length, 1);
    assert.equal(doc.find("//t:fileDesc", ns)[0].content, '<revisionDesc status="draft">');
  });
});
