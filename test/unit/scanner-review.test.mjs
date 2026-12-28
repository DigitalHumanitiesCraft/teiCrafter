// The callers of the scanner after review: a function that cannot determine
// its place writes nothing and returns the reason, in German, naming the line
// from which the text cannot be read. Readers that only feed the display stay
// tolerant. Each test names the point of the review it answers.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as actions from "../../docs/core/js/actions.js";
import { sameLineBreaks } from "../../docs/core/js/editor.js";
import * as escape from "../../docs/core/js/lib/escape.js";
import * as menu from "../../docs/core/js/menu.js";
import * as proposals from "../../docs/core/js/proposals.js";
import source from "../editions/szd/edition/edition.js";
import * as state from "../../docs/core/js/state.js";
import { attributeOf, textView } from "../../docs/core/js/textview.js";
import { EditorState, history } from "../../docs/core/vendor/codemirror/codemirror.js";
import { withDocument } from "./parsers.mjs";

const LETTER = readFileSync(new URL("../editions/szd/data/o_szd.1222.tei.xml", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const ROLES = [{ id: "producer", xml: '<respStmt xml:id="producer"/>' }, { id: "reviewer", xml: '<respStmt xml:id="reviewer"/>' }];
const WORK = { date: "2026-12-15", who: "editor-E01", note: "Bearbeitet." };
/** Line of an offset, counted from 1. @param {string} text @param {number} at */
const lineOf = (text, at) => text.slice(0, at).split("\n").length;
/** @param {string} text @param {{ from: number, to: number, insert: string }[]} edits */
const apply = (text, edits) => [...edits].sort((a, b) => b.from - a.from).reduce((out, e) => out.slice(0, e.from) + e.insert + out.slice(e.to), text);

const accepted = LETTER.replace("  </teiHeader>", '    <revisionDesc status="approved">\n      <change when="2026-10-30" status="approved">ok</change>\n    </revisionDesc>\n  </teiHeader>');
const strayInTitle = accepted.replace("</title>", " a < b</title>");
const strayInBody = LETTER.replace("Liebe Frau Meingast!", "Liebe Frau Meingast! a < b");

test("1: a withdrawal that cannot be placed writes nothing and names the line", () => {
  assert.equal(state.storedStatus(accepted), "approved");
  const { edits, reason } = state.withdrawalEdits(strayInTitle);
  assert.deepEqual(edits, []);
  assert.equal(reason, `Der Text lässt sich ab Zeile ${lineOf(strayInTitle, strayInTitle.indexOf(" < b") + 1)} nicht eindeutig lesen`);
  const deleted = accepted.replace("</title>", "");
  assert.match(state.withdrawalEdits(deleted).reason, /^Der Text lässt sich ab Zeile \d+ nicht eindeutig lesen$/);
  const fine = state.withdrawalEdits(accepted);
  assert.equal(fine.reason, "");
  withDocument(apply(accepted, fine.edits), (doc) => assert.equal(doc.get("//*[local-name()='revisionDesc']/@status")?.content, "draft"));
});

test("1: the working state shows an acceptance whose withdrawal cannot be written as still accepted", () => {
  const facts = state.workingState({ wellFormed: false, valid: false, open: 0, status: "approved", changedSinceAcceptance: true, withdrawalBlocked: true });
  assert.deepEqual(facts, { state: "changed", label: "Abgenommen", detail: "seither geändert, die Rücknahme lässt sich nicht schreiben" });
  assert.equal(state.workingState({ wellFormed: false, valid: false, open: 0, status: "approved", changedSinceAcceptance: true }).state, "error");
});

test("2: a stray < in the body does not block the work record, and a declaration that cannot be checked names the line", () => {
  const work = state.workChangeEdits(strayInBody, WORK);
  assert.equal(work.reason, "");
  assert.equal(work.edits.length, 1);
  assert.ok(work.edits[0].from < strayInBody.indexOf(" < b"), "the record lies in the header");
  const declared = proposals.declarationEdits(strayInBody, ROLES);
  assert.deepEqual(declared.edits, []);
  assert.equal(declared.reason, `Der Text lässt sich ab Zeile ${lineOf(strayInBody, strayInBody.indexOf(" < b") + 1)} nicht eindeutig lesen`);
  assert.equal(proposals.declarationEdits(LETTER, ROLES).reason, "");
  assert.equal(proposals.declarationEdits(LETTER, ROLES).edits.length, 1);
});

test("2: header edits that cannot be placed write nothing and say why", () => {
  const before = LETTER.replace("<teiHeader", "<!-- open <teiHeader").replace(/<revisionDesc[\s\S]*?<\/revisionDesc>/, "");
  assert.match(state.workChangeEdits(before, WORK).reason, /^Der Text lässt sich ab Zeile \d+ nicht eindeutig lesen$/);
  assert.deepEqual(state.workChangeEdits(before, WORK).edits, []);
  assert.equal(state.acceptanceEdits("<TEI><text/></TEI>", { date: "2026-10-30", note: "ok" }).reason, "Das Dokument hat keinen teiHeader, in dem der Eintrag stehen könnte");
  assert.equal(proposals.declarationEdits("<TEI><teiHeader><fileDesc/></teiHeader></TEI>", ROLES).reason, "Das Dokument hat kein titleStmt im teiHeader, in dem die Rollen stehen könnten");
  const once = apply(LETTER, state.workChangeEdits(LETTER, WORK).edits);
  assert.deepEqual(state.workChangeEdits(once, WORK), { edits: [], reason: "" }, "a recorded day adds nothing");
});

const H = "<TEI><teiHeader><fileDesc><titleStmt><title>T</title></titleStmt></fileDesc></teiHeader>";
const ACTIONS = [{ element: "persName", attributes: [{ name: "ref" }] }];
/** @param {string} text @param {string[]} words */
const propose = (text, words) => proposals.readProposals({ proposals: words.map((w, i) => ({ id: `p${i}`, text: w, element: "persName" })) }, text, { documentId: "", actions: ACTIONS });

test("3: a passage counts from the start tag of the first body, in a group and in back as well", () => {
  assert.deepEqual(propose(`${H}<text><group><text><body><p>Anna</p></body></text><text><body><p>Berta</p></body></text></group></text></TEI>`, ["Anna", "Berta"]).placed.map((p) => p.text), ["Anna", "Berta"]);
  assert.deepEqual(propose(`${H}<text><body><p>Anna</p></body><back><p>Berta</p></back></text></TEI>`, ["Anna", "Berta"]).placed.map((p) => p.text), ["Anna", "Berta"]);
  const header = propose("<TEI><teiHeader><fileDesc><titleStmt><title>Anna</title></titleStmt></fileDesc></teiHeader><text><body><p>Anna</p></body></text></TEI>", ["Anna"]);
  assert.deepEqual([header.placed.map((p) => p.text), header.stale], [["Anna"], []], "a word of the header is no occurrence, the one in the body is");
});

test("3: a stray < in the body keeps the proposals before it, and those after it are refused with the line", () => {
  const text = `${H}\n<text><body><p>Anna</p>\n<p>Berta a < b</p>\n<p>Clara</p></body></text></TEI>`;
  const read = propose(text, ["Anna", "Berta", "Clara"]);
  assert.deepEqual(read.placed.map((p) => p.text), ["Anna", "Berta"]);
  assert.deepEqual(read.stale, []);
  assert.deepEqual(read.refused, [{ id: "p2", why: "Der Text lässt sich ab Zeile 3 nicht eindeutig lesen" }]);
});

test("4: text escaping leaves a carriage return alone, so a pasted CRLF keeps its line ends", () => {
  assert.equal(escape.escapeText("a\r\nb<"), "a\r\nb&lt;");
  const hooks = { openWork: () => [], onRefuse: () => {}, onPage: () => {}, onMarkKey: () => {} };
  const tv = textView(source.textView, hooks, "lines");
  const start = EditorState.create({ doc: LETTER, extensions: [EditorState.lineSeparator.of("\n"), sameLineBreaks, history(), tv.extension] });
  const at = LETTER.indexOf("Liebe Frau") + 5;
  const out = start.update({ changes: { from: at, insert: start.toText("X\r\nY") }, userEvent: "input.paste" }).state.sliceDoc();
  assert.ok(!out.includes("&#13;"), out.slice(at, at + 20));
});

const FORBIDDEN = ["\u0000", "\u0001", "\u0008", "\u000B", "\u000C", "\u000E", "\u001F", "￾", "￿", "\uD800", "a\uDC00b", "\uDBFF"];

test("5: a value with a character XML forbids cannot be written, and the reason names it", () => {
  for (const v of FORBIDDEN) assert.match(escape.forbiddenCharacter?.(v) ?? "", /^U\+[0-9A-F]{4}$/, JSON.stringify(v));
  for (const v of ["\t\n\r", "\u0085 ", "\u{1F600}", "�", "plain"]) assert.equal(escape.forbiddenCharacter?.(v), "", JSON.stringify(v));
  assert.equal(escape.forbiddenCharacter?.("a\u0001"), "U+0001");
  assert.equal(escape.forbiddenCharacter?.("a\uDC00"), "U+DC00");
  const set = actions.withAttributes("<persName>", { ref: "a\u0001" });
  assert.equal(set.tag, null);
  assert.equal(set.reason, "@ref enthält das in XML unzulässige Zeichen U+0001");
  assert.throws(() => actions.wrap(/** @type {any} */ ({ element: "persName" }), "x", { ref: "￾" }), /^Error: @ref enthält das in XML unzulässige Zeichen U\+FFFE$/);
});

test("6: attribute values reach the dialogs decoded, and an unchanged value keeps its bytes", () => {
  assert.equal(escape.decodeValue?.("19&#48;0 &#x41;&amp;&lt;&gt;&quot;&apos; &unknown; &#xD800;"), `1900 A&<>"' &unknown; &#xD800;`);
  for (const raw of ["a&#9;b", "a\tb\nc", "x&#x10FFFF;&#38;amp;", "&lt;&#60;&#x3c;", "1  2"]) {
    withDocument(`<p n="${raw}"/>`, (doc) => assert.equal(escape.decodeValue?.(raw), doc.root.attr("n")?.value, `libxml2 reads ${JSON.stringify(raw)} so`));
  }
  assert.equal(attributeOf(` when="19&#48;0" cert='low'`, "when"), "1900");
  const tag = `<date when="19&#48;0" cert='low'>`;
  assert.deepEqual(actions.withAttributes(tag, { when: "1900", cert: "low" }), { tag, reason: "" });
  assert.deepEqual(actions.withAttributes(tag, { when: "1901", cert: "low" }), { tag: `<date when="1901" cert='low'>`, reason: "" });
});

test("7: open spots stay while a tag is half typed in the XML view", () => {
  const detectors = [{ key: "k", label: "k", find: (/** @type {string} */ t) => [...t.matchAll(/\[\?\]|~~/g)].map((m) => ({ from: m.index ?? 0, to: (m.index ?? 0) + m[0].length })) }];
  const p = LETTER.indexOf("<p", LETTER.indexOf("<body"));
  const typing = `${LETTER.slice(0, p)}<persName ${LETTER.slice(p)}`;
  assert.ok(state.openSpots(LETTER, detectors).length > 0);
  assert.equal(state.openSpots(typing, detectors).length, state.openSpots(LETTER, detectors).length);
});

test("8: a selection after an unreadable place is refused with its line, not as markup", () => {
  const text = "<TEI><text><body>\n<p>Anna <!-- c --> Berta</p>\n<p>a < b</p>\n<p>Clara</p></body></text></TEI>";
  const problem = (/** @type {string} */ word, length = word.length) => menu.selectionProblem?.(text, text.indexOf(word), text.indexOf(word) + length, { only: ["lb"] });
  assert.equal(problem("Anna"), "");
  assert.equal(problem("Anna", 20), "restricted");
  assert.equal(problem("Clara"), "Der Text lässt sich ab Zeile 3 nicht eindeutig lesen");
  assert.equal(menu.selectionProblem?.(text, 5, 5, { only: ["lb"] }), "empty");
  const ref = "<p>a &amp; b</p>";
  assert.equal(menu.selectionProblem?.(ref, ref.indexOf("amp"), ref.indexOf(" b"), { only: ["lb"] }), "markup", "a cut character reference");
});

test("9: the callers run in linear time on a hostile string", () => {
  const big = `<TEI><teiHeader><fileDesc><titleStmt><title>T</title></titleStmt></fileDesc></teiHeader><text><body>${"<p n='1'>a <lb/>b</p>".repeat(60000)}</body></text></TEI>`;
  for (const run of [
    () => proposals.declarationEdits(big, ROLES),
    () => state.workChangeEdits(big, WORK),
    () => state.withdrawalEdits(big),
    () => menu.selectionProblem?.(big, big.length - 40, big.length - 35, { only: ["lb"] }),
    () => actions.withAttributes(`<p${' a="x"'.repeat(1)}${" ".repeat(400000)}>`, { a: "y" }),
  ]) {
    const started = performance.now();
    run();
    assert.ok(performance.now() - started < 2000, String(run));
  }
});
