// Parts of a text that take the place of a whole paragraph, as the date line
// or the salutation of a letter: an entry of the registry with "replaces"
// turns the tags of the paragraph into the tags of the part inside its parent
// ("within"), which is created or joined where a parent of that name stands
// directly before or after. Only tags change; the text between them, with its
// line and page breaks and marks, keeps every byte. Removing a part turns it
// back into a paragraph and takes the parent with it when it was the only part.
// Whether the result may stand there the schema decides, before it is written.

import { scan } from "./lib/xmlscan.js";

/**
 * @typedef {import("./lib/xmlscan.js").Token} Token
 * @typedef {{ from: number, to: number, insert: string }} Change
 * @typedef {{ open: number, close: number }} Pair indexes of a start and its end token
 */

/** The texts of the parts, in one place so that they can later move to labels. */
export const PARTS = {
  group: "Teile",
  restore: "Absatz wiederherstellen",
  restoreTip: "Macht den Teil wieder zum Absatz\nEin leerer Rahmen wie <opener> geht mit",
  partial: "Ein Teil ersetzt einen ganzen Absatz. Bitte den ganzen Text des Absatzes markieren, Umbrüche und Auszeichnungen darin bleiben erhalten.",
  attributes: (/** @type {string} */ name) => `Der Absatz trägt Attribute, die <${name}> nicht ohne Weiteres übernehmen kann; bitte in der XML-Ansicht auszeichnen.`,
  middle: (/** @type {string} */ name, /** @type {string} */ parent) => `<${name}> steht zwischen anderen Teilen von <${parent}>. Bitte zuerst die Teile danach wieder zu Absätzen machen.`,
  /**
   * A part joins a parent directly before or after it, so the parts of a
   * parent are marked from the side where the parent may already stand: the
   * parts before the refused one in the registry from the front, the parts
   * after it from the back.
   * @param {string} label @param {string} parent @param {string[]} order the labels of the parts of that parent in the order of the registry
   */
  refused: (label, parent, order) => {
    const k = order.indexOf(label);
    const before = k > 0 ? order.slice(0, k) : [];
    const after = k >= 0 ? order.slice(k + 1) : [];
    const ways = [
      ...(before.length ? [`Gehört der Absatz davor auch in <${parent}>, zeichne die Teile von vorn aus (${[...before, label].join(", dann ")}).`] : []),
      ...(after.length ? [`Gehört der Absatz danach auch in <${parent}>, zeichne die Teile von hinten aus (${[...after].reverse().concat(label).join(", dann ")}).`] : []),
    ];
    const rest = `steht vor oder nach dem Absatz etwas, neben dem <${parent}> nicht stehen darf, und das ist zuerst zu klären.`;
    return `Nicht ausgezeichnet: ${label} darf hier nicht in <${parent}> stehen. ${ways.length ? `${ways.join(" ")} Sonst ${rest}` : `Vermutlich ${rest}`} Der Text ist unverändert.`;
  },
};

/** For each start token the index of its end token, in a text that scans without error. @param {Token[]} tokens */
function pairsOf(tokens) {
  /** @type {Map<number, number>} */
  const end = new Map();
  /** @type {number[]} */
  const stack = [];
  tokens.forEach((t, i) => {
    if (t.kind === "start") stack.push(i);
    else if (t.kind === "end") {
      const j = stack.pop();
      if (j !== undefined) end.set(j, i);
    }
  });
  return end;
}

/** Whether text outside tags lies between two positions, apart from whitespace. @param {string} text @param {Token[]} tokens @param {number} from @param {number} to */
function hasText(text, tokens, from, to) {
  let at = from;
  for (const t of tokens) {
    if (t.to <= from || t.from >= to) continue;
    if (text.slice(at, t.from).trim()) return true;
    at = Math.max(at, t.to);
  }
  return !!text.slice(at, to).trim();
}

/**
 * The innermost element of one of the names that contains the selection, with its pair of tokens.
 * @param {Token[]} tokens @param {Map<number, number>} pairs @param {string[]} names @param {number} from @param {number} to
 * @returns {Pair | null}
 */
function around(tokens, pairs, names, from, to) {
  /** @type {Pair | null} */
  let best = null;
  for (const [open, close] of pairs) {
    if (!names.includes(tokens[open].name) || tokens[open].from > from || tokens[close].to < to) continue;
    if (!best || tokens[open].from > tokens[best.open].from) best = { open, close };
  }
  return best;
}

/**
 * The paragraph a selection makes a part of: the element of one of the
 * replaced names around it, when the selection covers its whole text.
 * @param {string} text the document with line breaks as \n
 * @param {number} from @param {number} to
 * @param {string[]} names the elements parts replace
 * @returns {{ pair: Pair, tokens: Token[], pairs: Map<number, number> } | { reason: string } | null}
 *   null where the selection lies in no such element
 */
