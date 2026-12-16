// The annotation actions as data: a registry file (data/actions.json in this
// derivation) names per action the element it writes, its attributes, the
// dialog it opens, the views that offer it and the HTR marker it resolves.
// This module reads, checks and writes that registry and holds no edition
// knowledge; patterns arrive as strings and are compiled here.

import { decodeValue, escapeAttribute, forbiddenCharacter } from "./lib/escape.js";
import { attributeChange, readAttribute } from "./lib/xmlscan.js";

/**
 * @typedef {{ name: string, required?: boolean, values?: string[] }} ActionAttribute
 * @typedef {{ kind: string, label: string, marker: string }} Resolves
 * @typedef {{
 *   id: string, label: string, key: string, icon: string | null, element: string,
 *   attributes: ActionAttribute[], dialog: "none" | "person" | "organisation" | "place" | "date",
 *   lookup: { register?: boolean, gnd?: string } | null, views: ("xml" | "text")[],
 *   suggest: string | null, resolves: Resolves | null, enabled: boolean,
 * }} Action
 * @typedef {{ $comment?: string, actions: Action[] }} Registry
 * @typedef {Action & { refused: string }} LoadedAction an action with the reason it is not offered, "" when it is
 */

const NAME = /^[A-Za-z_][\w.-]*$/;
const DIALOGS = ["none", "person", "organisation", "place", "date"];
const VIEWS = ["xml", "text"];

/**
 * Why an action cannot be used as written, or "". The registry is edited by
 * hand and in the settings view, so every value that later enters markup or a
 * regular expression is checked here, at the trust boundary.
 * @param {any} a
 */
