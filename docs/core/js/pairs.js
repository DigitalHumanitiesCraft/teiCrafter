// Paired readings: an element that holds two readings of one passage side by
// side, as an abbreviation with its expansion or an error with its
// correction. A registry entry with `pair` names the first child as its
// element, the second in `pair.element` and the element around both in
// `within`. This module finds a pair, writes one around a passage, changes
// its second reading and removes it, which leaves the first. Each returns the
// changes, in offsets of the document, or the reason it writes nothing. The
// first reading keeps its bytes, and the readings of the word follow through
// js/words.js. Free of the DOM, so the unit tests run it as the page does.

import { attributesOf } from "./actions.js";
import { escapeText, forbiddenCharacter } from "./lib/escape.js";
import { passageRange, scan } from "./lib/xmlscan.js";
import { elementText, MORE, normalisedChange, normalisedSpelling, quietBefore, secondReading, settle, sliceModel, unitAround, unitsAround, windowed, wordLines } from "./words.js";
import { t } from "./labels.js";

/**
 * @typedef {import("./words.js").Change} Change
 * @typedef {import("./words.js").TextLike} TextLike
 * @typedef {{ element: string, within?: string, pair?: { element: string, label: string, empty?: boolean } }} PairAction the registry entry of a pair
 * @typedef {{ words: import("./words.js").WordsConfig | null | undefined, view: import("./words.js").WordView, block: boolean }} PairContext
 *   the word model, the view it reads and whether new tags take lines of their own (writtenForm.block)
 * @typedef {{ openFrom: number, openTo: number, closeFrom: number, closeTo: number }} Span an element by its tags, both the same for an empty element
 * @typedef {Span & { first: Span, second: Span | null }} Pair
 * @typedef {{ from: number, to: number, unit: import("./words.js").Unit | null, letters: boolean }} Target
 *   the passage a pair stands around, the word it lies in and whether it is only a part of its text
 * @typedef {{ changes: Change[], reads?: string, kept?: { value: string, expected: string } } | { refused: string }} PairOutcome
 *   `reads` what the normalised reading of the word becomes, `kept` a normalised reading that does not follow from the readings of the word and stayed
 */

const tokensOf = (/** @type {string} */ s) => scan(s).tokens;
/** Character data beside a tag that is only the layout of the file. @param {string} s */
const isLayout = (s) => s === "" || (s.includes("\n") && !s.trim());
/** @param {TextLike} doc @param {number} from @param {number} to */
const slice = (doc, from, to) => doc.sliceString(from, to);

/** The text of an element as it reads, layout dropped. @param {string} source the element as a whole */
function plainText(source) {
  const tokens = tokensOf(source);
  return elementText(source, tokens, 0, tokens.length - 1, { element: "" }).text;
}

/** The reading of a child of a pair. @param {TextLike} doc @param {Span | null} span */
export const readingIn = (doc, span) => (span ? plainText(slice(doc, span.openFrom, span.closeTo)).trim() : "");

/**
 * The innermost pair of an entry around a position, on its tags as well: the
 * element `within` whose first child is the element of the entry and whose
 * second, where it has one, is that of the second reading.
 * @param {TextLike} doc @param {number} pos @param {PairAction} action @returns {Pair | null}
 */
