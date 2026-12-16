// The open spots between two answers of the check worker: they follow the
// edits of the example letter, and an edit itself takes no step per spot, so
// a key press costs the same in a document with many open spots.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { EditorState } from "../../docs/core/vendor/codemirror/codemirror.js";
import { loadActions } from "../../docs/core/js/actions.js";
import { openWorkFor } from "../../docs/core/js/openwork.js";
import source from "../editions/szd/edition/edition.js";
import { openSpotsField, openSpotsIn, setOpenSpots } from "../../docs/core/js/spots.js";
import { openSpots } from "../../docs/core/js/state.js";

const LETTER = readFileSync(new URL("../editions/szd/data/o_szd.1222.tei.xml", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const openWork = openWorkFor(loadActions(JSON.parse(readFileSync(new URL("../editions/szd/edition/actions.json", import.meta.url), "utf8"))), source.openWork);
const found = (/** @type {string} */ text) => openSpots(text, openWork);
const texts = (/** @type {EditorState} */ state) => openSpotsIn(state).map((s) => `${s.key}:${state.doc.sliceString(s.from, s.to)}`);

/** A state of the letter that holds the spots a worker found for it. @param {{ from: number, to: number, key: string }[]} spots */
const stateWith = (spots) => EditorState.create({ doc: LETTER, extensions: [openSpotsField] }).update({ effects: setOpenSpots.of(spots) }).state;

test("the open spots of an answer follow an edit before them, and the texts they cover stay the same", () => {
  const spots = found(LETTER);
  assert.ok(spots.length >= 5, "the letter no longer holds the open spots the test follows");
  const before = stateWith(spots);
  const at = LETTER.indexOf("Liebe Frau Meingast!");
  assert.ok(spots.some((s) => s.from > at) && at > 0);
  const after = before.update({ changes: { from: at, insert: "abc" } }).state;
  assert.deepEqual(texts(after), texts(before));
  // What the patterns find in the edited text is what followed the edit.
  assert.deepEqual(openSpotsIn(after), found(after.doc.toString()));
});

test("a spot whose text an edit removed is gone, and the others stay", () => {
  const spots = found(LETTER);
  const state = stateWith(spots);
  // An addition that no other open spot touches.
  const index = spots.findIndex((s) => LETTER.slice(s.from, s.to) === "{sende ich selbst}");
  assert.ok(index >= 0, "the letter no longer holds the addition the test removes");
  const gone = spots[index];
  const after = state.update({ changes: { from: gone.from, to: gone.to } }).state;
  assert.deepEqual(texts(after), texts(state).filter((_, i) => i !== index));
});

test("several edits in a row are followed as one, and a new answer replaces what followed", () => {
  const spots = found(LETTER);
  let state = stateWith(spots);
  const at = LETTER.indexOf("Liebe Frau Meingast!");
  for (const letter of "abc") state = state.update({ changes: { from: at, insert: letter } }).state;
  state = state.update({ changes: { from: at, to: at + 2 } }).state;
  assert.deepEqual(openSpotsIn(state), found(state.doc.toString()));
  const answer = [{ from: 3, to: 5, key: "unclear" }];
  assert.deepEqual(openSpotsIn(state.update({ effects: setOpenSpots.of(answer) }).state), answer);
});

test("an edit reads no spot: the positions are worked out when somebody asks for them", () => {
  let reads = 0;
  // Spots that count each reading of their position, as following them needs it.
  const counted = found(LETTER).map((s) => ({
    key: s.key,
    to: s.to,
    get from() {
      reads++;
      return s.from;
    },
  }));
  let state = stateWith(counted);
  reads = 0;
  const at = LETTER.indexOf("Liebe Frau Meingast!");
  for (const letter of "abcdef") state = state.update({ changes: { from: at, insert: letter } }).state;
  assert.equal(reads, 0, "typing read the spots");
  assert.equal(openSpotsIn(state).length, counted.length);
  assert.ok(reads > 0);
  // A second reader of the same state gets the same list without working it out again.
  const once = reads;
  assert.equal(openSpotsIn(state), openSpotsIn(state));
  assert.equal(reads, once);
});
