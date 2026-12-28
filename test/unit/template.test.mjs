// New documents from a template (TC-NFR-03, js/template.js): the template
// and its fields fit, values are escaped where they stand, a plain text keeps
// every line, and what the default template, the SZD template and an
// imported text make is valid against TEI All, checked by lxml outside the
// editor's code.

import "./german.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkEdition, withDefaults } from "../../docs/core/js/edition-check.js";
import { openWorkFor } from "../../docs/core/js/openwork.js";
import { openSpots } from "../../docs/core/js/state.js";
import { EMPTY_BODY, bodyFromText, fieldProblem, fileNameProblem, fillTemplate, proposedFileName, templateProblems } from "../../docs/core/js/template.js";
import defaultEdition from "../editions/default/edition/edition.js";
import szd from "../editions/szd/edition/edition.js";

const DOCS = new URL("../../docs/", import.meta.url);
const SZD = new URL("../editions/szd/", import.meta.url);
const SCHEMA = JSON.parse(readFileSync(new URL("core/edition.schema.json", DOCS), "utf8"));
const TEI_ALL = fileURLToPath(new URL("core/schemas/tei-p5-4.11.0/tei_all.rng", DOCS));

const core = withDefaults(defaultEdition).newDocument;
const szdSlot = withDefaults(szd).newDocument;
const coreTemplate = readFileSync(new URL(core.template, DOCS), "utf8");
const szdTemplate = readFileSync(new URL(szdSlot.template, SZD), "utf8");
const RULES = { lineBreak: "lb", pageBreak: "pb", ...core.text };

/** Undoes escapeText, to compare a written line with the line of the text file. @param {string} s */
const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** A text that tries what markup, references and CDATA can do to a document. */
const HOSTILE = 'A & B <p>x</p> ]]> "q" \'a\' &amp; &#x26;\n\n\n   eingerückt  doppelt \n[Seite 2]\nweiter <!-- nein -->\n\f\nEnde <?pi x?> <![CDATA[ y ]]>';

test("the template of the core and the SZD template fit their fields", () => {
  assert.deepEqual(templateProblems(coreTemplate, core), []);
  assert.deepEqual(templateProblems(szdTemplate, szdSlot), []);
  assert.match(coreTemplate, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n/);
  assert.doesNotMatch(coreTemplate + szdTemplate, /\r/);
});

test("a place without a field, a field without its place and a missing text place are problems of the template", () => {
  const problems = templateProblems("<TEI><title>{{title}}</title>{{date}}</TEI>", { fields: [{ name: "shelfmark", label: "Signatur" }], placeholders: ["fehlt noch"] });
  assert.equal(problems.length, 4, problems.join("\n"));
  assert.match(problems.join(" "), /\{\{date\}\}/);
  assert.match(problems.join(" "), /shelfmark/);
  assert.match(problems.join(" "), /\{\{text\}\}/);
  assert.match(problems.join(" "), /fehlt noch/);
  assert.match(templateProblems("<a>{{title}} {{text}}</a>", { fields: [], placeholders: [] }).join(" "), /nichts anderes/);
});

test("the edition slot is on by default, true takes the core template and false switches it off", () => {
  assert.equal(withDefaults({ name: "x" }).newDocument.template, "core/templates/tei.xml");
  assert.equal(withDefaults({ name: "x", newDocument: true }).newDocument.template, "core/templates/tei.xml");
  assert.equal(withDefaults({ name: "x", newDocument: false }).newDocument, null);
  assert.deepEqual(checkEdition({ name: "x", newDocument: false }, SCHEMA), []);
  const problems = checkEdition({ name: "x", newDocument: "ja" }, SCHEMA);
  assert.deepEqual(problems.map((p) => p.slot), ["newDocument"]);
  assert.match(problems[0].hint, /true oder false oder ein Objekt/);
  assert.deepEqual(checkEdition({ name: "x", newDocument: { template: "edition/t.xml", fields: [{ name: "1x", label: "" }] } }, SCHEMA).map((p) => p.slot).sort(), ["newDocument.fields[0].label", "newDocument.fields[0].name"]);
});

test("a title with &, < and quotes stays the title, in text and in an attribute", () => {
  const title = `Brief "A & B" <an> 'C'`;
  const { text, bodyAt } = fillTemplate('<a n="{{title}}" m=\'{{title}}\'>\n  <t>{{title}}</t>\n  {{text}}\n</a>\n', { title }, EMPTY_BODY);
  assert.equal(text, `<a n="Brief &quot;A &amp; B&quot; &lt;an> &apos;C&apos;" m='Brief &quot;A &amp; B&quot; &lt;an> &apos;C&apos;'>\n  <t>Brief "A &amp; B" &lt;an&gt; 'C'</t>\n  <p></p>\n</a>\n`);
  assert.equal(text.slice(bodyAt, bodyAt + 7), "<p></p>");
});

