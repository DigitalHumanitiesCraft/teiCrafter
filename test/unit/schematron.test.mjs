// The project rules of an edition (TC-VAL-02, TC-VAL-03): the Schematron
// subset the core evaluates with the XPath 1.0 of libxml2, its phases, its
// findings with rule, severity, message and line, and the refusal of what it
// does not evaluate. The SZD test edition carries the fixture.

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import * as lib from "../../docs/core/vendor/libxml2-wasm/lib/index.mjs";
import { evaluateRules, inspectRules } from "../../docs/core/js/schematron.js";
import { rulesProblems } from "../../docs/core/js/edition-check.js";

const SZD = new URL("../editions/szd/", import.meta.url);
const FIXTURE = readFileSync(new URL("edition/rules.sch", SZD), "utf8");
const LETTER = readFileSync(new URL("data/o_szd.1222.tei.xml", SZD), "utf8");

const SCH = (/** @type {string} */ body, attributes = "") => `<sch:schema xmlns:sch="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt1"${attributes}>
  <sch:ns prefix="t" uri="http://www.tei-c.org/ns/1.0"/>
${body}
</sch:schema>`;
const DOC = `<TEI xmlns="http://www.tei-c.org/ns/1.0">
<text><body>
<p n="1">eins</p>
<p>zwei</p>
<p n="3">drei</p>
<note n="x">vier</note>
</body></text>
</TEI>`;

test("the automatic phase of the fixture passes the letter, and an edit that misnumbers a page is a finding of its rule with its line", () => {
  assert.deepEqual(evaluateRules(lib, LETTER, FIXTURE, "editing"), []);
  const broken = LETTER.replace('<pb n="2" facs="#surf_2"/>', '<pb n="3" facs="#surf_2"/>');
  const line = broken.split("\n").findIndex((l) => l.includes('<pb n="3"')) + 1;
  assert.deepEqual(evaluateRules(lib, broken, FIXTURE, "editing"), [
    { rule: "pb-n", severity: "error", message: 'The page break should carry n="2", the number of its page in the document, and carries "3".', line },
  ]);
});

test("the phase on request finds the uncertain readings of the letter as warnings, and the phases are read from the rules", () => {
  const findings = evaluateRules(lib, LETTER, FIXTURE, "review");
  assert.ok(findings.length > 0);
  assert.ok(findings.every((f) => f.rule === "uncertain-reading" && f.severity === "warning" && f.line > 0));
  assert.deepEqual(inspectRules(lib, FIXTURE), { phases: ["editing", "review"] });
});

test("no SZD test document has an error in the automatic phase of the fixture, so the slot blocks no case that accepts one", () => {
  const data = new URL("data/", SZD);
  const files = readdirSync(data, { recursive: true }).map(String).filter((f) => f.endsWith(".tei.xml"));
  assert.ok(files.length > 1);
  for (const file of files) assert.deepEqual(evaluateRules(lib, readFileSync(join(data.pathname.replace(/^\/([A-Za-z]:)/, "$1"), file), "utf8"), FIXTURE, "editing").filter((f) => f.severity === "error"), [], file);
});

test("a rule matches a node only where no earlier rule of its pattern matched it, as Schematron's first match decides", () => {
  const rules = SCH(`<sch:pattern id="p">
    <sch:rule context="t:p[@n]"><sch:report id="numbered" test="true()">numbered</sch:report></sch:rule>
    <sch:rule context="t:p | t:note"><sch:assert id="has-n" test="@n">Without n: <sch:value-of select="normalize-space(.)"/> in <sch:name/>.</sch:assert></sch:rule>
  </sch:pattern>`);
  assert.deepEqual(
    evaluateRules(lib, DOC, rules, "#ALL").map((f) => [f.rule, f.message, f.line]),
    [
      ["numbered", "numbered", 3],
      ["numbered", "numbered", 5],
      ["has-n", "Without n: zwei in p.", 4],
    ],
  );
});