export function paragraphAt(text, from, to, names) {
  const s = scan(text);
  if (s.error || !names.length) return null;
  const pairs = pairsOf(s.tokens);
  const pair = around(s.tokens, pairs, names, from, to);
  if (!pair) return null;
  const open = s.tokens[pair.open];
  const close = s.tokens[pair.close];
  if (hasText(text, s.tokens, open.to, Math.max(open.to, from)) || hasText(text, s.tokens, Math.min(to, close.from), close.from)) return { reason: PARTS.partial };
  if (text.slice(open.from, open.to) !== `<${open.name}>`) return { reason: PARTS.attributes(open.name) };
  return { pair, tokens: s.tokens, pairs };
}

/**
 * The changes that make a paragraph a part, joining a parent of the same name directly before or after.
 * @param {string} text @param {{ pair: Pair, tokens: Token[] }} at what paragraphAt found
 * @param {{ element: string, within: string }} part
 * @returns {Change[]}
 */
export function partChanges(text, at, { element, within }) {
  const { pair, tokens } = at;
  const open = tokens[pair.open];
  const close = tokens[pair.close];
  const before = tokens[pair.open - 1];
  const after = tokens[pair.close + 1];
  const joinBefore = before?.kind === "end" && before.name === within && !text.slice(before.to, open.from).trim();
  const joinAfter = after?.kind === "start" && after.name === within && !text.slice(close.to, after.from).trim();
  /** @type {Change[]} */
  const changes = [];
  if (joinBefore) changes.push({ from: before.from, to: before.to, insert: "" });
  const parentStart = joinAfter ? text.slice(after.from, after.to) : `<${within}>`;
  changes.push({ from: open.from, to: open.to, insert: `${joinBefore ? "" : parentStart}<${element}>` });
  changes.push({ from: close.from, to: close.to, insert: `</${element}>${joinAfter ? "" : `</${within}>`}` });
  if (joinAfter) changes.push({ from: after.from, to: after.to, insert: "" });
  return changes;
}

/**
 * The part a selection or caret lies in, and the changes that turn it back
 * into a paragraph; the parent goes with it when nothing else stands in it.
 * @param {string} text @param {number} from @param {number} to
 * @param {{ element: string, within: string }[]} parts the parts of the registry
 * @param {string} paragraph the element a part becomes again
 * @returns {{ element: string, within: string, changes: Change[] } | { reason: string } | null}
 */
export function restoreAt(text, from, to, parts, paragraph) {
  const s = scan(text);
  if (s.error || !parts.length) return null;
  const pairs = pairsOf(s.tokens);
  const pair = around(s.tokens, pairs, [...new Set(parts.map((p) => p.element))], from, to);
  if (!pair) return null;
  const open = s.tokens[pair.open];
  const close = s.tokens[pair.close];
  const parent = around(s.tokens, pairs, [...new Set(parts.map((p) => p.within))], open.from, close.to);
  if (!parent || parent.open === pair.open || !parts.some((p) => p.element === open.name && p.within === s.tokens[parent.open].name)) return null;
  const pOpen = s.tokens[parent.open];
  const pClose = s.tokens[parent.close];
  if (text.slice(open.from, open.to) !== `<${open.name}>`) return { reason: PARTS.attributes(open.name) };
  // Anything but whitespace beside the part inside the parent is another part or text, which stays in the parent.
  const first = !hasText(text, s.tokens, pOpen.to, open.from) && !s.tokens.some((t) => t.from >= pOpen.to && t.to <= open.from);
  const last = !hasText(text, s.tokens, close.to, pClose.from) && !s.tokens.some((t) => t.from >= close.to && t.to <= pClose.from);
  const start = `<${paragraph}>`;
  const end = `</${paragraph}>`;
  /** @type {Change[]} */
  let changes;
  if (first && last)
    changes = [
      { from: pOpen.from, to: pOpen.to, insert: "" },
      { from: open.from, to: open.to, insert: start },
      { from: close.from, to: close.to, insert: end },
      { from: pClose.from, to: pClose.to, insert: "" },
    ];
  // The parent's tag moves to the next part, or after the part before, so the whitespace between them stays where joining put it.
  else if (first) {
    const next = s.tokens[pair.close + 1];
    changes = [
      { from: pOpen.from, to: pOpen.to, insert: "" },
      { from: open.from, to: open.to, insert: start },
      { from: close.from, to: close.to, insert: end },
      { from: next.from, to: next.from, insert: text.slice(pOpen.from, pOpen.to) },
    ];
  } else if (last) {
    const previous = s.tokens[pair.open - 1];
    changes = [
      { from: previous.to, to: previous.to, insert: `</${pOpen.name}>` },
      { from: open.from, to: open.to, insert: start },
      { from: close.from, to: close.to, insert: end },
      { from: pClose.from, to: pClose.to, insert: "" },
    ];
  }
  else return { reason: PARTS.middle(open.name, pOpen.name) };
  return { element: open.name, within: pOpen.name, changes };
}
