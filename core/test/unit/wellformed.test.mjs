// Well-formedness as the check worker reads it with libxml2: every message
// keeps its level and code, a warning alone keeps a text well-formed, and a
// text counts as not checked only when a limit of libxml2 is the only error.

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