test("scalar lets reach the test as literals, also those holding a quote, and a role names the severity", () => {
  const rules = SCH(`<sch:pattern id="p">
    <sch:rule context="t:p">
      <sch:let name="n" value="string(@n)"/>
      <sch:let name="quoted" value="concat('it', &quot;'&quot;, 's')"/>
      <sch:let name="count" value="count(//t:p)"/>
      <sch:assert id="known" role="warn" test="$n = '1' or $n = '3'">p <sch:value-of select="$n"/> unknown</sch:assert>
      <sch:assert id="quote" role="fatal" test="$quoted = &quot;it's&quot; and $count = 3">quote lost</sch:assert>
    </sch:rule>
  </sch:pattern>`);
  assert.deepEqual(evaluateRules(lib, DOC, rules, "#ALL"), [{ rule: "known", severity: "warning", message: "p unknown", line: 4 }]);
});

test("the default phase stands for #DEFAULT, a phase runs only its active patterns, and an unknown phase is refused", () => {
  const rules = SCH(
    `<sch:phase id="one"><sch:active pattern="a"/></sch:phase>
  <sch:pattern id="a"><sch:rule context="t:note"><sch:report id="a" test="true()">a</sch:report></sch:rule></sch:pattern>
  <sch:pattern id="b"><sch:rule context="t:note"><sch:report id="b" test="true()">b</sch:report></sch:rule></sch:pattern>`,
    ' defaultPhase="one"',
  );
  assert.deepEqual(evaluateRules(lib, DOC, rules, "#DEFAULT").map((f) => f.rule), ["a"]);
  assert.deepEqual(evaluateRules(lib, DOC, rules, "#ALL").map((f) => f.rule), ["a", "b"]);
  assert.throws(() => evaluateRules(lib, DOC, rules, "two"), /two/);
});

test("a construct the core does not evaluate is refused with its name instead of being passed over", () => {
  const cases = [
    SCH(`<sch:pattern abstract="true" id="x"><sch:rule context="t:p"><sch:assert test="true()">x</sch:assert></sch:rule></sch:pattern>`),
    SCH(`<sch:include href="other.sch"/>`),
    SCH(`<sch:let name="global" value="1"/>`),
    SCH(`<sch:pattern><sch:rule context="t:p"><sch:let name="set" value="//t:p"/><sch:assert test="$set">x</sch:assert></sch:rule></sch:pattern>`),
    SCH(`<sch:pattern><sch:rule context="t:p"><sch:assert test="$missing">x</sch:assert></sch:rule></sch:pattern>`),
    SCH("").replace('queryBinding="xslt1"', 'queryBinding="xslt2"'),
    SCH(`<sch:pattern><sch:group context="t:p"><sch:assert test="@n">x</sch:assert></sch:group></sch:pattern>`),
    SCH(`<sch:pattern documents="'other.xml'"><sch:rule context="t:p"><sch:assert test="@n">x</sch:assert></sch:rule></sch:pattern>`),
    SCH(`<sch:pattern><sch:rule context="t:p" subject="@n"><sch:assert test="@n">x</sch:assert></sch:rule></sch:pattern>`),
    SCH(`<sch:pattern><sch:rule context="t:p" flag="seen"><sch:assert test="@n">x</sch:assert></sch:rule></sch:pattern>`),
    SCH(`<sch:phase id="one"><sch:let name="v" value="1"/><sch:active pattern="a"/></sch:phase><sch:pattern id="a"/>`),
    SCH(`<sch:pattern><sch:rule context="t:p"><sch:assert test="@n" flag="x">x</sch:assert></sch:rule></sch:pattern>`),
    SCH(`<foreign xmlns="urn:x"><sch:pattern><sch:rule context="t:p"><sch:assert test="@n">x</sch:assert></sch:rule></sch:pattern></foreign>`),
  ];
  const named = ["abstract", "include", "let", "set", "missing", "xslt2", "sch:group", "@documents", "@subject", "@flag", "sch:let in sch:phase", "sch:assert/@flag", "sch:pattern"];
  cases.forEach((rules, i) => assert.throws(() => evaluateRules(lib, DOC, rules, "#ALL"), new RegExp(named[i].replace(/[$@]/g, "\\$&")), named[i]));
  // The same refusals stop the start of the editor, through the reading of the rules.
  cases.slice(6).forEach((rules, i) => assert.throws(() => inspectRules(lib, rules), new RegExp(named[i + 6].replace(/[$@]/g, "\\$&")), named[i + 6]));
});

