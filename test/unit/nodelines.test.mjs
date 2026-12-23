// The lines of the findings beyond line 65,535, where libxml2 has no room
// left for the line of a node (TC-VAL-09): each kind of check names the line
// of the text a fault stands in, before and behind the limit.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as lib from "../../docs/core/vendor/libxml2-wasm/lib/index.mjs";
import * as raw from "../../docs/core/vendor/libxml2-wasm/lib/libxml2.mjs";
import { inPlace, locate } from "../../docs/core/js/includes.js";
import { nodeLines } from "../../docs/core/js/nodelines.js";
import { schemaFindings } from "../../docs/core/js/relaxng.js";
import { evaluateRules } from "../../docs/core/js/schematron.js";
import { readXml, verdictOf } from "../../docs/core/js/wellformed.js";

const { XML_PARSE_NONET, XML_PARSE_HUGE, XML_PARSE_BIG_LINES, XML_PARSE_SKIP_IDS } = lib.ParseOption;
const parse = (/** @type {string} */ text) => lib.XmlDocument.fromString(text, { encoding: "utf-8", option: XML_PARSE_NONET | XML_PARSE_HUGE | XML_PARSE_BIG_LINES | XML_PARSE_SKIP_IDS });
const tei = lib.RelaxNGValidator.fromDoc(
  lib.XmlDocument.fromString(readFileSync(new URL("../../docs/core/schemas/tei-p5-4.11.0/tei_all.rng", import.meta.url), "utf8"), { encoding: "utf-8", option: XML_PARSE_NONET | XML_PARSE_HUGE }),
);
const RULES = `<sch:schema xmlns:sch="http://purl.oclc.org/dsdl/schematron">
  <sch:ns prefix="t" uri="http://www.tei-c.org/ns/1.0"/>
  <sch:pattern><sch:rule context="t:lb"><sch:assert id="element" test="@n">e</sch:assert></sch:rule></sch:pattern>
  <sch:pattern><sch:rule context="t:pb/@n"><sch:report id="attribute" test=". = 'x'">a</sch:report></sch:rule></sch:pattern>
</sch:schema>`;

/** The lines a fault stands in: before the limit, around it and behind it. */
const PLACES = [100, 65534, 65535, 65536, 66000, 71234];
const HEAD = `<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><fileDesc><titleStmt><title>t</title></titleStmt><publicationStmt><p>p</p></publicationStmt><sourceDesc><p>s</p></sourceDesc></fileDesc></teiHeader>
<text><body><p>`;

/** A document of 72,000 lines, each with an element, and the given content in the given lines. @param {Record<number, string>} at */
const long = (at) => `${HEAD}\n${Array.from({ length: 72000 }, (_, i) => at[i + 3] ?? '<lb n="1"/>Zeile').join("\n")}\n</p></body></text></TEI>`;

/** The same content in each line of PLACES. @param {string} content */
const everywhere = (content) => long(Object.fromEntries(PLACES.map((line) => [line, content])));

test("TC-VAL-09 a fault of well-formedness names its line before and behind line 65,535", async () => {
  for (const line of PLACES) {
    const verdict = /** @type {any} */ (verdictOf(await readXml(long({ [line]: "<hi>offen</p>" }))));
    assert.equal(verdict.error.line, line);
    assert.match(verdict.error.message, new RegExp(`from line ${line} `));
  }
});

test("TC-VAL-09 a finding of the schema names its line, of an element with and without content and of an attribute", () => {
  for (const fault of ["<nope/>", "<hi><nope/></hi>", "<graphic/>", '<lb nope="1"/>', '<hi nope="1">x</hi>', '<date when="x"/>'])
    for (const line of fault === "<nope/>" ? PLACES : [65535, 71234]) assert.deepEqual([...new Set(schemaFindings(lib, raw, tei, long({ [line]: fault })).map((f) => f.line))], [line], `${fault} in line ${line}`);
});

test("TC-VAL-09 several findings of the schema behind the limit name lines of their own", () => {
  assert.deepEqual(schemaFindings(lib, raw, tei, everywhere("<hi><nope/></hi>")).map((f) => f.line), PLACES);
});

test("TC-VAL-09 the findings of the project rules each name their own line", () => {
  const lines = (/** @type {string} */ text, /** @type {string} */ rule) => evaluateRules(lib, text, RULES, "#ALL").filter((f) => f.rule === rule).map((f) => f.line);
  const text = everywhere('<lb/><pb n="x"/>');
  assert.deepEqual(lines(text, "element"), PLACES);
  assert.deepEqual(lines(text, "attribute"), PLACES);
});