export function pairAt(doc, pos, action) {
  const open = `<${action.within}`;
  return windowed(doc, pos, pos, (text, base, partial) => {
    const quiet = quietBefore(text, pos - base, partial);
    for (let at = text.lastIndexOf(open, pos - base); at >= 0; at = at > 0 ? text.lastIndexOf(open, at - 1) : -1) {
      if (/[\w.:-]/.test(text[at + open.length] ?? "") || quiet?.inside(at)) continue;
      const tokens = tokensOf(text.slice(at));
      /** @type {Span[]} */
      const children = [];
      /** @type {string[]} */
      const names = [];
      let depth = 0;
      let end = -1;
      for (const tok of tokens) {
        const span = { openFrom: base + at + tok.from, openTo: base + at + tok.to, closeFrom: base + at + tok.from, closeTo: base + at + tok.to };
        if (tok.kind === "end") {
          if (--depth === 1) Object.assign(/** @type {Span} */ (children.at(-1)), { closeFrom: span.openFrom, closeTo: span.openTo });
          if (depth === 0) {
            end = tok.from;
            break;
          }
        } else if (tok.kind === "start" || tok.kind === "empty") {
          if (depth === 1) {
            children.push(tok.kind === "start" ? span : { ...span, closeFrom: span.openTo });
            names.push(tok.name);
          }
          if (tok.kind === "start") depth++;
        }
      }
      if (end < 0) {
        if (partial && base + text.length < doc.length) return MORE;
        continue;
      }
      const closeTo = text.indexOf(">", at + end) + 1 + base;
      if (closeTo < pos || names[0] !== action.element || names.length > 2 || (names.length === 2 && names[1] !== action.pair?.element)) continue;
      return { openFrom: base + at, openTo: base + at + tokens[0].to, closeFrom: base + at + end, closeTo, first: children[0], second: children[1] ?? null };
    }
    return partial && base > 0 && pos - base < 65536 ? MORE : null;
  }, 262144);
}

/** passageRange() that also moves over the lines between the tags at its edges, as those of a pair inside it. @param {string} source @param {number} from @param {number} to */
function wholeRange(source, from, to) {
  let p = passageRange(source, from, to);
  while (p.cut) {
    const before = p.from - (/\s*$/.exec(source.slice(0, p.from))?.[0].length ?? 0);
    const after = p.to + (/^\s*/.exec(source.slice(p.to))?.[0].length ?? 0);
    if (before === p.from && after === p.to) break;
    const next = passageRange(source, source[before - 1] === ">" ? before : p.from, source[after] === "<" ? after : p.to);
    if (next.reason || (next.from === p.from && next.to === p.to)) break;
    p = next;
  }
  return p;
}

/**
 * The passage a pair stands around for a selection: letters of a word as
 * selected, a word chosen as a whole by its text, so that the pair stands
 * inside it, and several words with the marks between them as they are. A
 * selection beside or inside a pair of the same entry is refused, since that
 * one is changed at its card.
 * @param {TextLike} doc @param {number} from @param {number} to a passage in which every element is complete
 * @param {PairAction} action @param {PairContext} context @returns {Target | { refused: string }}
 */
export function pairTarget(doc, from, to, action, { words, view }) {
  /** @type {Target} */
  let target = { from, to, unit: null, letters: false };
  if (words) {
    const around = unitAround(doc, from, words, view);
    const units = around ? [around] : unitsAround(doc, from, to, words, view);
    const one = units.length === 1 && units[0].word ? units[0] : null;
    if (one && around && to > one.endFrom) return { refused: t("pair.cut") };
    if (one && one.textFrom >= 0) {
      const source = slice(doc, one.startTo, one.endFrom);
      const [a, b] = around ? [from, to] : [one.textFrom, one.textTo];
      const p = wholeRange(source, a - one.startTo, b - one.startTo);
      if (p.reason || p.cut || !p.text) return { refused: t("pair.cut") };
      target = { from: one.startTo + p.from, to: one.startTo + p.to, unit: one, letters: !!around };
    }
  }
  const at = pairAt(doc, target.from, action);
  const inside = !!at && at.openFrom < target.to && target.from < at.closeTo;
  if (inside || tokensOf(slice(doc, target.from, target.to)).some((tok) => tok.name === action.element)) return { refused: t("pair.already") };
  return target;
}

/**
 * The indentation of the line `pos` stands on and one step of it: what the
 * lines before most often gain where they gain any, or two blanks where none
 * does, since a single line may stand out of the form of the file.
 * @param {TextLike} doc @param {number} pos
 */