test("every line of a text with words stands unchanged in the document, with LF and with CRLF", () => {
  for (const eol of ["\n", "\r\n", "\r"]) {
    const text = HOSTILE.replace(/\n/g, eol);
    const { body } = bodyFromText(text, RULES);
    const written = body.filter((l) => l.startsWith("  <lb/>")).map((l) => unescape(l.slice("  <lb/>".length)));
    const expected = text.split(/\r\n|\r|\n/).filter((l) => l.trim() && !/^\s*(\[Seite \S+\]|\f)\s*$/.test(l));
    assert.deepEqual(written, expected);
    assert.doesNotMatch(body.join("\n"), /]]>|<!--|<\?pi|<!\[CDATA/);
  }
});

test("pages and paragraphs: an empty line ends a paragraph, a marker without one stays inside it", () => {
  const { body, pages, paragraphs, lines } = bodyFromText("eins\nzwei\n[Seite 2]\ndrei\n\nvier\n\n[Page 3]\nfünf", RULES);
  assert.deepEqual(body, ["<pb n=\"1\"/>", "<p>", "  <lb/>eins", "  <lb/>zwei", "  <pb n=\"2\"/>", "  <lb/>drei", "</p>", "<p>", "  <lb/>vier", "</p>", "<pb n=\"3\"/>", "<p>", "  <lb/>fünf", "</p>"]);
  assert.deepEqual({ pages, paragraphs, lines }, { pages: 3, paragraphs: 3, lines: 5 });
  // A text that starts with its marker gets no page break before it, and one without markers none at all.
  assert.equal(bodyFromText("[Seite 1]\nA", RULES).body[0], '<pb n="1"/>');
  assert.equal(bodyFromText("[Seite 1]\nA", RULES).pages, 1);
  assert.equal(bodyFromText("A\nB", RULES).pages, 0);
});

test("prose without line structure gets paragraphs without line breaks, and an edition can name its page marker", () => {
  const { body } = bodyFromText("Erster Satz,\nder weitergeht.\n--- 7 ---\nZweiter.", { ...RULES, lineBreaks: false, pageMarker: { pattern: "^--- (\\d+) ---$" } });
  assert.deepEqual(body, ['<pb n="1"/>', "<p>", "  Erster Satz,", "  der weitergeht.", '  <pb n="7"/>', "  Zweiter.", "</p>"]);
});

test("a line of only non-ASCII white space stands as text, and a form feed before the first line of a page, as pdftotext writes it, is a page break", () => {
  assert.deepEqual(bodyFromText("eins\n\u00a0\nzwei", RULES).body, ["<p>", "  <lb/>eins", "  <lb/>\u00a0", "  <lb/>zwei", "</p>"]);
  const pdf = bodyFromText("Seite eins\n\n\fSeite zwei\nweiter\n\f\f  drei\n\f", RULES);
  assert.deepEqual(pdf.body, ['<pb n="1"/>', "<p>", "  <lb/>Seite eins", "</p>", '<pb n="2"/>', "<p>", "  <lb/>Seite zwei", "  <lb/>weiter", '  <pb n="3"/>', '  <pb n="4"/>', "  <lb/>  drei", '  <pb n="5"/>', "</p>"]);
  assert.equal(pdf.pages, 5);
});

test("a page counts once: a title before the marker of page 1, a form feed before a marker, and form feeds after a numbered one", () => {
  const breaks = (/** @type {string} */ text) => bodyFromText(text, RULES).body.filter((l) => l.includes("<pb")).map((l) => /n="(.*?)"/.exec(l)?.[1]);
  assert.deepEqual(breaks("Brief an X\n\n[Seite 1]\nA\n[Seite 2]\nB"), ["1", "2"]);
  assert.deepEqual(breaks("A\n\f[Seite 2]\nB\n\f\n\n[Seite 3]\nC"), ["1", "2", "3"]);
  assert.deepEqual(breaks("[Seite 5]\nA\n\fB"), ["5", "6"]);
  assert.deepEqual(breaks("A\n\f\f[Seite 3]\nC"), ["1", "2", "3"]);
  assert.equal(bodyFromText("Brief an X\n\n[Seite 1]\nA", RULES).pages, 1);
});

