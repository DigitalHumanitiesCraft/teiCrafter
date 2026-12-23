// The elements around a place whose attributes the registry edits: a table
// row, a paragraph or a stanza stands in the text already, so it is found
// from the caret or the selection and its tag is changed, without a new
// element around anything. An element drawn as a mark has its card
// (js/markcard.js) and is not among them.

import { attributesOf, entryFor } from "./actions.js";
import { scan } from "./lib/xmlscan.js";

/**
 * @typedef {import("./actions.js").LoadedAction} LoadedAction
 * @typedef {{ entry: LoadedAction, attrs: Record<string, string>, openFrom: number, openTo: number, closeFrom: number, closeTo: number }} Around
 *   an element around a place, the registry entry that describes it, its
 *   attribute values and the positions of its tags
 */

/**
 * The elements that hold a whole selection and have an entry with attributes
 * to edit, the innermost first and at most one for each entry. An empty
 * element counts where the selection is exactly that element, as the text
 * view selects a part of a contraction. A text the
 * scanner cannot read to its end, or whose tags do not match, gives none,
 * since an end tag could then belong to another element.
 * @param {string} text @param {number} from @param {number} to
 * @param {LoadedAction[]} actions all entries: the most specific one describes an element, also where it is switched off
 * @param {(element: string, attrs?: string) => boolean} isMark whether the text view draws an element with this text after its name in the tag as a mark, without it whether it draws every element of the name so
 * @param {string | null} [empty] the element counted where the selection is exactly one empty element of it, as the word element of the word model
 * @returns {Around[]}
 */
export function elementsAround(text, from, to, actions, isMark, empty = null) {
  const usable = (/** @type {LoadedAction} */ a, /** @type {string | undefined} */ attrs = undefined) => a.enabled && !a.refused && a.fields.length > 0 && !a.replaces && !isMark(a.element, attrs);
  if (!actions.some((a) => usable(a))) return [];
  const s = scan(text);
  if (s.error) return [];
  /** @type {import("./lib/xmlscan.js").Token[]} */
  const stack = [];
  /** @type {Around[]} */
  const found = [];
  const written = (/** @type {import("./lib/xmlscan.js").Token} */ tag) => text.slice(tag.from + 1 + tag.name.length, tag.to - 1);
  for (const token of s.tokens) {
    if (token.kind === "empty" && token.name === empty && token.from === from && token.to === to) {
      const attrs = attributesOf(text.slice(token.from, token.to));
      const entry = entryFor(actions, token.name, attrs, stack.at(-1)?.name ?? "");
      if (entry && usable(entry)) found.push({ entry, attrs, openFrom: token.from, openTo: token.to, closeFrom: token.to, closeTo: token.to });
      continue;
    }
    if (token.kind === "start") stack.push(token);
    if (token.kind !== "end") continue;
    const open = stack.pop();
    if (open?.name !== token.name) return [];
    if (open.name === empty && open.from === from && token.to === to && open.to === token.from) {
      const attrs = attributesOf(text.slice(open.from, open.to));
      const entry = entryFor(actions, open.name, attrs, stack.at(-1)?.name ?? "");
      if (entry && usable(entry)) found.push({ entry, attrs, openFrom: open.from, openTo: open.to, closeFrom: token.from, closeTo: token.to });
      continue;
    }
    if (open.to > from || token.from < to) continue;
    const attrs = attributesOf(text.slice(open.from, open.to));
    const entry = entryFor(actions, open.name, attrs, stack.at(-1)?.name ?? "");
    if (entry && usable(entry, written(open)) && !found.some((f) => f.entry === entry)) found.push({ entry, attrs, openFrom: open.from, openTo: open.to, closeFrom: token.from, closeTo: token.to });
  }
  return found;
}

/** How much of a value a menu entry shows. */
const SHOWN = 40;

/** The values an element has for the attributes of its entry, as a menu entry names them, or "". @param {Around} around */
export function valuesShown({ entry, attrs }) {
  const all = entry.fields.flatMap((f) => (attrs[f.name]?.trim() ? [f.values.find((v) => v.value === attrs[f.name])?.label ?? attrs[f.name]] : [])).join(", ");
  return all.length > SHOWN ? `${all.slice(0, SHOWN - 1)}…` : all;
}
