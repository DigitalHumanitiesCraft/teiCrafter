// What counts as open work in a text: the markers the action registry
// resolves, then the rules of the edition, which arrive as data so that the
// check worker can build them without loading the edition. A rule set the
// edition does not give adds nothing.

import { markerDetectors } from "./actions.js";
import { matchesOf } from "./state.js";

/**
 * @typedef {{ key: string, label: string, pattern: string, flags?: string }} PatternRule
 * @typedef {{ elements: string[], linked: string }} UnlinkedGroup an element of
 *   `elements` counts as linked when the attributes of its start tag match `linked`
 * @typedef {{
 *   patterns?: PatternRule[],
 *   leftover?: PatternRule,
 *   unlinked?: { key: string, label: string, groups: UnlinkedGroup[] },
 * }} OpenWorkRules the slot openWork of an edition: text patterns that are
 *   open work, marker syntax left over outside every marker an action
 *   resolves, and marks still without their link or value
 */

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
  if (rules.unlinked?.groups.length) detectors.push(unlinkedDetector(rules.unlinked));
  return detectors;
}

/**
 * Marks whose start tag lacks what links them: the content of every
 * non-empty element of a group whose attributes do not match its pattern.
 * @param {NonNullable<OpenWorkRules["unlinked"]>} rule
 * @returns {import("./state.js").Detector}
 */
function unlinkedDetector({ key, label, groups }) {
  const linkedBy = new Map(groups.flatMap((g) => g.elements.map((name) => [name, new RegExp(g.linked)])));
  const names = [...linkedBy.keys()].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const start = new RegExp(`<(${names.join("|")})(?=[\\s>/])([^>]*?)(/?)>`, "g");
  return {
    key,
    label,
    find(text) {
      const ranges = [];
      for (const m of text.matchAll(start)) {
        if (m[3] || linkedBy.get(m[1])?.test(m[2])) continue;
        const from = (m.index ?? 0) + m[0].length;
        const close = text.indexOf(`</${m[1]}>`, from);
        if (close >= 0) ranges.push({ from, to: close });
      }
      return ranges;
    },
  };
}
