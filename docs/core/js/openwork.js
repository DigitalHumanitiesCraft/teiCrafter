// What counts as open work in a text: the markers the action registry
// resolves, then the rules of the edition, which arrive as data so that the
// check worker can build them without loading the edition, and last the marks
// that still lack a required attribute of their registry entry. A rule set
// the edition does not give adds nothing.

import { attributesOf, entryFor, markerDetectors, missing } from "./actions.js";
import { matchesOf } from "./state.js";

/**
 * @typedef {{ key: string, label: string, pattern: string, flags?: string }} PatternRule
 * @typedef {{
 *   patterns?: PatternRule[],
 *   leftover?: PatternRule,
 *   missing?: { label: string },
 *   placeholders?: string[],
 * }} OpenWorkRules the slot openWork of an edition: text patterns that are
 *   open work, marker syntax left over outside every marker an action
 *   resolves, and the name under which marks without a required value are
 *   listed; with the texts of the template for new documents that a person
 *   replaces, which the composition root adds from the slot newDocument
 */

/** The name of marks without a required value, where the edition gives none. */
export const MISSING_LABEL = "Angabe fehlt";
/** The name of a text of the template that is still to be replaced. */
export const PLACEHOLDER_LABEL = "Platzhalter der Vorlage";

/** A pattern of the edition, always global, since every match counts. @param {PatternRule} rule */
const regexOf = (rule) => new RegExp(rule.pattern, (rule.flags ?? "").includes("g") ? rule.flags : `g${rule.flags ?? ""}`);

/**
 * The detectors of open work, in the order they are reported.
 * @param {import("./actions.js").LoadedAction[]} actions
 * @param {OpenWorkRules} [rules]
 * @returns {import("./state.js").Detector[]}
 */
export function openWorkFor(actions, rules = {}) {
  const markers = markerDetectors(actions);
  /** @type {import("./state.js").Detector[]} */
  const detectors = [...markers];
  for (const rule of rules.patterns ?? []) detectors.push({ key: rule.key, label: rule.label, find: matchesOf(regexOf(rule)) });
  const leftover = rules.leftover;
  if (leftover) {
    const find = matchesOf(regexOf(leftover));
    // Each leftover piece counts unless it lies inside a marker an action resolves.
    detectors.push({
      key: leftover.key,
      label: leftover.label,
      find(text) {
        const resolved = markers.flatMap((d) => d.find(text));
        return find(text).filter((r) => !resolved.some((c) => c.from <= r.from && r.to <= c.to));
      },
    });
  }
  const placeholders = (rules.placeholders ?? []).filter(Boolean);
  if (placeholders.length) {
    // Exact texts, searched in the header too, where a template holds most of them.
    const any = new RegExp(placeholders.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
    detectors.push({ key: "placeholder", label: PLACEHOLDER_LABEL, find: matchesOf(any), header: true });
  }
  const required = actions.filter((a) => !a.refused && ((a.attributes ?? []).some((x) => x.required) || a.requireOne?.length));
  if (required.length) detectors.push(missingDetector(actions, required, rules.missing?.label ?? MISSING_LABEL));
  return detectors;
}

/**
 * Marks that lack a required attribute or every attribute of a required
 * group of the registry entry they belong to: the content of each such
 * non-empty element. A mark another entry claims, by its fixed values, is
 * judged by that entry.
 * @param {import("./actions.js").LoadedAction[]} actions all entries, for matching
 * @param {import("./actions.js").LoadedAction[]} required the entries with requirements
 * @param {string} label
 * @returns {import("./state.js").Detector}
 */
function missingDetector(actions, required, label) {
  const names = [...new Set(required.map((a) => a.element))].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const start = new RegExp(`<(${names.join("|")})(?=[\\s>/])[^>]*?(/?)>`, "g");
  return {
    key: "unlinked",
    label,
    find(text) {
      const ranges = [];
      for (const m of text.matchAll(start)) {
        if (m[2]) continue;
        const attrs = attributesOf(m[0]);
        const entry = entryFor(actions, m[1], attrs);
        if (!entry || !missing(entry, attrs).length) continue;
        const from = (m.index ?? 0) + m[0].length;
        const close = text.indexOf(`</${m[1]}>`, from);
        if (close >= 0) ranges.push({ from, to: close });
      }
      return ranges;
    },
  };
}
