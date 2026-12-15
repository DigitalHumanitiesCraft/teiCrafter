// Pure working-state functions: acceptance edits on the header variants that
// occur or could occur, and the open-work detectors of the source configuration
// with the action registry.

import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { loadActions } from "../../docs/js/actions.js";
import { openWorkFor } from "../../docs/js/source.js";
import { acceptanceEdits, openSpots, storedStatus, withdrawalEdits, workChangeEdits, workingState } from "../../docs/js/state.js";

const CHANGE = { date: "2026-10-30", note: "ok" };
const APPROVING = '<change when="2026-10-30" status="approved">ok</change>';

/** Applies the edits in the given order, as the editor does. @param {string} text */
function accept(text) {
  let out = text;
  for (const e of acceptanceEdits(text, CHANGE).edits) out = `${out.slice(0, e.from)}${e.insert}${out.slice(e.to)}`;
  return out;
}
const header = (/** @type {string} */ inner) => `<TEI>\n  <teiHeader>\n${inner}  </teiHeader>\n  <text/>\n</TEI>`;

test("acceptance fills an empty revisionDesc", () => {
  assert.equal(
    accept(header('    <revisionDesc status="draft"/>\n')),
    header(`    <revisionDesc status="approved">\n      ${APPROVING}\n    </revisionDesc>\n`),
  );
});

test("acceptance adds the change inside an existing listChange", () => {
  const before = header('    <revisionDesc status="draft">\n      <listChange>\n        <change when="2026-10-01">Import</change>\n      </listChange>\n    </revisionDesc>\n');
  const after = header(`    <revisionDesc status="approved">\n      <listChange>\n        <change when="2026-10-01">Import</change>\n        ${APPROVING}\n      </listChange>\n    </revisionDesc>\n`);
  assert.equal(accept(before), after);
});

test("acceptance adds a revisionDesc when there is none", () => {
  assert.equal(
    accept(header("    <fileDesc/>\n")),
    header(`    <fileDesc/>\n    <revisionDesc status="approved">\n      ${APPROVING}\n    </revisionDesc>\n`),
  );
});

test("acceptance replaces a single-quoted status instead of adding a second one", () => {
  const out = accept(header("    <revisionDesc status='draft'>\n      <change when=\"2026-10-01\">Import</change>\n    </revisionDesc>\n"));
  assert.match(out, /<revisionDesc status='approved'>/, "the value is replaced inside its own quotes");
  assert.equal(out.match(/status=/g)?.length, 2, out);
});

test("acceptance keeps a > inside an attribute value within the tag", () => {
  const out = accept(header('    <revisionDesc n="a>b" status="draft">\n      <change when="2026-10-01">Import</change>\n    </revisionDesc>\n'));
  assert.ok(out.includes('<revisionDesc n="a>b" status="approved">'), out);
  assert.ok(out.includes(`      ${APPROVING}\n    </revisionDesc>`), out);
});

test("acceptance ignores a commented-out revisionDesc", () => {
  const before = header('    <!-- <revisionDesc status="draft"><change>alt</change></revisionDesc> -->\n    <revisionDesc status="draft">\n      <change when="2026-10-01">Import</change>\n    </revisionDesc>\n');
  const out = accept(before);
  assert.ok(out.startsWith(header("").slice(0, 20)) && out.includes('<!-- <revisionDesc status="draft"><change>alt</change></revisionDesc> -->'), out);
  assert.ok(out.includes(`<revisionDesc status="approved">\n      <change when="2026-10-01">Import</change>\n      ${APPROVING}\n    </revisionDesc>`), out);
});

test("acceptance with only a commented-out revisionDesc adds a real one", () => {
  const out = accept(header('    <!-- <revisionDesc status="draft"/> -->\n'));
  assert.ok(out.includes('<!-- <revisionDesc status="draft"/> -->'), out);
  assert.ok(out.includes(`    <revisionDesc status="approved">\n      ${APPROVING}\n    </revisionDesc>\n  </teiHeader>`), out);
});

test("acceptance without a header changes nothing", () => {
  assert.deepEqual(acceptanceEdits("<TEI><text/></TEI>", CHANGE).edits, []);
});

const openWork = openWorkFor(loadActions(JSON.parse(readFileSync(new URL("../../docs/data/actions.json", import.meta.url), "utf8"))));
const kinds = (/** @type {string} */ text) => openSpots(text, openWork).map((s) => `${s.key}:${text.slice(s.from, s.to)}`);
const doc = (/** @type {string} */ body) => `<TEI><teiHeader><title>Briefregister [I] [?]</title></teiHeader><text><body><p>${body}</p></body></text></TEI>`;

test("open work finds the wrap markers as before", () => {
  assert.deepEqual(kinds(doc("ein ~~Wort~~ und Name[?] und {Zusatz}")), ["del:~~Wort~~", "unclear:Name[?]", "add:{Zusatz}"]);
});

