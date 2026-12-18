// TC-EDT-10: front, body and back in the text view when textView.root is "text"
// vs "body". Verifies shownPart, structural container handling (never marks,
// section boundaries protected as walls), rendering and editing in all three
// sections, corpus documents, hostile cases and word-model interaction.

import "./german.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { EditorSelection, EditorState, history, historyKeymap, keymap } from "../../docs/core/vendor/codemirror/codemirror.js";
import { sameLineBreaks } from "../../docs/core/js/editor.js";
import { withDefaults } from "../../docs/core/js/edition-check.js";
import { scan } from "../../docs/core/js/lib/xmlscan.js";
import { isMark, shownPart, textView } from "../../docs/core/js/textview.js";
import { TEI_NS, wellFormed, withDocument } from "./parsers.mjs";

const NS = { t: TEI_NS };
/** @param {string} xml @param {string} expr */
const string = (xml, expr) => withDocument(xml, (doc) => doc.find(expr, NS).map((n) => n.content).join(""));

const DOC = `<TEI xmlns="${TEI_NS}">
  <teiHeader>
    <fileDesc><titleStmt><title>Kopf</title></titleStmt></fileDesc>
  </teiHeader>
  <text>
    <front>
      <div type="preface">
        <p>Vorwort eins</p>
      </div>
    </front>
    <body>
      <p>Haupttext zwei</p>
    </body>
    <back>
      <div type="appendix">
        <p>Nachwort drei</p>
      </div>
    </back>
  </text>
</TEI>
`;

const BASE = withDefaults({ name: "Test" }).textView;
const TEXT_ROOT = { ...BASE, root: "text", otherMarks: true };
const BODY_ROOT = { ...BASE, root: "body", otherMarks: true };

/** @type {string[]} */
const refusals = [];
const hooks = { openWork: () => [], onRefuse: (/** @type {string} */ m) => refusals.push(m), onPage: () => {}, onMarkKey: () => {} };
const reported = () => new Promise((resolve) => queueMicrotask(() => resolve(refusals.splice(0))));

/** @param {string} doc @param {any} config @param {"lines" | "flow"} [layout] */
function stateWith(doc, config = TEXT_ROOT, layout = "lines") {
  const tv = textView(config, hooks, layout);
  return { tv, state: EditorState.create({ doc, extensions: [sameLineBreaks, history(), tv.extension] }) };
}

/** @param {EditorState} state @param {number} from @param {number} to @param {string} insert @param {string} [userEvent] */
const edit = (state, from, to, insert, userEvent = "input.type") =>
  state.update({ selection: EditorSelection.range(from, to) }).state.update({ changes: { from, to, insert }, userEvent }).state;

/** @param {EditorState} state @param {string} key @param {number} at */
function press(state, key, at) {
  const run = /** @type {any} */ (state.facet(keymap).flat().find((b) => b.key === key)).run;
  const from = state.update({ selection: EditorSelection.cursor(at), filter: false }).state;
  let next = from;
  run({ state: from, dispatch: (/** @type {any} */ tr) => { next = from.update(tr).state; } });
  return next;
}

const UNDO = /** @type {(view: any) => boolean} */ (historyKeymap.find((b) => b.key === "Mod-z")?.run);
/** @param {EditorState} state */
function undo(state) {
  let next = state;
  UNDO({ state, dispatch: (/** @type {any} */ tr) => { next = tr.state; } });
  return next;
}

test("TC-EDT-10 shownPart bounds <text> (with front, body, back) under root: text, and only <body> under root: body", () => {
  const s = scan(DOC);
  const full = shownPart(s, TEXT_ROOT);
  assert.ok("from" in full, "why" in full ? full.why : "");
  const slice = DOC.slice(full.from, full.to);
  assert.ok(slice.includes("<front>") && slice.includes("<body>") && slice.includes("<back>"));
  assert.ok(!slice.includes("<teiHeader>"));

  const bodyOnly = shownPart(s, BODY_ROOT);
  assert.ok("from" in bodyOnly);
  const bodySlice = DOC.slice(bodyOnly.from, bodyOnly.to);
  assert.ok(!bodySlice.includes("<front>") && !bodySlice.includes("<back>") && bodySlice.includes("Haupttext zwei"));
});

