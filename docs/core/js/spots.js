// The open spots of the document as the check worker last found them. The
// patterns that find them run in the worker, so between two answers the
// positions follow the edits here. An edit only notes its changes; the
// positions are worked out when somebody reads them, so a key press costs
// the same in a document with many open spots.

import { StateEffect, StateField } from "../vendor/codemirror/codemirror.js";

/** @typedef {{ from: number, to: number, key: string, id?: string }} Spot `id` names the proposal of a spot that is one */
/**
 * @typedef {{ found: Spot[], changes: import("../vendor/codemirror/codemirror.js").ChangeSet | null, now: Spot[] | null }} Followed
 *   The spots of the last answer, the edits since then as one change, and
 *   the spots in the present text once a reader has asked for them.
 */

/** Replaces the open spots with those of an answer for the current text. */
export const setOpenSpots = StateEffect.define();

export const openSpotsField = StateField.define({
  create: () => /** @type {Followed} */ ({ found: [], changes: null, now: null }),
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setOpenSpots)) return /** @type {Followed} */ ({ found: e.value, changes: null, now: null });
    if (!tr.docChanged || !value.found.length) return value;
    return { found: value.found, changes: value.changes ? value.changes.compose(tr.changes) : tr.changes, now: null };
  },
});

/**
 * The open spots in the text of a state, in document order.
 * @param {import("../vendor/codemirror/codemirror.js").EditorState} state
 * @returns {Spot[]}
 */
export function openSpotsIn(state) {
  const value = state.field(openSpotsField);
  const { changes } = value;
  if (!changes) return value.found;
  // A spot whose text an edit removed is gone; the next answer settles the rest.
  value.now ??= value.found.flatMap((s) => {
    const from = changes.mapPos(s.from, 1);
    const to = changes.mapPos(s.to, -1);
    return to > from ? [{ key: s.key, from, to }] : [];
  });
  return value.now;
}