test("open work finds a standalone [?] and [?3?], but not one attached to a word twice", () => {
  assert.deepEqual(kinds(doc("<lb/>[?] Kopf [?3?] art[?]")), ["unsure:[?]", "unsure:[?3?]", "unclear:art[?]"]);
});

test("open work finds gaps with and without a length", () => {
  assert.deepEqual(kinds(doc("vor [...] und [...5...] nach")), ["gap:[...]", "gap:[...5...]"]);
});

test("open work finds bracketed HTR remarks", () => {
  assert.deepEqual(kinds(doc("<lb/>[Randnotiz links:] Text <lb/>Stefan Zweig [Unterschrift unleserlich]")), [
    "remark:[Randnotiz links:]",
    "remark:[Unterschrift unleserlich]",
  ]);
});

test("open work leaves supplied letters, numbers, the header and comments alone", () => {
  assert.deepEqual(kinds(doc("G[ro]d Hotel [3500] [I] <!-- [Randnotiz links:] [?] -->")), []);
});

test("acceptance puts a new revisionDesc after content sharing the line of </teiHeader>", () => {
  const out = accept("<TEI><teiHeader><fileDesc/>\n    <profileDesc/></teiHeader><text/></TEI>");
  assert.ok(out.indexOf("<profileDesc/>") < out.indexOf("<revisionDesc"), "revisionDesc stays the last child");
  assert.ok(out.includes(`${APPROVING}`));
  assert.ok(out.includes("</revisionDesc>\n    </teiHeader>"));
});

test("the stored status is read as the editor reads it", () => {
  assert.equal(storedStatus('<revisionDesc status="approved">'), "approved");
  assert.equal(storedStatus("<revisionDesc status='approved'>"), "approved");
  assert.equal(storedStatus('<!-- <revisionDesc status="approved"> --><revisionDesc status="draft">'), "draft");
  assert.equal(storedStatus('<revisionDesc n="a>b" status="approved">'), "approved");
  assert.equal(storedStatus("<TEI/>"), "");
});

test("withdrawing an acceptance sets the status to draft and nothing else", () => {
  const text = '<teiHeader><revisionDesc status="approved"><change/></revisionDesc></teiHeader>';
  let out = text;
  for (const e of withdrawalEdits(text).edits) out = `${out.slice(0, e.from)}${e.insert}${out.slice(e.to)}`;
  assert.equal(out, '<teiHeader><revisionDesc status="draft"><change/></revisionDesc></teiHeader>');
  assert.deepEqual(withdrawalEdits('<revisionDesc status="draft">').edits, []);
  assert.deepEqual(withdrawalEdits("<TEI/>").edits, []);
});

test("open work counts marker syntax that runs over a line break", () => {
  assert.deepEqual(kinds(doc("{~~a raison\n<lb/>de nouvelles~~\n<lb/>~~Kein~~ ok}")), ["stray:{", "stray:~~", "stray:~~", "del:~~Kein~~", "stray:}"]);
  assert.deepEqual(kinds(doc("~~Wort~~ {Zusatz}")), ["del:~~Wort~~", "add:{Zusatz}"], "resolved markers count once");
});

test("marks without their reference or date value are open spots, outside the header", () => {
  const doc = `<TEI><teiHeader><date>1935</date></teiHeader><text><body><p>Herr <persName>Fuchs</persName>, <persName ref="#SZDPER.2188">Reichner</persName>, <orgName ref=" ">Verlag</orgName>, <placeName ref="http://www.geonames.org/2761367">Wien</placeName>, <date when="1935-01-04">4.Januar</date>, <date cert="low">am 10.</date></p></body></text></TEI>`;
  const unlinked = openSpots(doc, openWork).filter((s) => s.key === "unlinked").map((s) => doc.slice(s.from, s.to));
  assert.deepEqual(unlinked, ["Fuchs", "Verlag", "am 10."]);
});

const WORK = { date: "2026-11-06", who: "editor-E01", note: "Bearbeitet." };
const WORKED = '<change when="2026-11-06" who="#editor-E01">Bearbeitet.</change>';
/** Applies the work record edits in the given order. @param {string} text */
function record(text) {
  let out = text;
  for (const e of workChangeEdits(text, WORK).edits) out = `${out.slice(0, e.from)}${e.insert}${out.slice(e.to)}`;
  return out;
}

test("a work record adds a change and leaves the working state as it is", () => {
  assert.equal(
    record(header('    <revisionDesc status="draft">\n      <change when="2026-10-01">x</change>\n    </revisionDesc>\n')),
    header(`    <revisionDesc status="draft">\n      <change when="2026-10-01">x</change>\n      ${WORKED}\n    </revisionDesc>\n`),
  );
});

