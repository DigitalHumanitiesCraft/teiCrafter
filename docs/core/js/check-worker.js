// The checks that follow the text off the main thread, reached through
// js/lib/worker-client.js, which ends this worker when a request exceeds its
// time limit. Requests, each answered with { id, value } or { id, error }:
//   { id, kind: "wellformed", text }       well-formedness and header facts, read by libxml2 (js/wellformed.js)
//   { id, kind: "spots", text, actions }   the open spots the detectors of the edition find
//   { id, kind: "match", text, actions }   what the patterns of the actions say about a selection
// The page runs two instances, one for libxml2 and one for the patterns, so a
// pattern caught in backtracking does not cost the compiled parser and does
// not hold up the well-formedness check. libxml2 is loaded with the first
// request that needs it, so the instance for the patterns never loads it.
//
// The patterns of the action registry are data a person edits under
// "Aktionen"; the detectors that apply them are code of the edition
// (js/source.js), which is why this worker imports it.

import { keptRange, suggests } from "./actions.js";
import { openWorkFor } from "./source.js";
import { openSpots } from "./state.js";
import { readXml, verdictOf } from "./wellformed.js";

/** The detectors of the registry last sent, since most requests repeat it. */
let registry = { key: "", detectors: /** @type {import("./state.js").Detector[]} */ ([]) };

/** @param {number} id @param {string} text @param {import("./actions.js").LoadedAction[]} actions */
function spots(id, text, actions) {
  const key = JSON.stringify(actions);
  if (key !== registry.key) registry = { key, detectors: openWorkFor(actions) };
  // Each detector is named before it runs, so a time-out can say which one it was.
  return openSpots(text, registry.detectors, (d) => self.postMessage({ id, step: d.label }));
}

/**
 * What the menu asks about a selection: the action it suggests, as
 * `suggestedAction` of js/menu.js did, and for every action with a marker
 * the part of the selection that stays when the action wraps it.
 * @param {number} id @param {string} text @param {import("./actions.js").LoadedAction[]} actions
 */
function match(id, text, actions) {
  /** @type {Record<string, [number, number]>} */
  const kept = {};
  /** @type {string | null} */
  let suggested = null;
  for (const a of actions.filter((x) => x.resolves)) {
    self.postMessage({ id, step: a.label });
    kept[a.id] = keptRange(a, text);
    if (suggested === null && (kept[a.id][0] !== 0 || kept[a.id][1] !== text.length)) suggested = a.id;
  }
  for (const a of actions.filter((x) => !x.resolves && x.suggest)) {
    if (suggested !== null) break;
    self.postMessage({ id, step: a.label });
    if (suggests(a, text)) suggested = a.id;
  }
  return { suggested, kept };
}

self.addEventListener("message", async (/** @type {MessageEvent} */ event) => {
  const { id, kind, text, actions } = event.data;
  try {
    const value = kind === "wellformed" ? verdictOf(await readXml(text)) : kind === "spots" ? spots(id, text, actions) : kind === "match" ? match(id, text, actions) : null;
    if (value === null) throw new Error(`Unbekannte Anfrage ${kind}`);
    self.postMessage({ id, value });
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
});
