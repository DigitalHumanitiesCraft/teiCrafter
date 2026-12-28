// Parts of a text that take the place of a whole paragraph, as the date line
// or the salutation of a letter: an entry of the registry with "replaces"
// turns the tags of the paragraph into the tags of the part inside its parent
// ("within"), which is created or joined where a parent of that name stands
// directly before or after. Only tags change; the text between them, with its
// line and page breaks and marks, keeps every byte. Removing a part turns it
// back into a paragraph and takes the parent with it when it was the only part.
// Whether the result may stand there the schema decides, before it is written.

import { attributesOf } from "./actions.js";
import { scan } from "./lib/xmlscan.js";
import { t } from "./labels.js";

/**
 * @typedef {import("./lib/xmlscan.js").Token} Token
 * @typedef {{ from: number, to: number, insert: string }} Change
 * @typedef {{ open: number, close: number }} Pair indexes of a start and its end token
 */

/** The texts of the parts, read in the language of the interface when they are shown. */
export const PARTS = {
  get group() {
    return t("parts.group");
  },
  get restore() {
    return t("parts.restore");
  },
  get restoreTip() {
    return t("parts.restoreTip");
  },
  get partial() {
    return t("parts.partial");
  },
  attributes: (/** @type {string} */ name) => t("parts.attributes", { name }),
  parentAttributes: (/** @type {string} */ name) => t("parts.parentAttributes", { name }),
  middle: (/** @type {string} */ name, /** @type {string} */ parent) => t("parts.middle", { name, parent }),
  /**
   * A part joins a parent directly before or after it, so the parts of a
   * parent are marked from the side where the parent may already stand: the
   * parts before the refused one in the registry from the front, the parts
   * after it from the back.
   * @param {string} label @param {string} parent @param {string[]} order the labels of the parts of that parent in the order of the registry
   * @param {string} [behind] the start of the paragraph that follows, "" without one
   */
  refused: (label, parent, order, behind = "") => {
    const k = order.indexOf(label);
    const before = k > 0 ? order.slice(0, k) : [];
    const after = k >= 0 ? order.slice(k + 1) : [];
    const then = t("parts.then");
    const ways = [
      ...(before.length ? [t("parts.fromFront", { parent, order: [...before, label].join(then) })] : []),
      ...(after.length ? [t("parts.fromBack", { parent, order: [...after].reverse().concat(label).join(then) })] : []),
    ];
    const other = ways.length ? `${ways.join(" ")} ${t("parts.otherwise", { parent })}` : t("parts.probably", { parent });
    return t("parts.refused", { label, parent, ways: behind ? `${t("parts.behind", { text: behind })} ${other}` : other });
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
 * @param {string | import("./lib/xmlscan.js").Scan} source the document with line breaks as \n, or its scan
 * @param {number} from @param {number} to
 * @param {string[]} names the elements parts replace
 * @returns {{ pair: Pair, tokens: Token[], pairs: Map<number, number> } | { reason: string } | null}
 *   null where the selection lies in no such element
 */
export function paragraphAt(source, from, to, names) {
  const s = typeof source === "string" ? scan(source) : source;
  const { text } = s;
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
 * @param {{ element: string, within: string, open?: string }} part `open` the start tag of the part where it has attributes
 * @returns {Change[]}
 */
export function partChanges(text, at, { element, within, open: tag = `<${element}>` }) {
  const { pair, tokens } = at;
  const open = tokens[pair.open];
  const close = tokens[pair.close];
  const before = tokens[pair.open - 1];
  const after = tokens[pair.close + 1];
  const joinBefore = before?.kind === "end" && before.name === within && !text.slice(before.to, open.from).trim();
  // Between two parents the start tag of the second one would go, so the second one stays apart where that tag has attributes.
  const joinAfter = after?.kind === "start" && after.name === within && !text.slice(close.to, after.from).trim() && !(joinBefore && text.slice(after.from, after.to) !== `<${within}>`);
  /** @type {Change[]} */
  const changes = [];
  if (joinBefore) changes.push({ from: before.from, to: before.to, insert: "" });
  const parentStart = joinAfter ? text.slice(after.from, after.to) : `<${within}>`;
  changes.push({ from: open.from, to: open.to, insert: `${joinBefore ? "" : parentStart}${tag}` });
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
 * @param {string} [review] the @resp an accepted proposal carries, which goes with the part
 * @returns {{ element: string, within: string, changes: Change[] } | { reason: string } | null}
 */
export function restoreAt(text, from, to, parts, paragraph, review = "") {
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
  // Who proposed and reviewed the part says nothing once it is a paragraph again; any other attribute would be lost.
  if (Object.entries(attributesOf(text.slice(open.from, open.to))).some(([n, v]) => n !== "resp" || v !== review)) return { reason: PARTS.attributes(open.name) };
  // Anything but whitespace beside the part inside the parent is another part or text, which stays in the parent.
  const first = !hasText(text, s.tokens, pOpen.to, open.from) && !s.tokens.some((t) => t.from >= pOpen.to && t.to <= open.from);
  const last = !hasText(text, s.tokens, close.to, pClose.from) && !s.tokens.some((t) => t.from >= close.to && t.to <= pClose.from);
  if (first && last && text.slice(pOpen.from, pOpen.to) !== `<${pOpen.name}>`) return { reason: PARTS.parentAttributes(pOpen.name) };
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

/**
 * Whether more of the paragraphs parts replace follow a paragraph than precede it.
 * @param {{ pair: { open: number, close: number }, tokens: import("./lib/xmlscan.js").Token[] }} at what paragraphAt found
 */
export function isInFirstHalf({ pair, tokens }) {
  const { name } = tokens[pair.open];
  const starts = tokens.flatMap((token, i) => (token.kind === "start" && token.name === name ? [i] : []));
  const body = tokens.findIndex((token) => token.kind === "start" && token.name === "body");
  const before = starts.filter((i) => i > body && i < pair.open).length;
  return before < starts.filter((i) => i > pair.close).length;
}

/**
 * The entries of a part that may stand in more than one parent, the likely
 * one first: the parent named first in the registry stands at the start of a
 * text, the last at its end.
 * @template T @param {T[]} entries @param {Parameters<typeof isInFirstHalf>[0]} at
 */
export const likelyFirst = (entries, at) => (isInFirstHalf(at) ? entries : [...entries].reverse());
