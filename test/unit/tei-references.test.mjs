import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadActions } from "../../docs/core/js/actions.js";
import { openWorkFor } from "../../docs/core/js/openwork.js";
import source from "../editions/szd/edition/edition.js";
import { openSpots } from "../../docs/core/js/state.js";
import { createOpenedFaults } from "../../docs/core/js/faults.js";
import { pointerTargets, referenceProblems } from "../../docs/core/js/tei.js";

/** The findings marked against those of the opened text. @template {{ keys: string[], message: string }} P @param {P[]} problems @param {{ keys: string[], message: string }[]} initial */
function labelReferenceProblems(problems, initial) {
  let doc = "opened";
  const faults = createOpenedFaults({ now: () => ({ doc, files: [] }), readable: () => true, read: () => initial });
  faults.opening();
  doc = "edited";
  faults.settle();
  return faults.label(problems);
}

const reviewed = readFileSync(new URL("../evidence/review/o_szd.1222/o_szd.1222.geprueft.tei.xml", import.meta.url), "utf8");
const actions = loadActions(JSON.parse(readFileSync(new URL("../editions/szd/edition/actions.json", import.meta.url), "utf8")));

test("reviewed SZD 1222 resolves local facsimile and responsibility references", () => {
  assert.deepEqual(referenceProblems(reviewed), []);
  const unlinked = (text) => openSpots(text, openWorkFor(actions, source.openWork)).filter((spot) => spot.key === "unlinked");
  assert.equal(unlinked(reviewed).length, 4);
  const explicit = reviewed.replace(/<orgName(?=[\s>])(?=[^>]*\sresp=)(?![^>]*\sref=)/, '<orgName ref=""');
  assert.notEqual(explicit, reviewed);
  assert.equal(unlinked(explicit).length, unlinked(reviewed).length);
  assert.deepEqual(referenceProblems(explicit).map(({ severity }) => severity), ["warning"]);
});

test("removing both role declarations identifies every affected mark and both targets", () => {
  const missing = reviewed.replace(/<respStmt\b[\s\S]*?<\/respStmt>/g, "");
  const problems = labelReferenceProblems(referenceProblems(missing), referenceProblems(reviewed));
  assert.equal(problems.length, 22);
  assert.ok(problems.every((problem) =>
    problem.severity === "error" && problem.message.includes("#resp-agent-annotation, #resp-editor-review") &&
    problem.message.includes("Seit dem Öffnen hinzugekommen.")));
  const lines = missing.split(/\r\n|\r|\n/);
  assert.ok(problems.every(({ line, column }) => lines[line - 1].slice(column - 1).startsWith("resp=")));
});

test("source positions and namespaces distinguish role, facsimile, and open reference", () => {
  const text = [
    '<t:TEI xmlns:t="http://www.tei-c.org/ns/1.0">',
    '<t:teiHeader><t:titleStmt><t:respStmt xml:id="r"/></t:titleStmt></t:teiHeader>',
    '<t:facsimile><t:surface xml:id="s"><t:zone xml:id="z"/></t:surface></t:facsimile>',
    '<t:text><!-- <t:pb facs="#comment"/> --><![CDATA[<t:name ref="">]]>',
    '  <t:pb facs="#s"/><t:p facs="&#x23;z"/>',
    '  <t:persName resp="#r" ref="#SZDPER.1">A</t:persName>',
    '  <t:persName ref="&#32;">B</t:persName>',
    '  <t:persName resp="#s">C</t:persName>',
    '  <t:pb facs="#r https://example.org/scan"/>',
    '  <t:pb facs="#missing"/>',
    '<t:respStmt xml:id="elsewhere"/><t:persName resp="#elsewhere"/>',
    '  <t:pb facs="#z"/>',
    '  <t:persName resp="https://example.org/#r"/>',
    '  <t:p facs="https://example.org/scan"/>',
    '</t:text></t:TEI>',
  ].join("\r\n");
  const problems = referenceProblems(text);
  assert.deepEqual(problems.map(({ line, severity }) => [line, severity]), [
    [7, "warning"], [8, "error"], [9, "error"], [10, "error"], [11, "error"], [12, "error"], [13, "error"],
  ]);
  const opening = [problems[0], problems[2]];
  const labelled = labelReferenceProblems(problems, opening);
  assert.deepEqual(labelled.map(({ line, inherited }) => [line, inherited]), [
    [8, false], [10, false], [11, false], [12, false], [13, false], [7, true], [9, true],
  ]);
  assert.ok(labelled[0].message.endsWith("Seit dem Öffnen hinzugekommen."));
  assert.ok(labelled.at(-1).message.endsWith("Beim Öffnen vorhanden."));
});