test("an empty text and a character XML forbids are refused with the reason", () => {
  for (const empty of ["", " \n\n", "[Seite 1]\n", "\f"]) assert.throws(() => bodyFromText(empty, RULES), /keinen Text/);
  assert.throws(() => bodyFromText("gut\nab\u0001c", RULES), /Zeile 2 enthält das Zeichen U\+0001/);
  assert.throws(() => bodyFromText("a\fb", RULES), /U\+000C/);
});

test("a file name is proposed from the title and checked for what a file system refuses", () => {
  assert.equal(proposedFileName("Brief an A. Meingast: 30/6/1934?"), "Brief-an-A.-Meingast-3061934.tei.xml");
  assert.equal(proposedFileName("  ..  "), "dokument.tei.xml");
  assert.equal(proposedFileName("con"), "dokument-con.tei.xml");
  assert.equal(fileNameProblem("brief.tei.xml"), "");
  for (const bad of ["", "a/b.xml", "a:b.xml", "brief.txt", "brief.xml ", "NUL.xml", "a\u0007.xml"]) assert.notEqual(fileNameProblem(bad), "", bad);
});

test("a field is filled, may stay empty only with a placeholder, and keeps its form", () => {
  const id = szdSlot.fields.find((/** @type {any} */ f) => f.name === "objectId");
  const shelfmark = szdSlot.fields.find((/** @type {any} */ f) => f.name === "shelfmark");
  assert.match(fieldProblem(id, ""), /fehlt/);
  assert.match(fieldProblem(id, "o:szd.12"), /Form/);
  assert.equal(fieldProblem(id, "o_szd.12"), "");
  assert.equal(fieldProblem(shelfmark, ""), "");
  assert.match(fieldProblem(shelfmark, "a\u0000"), /U\+0000/);
});

test("a placeholder of the template is open work, also in the header, until it is replaced", () => {
  const rules = { placeholders: core.placeholders };
  const { text } = fillTemplate(coreTemplate, { ...core.texts, title: "T" }, EMPTY_BODY);
  const spots = openSpots(text, openWorkFor([], rules));
  assert.deepEqual(spots.map((s) => text.slice(s.from, s.to)), core.placeholders);
  assert.ok(spots.every((s) => s.key === "placeholder" && s.from < text.indexOf("</teiHeader>")));
  const filled = text.replace(core.placeholders[0], "Online, 2026.").replace(core.placeholders[1], "Brief, Original.");
  assert.deepEqual(openSpots(filled, openWorkFor([], rules)), []);
  // Inside a comment a placeholder is no work.
  assert.deepEqual(openSpots(`<TEI><!-- ${core.placeholders[0]} --></TEI>`, openWorkFor([], rules)), []);
});

test("the default template, the SZD template and imported texts are valid against TEI All", () => {
  const dir = mkdtempSync(join(tmpdir(), "teicrafter-template-"));
  const title = `Brief "A & B" <an> 'C' ]]>`;
  const made = {
    "default-empty.xml": fillTemplate(coreTemplate, { ...core.texts, title }, EMPTY_BODY).text,
    "default-text.xml": fillTemplate(coreTemplate, { ...core.texts, title }, bodyFromText(HOSTILE, RULES).body).text,
    "default-prose.xml": fillTemplate(coreTemplate, { ...core.texts, title }, bodyFromText(HOSTILE, { ...RULES, lineBreaks: false }).body).text,
    "szd-empty.xml": fillTemplate(szdTemplate, { title, objectId: "o_szd.9999", shelfmark: "Signatur fehlt noch." }, EMPTY_BODY).text,
    "szd-text.xml": fillTemplate(szdTemplate, { title, objectId: "o_szd.9999", shelfmark: "SZ-SAM/B7.37" }, bodyFromText(HOSTILE.replace(/\n/g, "\r\n"), { lineBreak: "lb", pageBreak: "pb", ...szdSlot.text }).body).text,
  };
  for (const [name, text] of Object.entries(made)) writeFileSync(join(dir, name), text, "utf8");
  const script = "import sys\nfrom lxml import etree\nrng = etree.RelaxNG(etree.parse(sys.argv[1]))\nfor f in sys.argv[2:]:\n    ok = rng.validate(etree.parse(f))\n    print(f, ok, '; '.join(f'{e.line}: {e.message}' for e in list(rng.error_log)[:3]))\n";
  const run = spawnSync("python", ["-c", script, TEI_ALL, ...Object.keys(made).map((n) => join(dir, n))], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  const results = run.stdout.trim().split(/\r?\n/);
  assert.equal(results.length, Object.keys(made).length, run.stdout);
  for (const name of Object.keys(made)) unlinkSync(join(dir, name));
  rmdirSync(dir);
  for (const line of results) assert.match(line, / True( |$)/, line);
});
