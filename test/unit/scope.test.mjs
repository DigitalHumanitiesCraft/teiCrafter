// The working state kept per division (js/scope.js) on the trial edition
// under test/editions/books: an acceptance of a book file names its book and
// leaves revisionDesc/@status alone, two book files accepted apart merge into
// the codex as accepted, and a withdrawal names only the books of its file.
// Without the slot the whole document keeps its state in revisionDesc/@status.
// The reading by the parser of the browser (domStatus) is exercised by the
// browser cases, whose acceptance passes the check before writing only when
// that reading agrees.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { acceptanceScope, WHOLE } from "../../docs/core/js/scope.js";
import { storedStatus } from "../../docs/core/js/state.js";
import edition from "../editions/books/edition/edition.js";

const read = (/** @type {string} */ name) => readFileSync(new URL(`../editions/books/data/${name}`, import.meta.url), "utf8");
const CODEX = read("kodex.xml");
const FIRST = read("anfaenge.xml");
const SECOND = read("wege.xml");
const scope = acceptanceScope(edition.acceptance);
const CHANGE = { date: "2026-12-17", note: "Abgenommen." };

/** @param {string} text @param {{ edits: { from: number, to: number, insert: string }[] }} planned */
function apply(text, { edits }) {
  let out = text;
  for (const e of [...edits].sort((a, b) => b.from - a.from)) out = `${out.slice(0, e.from)}${e.insert}${out.slice(e.to)}`;
  return out;
}

/** The change elements of a text as written. @param {string} text */
const changes = (text) => text.match(/<change\b[^>]*>[^<]*<\/change>/g) ?? [];

test("an acceptance of a book file names its book and leaves revisionDesc/@status alone", () => {
  assert.equal(scope.status(FIRST), "");
  const planned = scope.acceptance(FIRST, { ...CHANGE, who: "editor-E01" });
  assert.equal(planned.reason, "");
  assert.deepEqual(planned.targets, ["b_anf"]);
  const accepted = apply(FIRST, planned);
  assert.deepEqual(changes(accepted), ['<change when="2026-12-17" status="approved" who="#editor-E01" target="#b_anf">Abgenommen.</change>']);
  assert.match(accepted, /<revisionDesc>\n/, "the new revisionDesc carries no status");
  assert.equal(storedStatus(accepted), "", "revisionDesc/@status is not written");
  assert.equal(scope.status(accepted), "approved");
});

test("two book files accepted apart make the codex accepted once both records are merged", () => {
  const first = apply(FIRST, scope.acceptance(FIRST, CHANGE));
  const second = apply(SECOND, scope.acceptance(SECOND, CHANGE));
  const [recordFirst] = changes(first);
  const [recordSecond] = changes(second);
  const codexWith = (/** @type {string[]} */ records) => CODEX.replace("  </teiHeader>", `    <revisionDesc>\n${records.map((r) => `      ${r}\n`).join("")}    </revisionDesc>\n  </teiHeader>`);
  assert.equal(scope.status(codexWith([recordFirst])), "draft", "one book accepted leaves the codex in progress");
  assert.equal(scope.status(codexWith([recordFirst, recordSecond])), "approved");
  assert.equal(scope.status(codexWith([recordSecond, recordFirst])), "approved", "the order of the merged records does not matter");
  // Each book file keeps reading its own book only.
  assert.equal(scope.status(first.replace("</revisionDesc>", `  ${recordSecond}\n    </revisionDesc>`)), "approved");
});

test("a withdrawal names only the accepted books of its file and leaves the document in progress", () => {
  const accepted = apply(FIRST, scope.acceptance(FIRST, CHANGE));
  // The header also records the other book, as a book file cut from an accepted codex does.
  const both = accepted.replace('target="#b_anf"', 'target="#b_anf #b_wege"');
  const planned = scope.withdrawal(both, { date: "2026-12-18", note: "Zurückgezogen." });
  assert.equal(planned.reason, "");
  const withdrawn = apply(both, planned);
  assert.equal(changes(withdrawn)[1], '<change when="2026-12-18" status="draft" target="#b_anf">Zurückgezogen.</change>');
  assert.equal(scope.status(withdrawn), "draft");
  assert.deepEqual(scope.withdrawal(withdrawn, CHANGE).edits, [], "nothing is withdrawn twice");
  assert.deepEqual(scope.withdrawal(FIRST, CHANGE), { edits: [], reason: "" }, "a book never accepted withdraws nothing");
});