test("opening counts distinguish repeated instances of the same broken pointer", () => {
  const prefix = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><text>';
  const tag = '<p facs="#missing"/>';
  const close = '</text></TEI>';
  const initial = referenceProblems(prefix + tag + close);
  const problems = labelReferenceProblems(referenceProblems(prefix + tag + tag + close), initial);
  assert.ok(problems[0].message.endsWith("Seit dem Öffnen hinzugekommen."));
  assert.ok(problems[1].message.endsWith("Beim Öffnen vorhanden."));
});

// TC-VAL-07: pointers whose targets lie in another document of the edition.
const OUTSIDE = [
  '<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body>',
  '<pb n="10r" facs="#page_10"/>',
  '<p><lb facs="#line_1"/>a<lb facs="#line_2"/>b</p>',
  '<p xml:id="page_x" facs="#nowhere">c</p>',
  '<pb facs="#page_x"/>',
  '</body></text></TEI>',
].join("\n");
const codexPointers = (/** @type {string} */ pointer) => /^#(page|line)_/.test(pointer);

test("TC-VAL-07 without a rule of the edition every pointer must resolve in the open document", () => {
  assert.deepEqual(referenceProblems(OUTSIDE).map(({ line, severity }) => [line, severity]), [[2, "error"], [3, "error"], [3, "error"], [4, "error"], [5, "error"]]);
});

test("TC-VAL-07 a pointer the edition places in another document is neither missing nor trusted: it is counted as not checked, and a local target of the wrong kind stays an error", () => {
  const problems = referenceProblems(OUTSIDE, { external: codexPointers });
  assert.deepEqual(problems.map(({ line, severity }) => [line, severity]), [[2, "info"], [4, "error"], [5, "error"]]);
  assert.match(problems[0].message, /3 Verweise/);
  // The rule receives each pointer with its element and attribute.
  /** @type {unknown[]} */
  const asked = [];
  referenceProblems(OUTSIDE, { external: (pointer, where) => (asked.push([pointer, where]), false) });
  assert.deepEqual(asked[0], ["#page_10", { element: "pb", attribute: "facs" }]);
  // A pb may name one target in another document by its address as well.
  assert.deepEqual(referenceProblems(OUTSIDE.replace("#page_10", "faksimile.xml#page_10"), { external: (p) => p.includes("#page_") || codexPointers(p) }).map(({ line, severity }) => [line, severity]), [[2, "info"], [4, "error"], [5, "error"]]);
});

