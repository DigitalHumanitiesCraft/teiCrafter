// The checks that follow the text off the main thread, reached through
// js/lib/worker-client.js, which ends this worker when a request exceeds its
// time limit. Requests, each answered with { id, value } or { id, error }:
//   { id, kind: "wellformed", text }       well-formedness and header facts, read by libxml2 (js/wellformed.js)
//   { id, kind: "spots", text, actions, rules }   the open spots the markers of the actions and the open-work rules of the edition find
//   { id, kind: "match", text, actions }   what the patterns of the actions say about a selection
// The page runs two instances, one for libxml2 and one for the patterns, so a
// pattern caught in backtracking does not cost the compiled parser and does
// not hold up the well-formedness check. libxml2 is loaded with the first
// request that needs it, so the instance for the patterns never loads it.
//
// The patterns of the action registry are data a person edits under
// "Aktionen", and the open-work rules of the edition arrive as data in the
// request, so this worker never loads the edition.

import { keptRange, suggests } from "./actions.js";
import { openWorkFor } from "./openwork.js";
import { openSpots } from "./state.js";
import { readXml, verdictOf } from "./wellformed.js";
import { t, takeLabels } from "./labels.js";

/** The detectors of the registry and rules last sent, since most requests repeat them. */
let registry = { key: "", detectors: /** @type {import("./state.js").Detector[]} */ ([]) };

/** @param {number} id @param {string} text @param {import("./actions.js").LoadedAction[]} actions @param {import("./openwork.js").OpenWorkRules} rules */
function spots(id, text, actions, rules) {
  const key = JSON.stringify([actions, rules]);
  if (key !== registry.key) registry = { key, detectors: openWorkFor(actions, rules) };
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
  const { id, kind, text, actions, rules } = event.data;
  takeLabels(event.data.labels);
  try {
    const value = kind === "wellformed" ? verdictOf(await readXml(text)) : kind === "spots" ? spots(id, text, actions, rules) : kind === "match" ? match(id, text, actions) : null;
    if (value === null) throw new Error(t("worker.unknown", { kind }));
    self.postMessage({ id, value });
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
});