test("a work record creates a revisionDesc without a status when there is none", () => {
  assert.equal(record(header("    <fileDesc/>\n")), header(`    <fileDesc/>\n    <revisionDesc>\n      ${WORKED}\n    </revisionDesc>\n`));
});

test("a second save on the same day by the same editor adds nothing", () => {
  const once = record(header('    <revisionDesc status="draft"/>\n'));
  assert.equal(record(once), once);
  assert.notEqual(workChangeEdits(once, { ...WORK, who: "editor-E02" }).edits.length, 0);
  assert.notEqual(workChangeEdits(once, { ...WORK, date: "2026-11-07" }).edits.length, 0);
});

test("an acceptance names the pseudonymous editor when one is set", () => {
  let out = header('    <revisionDesc status="draft"/>\n');
  for (const e of acceptanceEdits(out, { ...CHANGE, who: "editor-E01" }).edits) out = `${out.slice(0, e.from)}${e.insert}${out.slice(e.to)}`;
  assert.match(out, /<change when="2026-10-30" status="approved" who="#editor-E01">ok<\/change>/);
});

test("TC-VAL-04 a text whose well-formedness was not checked is never ready or accepted, and the state says what is missing", () => {
  const unknown = { wellFormed: null, valid: true, open: 0, status: "", changedSinceAcceptance: false };
  assert.deepEqual(workingState(unknown), { state: "draft", label: "In Bearbeitung", detail: "Wohlgeformtheit nicht geprüft" });
  assert.deepEqual(workingState({ ...unknown, open: 3 }), { state: "draft", label: "In Bearbeitung", detail: "Wohlgeformtheit nicht geprüft" });
  assert.deepEqual(workingState({ ...unknown, status: "approved" }), { state: "draft", label: "In Bearbeitung", detail: "Wohlgeformtheit nicht geprüft" });
  // A withdrawal that cannot be written keeps the acceptance in the file, whatever the check says.
  assert.equal(workingState({ ...unknown, status: "approved", changedSinceAcceptance: true, withdrawalBlocked: true }).state, "changed");
  assert.equal(workingState({ ...unknown, wellFormed: false }).detail, "nicht wohlgeformt");
});

test("TC-VAL-04 a text whose open spots were not checked is never ready, and the state says what is missing", () => {
  const unknown = { wellFormed: true, valid: true, open: null, status: "", changedSinceAcceptance: false };
  assert.deepEqual(workingState(unknown), { state: "draft", label: "In Bearbeitung", detail: "offene Stellen nicht geprüft" });
  assert.equal(workingState({ ...unknown, open: 0 }).state, "ready");
});

test("TC-VAL-04 a check that is running is named as running, states no count and is never ready, and differs from a check that ended without a result", () => {
  const known = { wellFormed: true, valid: true, open: 0, status: "", changedSinceAcceptance: false };
  assert.deepEqual(workingState({ ...known, wellFormed: "checking" }), { state: "checking", label: "In Bearbeitung", detail: "Wohlgeformtheit wird geprüft" });
  // An edited text claiming an acceptance is in progress while it is checked.
  assert.deepEqual(workingState({ ...known, wellFormed: "checking", status: "approved" }), { state: "checking", label: "In Bearbeitung", detail: "Wohlgeformtheit wird geprüft" });
  // The opened, unedited file keeps the state it records while its first check runs, and names that check.
  assert.deepEqual(workingState({ ...known, wellFormed: "checking", recorded: "approved" }), { state: "checking", label: "Abgenommen", detail: "Wohlgeformtheit wird geprüft" });
  assert.deepEqual(workingState({ ...known, wellFormed: "checking", recorded: "draft" }), { state: "checking", label: "In Bearbeitung", detail: "Wohlgeformtheit wird geprüft" });
  assert.deepEqual(workingState({ ...known, open: "checking" }), { state: "checking", label: "In Bearbeitung", detail: "offene Stellen werden geprüft" });
  assert.equal(workingState({ ...known, wellFormed: false, open: "checking" }).detail, "nicht wohlgeformt");
  assert.equal(workingState({ ...known, wellFormed: null }).detail, "Wohlgeformtheit nicht geprüft");
  assert.equal(workingState({ ...known, open: null }).detail, "offene Stellen nicht geprüft");
});

test("TC-VAL-04 the open spots name each detector before it runs, so a check that is ended can say which one it was", () => {
  /** @type {string[]} */
  const order = [];
  const detector = (/** @type {string} */ key) => ({ key, label: `Detektor ${key}`, find: () => (order.push(`find ${key}`), []) });
  openSpots("<TEI><text><body><p>a</p></body></text></TEI>", [detector("a"), detector("b")], (d) => order.push(`step ${d.label}`));
  assert.deepEqual(order, ["step Detektor a", "find a", "step Detektor b", "find b"]);
});