function indentation(doc, pos) {
  return (
    windowed(doc, pos, pos, (text, base, partial) => {
      const leads = text.slice(0, pos - base).split("\n").slice(base ? 1 : 0).filter((l, i, all) => l.trim() || i === all.length - 1).map((l) => /^[ \t]*/.exec(l)?.[0] ?? "");
      /** @type {Map<string, number>} */
      const gains = new Map();
      for (let i = 1; i < leads.length; i++) {
        if (leads[i].length <= leads[i - 1].length || !leads[i].startsWith(leads[i - 1])) continue;
        const gain = leads[i].slice(leads[i - 1].length);
        gains.set(gain, (gains.get(gain) ?? 0) + 1);
      }
      if (partial && base > 0 && !gains.size) return MORE;
      return { indent: leads.at(-1) ?? "", step: [...gains].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0]?.[0] ?? "  " };
    }) ?? { indent: "", step: "  " }
  );
}

/** How many elements of a word are open at a position of it, the word among them. @param {TextLike} doc @param {import("./words.js").Unit} unit @param {number} pos */
function depthAt(doc, unit, pos) {
  let depth = 0;
  for (const tok of tokensOf(slice(doc, unit.from, unit.to))) {
    if (tok.from + unit.from >= pos) break;
    if (tok.kind === "start") depth++;
    else if (tok.kind === "end") depth--;
  }
  return depth;
}

/** A source with changes applied. @param {string} source @param {number} base the offset of the source @param {Change[]} changes */
function applied(source, base, changes) {
  let out = "";
  let at = base;
  for (const c of [...changes].sort((a, b) => a.from - b.from || a.to - b.to)) {
    out += source.slice(at - base, c.from - base) + c.insert;
    at = c.to;
  }
  return out + source.slice(at - base);
}

/**
 * Adds to the changes of a pair in a word what its normalised reading becomes.
 * @param {TextLike} doc @param {import("./words.js").Unit | null} unit @param {Change[]} changes @param {PairContext} context
 * @returns {PairOutcome}
 */
function withReading(doc, unit, changes, { words }) {
  if (!unit || !words) return { changes };
  const before = slice(doc, unit.from, unit.to);
  const follows = normalisedChange(before, applied(before, unit.from, changes), words, tokensOf);
  if (!follows) return { changes };
  if ("kept" in follows) return { changes, kept: { value: follows.kept, expected: follows.expected } };
  const { change, value } = follows;
  return { changes: [{ from: change.from + unit.from, to: change.to + unit.from, insert: change.insert }, ...changes], reads: value };
}

/** Why a second reading cannot be written, or "". @param {PairAction} action @param {string} value */
function valueProblem(action, value) {
  const label = action.pair?.label ?? "";
  if (!value.trim() && !action.pair?.empty) return t("mark.required", { label });
  const bad = forbiddenCharacter(value);
  return bad ? t("pair.badCharacter", { label, character: bad }) : "";
}

/** The element of the second reading. @param {PairAction} action @param {string} value */
const secondElement = (action, value) => `<${action.pair?.element}>${escapeText(value)}</${action.pair?.element}>`;

/**
 * Writes a pair around a passage. On lines of their own (block) the tags
 * stand as an indenting serialiser sets them: each on a new line wherever a
 * tag and no text stands beside it.
 * @param {TextLike} doc with line breaks as \n @param {Target} target from pairTarget() @param {PairAction} action @param {string} value the second reading
 * @param {PairContext} context @returns {PairOutcome}
 */
