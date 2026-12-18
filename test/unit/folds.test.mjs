// Folded identifiers in the XML view (TC-EDT-18, js/folds.js): attributes the
// edition folds stay hidden and protected against blind deletion unless the
// caret stands in their element, in an element pointing to them, or in a range
// whose extraTargets name their xml:id (such as covering apparatus anchors).

import assert from "node:assert/strict";
import { test } from "node:test";
import { covering, readApparatus } from "../../docs/core/js/apparatus.js";
import { foldedIds } from "../../docs/core/js/folds.js";
import { EditorState } from "../../docs/core/vendor/codemirror/codemirror.js";

const DOC = [
  '<TEI xmlns="http://www.tei-c.org/ns/1.0">',
  "<text><body>",
  '<p><w xml:id="w1" facs="#z1">Before</w> <anchor xml:id="start_1"/><w xml:id="w2" facs="#z2">Inside</w><anchor xml:id="end_1"/> <w xml:id="w3">After</w></p>',
  '<zone xml:id="z1"/><zone xml:id="z2"/>',
  "</body></text>",
  '<standOff><listApp><app from="#start_1" to="#end_1"><note>Note</note></app></listApp></standOff>',
  "</TEI>",
].join("\n");

const SLOT = {
  label: "Notes",
  container: "listApp",
  entry: "app",
  from: "from",
  to: "to",
  anchor: "anchor",
  ids: { start: "start_{key}", end: "end_{key}" },
  texts: [{ label: "Note", element: "note" }],
};

/** The xml:id values currently folded in `state`. @param {ReturnType<typeof foldedIds>} folds @param {EditorState} state */
const foldedXmlIds = (folds, state) =>
  folds
    .foldsFor(state)
    .map((f) => /xml:id:\s*([^,]+)/.exec(f.tip)?.[1])
    .filter(Boolean);

test("TC-EDT-18 extraTargets unfold named elements when the caret enters a covered range and refold them when it leaves", async () => {
  const refusals = /** @type {string[]} */ ([]);
  const extraTargets = (/** @type {EditorState} */ state, /** @type {number} */ pos) => {
    const text = state.doc.toString();
    const model = readApparatus(SLOT, text, text);
    return covering(model, SLOT, pos, pos).flatMap((item) => [item.entry.start, item.entry.end].filter((p) => typeof p === "string"));
  };
  const folds = foldedIds(["xml:id", "facs"], (m) => refusals.push(m), "refused", { extraTargets });
  const at = (/** @type {string} */ needle) => DOC.indexOf(needle) + 1;

  // Outside the covered range (caret inside w1): w1 and its pointer target z1 unfold, while start_1 and end_1 stay folded.
  let state = EditorState.create({ doc: DOC, selection: { anchor: at("Before") }, extensions: [folds.extension] });
  let hidden = foldedXmlIds(folds, state);
  assert.ok(!hidden.includes("w1"), "caret element unfolds");
  assert.ok(!hidden.includes("z1"), "pointer target of caret element unfolds");
  assert.ok(hidden.includes("start_1"), "start anchor stays folded while caret is outside");
  assert.ok(hidden.includes("end_1"), "end anchor stays folded while caret is outside");

  // Guard refuses deleting a folded anchor attribute while the caret is outside the covered range.
  const startIdPos = DOC.indexOf('xml:id="start_1"');
  const blocked = state.update({ changes: { from: startIdPos, to: startIdPos + 6 }, userEvent: "delete.selection" }).state;
  assert.equal(blocked.sliceDoc(), DOC, "folded anchor attribute is protected while caret is away");

  // Move caret onto the covered range (inside w2): w2, its pointer target z2, AND covering anchors start_1 and end_1 unfold.
  state = state.update({ selection: { anchor: at("Inside") } }).state;
  hidden = foldedXmlIds(folds, state);
  assert.ok(!hidden.includes("w2"), "caret element unfolds");
  assert.ok(!hidden.includes("z2"), "pointer target of caret element unfolds");
  assert.ok(!hidden.includes("start_1"), "covering start anchor unfolds");
  assert.ok(!hidden.includes("end_1"), "covering end anchor unfolds");
  assert.ok(hidden.includes("w1"), "previous caret element refolds");
  assert.ok(hidden.includes("z1"), "previous pointer target refolds");

  // While unfolded via extraTargets, editing the anchor attribute is allowed by the guard.
  const allowed = state.update({ changes: { from: startIdPos, to: startIdPos + 16, insert: 'xml:id="start_9"' }, userEvent: "delete.selection" }).state;
  assert.notEqual(allowed.sliceDoc(), DOC, "unfolded anchor attribute can be edited");

  // Move caret away (inside w3): covering anchors refold and are protected again.
  state = state.update({ selection: { anchor: at("After") } }).state;
  hidden = foldedXmlIds(folds, state);
  assert.ok(hidden.includes("start_1"), "start anchor refolds after caret leaves");
  assert.ok(hidden.includes("end_1"), "end anchor refolds after caret leaves");
  const blockedAgain = state.update({ changes: { from: startIdPos, to: startIdPos + 6 }, userEvent: "delete.selection" }).state;
  assert.equal(blockedAgain.sliceDoc(), DOC, "refolded anchor attribute is protected again");

  await new Promise((resolve) => queueMicrotask(resolve));
  assert.deepEqual(refusals, ["refused", "refused"]);
});

test("TC-EDT-18 extraTargets accepts bare xml:id values alongside pointer targets", () => {
  const folds = foldedIds(["xml:id", "facs"], () => {}, "", {
    extraTargets: (_state, pos) => (pos === DOC.indexOf("After") ? ["start_1", "end_1"] : []),
  });
  const state = EditorState.create({ doc: DOC, selection: { anchor: DOC.indexOf("After") }, extensions: [folds.extension] });
  const hidden = foldedXmlIds(folds, state);
  assert.ok(!hidden.includes("start_1"));
  assert.ok(!hidden.includes("end_1"));
  assert.ok(hidden.includes("w1"));
});
