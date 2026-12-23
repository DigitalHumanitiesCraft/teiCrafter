// The checks that follow the text off the main thread, reached through
// js/lib/worker-client.js, which ends this worker when a request exceeds its
// time limit. Requests, each answered with { id, value } or { id, error }:
//   { id, kind: "open", version, text, check?, spots?, ... }  sets the worker copy of the open document (and optionally runs check, spots or places)
//   { id, kind: "edit", fromVersion?, version, changes }      applies Array<[fromA, toA, insert]> to the worker copy
//   { id, kind: "check", version?, hasExternal?, acceptance? } checks conflict markers, well-formedness, scope status and TEI references on the worker copy;
//     a well-formed text is said first, as { id, part: { state: "ok" } }, since the references of a large text take as long again
//   { id, kind: "places", version?, view, points }              the places of findings in the manuscript, as the text view labels them
//   { id, kind: "links", version?, text?, question }         the elements that may be links into a register, with their text (js/linkhistory.js)
//   { id, kind: "wellformed", text }                          direct well-formedness and header facts for a supplied text (companions, tests)
//   { id, kind: "spots", version?, text?, actions, rules }    the open spots the markers of the actions and the open-work rules find
//   { id, kind: "entries", entries }                         keeps the file of the comments, as the worker copy keeps the document
//   { id, kind: "comments", version?, kept?, request }        the comments and open notes of the texts in the request (js/comments.js), or with
//     `version` those of the worker copy, whose comments stand in the file kept (`kept`), else in the document or nowhere
//   { id, kind: "match", text, actions }                      what the patterns of the actions say about a selection
// The page runs two instances, one for libxml2 and one for the patterns (only
// spawned when open-work detectors exist), so a pattern caught in backtracking
// does not cost the compiled parser and does not hold up the well-formedness
// check. libxml2 is loaded with the first request that needs it, so the
// instance for the patterns never loads it.

import { keptRange, suggests } from "./actions.js";
import { readComments } from "./comments.js";
import { conflictMarkers } from "./diff.js";
import { t, takeLabels } from "./labels.js";
import { linkElements } from "./linkhistory.js";
import { manuscriptPlaces } from "./manuscript.js";
import { openWorkFor } from "./openwork.js";
import { acceptanceScope } from "./scope.js";
import { openSpots } from "./state.js";
import { referenceProblems, scanReferences } from "./tei.js";
import { readXml, verdictOf } from "./wellformed.js";

/** The detectors of the registry and rules last sent, since most requests repeat them. */
let registry = { key: "", detectors: /** @type {import("./state.js").Detector[]} */ ([]) };
/** Cached acceptance scope for the edition slot, since most requests repeat it. */
let scopeCache = { key: "", scope: /** @type {import("./scope.js").Scope | null} */ (null) };
/** Persistent copy of the open document maintained via open/edit messages. @type {string | null} */
let current = null;
/** The file of the comments beside the open document. @type {string | null} */
let currentEntries = null;
/** Version counter matching the main thread's sync state. */
let currentVersion = -1;

/**
 * Applies sorted, non-overlapping document-A edits `Array<[fromA, toA, insert]>`
 * to `text` in a single pass.
 * @param {string} text
 * @param {[number, number, string][]} changes
 * @returns {string}
 */
export function applyChanges(text, changes) {
  if (!changes.length) return text;
  let out = "";
  let pos = 0;
  for (const [fromA, toA, insert] of changes) {
    out += text.slice(pos, fromA) + insert;
    pos = toA;
  }
  return out + text.slice(pos);
}

/** @param {number} id @param {string} step */
function reportStep(id, step) {
  if (typeof self !== "undefined" && typeof self.postMessage === "function") self.postMessage({ id, step });
}

/** @param {number} id @param {unknown} part */
function reportPart(id, part) {
  if (typeof self !== "undefined" && typeof self.postMessage === "function") self.postMessage({ id, part });
}

/**
 * Full check of a document off the main thread: Git conflict markers,
 * libxml2 well-formedness and header facts, acceptance scope status and TEI
 * reference scan.
 * @param {string} text
 * @param {{ hasExternal?: boolean, acceptance?: any }} [options]
 * @param {(part: { state: "ok" }) => void} [first] told that the text is well-formed before its references are read
 */