export function setPair(doc, target, action, value, context) {
  const problem = valueProblem(action, value);
  if (problem) return { refused: problem };
  const { from, to, unit } = target;
  const [open, first] = [`<${action.within}>`, `<${action.element}>`];
  const [close, firstClose] = [`</${action.within}>`, `</${action.element}>`];
  const second = secondElement(action, value);
  if (!unit) {
    const lines = context.block && context.words ? wordLines(doc, from, to, context.words, context.view) : null;
    if (!lines) return { changes: [{ from, to: from, insert: open + first }, { from: to, to, insert: firstClose + second + close }] };
    const outer = `\n${lines.indent}`;
    const inner = outer + indentation(doc, lines.from).step;
    return {
      changes: [
        { from: lines.from, to: lines.from, insert: `${open}${inner}${first}${outer}` },
        { from: lines.to, to: lines.to, insert: `${inner}${firstClose}${inner}${second}${outer}${close}` },
      ],
    };
  }
  if (!context.block) return withReading(doc, unit, [{ from, to: from, insert: open + first }, { from: to, to, insert: firstClose + second + close }], context);
  const { indent, step } = indentation(doc, unit.from);
  const depth = depthAt(doc, unit, from);
  const line = (/** @type {number} */ level) => `\n${indent}${step.repeat(level)}`;
  const source = slice(doc, unit.from, unit.to);
  const tokens = tokensOf(source);
  const before = tokens.findLast((tok) => tok.to + unit.from <= from);
  const after = tokens.find((tok) => tok.from + unit.from >= to);
  // Beside a tag the pair takes a new line, unless one stands there already; beside text it stays with the text.
  const [a, b] = [before ? before.to + unit.from : from, after ? after.from + unit.from : to];
  const content = slice(doc, from, to);
  return withReading(
    doc,
    unit,
    [
      { from, to: from, insert: `${a === from ? line(depth) : ""}${open}${line(depth + 1)}${first}${content.startsWith("<") ? line(depth + 2) : ""}` },
      { from: to, to, insert: `${content.endsWith(">") ? line(depth + 1) : ""}${firstClose}${line(depth + 1)}${second}${line(depth)}${close}${b === to ? line(after?.kind === "end" ? depth - 1 : depth) : ""}` },
    ],
    context,
  );
}

/**
 * Changes the second reading of a pair, or gives it one where it has none.
 * The same reading changes nothing. Of a second reading with elements in it
 * only the text is changed, where all of it stands in one place.
 * @param {TextLike} doc @param {Pair} pair @param {PairAction} action @param {string} value @param {PairContext} context @returns {PairOutcome}
 */
export function changePair(doc, pair, action, value, context) {
  const { first, second } = pair;
  if (readingIn(doc, second) === value) return { changes: [] };
  const problem = valueProblem(action, value);
  if (problem) return { refused: problem };
  const unit = context.words ? unitAround(doc, pair.openFrom, context.words, context.view) : null;
  if (!second) return withReading(doc, unit, [{ from: first.closeTo, to: first.closeTo, insert: slice(doc, pair.openTo, first.openFrom) + secondElement(action, value) }], context);
  if (second.closeFrom === second.closeTo) return withReading(doc, unit, [{ from: second.openFrom, to: second.closeTo, insert: secondElement(action, value) }], context);
  const source = slice(doc, second.openFrom, second.closeTo);
  const tokens = tokensOf(source);
  /** @type {Change[]} */
  const runs = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    const raw = source.slice(tokens[i].to, tokens[i + 1].from);
    const lead = raw.length - raw.trimStart().length;
    if (raw.trim() || tokens[i].kind === "cdata") runs.push({ from: second.openFrom + tokens[i].to + lead, to: second.openFrom + tokens[i].to + raw.trimEnd().length, insert: escapeText(value) });
  }
  if (!runs.length && tokens.length === 2) runs.push({ from: second.openTo, to: second.closeFrom, insert: escapeText(value) });
  if (runs.length !== 1 || tokens.some((tok) => tok.kind === "cdata")) return { refused: t("pair.secondMarkup", { label: action.pair?.label ?? "" }) };
  // A word element of its own in the second reading keeps its readings in step as when it is typed in.
  const own = !unit && context.words ? unitAround(doc, runs[0].from, context.words, context.view) : null;
  if (!own) return withReading(doc, unit, runs, context);
  if (/\s/.test(value) || !value) return { refused: t("pair.secondMarkup", { label: action.pair?.label ?? "" }) };
  const local = sliceModel(doc, own.from, own.to, /** @type {import("./words.js").WordsConfig} */ (context.words), context.view);
  const settled = settle(local, runs.map((c) => ({ ...c, from: c.from - own.from, to: c.to - own.from })), tokensOf);
  if ("refused" in settled) return settled;
  return withReading(doc, own, [...settled.changes.map((c) => ({ ...c, from: c.from + own.from, to: c.to + own.from })), ...runs], context);
}