test("TC-VAL-07 the identifiers of another document resolve its pointers with their kind, and one missing there is an error", () => {
  const companion = '<facsimile xmlns="http://www.tei-c.org/ns/1.0"><surface xml:id="page_10"><zone xml:id="line_1"/></surface><zone xml:id="line_2"/></facsimile>';
  const targets = pointerTargets(companion);
  assert.equal(targets.get("page_10"), "surface");
  assert.equal(targets.get("line_1"), "zone");
  assert.deepEqual(referenceProblems(OUTSIDE, { external: codexPointers, targets }).map(({ line, severity }) => [line, severity]), [[4, "error"], [5, "error"]]);
  const without = pointerTargets(companion.replace('<zone xml:id="line_2"/>', ""));
  const problems = referenceProblems(OUTSIDE, { external: codexPointers, targets: without });
  assert.deepEqual(problems.map(({ line, severity }) => [line, severity]), [[3, "error"], [4, "error"], [5, "error"]]);
  assert.match(problems[0].message, /#line_2/);
  // The identifiers of the other document resolve only what the rule places there, and a pointer with an address by the identifier after its #.
  assert.equal(referenceProblems(OUTSIDE, { targets }).filter(({ severity }) => severity === "error").length, 5);
  assert.deepEqual(referenceProblems(OUTSIDE.replace("#line_1", "faksimile.xml#line_1"), { external: (p) => p.includes("#line_") || codexPointers(p), targets }).map(({ line }) => line), [4, 5]);
  assert.deepEqual(referenceProblems(OUTSIDE.replace("#line_1", "faksimile.xml#line_9"), { external: (p) => p.includes("#line_") || codexPointers(p), targets }).map(({ line }) => line), [3, 4, 5]);
  // A rule that answers with anything but true, such as a promise, places nothing outside.
  assert.equal(referenceProblems(OUTSIDE, { external: async () => true }).filter(({ severity }) => severity === "error").length, 5);
  // A page break that names a zone of the other document names no page.
  assert.deepEqual(referenceProblems(OUTSIDE.replace("#page_10", "#line_1"), { external: codexPointers, targets }).map(({ line }) => line), [2, 4, 5]);
});

test("single-pass pointer scanner handles DOCTYPE subsets, namespace scoping, duplicate xml:ids and quoted attribute edge cases", () => {
  const doc = [
    '<!DOCTYPE TEI [',
    '  <!ENTITY ghost \'<pb facs="#in-doctype"/>\'>',
    '  <!-- <surface xml:id="in-doctype-comment"/> -->',
    '  <?pi <respStmt xml:id="in-doctype-pi"/> ?>',
    ']>',
    '<TEI xmlns="http://www.tei-c.org/ns/1.0">',
    '  <teiHeader><fileDesc><titleStmt><respStmt xml:id="role1"/></titleStmt></fileDesc></teiHeader>',
    '  <facsimile>',
    '    <surface xml:id="s1"><zone xml:id="z1"/></surface>',
    '    <surface xml:id="dup"/><surface xml:id="dup"/>',
    '  </facsimile>',
    '  <text><body>',
    '    <p n="a>b" facs="#z1" resp="#role1">ok</p>',
    '    <p n="facs=\'#fake\' resp=\'#fake\' ref=\'\'">attr names inside another value are ignored</p>',
    '    <pb facs="#dup"/>',
    '    <other xmlns="http://example.org/other"><pb facs="#ignored-non-tei"/><p ref=""/></other>',
    '    <pb facs="#s1" xmlns="http://www.tei-c.org/ns/1.0"/>',
    '    <foreign xmlns=""><pb facs="#ignored-default-undeclared"/></foreign>',
    '    <p xml:id="p1" facs="#in-doctype-comment"/>',
    '  </body></text>',
    '</TEI>',
  ].join("\n");

  const targets = pointerTargets(doc);
  assert.equal(targets.get("role1"), "resp");
  assert.equal(targets.get("s1"), "surface");
  assert.equal(targets.get("z1"), "zone");
  assert.equal(targets.get("dup"), "", "duplicate xml:id loses its kind");
  assert.equal(targets.get("p1"), "");
  assert.equal(targets.has("in-doctype-comment"), false);
  assert.equal(targets.has("in-doctype-pi"), false);

  const problems = referenceProblems(doc);
  assert.deepEqual(
    problems.map(({ line, severity }) => [line, severity]),
    [
      [15, "error"],
      [19, "error"],
    ],
  );
  const lines = doc.split("\n");
  assert.ok(problems.every(({ line, column }) => lines[line - 1].slice(column - 1).startsWith("facs=")));
});
