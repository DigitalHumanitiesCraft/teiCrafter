// Two words the source has in the wrong order (insertions.exchange). The
// place of the first word is marked and the word repeated where it belongs,
// or the whole passage is marked and repeated in the right order, as the
// edition writes it. The two marks belong together, so one command writes
// both and the same command at one of them takes both back.

import { unwrapChanges } from "./actions.js";
import { scan } from "./lib/xmlscan.js";
import { carries, indentOf, lineAround, newIds, outward, pastSpace, startTag, stepAt } from "./insert.js";
import { t } from "./labels.js";
import { unitsAround } from "./words.js";

/**
 * @typedef {import("./words.js").TextLike} TextLike
 * @typedef {import("./words.js").Change} Change
 * @typedef {{ element: string, attributes?: Record<string, string> }} Marked
 * @typedef {{ from: Marked, to: Marked, repeats?: "first" | "all", id?: boolean }} Exchange
 *   `from` marks what stands in the wrong place, `to` the repeated text in
 *   the right one; `repeats` says whether the first word is repeated after
 *   the last, or the whole passage with the two exchanged; `id` gives the
 *   repeated words identifiers of their own
 */

/** How far from the place the two marks of a pair are looked for. */
const REACH = 16384;

/** The words of a selection an exchange concerns. @param {TextLike} doc @param {number} from @param {number} to @param {import("./insert.js").Context} ctx */
const wordsIn = (doc, from, to, { words, view }) => (words && from < to ? unitsAround(doc, from, to, words, view).filter((u) => u.word) : []);

/**
 * The pair of marks at a place, or null: a mark and the nearest one after it
 * that repeats it, the same or with the first and the last word exchanged,
 * where the place lies in one of the two. Identifiers and layout may differ;
 * a mark to which a person has changed or added anything since repeats
 * nothing and stays.
 * @param {TextLike} doc @param {number} from @param {number} to @param {Exchange} slot @param {import("./insert.js").Context} ctx
 */