test("TC-EDT-10 front, body and back render as structural containers (never marks) and all three edit cleanly under root: text", async () => {
  assert.equal(isMark(TEXT_ROOT, "front"), false);
  assert.equal(isMark(TEXT_ROOT, "body"), false);
  assert.equal(isMark(TEXT_ROOT, "back"), false);
  assert.equal(isMark(TEXT_ROOT, "persName"), true);

  const { tv, state } = stateWith(DOC, TEXT_ROOT);
  const built = /** @type {any} */ (tv.info(state));
  assert.ok(built.root);
  assert.deepEqual(built.marks, [], "front, body and back are not collected as marks");
  const drawn = tv.drawn(state);
  assert.ok(drawn.includes("Vorwort eins"));
  assert.ok(drawn.includes("Haupttext zwei"));
  assert.ok(drawn.includes("Nachwort drei"));
  assert.ok(!drawn.includes("Kopf"), "header stays hidden");

  // Typing in front, body and back all succeed, stay well-formed and undo cleanly.
  const fPos = DOC.indexOf("Vorwort eins") + "Vorwort".length;
  const fEdited = edit(state, fPos, fPos, " X");
  assert.equal(string(fEdited.sliceDoc(), "/t:TEI/t:text/t:front/t:div/t:p"), "Vorwort X eins");
  assert.equal(undo(fEdited).sliceDoc(), DOC);

  const bPos = DOC.indexOf("Haupttext zwei") + "Haupttext".length;
  const bEdited = edit(state, bPos, bPos, " Y");
  assert.equal(string(bEdited.sliceDoc(), "/t:TEI/t:text/t:body/t:p"), "Haupttext Y zwei");
  assert.equal(undo(bEdited).sliceDoc(), DOC);

  const kPos = DOC.indexOf("Nachwort drei") + "Nachwort".length;
  const kEdited = edit(state, kPos, kPos, " Z");
  assert.equal(string(kEdited.sliceDoc(), "/t:TEI/t:text/t:back/t:div/t:p"), "Nachwort Z drei");
  assert.equal(undo(kEdited).sliceDoc(), DOC);

  // Deleting and pressing Enter inside front and back work cleanly.
  const fDel = edit(state, DOC.indexOf(" eins"), DOC.indexOf(" eins") + 5, "", "delete.selection");
  assert.equal(string(fDel.sliceDoc(), "/t:TEI/t:text/t:front/t:div/t:p"), "Vorwort");
  const kEnter = press(state, "Enter", kPos);
  assert.ok(wellFormed(kEnter.sliceDoc()));
  assert.ok(kEnter.sliceDoc().includes("<lb/> drei"));

  // Header remains protected.
  refusals.length = 0;
  const hPos = DOC.indexOf("Kopf") + 2;
  assert.equal(edit(state, hPos, hPos, "X").sliceDoc(), DOC);
  assert.equal((await reported()).length, 1);
});

test("TC-EDT-10 section boundaries between front, body and back stay walls (no stray text in <text>, no deletion across boundaries)", async () => {
  // Even without <p> inside front/body/back, section tags form walls.
  const bare = `<TEI xmlns="${TEI_NS}"><teiHeader/><text><front>A</front>\n<body>B</body>\n<back>C</back></text></TEI>\n`;
  const { tv, state } = stateWith(bare, TEXT_ROOT);
  const built = /** @type {any} */ (tv.info(state));
  assert.deepEqual(built.marks, []);

  // Typing at the wall between </front> and <body> lands inside a section, never directly in <text>.
  const wallPos = bare.indexOf("</front>") + "</front>".length;
  const afterWall = edit(state, wallPos, wallPos, "X");
  assert.ok(wellFormed(afterWall.sliceDoc()));
  assert.equal(string(afterWall.sliceDoc(), "/t:TEI/t:text/text()").trim(), "");

  // Deleting across </front>\n<body> is refused naming a tag, not a mark card.
  refusals.length = 0;
  const across = edit(state, bare.indexOf("A"), bare.indexOf("B") + 1, "", "delete.selection");
  assert.equal(across.sliceDoc(), bare);
  const [msg] = /** @type {string[]} */ (await reported());
  assert.match(msg, /<\/front>|<body>/);
});