/**
 * Removes a pair and leaves the first reading. The lines that writing the
 * pair gave its tags go with them.
 * @param {TextLike} doc @param {Pair} pair @param {PairContext} context @returns {PairOutcome}
 */
export function removePair(doc, pair, context) {
  const { first } = pair;
  const unit = context.words ? unitAround(doc, pair.openFrom, context.words, context.view) : null;
  const content = slice(doc, first.openTo, first.closeFrom);
  const lines = isLayout(slice(doc, pair.openTo, first.openFrom)) && pair.openTo < first.openFrom;
  const lead = lines ? content.length - content.trimStart().length : 0;
  const tail = lines ? content.length - content.trimEnd().length : 0;
  const start = { from: pair.openFrom, to: first.openTo + (isLayout(content.slice(0, lead)) ? lead : 0), insert: "" };
  const end = { from: first.closeFrom - (isLayout(content.slice(content.length - tail)) ? tail : 0), to: pair.closeTo, insert: "" };
  if (unit && lines) {
    // Text beside a tag of the word stands without a line break between them, as before the pair.
    const kept = slice(doc, start.to, end.from);
    const before = /\s*$/.exec(slice(doc, unit.startTo, pair.openFrom))?.[0] ?? "";
    const after = /^\s*/.exec(slice(doc, pair.closeTo, unit.endFrom))?.[0] ?? "";
    if (before && isLayout(before) && !kept.startsWith("<")) start.from -= before.length;
    if (after && isLayout(after) && !kept.endsWith(">")) end.to += after.length;
  }
  return withReading(doc, unit, [start, end], context);
}

/** The identifiers that removing a pair takes out of the document: those of its tags and of its second reading. @param {TextLike} doc @param {Pair} pair */
export function idsOutside(doc, { openFrom, closeTo, first }) {
  const source = slice(doc, openFrom, closeTo);
  return tokensOf(source)
    .filter((tok) => (tok.kind === "start" || tok.kind === "empty") && !(tok.from + openFrom >= first.openTo && tok.to + openFrom <= first.closeFrom))
    .map((tok) => attributesOf(source.slice(tok.from, tok.to))["xml:id"])
    .filter(Boolean);
}

/** The second reading that stands most often in the document beside this first one, or "". @param {TextLike} doc @param {PairAction} action @param {string} first as written */
function mostFrequent(doc, action, first) {
  const [a, b] = [action.element, action.pair?.element];
  const literal = first.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const m of slice(doc, 0, doc.length).matchAll(new RegExp(`<${a}(?:\\s[^<>]*)?>${literal}</${a}>\\s*<${b}(?:\\s[^<>]*)?>([^<]+)</`, "gu"))) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
  const best = [...counts].sort((x, y) => y[1] - x[1])[0]?.[0];
  return best ? plainText(`<x>${best}</x>`) : "";
}

/**
 * A second reading to start from: what the normalised reading of the word
 * says of the passage where it differs from the text, else the second reading
 * the document has most often for the same first one, else the first itself.
 * @param {TextLike} doc @param {Target} target @param {PairAction} action @param {PairContext} context
 */
export function suggestSecond(doc, target, action, { words }) {
  const { from, to, unit } = target;
  const first = plainText(`<x>${slice(doc, from, to)}</x>`);
  if (unit && words?.normalised) {
    // A private character takes the place of the passage, so the text before and after it is read with its elements complete.
    const source = applied(slice(doc, unit.from, unit.to), unit.from, [{ from, to, insert: "\ue000" }]);
    const [head, rest] = normalisedSpelling(secondReading(source, words, tokensOf, words.punctuation), words).split("\ue000");
    const value = attributesOf(slice(doc, unit.from, unit.startTo))[words.normalised.attribute] ?? "";
    // In the first reading of another pair the passage is no part of the second reading of the word.
    const middle = rest === undefined ? "" : value.slice(head.length, value.length - rest.length);
    if (middle && value.length > head.length + rest.length && value.startsWith(head) && value.endsWith(rest) && middle !== normalisedSpelling(first, words)) return middle;
  }
  return mostFrequent(doc, action, slice(doc, from, to)) || first;
}
