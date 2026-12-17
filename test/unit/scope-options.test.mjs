// The options of the slot `acceptance` (js/scope.js) with which an edition
// writes the records of an earlier editor byte for byte: the state read from
// the first division alone, the divisions of the body alone, a withdrawal that
// repeats the targets of the acceptance it withdraws, a fixed note of the
// withdrawal, and the state kept per division only in a document assembled
// through xi:include. The fixture is an invented book file written for these
// cases; the expected records are written out by hand.

import "./german.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptanceScope, mayClaim } from "../../docs/core/js/scope.js";
import { storedStatus } from "../../docs/core/js/state.js";

/** A book file with a front division, two books in its body and an include of its facsimile. */
const BOOK = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0" xmlns:xi="http://www.w3.org/2001/XInclude">
  <teiHeader>
    <fileDesc>
      <titleStmt>
        <title>Zwei Bücher</title>
      </titleStmt>
      <publicationStmt>
        <p>Testdaten von teiCrafter, CC BY 4.0.</p>
      </publicationStmt>
      <sourceDesc>
        <p>Erfunden.</p>
      </sourceDesc>
    </fileDesc>
  </teiHeader>
  <xi:include href="facs.xml"/>
  <text>
    <front>
      <div xml:id="vorrede"><p>Vorrede.</p></div>
    </front>
    <body>
      <div xml:id="b_eins"><l>Eins.</l></div>
      <div xml:id="b_zwei"><l>Zwei.</l></div>
    </body>
  </text>
</TEI>
`;

/** The same file cut without its include, so it holds its text inline. */
const INLINE = BOOK.replace('  <xi:include href="facs.xml"/>\n', "");

/** The options as an edition that continues the records of an earlier editor sets them. */
const EARLIER = { divisions: "div", read: "first", inside: "body", withdraw: "recorded", withdrawalNote: "Abnahme zurückgenommen im Testeditor.", withdrawalWho: true, onlyIncluded: true };
const CHANGE = { date: "2026-12-17", note: "Abgenommen im Testeditor.", who: "editor-E01" };

/** @param {string} text @param {{ edits: { from: number, to: number, insert: string }[] }} planned */
function apply(text, { edits }) {
  let out = text;
  for (const e of [...edits].sort((a, b) => b.from - a.from)) out = `${out.slice(0, e.from)}${e.insert}${out.slice(e.to)}`;
  return out;
}

/** The text with records in a revisionDesc at the end of its header. @param {string} text @param {string[]} records */
const withRecords = (text, records) => text.replace("  </teiHeader>", `    <revisionDesc>\n${records.map((r) => `      ${r}\n`).join("")}    </revisionDesc>\n  </teiHeader>`);

test("the earlier editor's acceptance names the books of the body and leaves the front out", () => {
  const scope = acceptanceScope(EARLIER);
  const accepted = apply(BOOK, scope.acceptance(BOOK, CHANGE));
  assert.equal(
    accepted,
    BOOK.replace("  </teiHeader>", '    <revisionDesc>\n      <change when="2026-12-17" status="approved" who="#editor-E01" target="#b_eins #b_zwei">Abgenommen im Testeditor.</change>\n    </revisionDesc>\n  </teiHeader>'),
  );
  assert.deepEqual(acceptanceScope({ divisions: "div" }).acceptance(BOOK, CHANGE).targets, ["vorrede", "b_eins", "b_zwei"], "by default every outermost division counts");
});

test("read from the first division, a book file is accepted where the record of its first book accepts it", () => {
  const records = withRecords(BOOK, ['<change when="2026-12-01" status="approved" target="#b_eins">x</change>']);
  assert.equal(acceptanceScope(EARLIER).status(records), "approved");
  assert.equal(acceptanceScope({ divisions: "div", inside: "body" }).status(records), "draft", "by default every division must be accepted");
  assert.equal(acceptanceScope(EARLIER).status(withRecords(BOOK, ['<change when="2026-12-01" status="approved" target="#b_zwei">x</change>'])), "", "a record of the second book alone says nothing of the first");
});

test("a withdrawal repeats the targets of the acceptance it withdraws, with the editor and the fixed note", () => {
  const scope = acceptanceScope(EARLIER);
  assert.equal(scope.withdrawalNote, "Abnahme zurückgenommen im Testeditor.");
  assert.equal(scope.withdrawalWho, true);
  const records = withRecords(BOOK, ['<change when="2026-12-01" status="approved" who="#editor-E01" target="#b_eins #b_zwei #b_drei">x</change>']);
  const withdrawn = apply(records, scope.withdrawal(records, { date: "2026-12-18", note: scope.withdrawalNote, who: "editor-E02" }));
  assert.match(withdrawn, /\n {6}<change when="2026-12-18" status="draft" who="#editor-E02" target="#b_eins #b_zwei #b_drei">Abnahme zurückgenommen im Testeditor\.<\/change>\n {4}<\/revisionDesc>/);
  const own = acceptanceScope({ divisions: "div", inside: "body" });
  assert.equal(own.withdrawalNote, null);
  assert.equal(own.withdrawalWho, false);
  assert.match(apply(records, own.withdrawal(records, { date: "2026-12-18", note: "n" })), /<change when="2026-12-18" status="draft" target="#b_eins #b_zwei">n<\/change>/, "by default only the own divisions are withdrawn, without the editor");
});

test("kept per division only in a document assembled through xi:include, the state of an inline file stays in revisionDesc/@status", () => {
  const scope = acceptanceScope(EARLIER);
  assert.equal(scope.divided(BOOK), true);
  assert.equal(scope.divided(INLINE), false);
  const accepted = apply(INLINE, scope.acceptance(INLINE, CHANGE));
  assert.equal(storedStatus(accepted), "approved");
  assert.deepEqual(scope.acceptance(INLINE, CHANGE).targets, []);
  assert.equal(scope.status(accepted), "approved");
  assert.equal(acceptanceScope({ divisions: "div" }).divided(INLINE), true, "by default every document keeps its state per division");
});

test("the first division decides and is withdrawn also where the body cannot be read after it", () => {
  const scope = acceptanceScope(EARLIER);
  const accepted = apply(BOOK, scope.acceptance(BOOK, CHANGE));
  const broken = accepted.replace("<l>Zwei.</l>", "<l>Zwei < drei.</l>");
  assert.equal(scope.status(broken), "approved");
  assert.match(apply(broken, scope.withdrawal(broken, { date: "2026-12-18", note: "n" })), /<change when="2026-12-18" status="draft" target="#b_eins #b_zwei">n<\/change>/);
});

test("only the first body holds divisions, and a book file is one with an xi:include that has an href, read past a fault in its header", () => {
  const scope = acceptanceScope(EARLIER);
  const floating = BOOK.replace('<div xml:id="vorrede"><p>Vorrede.</p></div>', '<floatingText><body><div xml:id="ft"><p>Eingelegt.</p></div></body></floatingText>');
  assert.deepEqual(scope.acceptance(floating, CHANGE).targets, ["ft"], "the body of a floating text in the front comes first, as the earlier editor read it");
  assert.equal(scope.divided(BOOK.replace('<xi:include href="facs.xml"/>', "<xi:include/>")), false);
  assert.equal(scope.divided(BOOK.replace("<title>Zwei Bücher</title>", "<title>Zwei < Bücher</title>")), true);
});

test("a text may claim an acceptance where any status attribute says approved", () => {
  assert.equal(mayClaim('<change status="appro&#x76;ed"/>'), true);
  assert.equal(mayClaim("<change status='draft'/>"), false);
});