test("TC-EDT-10 shownPart under root: text handles teiCorpus and rejects header, nested, prefixed or wrong-namespace <text>", () => {
  const corpus = `<teiCorpus xmlns="${TEI_NS}"><teiHeader/><TEI><teiHeader/><text><front><p>F</p></front><body><p>B</p></body><back><p>K</p></back></text></TEI></teiCorpus>\n`;
  const found = shownPart(scan(corpus), TEXT_ROOT);
  assert.ok("from" in found, "why" in found ? found.why : "");
  assert.ok(corpus.slice(found.from, found.to).includes("<front><p>F</p></front>"));

  const inHeader = `<TEI xmlns="${TEI_NS}"><teiHeader><text><p>H</p></text></teiHeader><text><body><p>B</p></body></text></TEI>\n`;
  const hPart = shownPart(scan(inHeader), TEXT_ROOT);
  assert.ok("from" in hPart);
  assert.equal(inHeader.slice(hPart.from, hPart.to), "<body><p>B</p></body>");

  for (const bad of [
    `<TEI xmlns="${TEI_NS}"><teiHeader><text><p>H</p></text></teiHeader></TEI>\n`,
    `<TEI xmlns="${TEI_NS}"><other><text><body><p>X</p></body></text></other></TEI>\n`,
    `<tei:TEI xmlns:tei="${TEI_NS}"><tei:text><tei:body><tei:p>X</tei:p></tei:body></tei:text></tei:TEI>\n`,
    `<TEI xmlns="${TEI_NS}"><text xmlns=""><body><p>X</p></body></text></TEI>\n`,
    `<text><body><p>X</p></body></text>\n`,
    `<TEI xmlns="${TEI_NS}"><teiHeader/><text/></TEI>\n`,
  ]) {
    const res = shownPart(scan(bad), TEXT_ROOT);
    assert.ok("why" in res, `expected refusal for: ${bad}`);
    assert.doesNotMatch(res.why, /<text>[^.]*in[^.]*<text>/i, `must not say <text> inside <text>: ${res.why}`);
  }
});

test("TC-EDT-10 word model works in front, body and back under root: text without joining across sections", () => {
  const wdoc = `<TEI xmlns="${TEI_NS}"><teiHeader/><text><front><w xml:id="w1" lemma="Vor">Vor</w></front><body><w xml:id="w2" lemma="Haupt">Haupt</w></body><back><w xml:id="w3" lemma="Nach">Nach</w></back></text></TEI>\n`;
  const wcfg = { ...TEXT_ROOT, words: { element: "w", readings: ["lemma"] } };
  const { state } = stateWith(wdoc, wcfg, "flow");

  // Typing in front and back keeps @lemma in step.
  const f = wdoc.indexOf(">Vor<") + 4;
  assert.equal(edit(state, f, f, "e").sliceDoc(), wdoc.replace('lemma="Vor">Vor<', 'lemma="Vore">Vore<'));
  const k = wdoc.indexOf(">Nach<") + 5;
  assert.equal(edit(state, k, k, "t").sliceDoc(), wdoc.replace('lemma="Nach">Nach<', 'lemma="Nacht">Nacht<'));

  // Backspace at the start of <body> does not join <w> in <front> with <w> in <body>.
  const bStart = wdoc.indexOf('<w xml:id="w2"');
  const back = state.update({ selection: EditorSelection.cursor(bStart) }).state.update({ changes: { from: bStart - 1, to: bStart }, userEvent: "delete.backward" }).state;
  assert.equal(back.sliceDoc(), wdoc);
});