test("a rule with many failing nodes reports the first ones and how many more there are", () => {
  const many = `<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body>${"<p/>\n".repeat(120)}</body></text></TEI>`;
  const rules = SCH(`<sch:pattern><sch:rule context="t:p"><sch:assert id="n" test="@n">no n</sch:assert></sch:rule></sch:pattern>`);
  const findings = evaluateRules(lib, many, rules, "#ALL");
  assert.equal(findings.length, 51);
  assert.equal(findings[50].more, 70);
});

test("an assert names its diagnostics after its message, and a diagnostic it names that the rules lack is refused", () => {
  const rules = (/** @type {string} */ ids) => SCH(`<sch:pattern><sch:rule context="t:note"><sch:assert id="a" test="false()" diagnostics="${ids}">Wrong.</sch:assert></sch:rule></sch:pattern>
  <sch:diagnostics><sch:diagnostic id="d">The note is <sch:value-of select="."/>.</sch:diagnostic></sch:diagnostics>`);
  assert.deepEqual(evaluateRules(lib, DOC, rules("d"), "#ALL").map((f) => f.message), ["Wrong. The note is vier."]);
  assert.throws(() => evaluateRules(lib, DOC, rules("d e"), "#ALL"), /\be\b/);
});

test("a rule on the document node gives the line of the root element", () => {
  const rules = SCH(`<sch:pattern><sch:rule context="/"><sch:assert id="root" test="t:TEI/t:teiHeader">No header.</sch:assert></sch:rule></sch:pattern>`);
  assert.deepEqual(evaluateRules(lib, `<?xml version="1.0"?>\n\n${DOC}`, rules, "#ALL").map((f) => f.line), [3]);
});

test("an expression XPath 1.0 cannot evaluate, a function of XSLT or an undeclared prefix, is refused with the expression", () => {
  const rule = (/** @type {string} */ test) => SCH(`<sch:pattern><sch:rule context="t:p"><sch:assert test="${test}">x</sch:assert></sch:rule></sch:pattern>`);
  assert.throws(() => evaluateRules(lib, DOC, rule("current()/@n"), "#ALL"), /current\(\)\/@n/);
  assert.throws(() => evaluateRules(lib, DOC, rule("q:x"), "#ALL"), /q:x/);
  assert.throws(() => evaluateRules(lib, DOC, SCH(`<sch:pattern><sch:rule context="q:p"><sch:assert test="true()">x</sch:assert></sch:rule></sch:pattern>`), "#ALL"), /q:p/);
});

test("the slot is checked against its rules: a phase the rules lack and a file that cannot be read are problems of the edition", () => {
  const slot = { automatic: { phase: "editng" }, onRequest: [{ phase: "review" }, { phase: "#ALL" }] };
  assert.deepEqual(rulesProblems(slot, inspectRules(lib, FIXTURE)).map((p) => p.slot), ["projectRules.automatic.phase"]);
  assert.deepEqual(rulesProblems({ automatic: { phase: "editing" } }, inspectRules(lib, FIXTURE)), []);
  assert.deepEqual(rulesProblems(slot, { error: "Status 404" }).map((p) => p.slot), ["projectRules.url"]);
});

test("evaluateRules evaluates documents with duplicate or non-NCName xml:id without failing XML parsing", () => {
  const dupDoc = `<TEI xmlns="http://www.tei-c.org/ns/1.0">
<text><body>
<p xml:id="dup" n="1">first</p>
<p xml:id="dup">second</p>
<p xml:id="1bad" n="3">third</p>
</body></text>
</TEI>`;
  const rules = SCH(`<sch:pattern id="p">
    <sch:rule context="t:p"><sch:assert id="has-n" test="@n">missing n</sch:assert></sch:rule>
  </sch:pattern>`);
  assert.deepEqual(evaluateRules(lib, dupDoc, rules, "#ALL"), [{ rule: "has-n", severity: "error", message: "missing n", line: 4 }]);
});
