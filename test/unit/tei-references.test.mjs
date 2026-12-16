import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadActions } from "../../docs/core/js/actions.js";
import { openWorkFor } from "../../docs/core/js/openwork.js";
import source from "../editions/szd/edition/edition.js";
import { openSpots } from "../../docs/core/js/state.js";
import { labelReferenceProblems, referenceProblems } from "../../docs/core/js/tei.js";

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
