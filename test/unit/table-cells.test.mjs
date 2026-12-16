// TC-EDT-05 for cells: a table in the text view under the roles of the core,
// without any setting of an edition. Each row is a line, its cells stay on
// it apart by a drawn border, an empty cell is a box, and no edit crosses
// the border of a cell.

import "./german.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { withDefaults } from "../../docs/core/js/edition-check.js";
import { crossesCell, textView } from "../../docs/core/js/textview.js";
import { EditorSelection, EditorState, keymap } from "../../docs/core/vendor/codemirror/codemirror.js";
import { TEI_NS, wellFormed } from "./parsers.mjs";

const config = withDefaults({ name: "Test" }).textView;
/** @type {string[]} */
const refusals = [];
const hooks = { openWork: () => [], onRefuse: (/** @type {string} */ m) => refusals.push(m), onPage: () => {}, onMarkKey: () => {} };
const reported = () => new Promise((resolve) => queueMicrotask(() => resolve(refusals.splice(0))));

const TABLE = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="${TEI_NS}">
  <teiHeader><fileDesc><titleStmt><title>Kassabuch</title></titleStmt></fileDesc></teiHeader>
  <text><body>
    <p>Einnahmen im Mai</p>
    <table>
      <row>
        <cell>3. Mai</cell>
        <cell>Holz für den Ofen</cell>
        <cell>12</cell>
      </row>
      <row>
        <cell>9. Mai</cell>
        <cell></cell>
        <cell/>
      </row>
    </table>
  </body></text>
