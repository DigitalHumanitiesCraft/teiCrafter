// Well-formedness as the check worker reads it with libxml2: every message
// keeps its level and code, a warning alone keeps a text well-formed, and a
// text counts as not checked only when libxml2 stopped at one of its limits
// before any fault, or, under a declared version 1.1, at a character that
// the two versions judge differently.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readXml, verdictOf } from "../../docs/js/wellformed.js";

const LETTER = readFileSync(new URL("../../docs/data/o_szd.1222.tei.xml", import.meta.url), "utf8");
const deep = (/** @type {number} */ n) => "<a>".repeat(n) + "</a>".repeat(n);
const verdict = async (/** @type {string} */ text) => verdictOf(await readXml(text));

test("the letter is well-formed and its header facts are read", async () => {
  const v = await verdict(LETTER);
  assert.equal(v.state, "ok");
  assert.match(/** @type {any} */ (v).facts.title, /\S/);
});

test("a warning alone keeps the text well-formed", async () => {
  const reading = await readXml('<a xmlns="foo"/>');
  assert.equal(reading.wellFormed, true);
  assert.deepEqual(reading.messages.map((m) => m.level), [1]);
  assert.equal((await verdict('<a xmlns="foo"/>')).state, "ok");
});

test("a fault in a document that declares XML 1.1 is shown as the fault, with its line", async () => {
  const v = /** @type {any} */ (await verdict('<?xml version="1.1"?>\n<a>\n</b>'));
  assert.equal(v.state, "error");
  assert.equal(v.error.message, "Opening and ending tag mismatch: a line 2 and b");
  assert.equal(v.error.line, 3);
});

test("XML 1.1 without an error is not checked, since libxml2 reads it by the rules of 1.0", async () => {
  const v = /** @type {any} */ (await verdict('<?xml version="1.1"?><a/>'));
  assert.equal(v.state, "unchecked");
  assert.match(v.why, /Version 1\.1/);
});

test("a version libxml2 does not know beyond 1.x is a fault", async () => {
  const v = /** @type {any} */ (await verdict('<?xml version="2.0"?><a/>'));
  assert.equal(v.state, "error");
  assert.equal(v.error.message, "Unsupported version '2.0'");
});

test("nesting deeper than libxml2 reads is not checked when it is the only error, and a real fault besides it is shown", async () => {
  const only = /** @type {any} */ (await verdict(`<r>${deep(300)}</r>`));
  assert.equal(only.state, "unchecked");
  assert.match(only.why, /Verschachtelungstiefe von 256/);
  const both = /** @type {any} */ (await verdict(`<r><b></c>${deep(300)}</r>`));
  assert.equal(both.state, "error");
  assert.equal(both.error.message, "Opening and ending tag mismatch: b line 1 and c");
});

test("the name of a libxml2 option inside the document makes no fault a limit", async () => {
  for (const text of ["<a>&XML_PARSE_HUGE;</a>", "<XML_PARSE_HUGE></a>", '<?xml version="1.0"?><!-- Unsupported version \'1.1\' --><a></b>']) {
    assert.equal((await verdict(text)).state, "error", text);
  }
});

test("TC-VAL-01 every limit the vendored libxml2 has is not checked, by its code or by its code with the complete message, and named in words", async () => {
  const cases = [
    ["<" + "n".repeat(50001) + "/>", /Namen .* 50 000 Zeichen/],
    ["<a><?" + "p".repeat(50001) + " x?></a>", /Namen .* 50 000 Zeichen/],
    ["<a>&" + "e".repeat(50001) + ";</a>", /Namen .* 50 000 Zeichen/],
    ["<a><!--" + "x".repeat(10_000_001) + "--></a>", /Kommentare nur bis zu einer Länge von 10 000 000 Zeichen/],
    ["<a>" + "x".repeat(10_000_001) + "</a>", /Grenze/],
    ['<a b="' + "x".repeat(10_000_001) + '"/>', /Grenze/],
    ["<!DOCTYPE a [" + Array.from({ length: 60 }, (_, i) => `<!ENTITY e${i} "${i < 59 ? `&e${i + 1};` : "x"}">`).join("") + "]><a>&e0;</a>", /Entitäten/],
  ];
  for (const [text, why] of cases) {
    const v = /** @type {any} */ (await verdict(/** @type {string} */ (text)));
    assert.equal(v.state, "unchecked", String(text).slice(0, 40));
    assert.match(v.why, /** @type {RegExp} */ (why));
  }
  // The code of a comment that is too big also names a real fault, so only the complete message makes it a limit.
  // libxml2 reports an unterminated comment as code 45 "Comment not terminated".
  assert.equal((await verdict("<a><!-- x</a>")).state, "error");
  assert.equal((await verdict("<a><!-- x -- y --></a>")).state, "error");
});