export function actionProblem(a) {
  if (!a || typeof a !== "object") return "Der Eintrag ist kein Objekt.";
  if (typeof a.id !== "string" || !/^[a-z][\w-]*$/.test(a.id)) return "Die Kennung (id) fehlt oder enthält unzulässige Zeichen.";
  if (typeof a.label !== "string" || !a.label.trim()) return "Die Bezeichnung (label) fehlt.";
  if (typeof a.key !== "string" || !/^[a-z]$/.test(a.key)) return "Die Taste (key) muss ein einzelner Kleinbuchstabe sein.";
  if (typeof a.element !== "string" || !NAME.test(a.element)) return "Der Elementname fehlt oder ist kein XML-Name.";
  if (!Array.isArray(a.attributes)) return "Die Attributliste (attributes) fehlt.";
  for (const attr of a.attributes) {
    if (typeof attr?.name !== "string" || !NAME.test(attr.name)) return "Ein Attributname ist kein XML-Name.";
    if (attr.values !== undefined && !(Array.isArray(attr.values) && attr.values.every((v) => typeof v === "string" && !/[<>&"]/.test(v)))) {
      return `Die Werte von @${attr.name} sind keine Liste einfacher Zeichenketten.`;
    }
  }
  if (!DIALOGS.includes(a.dialog)) return `Der Dialog „${a.dialog}“ ist unbekannt, erlaubt sind ${DIALOGS.join(", ")}.`;
  if (!Array.isArray(a.views) || !a.views.length || !a.views.every((v) => VIEWS.includes(v))) return "Die Ansichten (views) müssen xml, text oder beide sein.";
  if (typeof a.enabled !== "boolean") return "Der Schalter (enabled) muss true oder false sein.";
  if (a.suggest !== null && a.suggest !== undefined && !compiles(a.suggest, "u")) return "Das Vorschlagsmuster (suggest) ist kein gültiger regulärer Ausdruck.";
  if (a.resolves) {
    const r = a.resolves;
    if (typeof r.kind !== "string" || typeof r.label !== "string" || typeof r.marker !== "string") return "resolves braucht kind, label und marker.";
    if (!compiles(r.marker, "")) return "Das Markermuster (marker) ist kein gültiger regulärer Ausdruck.";
    if (!/\((?!\?)/.test(r.marker)) return "Das Markermuster braucht eine Gruppe für den Inhalt, der beim Auszeichnen bleibt.";
  }
  return "";
}

/** @param {string} pattern @param {string} flags */
function compiles(pattern, flags) {
  try {
    new RegExp(pattern, flags);
    return true;
  } catch {
    return false;
  }
}

/**
 * Reads a registry. Malformed entries stay in the list with their reason,
 * so the settings view can show what was refused, and duplicate ids or keys
 * refuse the later entry.
 * @param {any} json
 * @returns {LoadedAction[]}
 */
export function loadActions(json) {
  const list = Array.isArray(json?.actions) ? json.actions : [];
  const ids = new Set();
  const keys = new Set();
  return list.map((/** @type {any} */ a) => {
    let refused = actionProblem(a);
    if (!refused && ids.has(a.id)) refused = `Die Kennung ${a.id} ist doppelt.`;
    if (!refused && keys.has(a.key)) refused = `Die Taste ${a.key} ist schon vergeben.`;
    if (!refused) {
      ids.add(a.id);
      keys.add(a.key);
    }
    return { ...a, refused };
  });
}

/**
 * Refuses actions whose element or attributes the schema does not know.
 * @param {LoadedAction[]} actions
 * @param {(element: string, attributes: string[]) => string} problem from js/schema.js
 */
export function checkAgainstSchema(actions, problem) {
  for (const a of actions) {
    if (a.refused) continue;
    a.refused = problem(a.element, a.attributes.map((x) => x.name));
  }
  return actions;
}

/** Actions the menu offers in a view: switched on, not refused. @param {LoadedAction[]} actions @param {"xml" | "text"} view */
export const offered = (actions, view) => actions.filter((a) => a.enabled && !a.refused && a.views.includes(view));

/**
 * The open-work detectors of the markers the actions resolve. Every marker
 * counts, whether its action is switched on or not, because the marker stays
 * open work in the text; `action` names the action only while it is usable.
 * @param {LoadedAction[]} actions
 * @returns {import("./state.js").Detector[]}
 */
export function markerDetectors(actions) {
  return actions
    .filter((a) => a.resolves && !actionProblem(a))
    .map((a) => {
      const pattern = new RegExp(/** @type {Resolves} */ (a.resolves).marker, "g");
      return {
        key: /** @type {Resolves} */ (a.resolves).kind,
        label: /** @type {Resolves} */ (a.resolves).label,
        find: (/** @type {string} */ text) => [...text.matchAll(pattern)].map((m) => ({ from: m.index ?? 0, to: (m.index ?? 0) + m[0].length })),
        action: a.enabled && !a.refused ? a.id : undefined,
      };
    });
}

/**
 * The selection without the marker syntax of the action, when the selection
 * is exactly one marker; otherwise unchanged.
 * @param {Action} a @param {string} text
 */
export function stripMarker(a, text) {
  return text.slice(...keptRange(a, text));
}

/**
 * The part of a selection that stays when the action wraps it, as offsets
 * into the selection: the content of the marker when the selection is
 * exactly one marker of the action, else all of it.
 * @param {Action} a @param {string} text
 * @returns {[number, number]}
 */
export function keptRange(a, text) {
  if (!a.resolves) return [0, text.length];
  const kept = new RegExp(`^(?:${a.resolves.marker})$`, "d").exec(text)?.indices?.[1];
  return kept ? [kept[0], kept[1]] : [0, text.length];
}

/** Whether the selection suggests this action: it is one of its markers, or matches its suggest pattern. @param {Action} a @param {string} text */
export function suggests(a, text) {
  if (a.resolves) return stripMarker(a, text) !== text;
  return !!a.suggest && new RegExp(a.suggest, "u").test(text.trim());
}

/** Why an attribute value cannot be written, in German, or "". @param {string} name @param {string} value */
function valueProblem(name, value) {
  const bad = forbiddenCharacter(value);
  return bad ? `@${name} enthält das in XML unzulässige Zeichen ${bad}` : "";
}

/**
 * The start and end tag of an action, with the given attributes in order.
 * Throws with the reason when a value holds a character XML forbids, since no
 * reference can stand for it either.
 * @param {Action} a @param {Record<string, string>} [attrs]
 * @returns {{ open: string, close: string }}
 */
export function tags(a, attrs = {}) {
  const list = Object.entries(attrs).filter(([, v]) => v !== "");
  for (const [k, v] of list) {
    const problem = valueProblem(k, v);
    if (problem) throw new Error(problem);
  }
  return { open: `<${a.element}${list.map(([k, v]) => ` ${k}="${escapeAttribute(v)}"`).join("")}>`, close: `</${a.element}>` };
}

/**
 * The element of an action around a text, as a preview shows it.
 * @param {Action} a @param {string} text already XML text @param {Record<string, string>} [attrs]
 */
export function wrap(a, text, attrs = {}) {
  const { open, close } = tags(a, attrs);
  return open + text + close;
}

/**
 * The changes that write tags around the selection [from, to): an insertion
 * before and one after the part that stays, which also replaces the marker
 * syntax around it. Every character of that part keeps its place and its
 * bytes, line endings included, because nothing reinserts it.
 * @param {number} from @param {number} to @param {{ open: string, close: string }} t from tags()
 * @param {[number, number]} [kept] from keptRange(), the whole selection by default
 */
export function wrapChanges(from, to, { open, close }, kept = [0, to - from]) {
  return [
    { from, to: from + kept[0], insert: open },
    { from: from + kept[1], to, insert: close },
  ];
}

/**
 * An opening tag with attributes set, replaced or removed (null), keeping the
 * others, their quoting and the layout of the tag. An attribute whose value as
 * read already equals the new one keeps its bytes. No tag and a German reason
 * when the tag cannot be read or a value cannot be written, so nothing is
 * written into a place nobody chose.
 * @param {string} tag e.g. <persName ref="x" type='y'>
 * @param {Record<string, string | null>} changes
 * @returns {{ tag: string | null, reason: string }}
 */
export function withAttributes(tag, changes) {
  let out = tag;
  for (const [name, value] of Object.entries(changes)) {
    const problem = value === null ? "" : valueProblem(name, value);
    if (problem) return { tag: null, reason: problem };
    const { attribute, reason } = readAttribute(out, 0, name);
    if (reason) return { tag: null, reason: "Der Tag der Auszeichnung lässt sich nicht lesen" };
    if (attribute && value !== null && decodeValue(out.slice(attribute.valueFrom, attribute.valueTo)) === value) continue;
    const { change } = attributeChange(out, 0, name, value === null ? null : (quote) => escapeAttribute(value, quote));
    if (change) out = out.slice(0, change.from) + change.insert + out.slice(change.to);
  }
  return { tag: out, reason: "" };
}

/**
 * Element suggestions for the code editor from the actions, merged with the
 * structural elements of the source configuration.
 * @param {LoadedAction[]} actions @param {any[]} structural
 */
export function elementSuggestions(actions, structural) {
  const fromActions = actions
    .filter((a) => !a.refused)
    .map((a) => ({ name: a.element, attributes: a.attributes.map((x) => (x.values ? { name: x.name, values: x.values } : x.name)) }));
  const names = new Set(fromActions.map((e) => e.name));
  return [...fromActions, ...structural.filter((e) => !names.has(e.name))];
}

/**
 * The registry as written to disk: two-space JSON with a final line break,
 * in the line ending the file had, without the load-time fields. Loading and
 * writing an unchanged registry yields the same bytes.
 * @param {string | undefined} comment @param {LoadedAction[]} actions @param {string} lineBreak
 */
export function serializeRegistry(comment, actions, lineBreak = "\n") {
  const plain = actions.map(({ refused, ...a }) => a);
  const json = JSON.stringify(comment === undefined ? { actions: plain } : { $comment: comment, actions: plain }, null, 2);
  return `${json}\n`.replace(/\n/g, lineBreak);
}