export function exchangeAt(doc, from, to, slot, { words, view }) {
  const base = Math.max(0, from - REACH);
  const text = doc.sliceString(base, Math.min(doc.length, to + REACH));
  /** @typedef {{ from: number, to: number }} Span @typedef {{ mark: "from" | "to", open: Span, close: Span, words: string[], rest: string }} Found */
  /** @type {Found[]} */
  const found = [];
  /** @type {import("./lib/xmlscan.js").Token[]} */
  const stack = [];
  const at = (/** @type {Span} */ tok) => ({ from: base + tok.from, to: base + tok.to });
  for (const tok of scan(text).tokens) {
    if (tok.kind === "start") stack.push(tok);
    if (tok.kind !== "end") continue;
    const start = stack.at(-1);
    // An end tag without its start tag belongs to an element that began before the part read.
    if (start?.name !== tok.name) continue;
    stack.pop();
    const mark = /** @type {const} */ (["from", "to"]).find((m) => slot[m].element === tok.name && carries(doc, at(start), slot[m]));
    if (!mark || !words) continue;
    const [open, close] = [at(start), at(tok)];
    const plain = (/** @type {number} */ a, /** @type {number} */ b) => doc.sliceString(a, b).replace(/\sxml:id\s*=\s*("[^"]*"|'[^']*')/g, "").replace(/\s+/g, "");
    const units = unitsAround(doc, open.to, close.from, words, view).filter((u) => u.from >= open.to && u.to <= close.from);
    const rest = [open.to, ...units.map((u) => u.to)].map((a, i) => plain(a, units[i]?.from ?? close.from)).join("");
    found.push({ mark, open, close, words: units.map((u) => plain(u.from, u.to)), rest });
  }
  const repeats = (/** @type {Found} */ first, /** @type {Found} */ second) => {
    const a = first.words;
    const turned = a.length > 1 ? [a[a.length - 1], ...a.slice(1, -1), a[0]] : a;
    return a.length > 0 && first.rest === second.rest && [a, turned].some((list) => list.join("\n") === second.words.join("\n"));
  };
  /** @type {Found[]} */
  const waiting = [];
  for (const f of found.sort((a, b) => a.open.from - b.open.from)) {
    if (f.mark === "from") waiting.push(f);
    else {
      const first = waiting.findLast((w) => w.close.to <= f.open.from && repeats(w, f));
      if (!first) continue;
      waiting.splice(waiting.indexOf(first), 1);
      if ([first, f].some((m) => from <= m.close.to && to >= m.open.from)) return { first, second: f };
    }
  }
  return null;
}

/** Whether the command has something to do at a selection. @param {TextLike} doc @param {number} from @param {number} to @param {Exchange} slot @param {import("./insert.js").Context} ctx @returns {"write" | "undo" | ""} */
export const exchangeOffer = (doc, from, to, slot, ctx) => (exchangeAt(doc, from, to, slot, ctx) ? "undo" : wordsIn(doc, from, to, ctx).length > 1 ? "write" : "");

/**
 * Marks the first and the last selected word as exchanged, or takes the pair
 * at the selection back.
 * @param {TextLike} doc with line breaks as \n @param {number} from @param {number} to @param {Exchange} slot @param {import("./insert.js").Context} ctx
 * @returns {{ changes: Change[], note: string } | { refused: string }}
 */
export function exchange(doc, from, to, slot, ctx) {
  const pair = exchangeAt(doc, from, to, slot, ctx);
  if (pair) {
    const { first, second } = pair;
    /** @type {{ from: number, to: number, insert: string }[]} */
    const tags = [{ ...first.close, insert: "" }, { ...first.open, insert: "" }];
    return { changes: [...(ctx.block ? unwrapChanges(doc, tags) : tags), { from: pastSpace(doc, second.open.from, -1), to: second.close.to, insert: "" }], note: t("exchange.undone") };
  }
  const units = wordsIn(doc, from, to, ctx);
  if (units.length < 2) return { refused: t("exchange.twoWords") };
  const [first, last] = [units[0], /** @type {typeof units[0]} */ (units.at(-1))];
  const all = slot.repeats === "all";
  const marked = all ? { from: first.from, to: last.to } : first;
  const { tokens, error } = scan(doc.sliceString(marked.from, marked.to));
  let depth = 0;
  const cut = tokens.some((tok) => (tok.kind === "start" ? depth++ : tok.kind === "end" && --depth) < 0) || depth !== 0;
  if (error || cut) return { refused: t("exchange.cut") };
  // A repeated line break, page or anchor would stand in the file twice.
  const held = tokens.find((tok) => (ctx.words?.keep ?? [ctx.view.lineBreak]).includes(tok.name) || tok.name === ctx.view.lineBreak);
  if (held) return { refused: t("exchange.holds") };

  const ids = newIds(doc, last, last.to, ctx);
  /** A part of the text as it is repeated: without its identifiers, or with new ones for its words. @param {number} a @param {number} b */
  const copy = (a, b) => {
    const text = doc.sliceString(a, b);
    let out = "";
    let at = 0;
    for (const tok of scan(text).tokens) {
      if (tok.kind !== "start" && tok.kind !== "empty") continue;
      out += text.slice(at, tok.from) + text.slice(tok.from, tok.to).replace(/\sxml:id\s*=\s*("[^"]*"|'[^']*')/, () => {
        const id = slot.id && tok.name === ctx.words?.element ? ids.next() : null;
        return id ? ` xml:id="${id}"` : "";
      });
      at = tok.to;
    }
    return out + text.slice(at);
  };
  const text = all ? copy(last.from, last.to) + copy(first.to, last.from) + copy(first.from, first.to) : copy(first.from, first.to);
  if (ids.refused) return { refused: ids.refused };

  // The repeated text stands outside a mark that holds the last word and not the first.
  let around = 0;
  for (const tok of scan(doc.sliceString(first.to, last.from)).tokens) around = Math.max(0, around + (tok.kind === "start" ? 1 : tok.kind === "end" ? -1 : 0));
  const at = outward(doc, last.to, 1, (name) => ctx.leaves(name) && around-- > 0, ctx.words?.firstChild);

  const open = (/** @type {Marked} */ mark) => startTag(mark.element, Object.entries(mark.attributes ?? {}), ctx.order);
  const [start, end] = [lineAround(doc, marked.from), lineAround(doc, at)];
  const lines = !!ctx.block && !start.before.trim() && !end.after.trim() && !lineAround(doc, marked.to).after.trim() && !lineAround(doc, last.from).before.trim();
  const edge = lines ? `\n${indentOf(start.before)}` : "";
  const after = lines ? `\n${indentOf(end.before)}` : "";
  const step = lines ? stepAt(doc, start.from) : "";
  const repeated = `${open(slot.to)}${after}${step}${text.replaceAll("\n", `\n${step}`)}${after}</${slot.to.element}>`;
  return {
    changes: [
      { from: marked.from, to: marked.from, insert: open(slot.from) + edge },
      { from: marked.to, to: marked.to, insert: `${edge}</${slot.from.element}>` },
      { from: at, to: at, insert: `${after || " "}${repeated}` },
    ],
    note: [t("exchange.written"), ids.note].filter(Boolean).join(" "),
  };
}