test("a withdrawal waits with its reason where the divisions cannot be read, and never names another book", () => {
  const accepted = apply(FIRST, scope.acceptance(FIRST, CHANGE));
  const conflict = accepted.replace("<head>", "<<<<<<< HEAD\n<head>");
  assert.equal(scope.status(conflict), "approved", "the header claims an acceptance");
  const waits = scope.withdrawal(conflict, CHANGE);
  assert.deepEqual(waits.edits, []);
  assert.match(waits.reason, /^Der Text lässt sich ab Zeile \d+ nicht eindeutig lesen$/);
  // A header that records only another book withdraws nothing in this file.
  const foreign = accepted.replace('target="#b_anf"', 'target="#b_wege"');
  assert.equal(scope.status(foreign), "draft");
  assert.deepEqual(scope.withdrawal(foreign, CHANGE), { edits: [], reason: "" });
});

test("a withdrawal passes its check when an earlier division records another state", () => {
  const two = FIRST.replace("</body>", '  <div xml:id="b_zwei"><l>Zwei.</l></div>\n    </body>').replace("  </teiHeader>", '    <revisionDesc>\n      <change status="published" target="#b_anf">x</change>\n      <change status="approved" target="#b_zwei">y</change>\n    </revisionDesc>\n  </teiHeader>');
  assert.equal(scope.status(two), "draft");
  const withdrawn = apply(two, scope.withdrawal(two, CHANGE));
  assert.match(withdrawn, /<change when="2026-12-17" status="draft" target="#b_zwei">/);
  assert.equal(scope.status(withdrawn), "draft", "the check before writing expects draft");
});

test("divisions are read in the TEI namespace only, and pointers are separated by XML white space", () => {
  const example = FIRST.replace("</l>\n      </div>", '</l>\n        <p><egXML xmlns="http://www.tei-c.org/ns/Examples"><div>Beispiel</div></egXML></p>\n      </div>');
  assert.deepEqual(scope.acceptance(example, CHANGE).targets, ["b_anf"]);
  const prefixed = FIRST.replace('<TEI xmlns="http://www.tei-c.org/ns/1.0">', '<TEI xmlns="http://www.tei-c.org/ns/1.0" xmlns:t="http://www.tei-c.org/ns/1.0">').replace(/<div ([^>]*)>/, "<t:div $1>").replace("</div>", "</t:div>");
  assert.deepEqual(scope.acceptance(prefixed, CHANGE).targets, ["b_anf"]);
  const nbsp = FIRST.replace("  </teiHeader>", '    <revisionDesc><change status="approved" target="#x\u00a0#b_anf">x</change></revisionDesc>\n  </teiHeader>');
  assert.equal(scope.status(nbsp), "draft", "a no-break space joins one pointer");
});

test("an acceptance is refused for a division without identifier and for a document without divisions", () => {
  const unnamed = FIRST.replace(' xml:id="b_anf"', "");
  assert.equal(scope.acceptance(unnamed, CHANGE).reason, "Der Abschnitt <div> in Zeile 18 hat keine xml:id, die der Eintrag nennen könnte");
  assert.equal(scope.status(unnamed.replace("</teiHeader>", '<revisionDesc><change status="approved" target="#b_anf">x</change></revisionDesc></teiHeader>')), "draft", "a record of another division does not accept it");
  const flat = FIRST.replace(/<div [^>]*>/, "<ab>").replace("</div>", "</ab>");
  assert.equal(scope.acceptance(flat, CHANGE).reason, "Das Dokument hat keinen Abschnitt <div>, den der Eintrag nennen könnte");
});

test("without the slot the whole document keeps its state in revisionDesc/@status", () => {
  assert.equal(acceptanceScope(undefined), WHOLE);
  const accepted = apply(FIRST, WHOLE.acceptance(FIRST, CHANGE));
  assert.equal(storedStatus(accepted), "approved");
  assert.deepEqual(changes(accepted), ['<change when="2026-12-17" status="approved">Abgenommen.</change>']);
  assert.equal(WHOLE.status(accepted), "approved");
});

// Both copies are right by themselves: one was accepted, the other, never accepted, was edited, so its save wrote no
// withdrawal. The two changes stand on different lines, so they are brought together without a conflict. The recorded
// acceptance holds no trace of the text it was given for, so nothing in the merged file contradicts it.
test("TC-SAV-04 a text brought together from an accepted copy and an edited one does not count as accepted", { todo: "an acceptance records no checksum of the text it covers; the check record of the work file is to replace it" }, () => {
  const line = "Mit der dritten Zeile beginnt ein neues Kapitel.";
  const edited = "Mit der dritten Zeile endet ein altes Kapitel.";
  assert.ok(FIRST.includes(line));
  const accepted = apply(FIRST, scope.acceptance(FIRST, CHANGE));
  assert.equal(scope.status(accepted), "approved");
  assert.deepEqual(scope.withdrawal(FIRST.replace(line, edited), CHANGE).edits, [], "the edited copy has no acceptance to withdraw");
  const merged = accepted.replace(line, edited);
  assert.notEqual(scope.status(merged), "approved");
});