test("TC-VAL-01 under a declared version 1.1 an error about a character or a character reference is not checked, any other error is the fault it is", async () => {
  for (const text of ['<?xml version="1.1"?><a>&#1;</a>', '<?xml version="1.1"?><a b="&#x1F;"/>', '<?xml version="1.1"?><a>\u0001</a>']) {
    const v = /** @type {any} */ (await verdict(text));
    assert.equal(v.state, "unchecked", JSON.stringify(text));
    assert.match(v.why, /Version 1\.1, und in Zeile 1 steht ein Zeichen oder ein Zeichenverweis, den die beiden Versionen verschieden beurteilen/);
  }
  assert.equal((await verdict('<?xml version="1.1"?><a>\u0085</a>')).state, "unchecked");
  // Under version 1.0 the same reference is a fault.
  assert.equal((await verdict('<?xml version="1.0"?><a>&#1;</a>')).state, "error");
});

test("TC-VAL-01 a lone surrogate is a fault named by its line and code point, and the text is not handed to libxml2, which would swallow the fault behind it", async () => {
  const v = /** @type {any} */ (await verdict("<a>\n<b>\uD800</c></b></a>"));
  assert.equal(v.state, "error");
  assert.equal(v.error.line, 2);
  assert.match(v.error.message, /U\+D800/);
  assert.match(/** @type {any} */ (await verdict("<a>\uDC00</a>")).error.message, /U\+DC00/);
  // A pair is one character.
  assert.equal((await verdict("<a>\uD83D\uDE00</a>")).state, "ok");
});

test("TC-VAL-01 an empty text is not well-formed, in words a TEI editor understands", async () => {
  for (const text of ["", "  \n"]) {
    const v = /** @type {any} */ (await verdict(text));
    assert.equal(v.state, "error");
    assert.match(v.error.message, /kein Element.*<TEI>/);
  }
});

test("TC-VAL-04 the header facts come from the first teiHeader: idno and title from its fileDesc, the status from its own revisionDesc", async () => {
  const doc = (/** @type {string} */ header, /** @type {string} */ body) => `<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader>${header}</teiHeader><text><body>${body}</body></text></TEI>`;
  const facts = async (/** @type {string} */ text) => /** @type {any} */ (await verdict(text)).facts;
  const own = await facts(doc('<fileDesc><titleStmt><title>Echt</title></titleStmt><publicationStmt><idno type="objectId">o_szd.1</idno></publicationStmt></fileDesc>', '<p><title>Im Text</title><bibl><idno type="objectId">o_szd.999</idno></bibl></p>'));
  assert.deepEqual([own.title, own.idnos], ["Echt", { objectId: "o_szd.1" }]);
  // A title in the body is not the title of the document, and a revisionDesc in another namespace or outside the header is no status.
  const elsewhere = await facts(doc('<fileDesc><titleStmt/></fileDesc><x:revisionDesc xmlns:x="urn:x" status="approved"/>', '<p><title>Im Text</title></p><revisionDesc status="approved"/>'));
  assert.deepEqual([elsewhere.title, elsewhere.status], ["", ""]);
  const accepted = await facts(doc('<fileDesc><titleStmt/></fileDesc><revisionDesc status="approved"/>', "<p/>"));
  assert.equal(accepted.status, "approved");
});
test("TC-VAL-01 a version 1.x other than 1.0 and 1.1 is read by the rules of 1.0, as XML 1.0 itself provides, and checked", async () => {
  const reading = await readXml('<?xml version="1.5"?><a/>');
  assert.deepEqual(reading.messages.map((m) => [m.level, m.code]), [[1, 97]]);
  assert.equal(verdictOf(reading).state, "ok");
});