export async function checkText(text, { hasExternal = false, acceptance = null } = {}, first = () => {}) {
  const conflicts = conflictMarkers(text);
  if (conflicts.length) return { state: "conflicts", conflicts };
  const verdict = verdictOf(await readXml(text));
  if (verdict.state !== "ok") return { ...verdict, conflicts: [] };
  first({ state: "ok" });
  let scopeStatus = verdict.facts.status;
  if (acceptance) {
    const key = JSON.stringify(acceptance);
    if (key !== scopeCache.key) scopeCache = { key, scope: acceptanceScope(acceptance) };
    if (scopeCache.scope && scopeCache.scope.divided(text)) scopeStatus = scopeCache.scope.status(text);
  }
  if (hasExternal) return { ...verdict, conflicts: [], scopeStatus, refScan: scanReferences(text) };
  return { ...verdict, conflicts: [], scopeStatus, references: referenceProblems(text) };
}

/** @param {number} id @param {string} text @param {import("./actions.js").LoadedAction[]} actions @param {import("./openwork.js").OpenWorkRules} rules */
function spots(id, text, actions, rules) {
  const key = JSON.stringify([actions, rules]);
  if (key !== registry.key) registry = { key, detectors: openWorkFor(actions, rules) };
  // Each detector is named before it runs, so a time-out can say which one it was.
  return openSpots(text, registry.detectors, (d) => reportStep(id, d.label));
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
    reportStep(id, a.label);
    kept[a.id] = keptRange(a, text);
    if (suggested === null && (kept[a.id][0] !== 0 || kept[a.id][1] !== text.length)) suggested = a.id;
  }
  for (const a of actions.filter((x) => !x.resolves && x.suggest)) {
    if (suggested !== null) break;
    reportStep(id, a.label);
    if (suggests(a, text)) suggested = a.id;
  }
  return { suggested, kept };
}

/** Handles one worker request; exported so unit tests can exercise the delta protocol directly. @param {any} data */
export async function handleRequest(data) {
  const { id, kind, text, actions, rules, version, fromVersion, changes, hasExternal, acceptance, question } = data;
  takeLabels(data.labels);
  if (kind === "open") {
    current = text;
    currentVersion = version ?? 0;
    if (data.check) return checkText(current, { hasExternal, acceptance }, (part) => reportPart(id, part));
    if (data.spots) return spots(id, current, actions, rules);
    if (data.places) return manuscriptPlaces(current, data.view, data.points);
    if (question) return linkElements(current, question);
    return true;
  }
  if (kind === "edit") {
    if (current === null || (fromVersion !== undefined && currentVersion !== fromVersion)) return false;
    current = applyChanges(current, changes);
    currentVersion = version ?? currentVersion + 1;
    return true;
  }
  if (kind === "check") {
    if (current === null || (version !== undefined && version !== currentVersion)) return { stale: true };
    return checkText(current, { hasExternal, acceptance }, (part) => reportPart(id, part));
  }
  if (kind === "places") {
    if (current === null || (version !== undefined && version !== currentVersion)) return { stale: true };
    return manuscriptPlaces(current, data.view, data.points);
  }
  if (kind === "links") {
    if (text !== undefined) return linkElements(text, question);
    if (current === null || (version !== undefined && version !== currentVersion)) return { stale: true };
    return linkElements(current, question);
  }
  if (kind === "wellformed") return verdictOf(await readXml(text));
  if (kind === "spots") {
    if (text !== undefined) return spots(id, text, actions, rules);
    if (current === null || (version !== undefined && version !== currentVersion)) return { stale: true };
    return spots(id, current, actions, rules);
  }
  if (kind === "entries") {
    currentEntries = data.entries;
    return true;
  }
  if (kind === "comments") {
    if (version === undefined) return readComments(data.request);
    if (current === null || version !== currentVersion || (data.kept && currentEntries === null)) return { stale: true };
    return readComments({ ...data.request, text: current, entries: data.kept ? currentEntries : data.request.missing ? null : current });
  }
  if (kind === "match") return match(id, text, actions);
  throw new Error(t("worker.unknown", { kind }));
}

if (typeof self !== "undefined" && typeof self.addEventListener === "function") {
  self.addEventListener("message", async (/** @type {MessageEvent} */ event) => {
    const { id } = event.data;
    try {
      const value = await handleRequest(event.data);
      self.postMessage({ id, value });
    } catch (err) {
      self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
    }
  });
}
