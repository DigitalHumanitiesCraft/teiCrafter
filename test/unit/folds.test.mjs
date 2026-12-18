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

test("TC-EDT-18 scrolling over a large document caches caretContext and reads strictly under 32 KiB per visible range", () => {
  const body = Array.from({ length: 4000 }, (_, i) => `<w xml:id="w${i}" facs="#z${i}">word${i}</w>`).join("\n");
  const large = `<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body>\n${body}\n</body></text></TEI>`;
  assert.ok(large.length > 150_000, "fixture exceeds 150 KiB");

  let extraCalls = 0;
  const folds = foldedIds(["xml:id", "facs"], () => {}, "", {
    extraTargets: () => {
      extraCalls++;
      return ["w1"];
    },
  });
  const state = EditorState.create({ doc: large, selection: { anchor: 80 }, extensions: [folds.extension] });

  // First read populates caretContext (1 extraTargets call).
  folds.foldsFor(state, 50_000, 54_000);
  assert.equal(extraCalls, 1);

  // Instrument state.doc.sliceString to measure exact characters read during simulated viewport scrolls.
  let slicedChars = 0;
  const origSlice = state.doc.sliceString.bind(state.doc);
  /** @type {any} */ (state.doc).sliceString = (/** @type {number} */ from, /** @type {number} */ to, /** @type {string} */ sep) => {
    const out = origSlice(from, to, sep);
    slicedChars += out.length;
    return out;
  };

  for (const offset of [60_000, 90_000, 120_000]) {
    slicedChars = 0;
    const found = folds.foldsFor(state, offset, offset + 4000);
    assert.ok(found.length > 0, "folds are computed in the visible range");
    assert.equal(extraCalls, 1, "extraTargets is not re-run when doc, caret and companions stay unchanged");
    assert.ok(slicedChars < 32_768, `scroll read ${slicedChars} chars (must stay < 32 KiB)`);
    assert.ok(slicedChars <= 4000 + 2 * 2048, `scroll read ${slicedChars} chars (clamped to MARGIN = 2048)`);
  }

  // Moving the caret invalidates the cached caretContext.
  const moved = state.update({ selection: { anchor: 60_020 } }).state;
  folds.foldsFor(moved, 60_000, 64_000);
  assert.equal(extraCalls, 2);
});

test("TC-EDT-18 foldsIn and guard catch a narrow deletion across a folded xml:id in a 4 KiB start tag", async () => {
  const refusals = /** @type {string[]} */ ([]);
  const padAttr = ` data-pad="${"x".repeat(4096)}"`;
  const trailing = Array.from({ length: 120 }, (_, i) => `<w xml:id="t${i}">word${i}</w>`).join("\n");
  const doc = `<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p><w xml:id="w0">Caret</w> <w xml:id="w_big"${padAttr}>Big</w></p><p>${trailing}</p></body></text></TEI>`;
  const folds = foldedIds(["xml:id", "facs"], (m) => refusals.push(m), "refused");
  const state = EditorState.create({ doc, selection: { anchor: doc.indexOf("Caret") + 1 }, extensions: [folds.extension] });

  const idPos = doc.indexOf('xml:id="w_big"');
  const found = folds.foldsFor(state, idPos, idPos + 6);
  assert.equal(found.length, 1, "foldsIn extends forward to read the 4 KiB start tag");
  assert.match(found[0].tip, /xml:id:\s*w_big/);

  const blocked = state.update({ changes: { from: idPos, to: idPos + 6 }, userEvent: "delete.selection" }).state;
  assert.equal(blocked.sliceDoc(), doc, "guard refuses narrow deletion across folded xml:id in 4 KiB start tag");
  await new Promise((resolve) => queueMicrotask(resolve));
  assert.deepEqual(refusals, ["refused"]);
});

test("TC-EDT-18 caretContext reads within MARGIN when caret is inside a nearby tag and falls back to REACH for wide containers", () => {
  const words = Array.from({ length: 1500 }, (_, i) => `<w xml:id="w${i}" facs="#z${i}">word${i}</w>`).join("\n");
  const wide = `<div xml:id="wide_div">${" ".repeat(4000)}<w xml:id="in_wide">inner</w></div>`;
  const large = `<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body>\n${words}\n${wide}\n</body></text></TEI>`;
  const folds = foldedIds(["xml:id", "facs"], () => {}, "");

  const nearPos = large.indexOf(">word1200<") + 2;
  const nearState = EditorState.create({ doc: large, selection: { anchor: nearPos }, extensions: [folds.extension] });
  let sliced = 0;
  const origNear = nearState.doc.sliceString.bind(nearState.doc);
  /** @type {any} */ (nearState.doc).sliceString = (/** @type {number} */ a, /** @type {number} */ b, /** @type {string} */ sep) => {
    const out = origNear(a, b, sep);
    sliced += out.length;
    return out;
  };
  folds.foldsFor(nearState, nearPos - 100, nearPos + 100);
  assert.ok(sliced < 12_000, `nearby caretContext + foldsIn read ${sliced} chars (must stay within MARGIN, not 64 KiB REACH)`);

  // Caret in the 4000-space gap inside wide_div (after MARGIN from <div) must still unfold wide_div via REACH fallback.
  const wideGap = large.indexOf('xml:id="wide_div"') + 3000;
  const wideState = EditorState.create({ doc: large, selection: { anchor: wideGap }, extensions: [folds.extension] });
  const divPos = large.indexOf('<div xml:id="wide_div"');
  const foldedInDiv = folds.foldsFor(wideState, divPos, divPos + 30);
  assert.equal(foldedInDiv.length, 0, "wide_div stays unfolded when caret is 3000 chars inside it");
});