</TEI>
`;

/** @param {string} doc @param {"lines" | "flow"} layout */
function stateWith(doc, layout = "lines") {
  const tv = textView(config, hooks, layout);
  return { tv, state: EditorState.create({ doc, extensions: [tv.extension] }) };
}

/** What the view draws: visible characters and the text of each widget, a border as "|", an empty cell as "[]". @param {EditorState} state @param {ReturnType<typeof textView>} tv */
function drawn(state, tv) {
  const built = /** @type {any} */ (tv.info(state));
  let out = "";
  let at = 0;
  for (const h of built.hidden) {
    out += state.doc.sliceString(at, h.from);
    out += h.shows === "\n" || h.shows === " " ? h.shows : h.shows.includes("│") ? "|" : h.shows === "" ? "[]" : "";
    at = h.to;
  }
  return (out + state.doc.sliceString(at)).split("\n").map((l) => l.trim()).filter(Boolean);
}

for (const layout of /** @type {const} */ (["lines", "flow"])) {
  test(`TC-EDT-05 each row is a line of its own with its cells apart by a border, and empty cells stay visible (${layout})`, () => {
    const { state, tv } = stateWith(TABLE, layout);
    assert.deepEqual(drawn(state, tv), ["Einnahmen im Mai", "3. Mai|Holz für den Ofen|12", "9. Mai|[]|[]"]);
  });
}

test("TC-EDT-05 a line break inside a cell keeps the row on one line", () => {
  const doc = TABLE.replace("Holz für den Ofen", "Holz für\n          <lb/>den Ofen");
  const { state, tv } = stateWith(doc, "lines");
  assert.deepEqual(drawn(state, tv)[1], "3. Mai|Holz für den Ofen|12");
});

test("TC-EDT-05 text in a cell is typed and deleted as elsewhere, and the bytes outside the edit stay", () => {
  const { state } = stateWith(TABLE);
  const at = TABLE.indexOf("Ofen") + 4;
  const typed = state.update({ changes: { from: at, insert: " & Herd" }, userEvent: "input.type" }).state.sliceDoc();
  assert.equal(typed, TABLE.slice(0, at) + " &amp; Herd" + TABLE.slice(at));
  const empty = TABLE.indexOf("<cell></cell>") + "<cell>".length;
  const filled = state.update({ changes: { from: empty, insert: "Kohle" }, userEvent: "input.type" }).state.sliceDoc();
  assert.equal(filled, TABLE.replace("<cell></cell>", "<cell>Kohle</cell>"));
  const gone = state.update({ changes: { from: at - 4, to: at }, userEvent: "delete.selection" }).state.sliceDoc();
  assert.equal(gone, TABLE.replace("den Ofen<", "den <"));
});

test("TC-EDT-05 typing and deleting across the border of two cells are refused with a plain message", async () => {
  const { state } = stateWith(TABLE);
  const from = TABLE.indexOf("Mai</cell>") + 2;
  const to = TABLE.indexOf("Holz") + 2;
  refusals.length = 0;
  assert.equal(state.update({ changes: { from, to, insert: "x" }, userEvent: "input.type" }).state.sliceDoc(), TABLE);
  assert.equal(state.update({ changes: { from, to }, userEvent: "delete.selection" }).state.sliceDoc(), TABLE);
  // Text between two cells would stand in the row and in no cell.
  const between = TABLE.indexOf("</cell>") + "</cell>".length;
  assert.equal(state.update({ changes: { from: between, insert: "x" }, userEvent: "input.type" }).state.sliceDoc(), TABLE);
  // Backspace at the start of a cell would remove the border.
  const start = TABLE.indexOf("Holz");
  const caret = state.update({ selection: EditorSelection.cursor(start) }).state;
  const back = caret.update({ changes: { from: TABLE.indexOf("Mai</cell>") + 3, to: start }, userEvent: "delete.backward" }).state.sliceDoc();
  assert.equal(back, TABLE);
  const messages = /** @type {string[]} */ (await reported());
  assert.equal(messages.length, 4, messages.join(" / "));
  for (const m of messages) assert.match(m, /Hier grenzen zwei Zellen einer Tabellenzeile aneinander/);
});

test("TC-EDT-05 Enter in a cell is refused, because a row stays one line", async () => {
  const { state } = stateWith(TABLE);
  const at = TABLE.indexOf("Ofen");
  const run = /** @type {any} */ (state.facet(keymap).flat().find((b) => b.key === "Enter")).run;
  const from = state.update({ selection: EditorSelection.cursor(at) }).state;
  let next = from;
  run({ state: from, dispatch: (/** @type {any} */ t) => { next = from.update(t).state; } });
  assert.equal(next.sliceDoc(), TABLE);
  assert.deepEqual(await reported(), ["Kein Zeilenumbruch geschrieben: Eine Tabellenzeile bleibt in der Textansicht eine Zeile. Einen Umbruch in einer Zelle schreibt die XML-Ansicht."]);
});

test("TC-EDT-05 a selection inside a cell can be wrapped, one across a border cannot", () => {
  const holz = TABLE.indexOf("Holz");
  assert.equal(crossesCell(TABLE, holz, holz + 4, config), false);
  assert.equal(crossesCell(TABLE, TABLE.indexOf("Mai</cell>"), holz + 4, config), true);
});

test("TC-EDT-05 an edit that passes leaves the table well-formed", () => {
  const { state } = stateWith(TABLE);
  const at = TABLE.indexOf("12<");
  assert.ok(wellFormed(state.update({ changes: { from: at, to: at + 2, insert: "13" }, userEvent: "input.type" }).state.sliceDoc()));
});

/** A document with `rows` as the content of a table. @param {string} rows */
const tableDoc = (rows) => TABLE.replace(/<table>[\s\S]*<\/table>/, `<table>${rows}</table>`);

test("TC-EDT-05 rows written on one line draw like indented ones: empty cells side by side, spaces between cells and line breaks at the edge of a cell", () => {
  for (const layout of /** @type {const} */ (["lines", "flow"])) {
    const one = stateWith(tableDoc("<row><cell>a</cell><cell/><cell/></row><row><cell></cell><cell/></row>"), layout);
    assert.deepEqual(drawn(one.state, one.tv).slice(1), ["a|[]|", "[]|"], layout);
    const spaced = stateWith(tableDoc("<row><cell>a</cell> <cell>b</cell> <!--c--> <cell>c</cell></row>"), layout);
    assert.deepEqual(drawn(spaced.state, spaced.tv).slice(1), ["a|b|c"], layout);
    const edges = stateWith(tableDoc("<row><cell>a</cell><cell>b<lb/></cell></row>\n<row><cell><lb/><lb/>c</cell></row>"), layout);
    assert.deepEqual(drawn(edges.state, edges.tv).slice(1), ["a|b", "c"], layout);
  }
});

test("TC-EDT-05 nothing is written between two cells, also where comments stand between them", async () => {
  const doc = tableDoc("<row><cell>b</cell><!--x--> <!--y--><cell>c</cell></row>");
  const { state } = stateWith(doc);
  const at = doc.indexOf(" <!--y");
  assert.equal(state.update({ changes: { from: at, insert: "X" }, userEvent: "input.type" }).state.sliceDoc(), doc);
  assert.match(String(/** @type {string[]} */ (await reported())[0]), /Hier grenzen zwei Zellen/);
});