test("TC-VAL-09 a finding in a companion behind the limit names the file and the line there", () => {
  const facs = `<?xml version="1.0"?>\n<facsimile xmlns="http://www.tei-c.org/ns/1.0">\n<surface/>\n<nope/>\n</facsimile>`;
  const include = '<xi:include xmlns:xi="http://www.w3.org/2001/XInclude" href="b.xml"/>';
  const { text, origin } = inPlace(long({ 70000: include, 71000: "<lb/>" }), new Map([["b.xml", facs]]));
  const rules = RULES.replace('context="t:lb"', 'context="t:lb | t:nope"');
  const found = evaluateRules(lib, text, rules, "#ALL").map((f) => locate(f, origin));
  assert.deepEqual(found.map((f) => f.line), [0, 71000]);
  assert.match(found[0].message, /b\.xml.* 4: e/);
});

/** The address of every node of the tree, the attributes included. @param {any} doc */
function nodesOf(doc) {
  const nodes = doc.find("/ | //node() | //@*");
  return nodes.map((/** @type {any} */ n) => n._nodePtr);
}

test("TC-VAL-09 every node of a document moved behind the limit names the line it has before it, moved by as much", () => {
  const DOCTYPE = `<!DOCTYPE r [\n<!-- <x/> ]> -->\n<?pi <y/> ?>\n<!ENTITY e "<i>\n</i>">\n<!ATTLIST r d CDATA ">">\n]>`;
  const body = (/** @type {string} */ entity) => `<?xml-stylesheet\nhref="a"?><!-- vor\n der Wurzel -->\n<r\n a="1\n2"\n b=">"\n c='">'>Text\n<a/>${entity}<b\n/><!-- ein <c/>\nKommentar --><?ziel mit\n<d/> ?>\n<![CDATA[ <e/>\n ]]><![CDATA[]]><![CDATA[x\n]]>nach\nText<f>\u{1F600}\r\n<g>x</g>\r<h/></f\n></r>\n<?ende?><!-- nach -->`;
  for (const prolog of ["", DOCTYPE]) {
    const SHIFT = 66000;
    const lines = [0, SHIFT].map((shift) => {
      const text = `<?xml version="1.0"?>${"\n".repeat(shift)}${prolog}${body(prolog && "&e;")}`;
      const doc = parse(text);
      try {
        return nodesOf(doc).map(nodeLines(lib, doc, text));
      } finally {
        doc.dispose();
      }
    });
    assert.ok(lines[0].length > 20 && lines[0].every((/** @type {number} */ l) => l > 0));
    // The comment and the processing instruction inside the document type come second and third. They are no part of the text and stay without a line.
    const inSubset = (/** @type {number} */ i) => prolog && (i === 1 || i === 2);
    assert.deepEqual(lines[1], lines[0].map((/** @type {number} */ l, /** @type {number} */ i) => (inSubset(i) ? 0 : l + SHIFT)));
  }
});

test("TC-VAL-09 a node whose place in the text is not certain has no line, and the finding says so", () => {
  const text = everywhere("<lb/>");
  const doc = parse(text);
  try {
    // A text that is not the one of the tree stands for any disagreement between the two.
    const last = doc.get("(//*[local-name() = 'lb'])[last()]")._nodePtr;
    assert.equal(nodeLines(lib, doc, text)(last), 72002);
    assert.equal(nodeLines(lib, doc, text.replace("<lb/>", "<lb/><lb/>"))(last), 0);
    assert.equal(nodeLines(lib, doc, text.replace("<lb/>", "<!--lb-->"))(last), 0);
  } finally {
    doc.dispose();
  }
});

test("TC-VAL-09 a finding whose line is not known says so in its message, from the schema and from the project rules", () => {
  const text = everywhere("<lb/><hi><nope/></hi>");
  // A tree of another text stands for a disagreement between text and tree.
  const other = { ...lib, XmlDocument: { fromString: (/** @type {string} */ xml, /** @type {any} */ options) => lib.XmlDocument.fromString(xml.replace("<lb/>", "<!--lb-->"), options) } };
  const unknown = /line of this finding is not known/;
  for (const found of [schemaFindings(other, raw, tei, text), evaluateRules(other, text, RULES, "#ALL")]) {
    const beyond = found.filter((f) => !f.line);
    assert.ok(beyond.length);
    assert.ok(found.length > beyond.length);
    for (const f of found) assert.equal(unknown.test(f.message), !f.line, f.message);
  }
});

test("TC-VAL-01 a run of the schema that gives no result, or a fault without a message, is no valid document", () => {
  const text = long({});
  assert.deepEqual(schemaFindings(lib, raw, tei, text), []);
  for (const result of [-1, 1]) assert.throws(() => schemaFindings(lib, { ...raw, xmlRelaxNGValidateDoc: () => result }, tei, text), /ended without a result/, String(result));
});
