// Own changes put on top of a newer state of the same files (TC-COL-01).
// Each text is read into its markup and words with the white space before
// each, both sides are aligned with the common state by identifiers, and the
// result is assembled from pieces of the three texts, so every byte neither
// side changed stays as it was. Where both sides changed the same place the
// merge stops and names it with both versions. It never chooses by itself.
// The module knows neither the DOM nor the texts of the interface, so a
// worker can load it.

import { decodeValue, escapeAttribute } from "./lib/escape.js";
import { readTag, scan } from "./lib/xmlscan.js";

/**
 * @typedef {{ element: string, newId?: (context: any) => string | null | false }} WordSlot the slot `words`
 * @typedef {{ in?: string | null, container: string, entry: string, from: string, to: string, anchor: string }} EntrySlot the slot `apparatus`
 * @typedef {{ name: string, base: string | null, mine: string | null, latest: string | null }} FileVersions
 *   a file as fetched, as the person has it and as it is now; null where it does not exist
 * @typedef {{ id: string, from: string, to: string }} Passage a new passage by the identifiers of its first and last word, such as an open note
 * @typedef {"word" | "entry" | "place" | "mark" | "removed" | "removedUnder" | "emptied" | "file" | "unreadable" | "broken" | "doubleId" | "lostPointer"} StopKind
 *   word, entry: both changed the same word or entry, or one changed or removed what the other moved; place: the same for
 *   any other place, and two different insertions at one place;
 *   mark: two new marks of one kind meet or two marks cross; removed: one added where the other removed;
 *   removedUnder: one removed a word on which the other newly commented or which the other newly marked;
 *   emptied: both together removed every word an element or an entry held, though neither did alone;
 *   file: a whole file was added or removed on both sides; unreadable: a text cannot be read;
 *   broken, doubleId, lostPointer: what the checks of the result found
 * @typedef {{ from: number, to: number }} Span
 * @typedef {{
 *   key: string, kind: StopKind, file: string, id: string, by: "both" | "mine",
 *   base: string | null, mine: string | null, latest: string | null,
 *   mineAt: Span | null, latestAt: Span | null, entry: string, choice: boolean, detail: string,
 * }} Stop
 *   a place with its versions as written, null where the side removed it; `entry` names the comment, note or mark a
 *   removed word belongs to, `choice` says whether `decisions` may settle the place, `by` is "mine" where the own text
 *   alone already has the fault
 * @typedef {(from: string, to: string) => { from: string, to: string } | null} Follow
 * @typedef {{ file: string, from: number, to: number, kind: "text" | "entry" | "anchor" }} Change a change by its place in the text as fetched
 * @typedef {{ item: string, text: string, space: string, from: number, tag: "" | "start" | "end" | "empty", name: string, id: string, k: number, pair: number, unit: number }} Item
 * @typedef {{ kind: "word" | "entry", id: string, first: number, last: number }} Unit
 * @typedef {{ text: string, items: Item[], units: Unit[], byId: Map<string, number> }} Reading
 */

const KEEP = 0;
const GONE = 1; // removed, or a further token of a replaced run
const CHANGED = 2; // the same tag with other attributes
const LAYOUT = 3; // the same tag written differently
const REPLACED = 4; // the run of the other text stands here

const WORDS = /[^ \t\r\n]+/g;
/** How far the comparison without identifiers searches before it takes a stretch as replaced as a whole. */
const SEARCH = 1500;

/** The identifier of a tag as written, "" without one. @param {string} tag */
function idOf(tag) {
  if (!tag.includes("xml:id")) return "";
  const a = readTag(tag, 0).tag?.attributes.find((x) => x.name === "xml:id");
  return a ? decodeValue(tag.slice(a.valueFrom, a.valueTo)) : "";
}

/** The value of an attribute of a tag as written, decoded, or "". @param {string} tag @param {string} name */
export function valueOf(tag, name) {
  const a = readTag(tag, 0).tag?.attributes.find((x) => x.name === name);
  return a ? decodeValue(tag.slice(a.valueFrom, a.valueTo)).trim() : "";
}

/** A tag without what its writing leaves open: the order of its attributes, their quotes and the space between them. @param {string} tag */
export function plainTag(tag) {
  const read = readTag(tag, 0).tag;
  if (!read) return tag;
  return JSON.stringify([read.name, read.empty, ...read.attributes.map((a) => [a.name, decodeValue(tag.slice(a.valueFrom, a.valueTo))]).sort((a, b) => (a[0] < b[0] ? -1 : 1))]);
}

/**
 * A text as its tags and words in order, each with the white space before
 * it. Two items with the same key stand for the same thing: a tag with an
 * identifier is known by it, an end tag by its start tag, and what stands in
 * a word or an entry by that word or entry, so equal words are never mixed up.
 * @param {string} text @param {{ words?: WordSlot | null, apparatus?: EntrySlot | null }} slots
 * @param {(key: string) => number} number the shared numbers of the keys
 * @returns {{ reading: Reading | null, why: string }}
 */
function read(text, slots, number) {
  const s = scan(text);
  if (s.error) return { reading: null, why: s.error.reason };
  /** @type {Item[]} */
  const items = [];
  /** @type {Unit[]} */
  const units = [];
  /** @type {Map<string, number>} */
  const byId = new Map();
  /** @type {{ at: number, name: string, key: string }[]} */
  const open = [];
  let unit = -1;
  let within = "";
  let space = "";
  const add = (/** @type {string} */ key, /** @type {string} */ item, /** @type {number} */ from, /** @type {Item["tag"]} */ tag, /** @type {string} */ name, /** @type {string} */ id) => {
    items.push({ item, text: item, space, from, tag, name, id, k: number(key), pair: -1, unit });
    space = "";
    return items.length - 1;
  };
  const plain = (/** @type {number} */ from, /** @type {number} */ to) => {
    if (from === to) return;
    const run = text.slice(from, to);
    let at = 0;
    for (const m of run.matchAll(WORDS)) {
      space += run.slice(at, m.index);
      add(`${within}\u0000${m[0]}`, m[0], from + m.index, "", "", "");
      at = m.index + m[0].length;
    }
    space += run.slice(at);
  };
  let at = 0;
  for (const t of s.tokens) {
    plain(at, t.from);
    at = t.to;
    const item = text.slice(t.from, t.to);
    if (t.kind === "end") {
      const start = open.pop();
      if (!start || start.name !== t.name) return { reading: null, why: `</${t.name}>` };
      const i = add(`/${start.key}`, item, t.from, "end", t.name, "");
      items[i].pair = start.at;
      items[start.at].pair = i;
      if (unit >= 0 && units[unit].first === start.at) {
        units[unit].last = i;
        unit = -1;
        within = "";
      }
      continue;
    }
    if (t.kind !== "start" && t.kind !== "empty") {
      add(`!${item}`, item, t.from, "", "", "");
      continue;
    }
    const id = idOf(item);
    /** @type {Unit["kind"] | ""} */
    const kind = unit >= 0 ? "" : t.name === slots.words?.element ? "word" : slots.apparatus && t.name === slots.apparatus.entry && open.at(-1)?.name === slots.apparatus.container ? "entry" : "";
    // An entry without an identifier is known by the anchors it names, so a change of its type is a change of the entry.
    const anchors = kind === "entry" && !id && slots.apparatus ? `${valueOf(item, slots.apparatus.from)} ${valueOf(item, slots.apparatus.to)}` : " ";
    const key = id ? `${t.name}#${id}` : anchors !== " " ? `${t.name}@${anchors}` : `${within}${item}`;
    if (kind) {
      unit = units.length;
      units.push({ kind, id, first: items.length, last: items.length });
      within = `${key}\u0000`;
    }
    const i = add(key, item, t.from, t.kind, t.name, id);
    if (id && !byId.has(id)) byId.set(id, i);
    if (t.kind === "start") open.push({ at: i, name: t.name, key });
    else {
      items[i].pair = i;
      if (kind) {
        unit = -1;
        within = "";
      }
    }
  }
  plain(at, text.length);
  if (open.length) return { reading: null, why: `<${open[open.length - 1].name}>` };
  add("\u0001end", "", text.length, "", "", "");
  return { reading: { text, items, units, byId }, why: "" };
}

/** A text by itself as its tags and words, for who compares or measures its content. @param {string} text @param {{ words?: WordSlot | null, apparatus?: EntrySlot | null }} [slots] */
export const readItems = (text, slots = {}) => read(text, slots, () => 0);

/** The items of `b` that stand for the items of `a`, -1 for none, in order on both sides. @param {Item[]} a @param {Item[]} b */
function align(a, b) {
  const to = new Int32Array(a.length).fill(-1);
  /** @type {[number, number, number, number][]} */
  const work = [[0, a.length, 0, b.length]];
  while (work.length) {
    let [a0, a1, b0, b1] = /** @type {[number, number, number, number]} */ (work.pop());
    while (a0 < a1 && b0 < b1 && a[a0].k === b[b0].k) to[a0++] = b0++;
    while (a0 < a1 && b0 < b1 && a[a1 - 1].k === b[b1 - 1].k) to[--a1] = --b1;
    if (a0 === a1 || b0 === b1) continue;
    // What occurs once on each side is an anchor, and the longest run of anchors in the same order holds.
    /** @type {Map<number, number>} */
    const once = new Map();
    for (let j = b0; j < b1; j++) once.set(b[j].k, once.has(b[j].k) ? -1 : j);
    /** @type {Map<number, number>} */
    const here = new Map();
    for (let i = a0; i < a1; i++) here.set(a[i].k, here.has(a[i].k) ? -1 : i);
    /** @type {[number, number][]} */
    const pairs = [];
    for (const [k, i] of here) {
      const j = once.get(k);
      if (i >= 0 && j !== undefined && j >= 0) pairs.push([i, j]);
    }
    const anchors = longestRise(pairs);
    if (!anchors.length) {
      shortest(a, b, a0, a1, b0, b1, to);
      continue;
    }
    let pa = a0;
    let pb = b0;
    for (const [i, j] of anchors) {
      work.push([pa, i, pb, j]);
      to[i] = j;
      pa = i + 1;
      pb = j + 1;
    }
    work.push([pa, a1, pb, b1]);
  }
  return to;
}

/** The longest run of pairs that rises on both sides. @param {[number, number][]} pairs rising in the first number */
function longestRise(pairs) {
  /** @type {number[]} */
  const tails = [];
  const before = new Int32Array(pairs.length).fill(-1);
  pairs.forEach(([, j], p) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pairs[tails[mid]][1] < j) lo = mid + 1;
      else hi = mid;
    }
    before[p] = lo ? tails[lo - 1] : -1;
    tails[lo] = p;
  });
  /** @type {[number, number][]} */
  const out = [];
  for (let p = tails.at(-1) ?? -1; p >= 0; p = before[p]) out.push(pairs[p]);
  return out.reverse();
}

/** Myers' shortest edit for a stretch without anchors. Beyond SEARCH steps the stretch counts as replaced, which can only stop more often. @param {Item[]} a @param {Item[]} b @param {number} a0 @param {number} a1 @param {number} b0 @param {number} b1 @param {Int32Array} to */
function shortest(a, b, a0, a1, b0, b1, to) {
  const n = a1 - a0;
  const m = b1 - b0;
  const size = Math.min(n + m, SEARCH);
  const v = new Int32Array(2 * size + 3);
  const mid = size + 1;
  /** @type {Int32Array[]} */
  const trace = [];
  for (let d = 0; d <= size; d++) {
    trace.push(v.slice(mid - d - 1, mid + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[mid + k - 1] < v[mid + k + 1]) ? v[mid + k + 1] : v[mid + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[a0 + x].k === b[b0 + y].k) {
        x++;
        y++;
      }
      v[mid + k] = x;
      if (x < n || y < m) continue;
      for (let D = d; D > 0; D--) {
        const old = trace[D];
        const K = x - y;
        const at = (/** @type {number} */ q) => old[q + D + 1];
        const from = K === -D || (K !== D && at(K - 1) < at(K + 1)) ? K + 1 : K - 1;
        const px = at(from);
        const py = px - from;
        while (x > px && y > py) to[a0 + --x] = b0 + --y;
        x = px;
        y = py;
      }
      while (x > 0 && y > 0) to[a0 + --x] = b0 + --y;
      return;
    }
  }
}

/**
 * What one side did to the common state: the fate of each of its items, the
 * runs that stand in place of removed ones or are new before an item, and
 * where every item of the side stands in the common state.
 */
class Side {
  /** @param {Reading} base @param {Reading} own */
  constructor(base, own) {
    this.base = base;
    this.own = own;
    const n = base.items.length;
    this.to = align(base.items, own.items);
    this.fate = new Uint8Array(n);
    /** Whether a gap lies within one run of changed items, by the item after it. */
    this.inside = new Uint8Array(n);
    /** The run in place of the item. @type {Map<number, number[]>} */
    this.runs = new Map();
    /** New items before the item. @type {Map<number, number[]>} */
    this.fresh = new Map();
    /** Whether the removal of an item left something in its place. */
    this.swapped = new Uint8Array(n);
    /** The new items by their key, made when first asked for. @type {Map<number, number> | null} */
    this.places = null;
    /** Items whose white space no longer counts, since the removal beside them was taken back. @type {Set<number>} */
    this.restored = new Set();
    /** The item of the common state at or after each item of the side, and whether the item is new. */
    this.at = new Int32Array(own.items.length);
    this.isNew = new Uint8Array(own.items.length);
    let i = 0;
    let j = 0;
    while (i < n) {
      if (this.to[i] === j) {
        const a = base.items[i];
        const b = own.items[j];
        if (a.text !== b.text) this.fate[i] = plainTag(a.text) === plainTag(b.text) ? LAYOUT : CHANGED;
        this.at[j++] = i++;
        continue;
      }
      const i0 = i;
      const j0 = j;
      while (i < n && this.to[i] < 0) i++;
      const end = this.to[i];
      const run = [];
      while (j < end) run.push(j++);
      for (const x of run) this.isNew[x] = 1;
      if (i > i0) {
        this.fate.fill(GONE, i0, i);
        this.inside.fill(1, i0 + 1, i);
        if (run.length && this.apart(i0, i, run)) {
          // What stands before the next word, such as the start of a comment, goes there and not before what was removed.
          let cut = run.length;
          /** Whether white space, stands before an item, with nothing but empty elements between. @param {number} x */
          const leads = (x) => {
            for (let k = x; ; k = own.items[k - 1].pair) {
              const before = own.items[k - 1];
              if (own.items[k].space || !before || before.tag === "start") return true;
              if (before.tag !== "empty" && !(before.tag === "end" && before.pair === k - 2)) return false;
            }
          };
          for (let k = cut - 1; k >= 0; k--) {
            const x = own.items[run[k]];
            if (x.tag === "end" && x.pair >= run[0]) continue;
            const after = own.items[(x.tag === "start" && x.pair <= run[run.length - 1] ? x.pair : run[k]) + 1].space;
            if (x.unit >= 0 || !((x.tag === "start" && x.pair > run[run.length - 1]) || (!after && leads(run[k])))) break;
            cut = k;
          }
          if (cut) this.fresh.set(i0, run.slice(0, cut));
          if (cut < run.length) this.fresh.set(i, run.slice(cut));
          run.forEach((x, k) => (this.at[x] = k < cut ? i0 : i));
          j = end;
          continue;
        }
        if (run.length) {
          this.fate[i0] = REPLACED;
          this.runs.set(i0, run);
          this.swapped.fill(1, i0, i);
        }
      } else this.fresh.set(i0, run);
      // An opening item of a run stands before what the run replaces, a closing one after it.
      for (const x of run) this.at[x] = own.items[x].tag === "end" ? i : i0;
      j = Math.max(j, j0);
    }
  }

  /**
   * Whether a run beside removed items is something of its own. What has an
   * identifier, and an entry, is removed or added and never replaced by
   * something else, and a mark put around other words or taken off them is an
   * addition or a removal too, unless one took the place of another.
   * @param {number} from @param {number} to the removed items @param {number[]} run the new ones
   */
  apart(from, to, run) {
    const { items, units } = this.base;
    let off = false;
    for (let i = from; i < to; i++) {
      const x = items[i];
      if (x.pair >= 0 && (x.pair < from || x.pair >= to)) {
        off = true;
        continue;
      }
      if (x.pair < i || !(x.id || units[x.unit]?.kind === "entry")) return false;
      i = x.pair;
    }
    const first = run[0];
    const last = run[run.length - 1];
    for (let j = first; j <= last; j++) {
      const x = this.own.items[j];
      if (x.pair < 0 || (x.tag === "empty" && !x.id)) return false;
      if (x.pair < first || x.pair > last) {
        if (off) return false;
        continue;
      }
      if (!x.id && x.unit < 0) return false;
      j = x.pair;
    }
    return true;
  }

  /**
   * Where the side put an item it took away from its place, -1 where it did
   * not. What has an identifier is known by it, an empty element such as a
   * page break by its attributes, and letters without an identifier around them
   * by themselves, which can only stop more often.
   * @param {number} i an item of the common state
   */
  movedTo(i) {
    const x = this.base.items[i];
    if (this.to[i] >= 0 || !(x.id || (x.tag === "empty" && /\s\w/.test(x.item)) || (!x.tag && x.item && !this.base.units[x.unit]?.id))) return -1;
    if (!this.places) {
      this.places = new Map();
      this.own.items.forEach((y, j) => this.isNew[j] && this.places?.set(y.k, j));
    }
    const j = this.places.get(x.k) ?? -1;
    // An own new word that got the identifier of a removed one was given another since.
    return j >= 0 && this.own.items[j].id === x.id ? j : -1;
  }

  /** The same for a unit, by its first letters where it has no identifier. @param {Unit} u */
  unitMovedTo(u) {
    if (u.id || u.last === u.first) return this.movedTo(u.first);
    const j = this.movedTo(u.first + 1);
    return j < 0 ? -1 : (this.own.units[this.own.items[j].unit]?.first ?? -1);
  }

  /** Whether the side changed something in a unit, white space and the writing of tags aside. @param {Unit} u @param {string} [aside] an element that does not count, such as the anchor of a comment set into a word */
  touches(u, aside = "") {
    for (let i = u.first; i <= u.last; i++) {
      if (this.fate[i] !== KEEP && this.fate[i] !== LAYOUT && !(aside && this.fate[i] === GONE && !this.swapped[i] && this.base.items[i].name === aside)) return true;
      if (i > u.first && this.fresh.get(i)?.some((x) => !aside || this.own.items[x].name !== aside)) return true;
    }
    return false;
  }

  /** The unit as the side has it, null where it is gone. @param {Unit} u @returns {{ items: Item[], span: Span, text: string } | null} */
  unit(u) {
    const first = this.to[u.first];
    if (first < 0) return null;
    const last = this.own.items[first].pair;
    const items = this.own.items.slice(first, last + 1);
    const span = { from: items[0].from, to: items[items.length - 1].from + items[items.length - 1].item.length };
    return { items, span, text: this.own.text.slice(span.from, span.to) };
  }

  /** Takes back what the side did within a unit or to one item, false where that belongs to a larger change. @param {number} first @param {number} last */
  undo(first, last) {
    for (let i = first; i <= last; i++) if (this.swapped[i] && ((i === first && this.fate[i] !== REPLACED) || (i === last && i + 1 < this.fate.length && this.swapped[i + 1] && this.fate[i + 1] === GONE))) return false;
    if (this.to[first] < 0) this.restored.add(last + 1);
    for (let i = first; i <= last; i++) {
      this.fate[i] = KEEP;
      this.runs.delete(i);
      this.swapped[i] = 0;
      if (i > first) this.fresh.delete(i);
      this.inside[i] = 0;
      if (i + 1 < this.inside.length) this.inside[i + 1] = 0;
    }
    return true;
  }
}

/** The text of a run of items without markup and white space. @param {Item[]} items */
const letters = (items) => items.map((x) => (x.tag ? "" : x.text)).join("");

/**
 * What a side did to the words of the common state: which it split and into
 * which parts, which it joined to the word before, which it removed and which
 * it changed. A split keeps the identifier on the first part.
 */
class Moves {
  /** @param {Side} side @param {WordSlot | null | undefined} words */
  constructor(side, words) {
    const { base, own } = side;
    this.words = base.units.filter((u) => u.kind === "word");
    this.index = new Map(this.words.flatMap((u, n) => (u.id ? [[u.id, n]] : [])));
    /** @type {Map<number, number[]>} the first items of the further parts of a split word, by the item after the word */
    this.parts = new Map();
    /** @type {Map<number, string>} the identifier of the last part of a word */
    this.lastPart = new Map();
    /** @type {Map<number, number>} the word another one was joined to */
    this.joined = new Map();
    /** @type {Map<string, string>} parts a decision took back, with the word they came from */
    this.dropped = new Map();
    this.gone = new Set();
    /** @type {Map<number, string>} the new word directly beside a removed one, which is the rest of a split word whose first part was removed */
    this.rest = new Map();
    this.changed = new Set();
    /** Words that grew beside a removed one, and the removed ones, where the letters do not show for certain what became of them. */
    this.unsure = new Set();
    if (!words) return;
    const lettersOf = (/** @type {number} */ n) => letters(base.items.slice(this.words[n].first, this.words[n].last + 1));
    this.words.forEach((u, n) => {
      if (!side.touches(u)) return;
      const now = side.unit(u);
      if (!now) {
        // A word without an identifier whose tag changed is another tag in its place.
        const run = side.runs.get(u.first);
        if (!u.id && run?.some((x) => own.items[x].tag === "start" && own.items[x].name === words.element)) this.changed.add(n);
        else this.gone.add(n);
        const known = [...this.parts.values()].at(-1) ?? [];
        for (const x of [...(run ?? []), ...(side.fresh.get(u.first) ?? []), ...(side.fresh.get(u.last + 1) ?? [])]) {
          const it = own.items[x];
          if (it.tag === "start" && it.name === words.element && it.id && !known.includes(x)) this.rest.set(n, it.id);
        }
        return;
      }
      this.changed.add(n);
      const before = lettersOf(n);
      const text = letters(now.items);
      if (text === before || !text) return;
      // The new words directly behind it are its parts as long as they make up for what it lost. A letter may have been corrected in a part.
      const parts = [];
      // Removed words beside it may have been joined to it before it was split.
      let room = before.length + 1;
      for (const step of [-1, 1]) for (let k = n + step; this.words[k] && side.to[this.words[k].first] < 0; k += step) room += lettersOf(k).length;
      // A word that lost nothing has no parts, so what is new beside it is the rest of the removed one.
      if (room > before.length + 1 && text.length >= before.length) return;
      let length = text.length;
      let end = "";
      for (const x of side.fresh.get(u.last + 1) ?? []) {
        const it = own.items[x];
        if (it.tag !== "start" || it.name !== words.element) continue;
        const more = letters(own.items.slice(x, it.pair + 1));
        if (length + more.length > room) break;
        parts.push(x);
        length += more.length;
        end = more;
      }
      if (!parts.length || (!before.startsWith(text) && !before.endsWith(end) && length < before.length - 1)) return;
      const lastId = own.items[parts[parts.length - 1]].id;
      if (lastId) this.lastPart.set(n, lastId);
      this.parts.set(u.last + 1, parts);
    });
    // A removed word went into its neighbour where that one holds its letters now, or grew by about as much, since a letter may have been corrected on the way.
    /** How much a word grew that no join accounts for yet. @type {Map<number, number>} */
    const grown = new Map();
    const now = (/** @type {number} */ n) => letters(side.unit(this.words[n])?.items ?? []) + (this.parts.get(this.words[n]?.last + 1) ?? []).map((x) => letters(own.items.slice(x, own.items[x].pair + 1))).join("");
    for (const n of this.changed) grown.set(n, now(n).length - lettersOf(n).length);
    const join = (/** @type {number} */ k, /** @type {number} */ into) => {
      this.gone.delete(k);
      this.joined.set(k, into);
      grown.set(into, (grown.get(into) ?? 0) - lettersOf(k).length);
    };
    /** @type {[number, number][]} */
    const runs = [];
    for (let n = 0; n < this.words.length; n++) {
      if (!this.gone.has(n)) continue;
      const first = n;
      while (this.gone.has(n + 1)) n++;
      runs.push([first, n]);
    }
    const all = (/** @type {number} */ a, /** @type {number} */ b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);
    for (const [a, b] of runs) {
      const text = all(a, b).map(lettersOf).join("");
      if ((grown.get(a - 1) ?? 0) > 0 && now(a - 1) === lettersOf(a - 1) + text) for (const k of all(a, b)) join(k, a - 1);
      else if ((grown.get(b + 1) ?? 0) > 0 && now(b + 1) === text + lettersOf(b + 1)) for (const k of all(a, b)) join(k, b + 1);
    }
    for (const [a, b] of runs) for (const into of [a - 1, b + 1]) for (const k of all(a, b)) if (this.gone.has(k) && (grown.get(into) ?? 0) >= lettersOf(k).length && now(into).includes(lettersOf(k))) join(k, into);
    for (const [a, b] of runs) {
      for (const into of [a - 1, b + 1]) {
        const left = all(a, b).filter((k) => this.gone.has(k));
        const more = grown.get(into) ?? 0;
        if (!left.length || more <= 0) continue;
        // From here on it is likely and not certain, so no decision for one side is offered.
        for (const [c, d] of runs) if (c - 1 === into || d + 1 === into) for (const k of [into, ...all(c, d)]) this.unsure.add(k);
        const [starts, ends] = [now(into).startsWith(lettersOf(into)), now(into).endsWith(lettersOf(into))];
        if (starts !== ends && starts !== (into < a)) continue;
        const alone = left.length > 1 && more > 1 ? left.filter((k) => Math.abs(lettersOf(k).length - more) < 2) : [];
        if (alone.length) for (const k of alone) join(k, into);
        else if (more >= Math.ceil(left.map(lettersOf).join("").length / 2)) for (const k of left) join(k, into);
      }
    }
  }

  /** Where a new item stands among the items of the common state, a half before the next one where parts of a split word follow it. @param {Side} side @param {number} x */
  spot(side, x) {
    const i = side.at[x];
    return this.parts.get(i)?.some((p) => p > x) ? i - 0.5 : i;
  }

  /** Takes back what is known of a word whose change was taken back. @param {Unit} u */
  forget(u) {
    const n = this.words.indexOf(u);
    this.parts.delete(u.last + 1);
    this.lastPart.delete(n);
    this.rest.delete(n);
    this.gone.delete(n);
    this.changed.delete(n);
  }
}

/**
 * A range of words after the changes of one side or of both: a removed end
 * moves to the nearest word left in the range, a joined one to the word it
 * became part of, and the end of a split word to its last part. An identifier
 * the common state does not hold stays. Null where no word of the range is left.
 * @param {Moves[]} moves @param {string} from @param {string} to @param {(side: Moves, id: string) => string} named the new form of an identifier a side gave @returns {{ from: string, to: string } | null}
 */
function followed(moves, from, to, named) {
  const { index, words } = moves[0];
  const a = index.get(from);
  const b = index.get(to);
  const gone = (/** @type {number} */ n) => moves.some((m) => m.gone.has(n) && !m.rest.has(n));
  let first = a ?? -1;
  let last = b ?? -1;
  while (first >= 0 && gone(first)) first = first < (b ?? words.length - 1) ? first + 1 : -2;
  while (last >= 0 && gone(last)) last = last > (a ?? 0) ? last - 1 : -2;
  if (first === -2 || last === -2) return null;
  const word = (/** @type {number} */ n) => moves.reduce((k, m) => m.joined.get(k) ?? k, n);
  const either = (/** @type {"rest" | "lastPart"} */ map, /** @type {number} */ n) => moves.map((m) => named(m, m[map].get(n) ?? "")).find(Boolean);
  return {
    from: first < 0 ? from : (either("rest", first) ?? words[word(first)].id),
    to: last < 0 ? to : (either("rest", last) ?? either("lastPart", word(last)) ?? words[word(last)].id),
  };
}

/**
 * The new marks and comments of a side with the stretch of the common state
 * they cover, from the item after their start to the item after their end.
 * @typedef {{ kind: "mark" | "entry" | "note", id: string, name: string, tag: string, from: number, to: number, open: number, close: number }} Cover
 * @param {Side} side @returns {Cover[]}
 */
function newMarks(side) {
  /** @type {Cover[]} */
  const out = [];
  side.own.items.forEach((x, i) => {
    if (x.tag !== "start" || !side.isNew[i] || !side.isNew[x.pair]) return;
    const from = side.at[i];
    const to = side.at[x.pair];
    if (from < to && side.own.items.slice(i, x.pair).some((_, k) => !side.isNew[i + k])) out.push({ kind: "mark", id: x.id, name: x.name, tag: x.text, from, to, open: i, close: x.pair });
  });
  return out;
}

/** A new mark around parts of a split word only covers that word. @param {Side} side @param {Moves} moves @returns {Cover[]} */
function marksOnParts(side, moves) {
  /** @type {Cover[]} */
  const out = [];
  for (const [i, parts] of moves.parts) {
    const { first } = side.base.units[side.base.items[i - 1].unit];
    for (const x of side.fresh.get(i) ?? []) {
      const it = side.own.items[x];
      if (it.tag === "start" && it.unit < 0 && it.pair > x && parts.some((p) => p > x && p < it.pair) && side.isNew[it.pair] && side.at[it.pair] === i) out.push({ kind: "mark", id: it.id, name: it.name, tag: it.text, from: first, to: i, open: x, close: it.pair });
    }
  }
  return out;
}

/** What the pointers in a tag name: the identifier after each #, and each argument of a pointer scheme. @param {string} tag @returns {string[]} */
function pointed(tag) {
  if (!tag.includes("#")) return [];
  return (readTag(tag, 0).tag?.attributes ?? []).flatMap((a) => {
    const value = decodeValue(tag.slice(a.valueFrom, a.valueTo));
    if (!value.includes("#")) return [];
    const scheme = /#[A-Za-z][\w-]*\(([^)]*)\)/g;
    const args = [...value.matchAll(scheme)].flatMap((m) => m[1].split(/[\s,]+/).filter(Boolean));
    // A pointer with a file or an address before its # leads elsewhere.
    return [...args, ...value.replace(scheme, "").split(/\s+/).filter((p) => p.startsWith("#") && p.length > 1).map((p) => p.slice(1))];
  });
}

/** A tag with identifiers replaced, in its xml:id and in every pointer to them. @param {string} tag @param {Map<string, string>} names */
function renamed(tag, names) {
  const read = readTag(tag, 0).tag;
  if (!read) return tag;
  let out = tag;
  for (const a of [...read.attributes].reverse()) {
    const raw = tag.slice(a.valueFrom, a.valueTo);
    const value = decodeValue(raw);
    const next = a.name === "xml:id"
      ? (names.get(value) ?? value)
      : value.replace(/(^|\s)#([^\s()#]+)(?=\s|$)/g, (m, lead, id) => (names.has(id) ? `${lead}#${names.get(id)}` : m)).replace(/#([A-Za-z][\w-]*)\(([^)]*)\)/g, (_, scheme, args) => `#${scheme}(${args.replace(/[^\s,]+/g, (/** @type {string} */ x) => names.get(x) ?? x)})`);
    if (next !== value) out = out.slice(0, a.valueFrom) + escapeAttribute(next, a.quote) + out.slice(a.valueTo);
  }
  return out;
}

/** A text with identifiers replaced in every tag. @param {string} text @param {Map<string, string>} names */
export function renameIn(text, names) {
  let out = "";
  let at = 0;
  for (const t of scan(text).tokens) {
    if (t.kind !== "start" && t.kind !== "empty") continue;
    out += text.slice(at, t.from) + renamed(text.slice(t.from, t.to), names);
    at = t.to;
  }
  return out + text.slice(at);
}

/** A free identifier near a taken one: its number counted on, or a number added. @param {string} id @param {(id: string) => boolean} taken */
function nextId(id, taken) {
  const m = /^(.*?)(\d+)$/.exec(id);
  for (let n = m ? Number(m[2]) + 1 : 2; ; n++) {
    const next = m && Number.isSafeInteger(n) ? `${m[1]}${n}` : `${id}_${n}`;
    if (!taken(next)) return next;
  }
}

/**
 * A free identifier for an item, as the edition gives them or near the taken one. It counts as taken from here on.
 * @param {Reading} own @param {number} i @param {Set<string>} taken
 * @param {{ words?: WordSlot | null, elsewhere?: (id: string) => boolean, given?: (id: string) => boolean, reserved?: any, lineBreak?: string }} slots as mergeFiles takes them
 */
function freeId(own, i, taken, { words, elsewhere = () => false, given = () => false, reserved = null, lineBreak = "lb" }) {
  const x = own.items[i];
  const used = (/** @type {string} */ id) => taken.has(id) || elsewhere(id) || given(id);
  let next = "";
  if (words?.newId && x.name === words.element) {
    let k = i;
    while (k >= 0 && (own.items[k].name !== lineBreak || own.items[k].tag === "end")) k--;
    const tag = k < 0 ? null : readTag(own.items[k].item, 0).tag;
    const attributes = tag && Object.fromEntries(tag.attributes.map((a) => [a.name, decodeValue(own.items[k].item.slice(a.valueFrom, a.valueTo))]));
    const answer = words.newId({ id: x.id, lineBreak: attributes, ids: [...taken], text: own.text, reserved });
    if (typeof answer === "string" && !used(answer)) next = answer;
  }
  next ||= nextId(x.id, used);
  taken.add(next);
  return next;
}

/**
 * Free identifiers for what is new in `now` and carries one of `kept`, the
 * identifiers a hand-in gave meanwhile to own things of `sent`.
 * @param {{ sent: string[], now: string[], state: string[], kept: Set<string>, slots: Parameters<typeof freeId>[3] & { apparatus?: EntrySlot | null } }} request the texts as handed in, as they are and as the newest state has them
 * @returns {Map<string, string>}
 */
export function namesAside({ sent, now, state, kept, slots }) {
  /** @type {Map<string, string>} */
  const names = new Map();
  if (!kept.size) return names;
  const readings = (/** @type {string[]} */ texts) => texts.flatMap((text) => readItems(text, slots).reading ?? []);
  const [before, own, theirs] = [sent, now, state].map(readings);
  const known = new Set(before.flatMap((r) => [...r.byId.keys()]));
  const taken = new Set([...known, ...kept, ...[...own, ...theirs].flatMap((r) => [...r.byId.keys()])]);
  for (const r of own) for (const [id, i] of r.byId) if (kept.has(id) && !known.has(id) && !names.has(id)) names.set(id, freeId(r, i, taken, slots));
  return names;
}

/**
 * @typedef {{
 *   ok: true, texts: Record<string, string | null>, renamed: Record<string, string>,
 *   reviews: { file: string, id: string, entry: string, by: "mine" | "latest" }[],
 *   follow: { mine: Follow, latest: Follow, both: Follow },
 *   changed: Change[], theirs: Change[],
 * } | { ok: false, stops: Stop[], changed: Change[], theirs: Change[] }} Merged
 *   `texts` are the files with the own changes on top of the newest state. `renamed` maps an own new identifier the
 *   others had given meanwhile to its new form. `reviews` are the new or changed entries of one side whose words the
 *   other side changed. `follow` carries a range of words over the changes of a side or of both. `changed` are the own changes and
 *   `theirs` those of the others by their place in the text as fetched.
 */

/**
 * Puts the own changes on top of the newest state.
 * @param {{
 *   files: FileVersions[], words?: WordSlot | null, apparatus?: EntrySlot | null,
 *   notes?: { mine?: Passage[], latest?: Passage[] },
 *   decisions?: Record<string, "mine" | "latest">,
 *   elsewhere?: (id: string) => boolean, given?: (id: string) => boolean, reserved?: Record<string, number | number[]> | null, lineBreak?: string,
 * }} request the first file is the document and the others its companions; `notes` are passages each side newly
 *   names outside the files, `decisions` settle stops of an earlier call by their key, `elsewhere` says whether a
 *   file not given here holds an identifier, `given` whether one was in use once and is gone, and `reserved` and the attributes of the
 *   element `lineBreak` before a word are what words.newId receives
 * @returns {Merged}
 */
export function mergeFiles({ files, words = null, apparatus = null, notes = {}, decisions = {}, elsewhere = () => false, given = () => false, reserved = null, lineBreak = "lb" }) {
  const slots = { words, apparatus };
  /** @type {Map<string, number>} */
  const numbers = new Map();
  const number = (/** @type {string} */ key) => {
    const known = numbers.get(key);
    if (known !== undefined) return known;
    numbers.set(key, numbers.size);
    return numbers.size - 1;
  };
  /** @type {Stop[]} */
  const stops = [];
  const stop = (/** @type {Partial<Stop> & { kind: StopKind, file: string }} */ s) =>
    stops.push({ key: `${s.file}|${s.kind}|${s.id ?? ""}|${s.entry ?? ""}`, id: "", by: "both", base: null, mine: null, latest: null, mineAt: null, latestAt: null, entry: "", choice: false, detail: "", ...s });

  /** @type {Record<string, string | null>} */
  const whole = {};
  /** @type {{ name: string, base: Reading, mine: Side, latest: Side }[]} */
  const read3 = [];
  const nobodyElse = files.every((f) => f.latest === f.base) && !notes.latest?.length;
  for (const f of files) {
    if (f.base === null || f.mine === null || f.latest === null) {
      if (f.latest === f.base || f.mine === f.latest) whole[f.name] = f.mine;
      else if (f.mine === f.base) whole[f.name] = f.latest;
      else stop({ kind: "file", file: f.name, base: f.base, mine: f.mine, latest: f.latest });
      continue;
    }
    const base = read(f.base, slots, number);
    const mine = f.mine === f.base ? base : read(f.mine, slots, number);
    const latest = f.latest === f.base ? base : read(f.latest, slots, number);
    const bad = !mine.reading ? mine : !latest.reading ? latest : base;
    if (!base.reading || !mine.reading || !latest.reading) {
      stop({ kind: "unreadable", file: f.name, by: mine.reading ? "both" : "mine", detail: bad.why });
      continue;
    }
    read3.push({ name: f.name, base: base.reading, mine: new Side(base.reading, mine.reading), latest: new Side(base.reading, latest.reading) });
  }
  const changed = read3.flatMap((f) => changesOf(f, f.mine, apparatus));
  const theirs = read3.flatMap((f) => changesOf(f, f.latest, apparatus));
  if (stops.length) return { ok: false, stops, changed, theirs };

  const main = read3.find((f) => f.name === files[0]?.name);
  const none = new Moves(new Side({ text: "", items: [], units: [], byId: new Map() }, { text: "", items: [], units: [], byId: new Map() }), null);
  const moves = { mine: main ? new Moves(main.mine, words) : none, latest: main ? new Moves(main.latest, words) : none };
  /** @type {Map<string, string>} */
  let names = new Map();
  /** @type {(over: Moves[]) => Follow} */
  const along = (over) => (from, to) => {
    // Own identifiers were moved out of the way of the others, so one of theirs is meant here.
    const there = (/** @type {string} */ id) => moves.latest.dropped.get(id) ?? id;
    const place = followed(over, there(from), there(to), (m, id) => (m === moves.mine ? (names.get(id) ?? id) : id));
    // Who split the same word knew its parts when naming the first one as the end.
    const n = moves.mine.index.get(to) ?? -1;
    return place && over.length === 1 && moves.mine.lastPart.has(n) && moves.latest.lastPart.has(n) ? { from: place.from, to } : place;
  };
  const follow = { mine: along([moves.mine]), latest: along([moves.latest]), both: along([moves.latest, moves.mine]) };
  names = rename(read3, words, apparatus, elsewhere, given, reserved, lineBreak);
  if (nobodyElse && !names.size) {
    const own = new Map(read3.map((f) => [f.name, { items: f.mine.own.items, own: f.mine.own.items.map((_, i) => !!f.mine.isNew[i] || f.mine.fate[f.mine.at[i]] === CHANGED) }]));
    checkIds(read3, own, elsewhere, stop);
    if (stops.length) return { ok: false, stops, changed, theirs };
    return { ok: true, texts: Object.fromEntries(files.map((f) => [f.name, f.mine])), renamed: {}, reviews: [], follow, changed, theirs };
  }

  const noted = { mine: new Set((notes.mine ?? []).flatMap((n) => [n.from, n.to])), latest: new Set((notes.latest ?? []).flatMap((n) => [n.from, n.to])) };
  for (const f of read3) settleUnits(f, f === main ? moves : { mine: none, latest: none }, noted, apparatus?.anchor ?? "", decisions, stop, f === main);
  // Who names an own part that a decision took back means the word it came from.
  for (const [part, word] of moves.mine.dropped) names.set([...names].find(([, now]) => now === part)?.[0] ?? part, word);
  if (main) coverStops(main, read3, { words, apparatus, notes, moves, names }, stop);
  const reviews = main ? reviewed(main, read3, { apparatus, moves }) : [];
  if (stops.length) return { ok: false, stops, changed, theirs };

  /** @type {Record<string, string | null>} */
  const texts = { ...whole };
  /** @type {Map<string, { items: Item[], own: boolean[] }>} */
  const merged = new Map();
  const nothing = { moves: { mine: none, latest: none }, ends: { mine: new Map(), latest: new Map() } };
  for (const f of read3) {
    const out = f === main ? assemble(f, moves, { mine: partners(f, read3, "mine", apparatus), latest: partners(f, read3, "latest", apparatus) }) : assemble(f, nothing.moves, nothing.ends);
    texts[f.name] = out.text;
    merged.set(f.name, out);
    if (out.broken) stop({ kind: "broken", file: f.name, detail: out.broken });
  }
  if (main) checkEmptied(main, read3, moves, apparatus, stop);
  checkIds(read3, merged, elsewhere, stop);
  if (stops.length) return { ok: false, stops, changed, theirs };
  return { ok: true, texts: Object.fromEntries(files.map((f) => [f.name, texts[f.name]])), renamed: Object.fromEntries(names), reviews, follow, changed, theirs };
}

/** The changes of a side by their place in the common state, told apart by what they concern. @param {{ name: string, base: Reading }} f @param {Side} side @param {EntrySlot | null} apparatus */
function changesOf({ name, base }, side, apparatus) {
  /** @type {Change[]} */
  const out = [];
  const add = (/** @type {number} */ i, /** @type {number} */ to, /** @type {Item[]} */ gone, /** @type {number[]} */ run) => {
    const own = run.map((x) => side.own.items[x]);
    const items = [...gone, ...own];
    const entry = base.units[base.items[i].unit]?.kind === "entry" || (!!apparatus && items.some((x) => x.name === apparatus.entry));
    // An anchor set into a word parts its letters without changing them.
    const without = (/** @type {Item[]} */ list) => list.filter((x) => x.name !== apparatus?.anchor).map((x) => x.text).join("");
    out.push({ file: name, from: base.items[i].from, to, kind: entry ? "entry" : apparatus && items.some((x) => x.name === apparatus.anchor) && without(gone) === without(own) ? "anchor" : "text" });
  };
  for (let i = 0; i < base.items.length; i++) {
    const fresh = side.fresh.get(i);
    if (fresh) add(i, base.items[i].from, [], fresh);
    if (side.fate[i] === KEEP || side.fate[i] === LAYOUT) continue;
    let j = i;
    while (side.inside[j + 1]) j++;
    add(i, base.items[j].from + base.items[j].item.length, base.items.slice(i, j + 1), side.fate[i] === CHANGED ? [side.to[i]] : (side.runs.get(i) ?? []));
    i = j;
  }
  return out;
}

/**
 * Gives every own new identifier that the newest state holds as well a free
 * one, with each own pointer to it. The same for a new word under the
 * identifier of another word that was removed since the state fetched, as a
 * numbering by the highest number in the text gives it: notes and pointers of
 * others still mean the removed word.
 * @param {{ name: string, base: Reading, mine: Side, latest: Side }[]} files @param {WordSlot | null} words @param {EntrySlot | null} apparatus @param {(id: string) => boolean} elsewhere @param {(id: string) => boolean} given @param {any} reserved @param {string} lineBreak */
function rename(files, words, apparatus, elsewhere, given, reserved, lineBreak) {
  /** @type {Map<string, string>} */
  const names = new Map();
  const has = (/** @type {"mine" | "latest"} */ side, /** @type {string} */ id) => files.some((f) => f[side].own.byId.has(id));
  /** The new entries of a side as written, by each anchor they name. @param {"mine" | "latest"} who */
  const naming = (who) => {
    /** @type {Map<string, string>} */
    const out = new Map();
    if (!apparatus) return out;
    for (const { [who]: side } of files) {
      for (const u of side.own.units) {
        if (u.kind !== "entry" || !side.isNew[u.first]) continue;
        const items = side.own.items.slice(u.first, u.last + 1);
        const text = items.map((x) => (x.tag && x.tag !== "end" ? plainTag(x.item) : x.item)).join(" ");
        for (const id of pointed(items[0].item)) out.set(id, (out.get(id) ?? "") + text);
      }
    }
    return out;
  };
  const entries = { mine: naming("mine"), latest: naming("latest") };
  /** Whether the common state gave the identifier of a new word to one with other letters, so it is not that word at another place. @param {typeof files[number]} f @param {number} i */
  const reused = (f, i) => {
    const x = f.mine.own.items[i];
    const at = f.base.byId.get(x.id);
    const letters = (/** @type {Item[]} */ items, /** @type {number} */ k) => items.slice(k, items[k].pair + 1).map((y) => (y.tag ? "" : y.text)).join("");
    return x.name === words?.element && at !== undefined && letters(f.base.items, at) !== letters(f.mine.own.items, i);
  };
  const taken = new Set(files.flatMap((f) => [...f.base.byId.keys(), ...f.latest.own.byId.keys(), ...f.mine.own.byId.keys()]));
  for (const f of files) {
    const own = f.mine.own;
    own.items.forEach((x, i) => {
      if (!x.id || !f.mine.isNew[i] || (files.some((g) => g.base.byId.has(x.id)) ? !reused(f, i) : !has("latest", x.id))) return;
      // The same thing made twice at the same place, such as the same word split by both, is one change.
      const at = f.latest.own.byId.get(x.id);
      if (at !== undefined && f.latest.at[at] === f.mine.at[i] && entries.mine.get(x.id) === entries.latest.get(x.id) && same(own.items.slice(i, x.pair + 1), f.latest.own.items.slice(at, f.latest.own.items[at].pair + 1))) return;
      names.set(x.id, freeId(own, i, taken, { words, elsewhere, given, reserved, lineBreak }));
    });
  }
  if (!names.size) return names;
  for (const f of files)
    f.mine.own.items.forEach((x, i) => {
      if (!x.tag || x.tag === "end" || (!f.mine.isNew[i] && f.mine.fate[f.mine.at[i]] !== CHANGED)) return;
      x.text = renamed(x.text, names);
      if (names.has(x.id)) x.id = /** @type {string} */ (names.get(x.id));
    });
  return names;
}

/** Whether two runs of items read the same, white space aside. @param {Item[]} a @param {Item[]} b */
const same = (a, b) => a.length === b.length && a.every((x, i) => x.text === b[i].text || (x.tag !== "" && x.tag !== "end" && x.name === b[i].name && plainTag(x.text) === plainTag(b[i].text)));

/** A stretch of a side from one item to another with its text. @param {Side} s @param {number} first @param {number} last */
function pieceOf(s, first, last) {
  const [a, b] = [s.own.items[first], s.own.items[last]];
  const span = { from: a.from, to: b.from + b.item.length };
  return { span, text: s.own.text.slice(span.from, span.to) };
}

/** Whether both sides moved a thing to the same place and left it alike. @param {Side} mine @param {number} x @param {Side} latest @param {number} y */
const alike = (mine, x, latest, y) => mine.at[x] === latest.at[y] && same(mine.own.items.slice(x, mine.own.items[x].pair + 1), latest.own.items.slice(y, latest.own.items[y].pair + 1));

/**
 * Whether what both sides moved to the same place comes out once. Where one
 * side also replaced what stands there, its run holds the thing beside the
 * addition of the other, which leaves it out as long as nothing of either
 * side stands between the two.
 * @param {Side} mine @param {number} x @param {Side} latest @param {number} y
 */
function once(mine, x, latest, y) {
  const held = (/** @type {Side} */ s, /** @type {number} */ k) => !!s.runs.get(s.at[k])?.includes(k);
  if (held(mine, x) === held(latest, y)) return true;
  const [free, k, other, j] = held(mine, x) ? [latest, y, mine, x] : [mine, x, latest, y];
  const run = free.fresh.get(free.at[k]) ?? [];
  if (!run.includes(k)) return true;
  const end = Math.max(k, free.own.items[k].pair);
  if (run[run.length - 1] !== end || other.runs.get(other.at[j])?.[0] !== j) return false;
  for (let n = k; n <= end; n++) drop(free, n);
  return true;
}

/**
 * Stops where both sides changed the same word, entry or other place, unless
 * both made the same change, which then counts once.
 * @param {{ name: string, base: Reading, mine: Side, latest: Side }} f
 * @param {{ mine: Moves, latest: Moves }} moves @param {{ mine: Set<string>, latest: Set<string> }} noted the words new notes of each side name @param {string} anchor the element of the anchors of entries @param {Record<string, "mine" | "latest">} decisions @param {(s: any) => void} stop @param {boolean} main whether the file is the document
 */
function settleUnits({ name, base, mine, latest }, moves, noted, anchor, decisions, stop, main) {
  /** Whether the further parts a side split a word into can be dropped: nothing else of that side begins or ends at them. @param {Side} s @param {"mine" | "latest"} who @param {Unit} u */
  const droppable = (s, who, u) => {
    // A comment that begins or ends inside the word would lose its place.
    if (anchor) for (let i = u.first + 1; i <= u.last; i++) if (s.fresh.get(i)?.some((x) => s.own.items[x].name === anchor)) return false;
    const parts = moves[who].parts.get(u.last + 1);
    if (!parts) return true;
    const end = s.own.items[parts[parts.length - 1]].pair;
    const within = (/** @type {number} */ x) => parts.some((p) => p <= x && x <= s.own.items[p].pair);
    return (s.fresh.get(u.last + 1) ?? []).every((x) => x > end || (within(x) && s.own.items[x].name !== anchor)) && !parts.some((p) => noted[who].has(s.own.items[p].id));
  };
  /** The unit as a side has it, with the further parts it was split into. @param {Side} s @param {Moves} m @param {Unit} u */
  const version = (s, m, u) => {
    const now = s.unit(u);
    const parts = m.parts.get(u.last + 1);
    if (!now || !parts) return now;
    const last = s.own.items[s.own.items[parts[parts.length - 1]].pair];
    const span = { from: now.span.from, to: last.from + last.item.length };
    return { items: [...now.items, ...parts.flatMap((x) => s.own.items.slice(x, s.own.items[x].pair + 1))], span, text: s.own.text.slice(span.from, span.to) };
  };
  /** Whether a side joined the word with another one, or removed it and left the rest of it as a word of its own. @param {Moves} m @param {Unit} u */
  const joins = (m, u) => {
    if (!m.joined.size && !m.rest.size && !m.unsure.size) return false;
    const n = m.words.indexOf(u);
    return n >= 0 && (m.joined.has(n) || m.rest.has(n) || m.unsure.has(n) || [...m.joined.values()].includes(n));
  };
  /** Where the letters of a removed word went: into a neighbour, into a new word or nowhere. @param {Moves} m @param {Unit} u */
  const went = (m, u) => {
    const n = m.words.indexOf(u);
    return m.rest.has(n) ? "rest" : (m.joined.get(n) ?? "");
  };
  for (const u of base.units) {
    if (!mine.touches(u) || !latest.touches(u)) continue;
    const a = version(mine, moves.mine, u);
    const b = version(latest, moves.latest, u);
    const joined = [joins(moves.mine, u), joins(moves.latest, u)];
    // A comment set into a word leaves its letters alone, unless the word is not one word any more.
    const whole = !joined[0] && !joined[1] && !moves.mine.parts.has(u.last + 1) && !moves.latest.parts.has(u.last + 1);
    if (u.kind === "word" && whole && (!mine.touches(u, anchor) || !latest.touches(u, anchor))) continue;
    const id = u.id || String(base.items[u.first].from);
    const pure = (/** @type {Side} */ s) => !s.swapped[u.first];
    const [movedMine, movedLatest] = [mine.unitMovedTo(u), latest.unitMovedTo(u)];
    // Moved by one side, a removal or change by the other would be undone where it stands now.
    if (movedMine >= 0 || movedLatest >= 0) {
      if (movedMine >= 0 && movedLatest >= 0 && alike(mine, movedMine, latest, movedLatest) && once(mine, movedMine, latest, movedLatest)) continue;
      const now = (/** @type {Side} */ s, /** @type {number} */ x) => (x < 0 ? null : pieceOf(s, x, s.own.items[x].pair));
      const [m, l] = [a ?? now(mine, movedMine), b ?? now(latest, movedLatest)];
      stop({ kind: u.kind, file: name, id, key: keyOf(name, u.kind, id, m?.text, l?.text), base: base.text.slice(base.items[u.first].from, base.items[u.last].from + base.items[u.last].item.length), mine: m?.text ?? null, latest: l?.text ?? null, mineAt: m?.span ?? null, latestAt: l?.span ?? null });
      continue;
    }
    // Removed by one and joined to its neighbour by the other, its letters would come back unseen.
    if (!a && !b && pure(mine) && pure(latest) && went(moves.mine, u) !== "rest" && went(moves.mine, u) === went(moves.latest, u)) continue;
    if (a && b && same(a.items, b.items) && joined[0] === joined[1] && mine.undo(u.first, u.last)) continue;
    // A joined word reaches into its neighbour, and so does the rest of a removed one, so choosing a side for one of the two would lose or double letters.
    const choice = !joined[0] && !joined[1] && droppable(mine, "mine", u) && droppable(latest, "latest", u);
    const swap = (/** @type {Side} */ s) => {
      const run = s.runs.get(u.first);
      if (!run) return null;
      const first = s.own.items[run[0]];
      const last = s.own.items[run[run.length - 1]];
      return { span: { from: first.from, to: last.from + last.item.length }, text: s.own.text.slice(first.from, last.from + last.item.length) };
    };
    const [x, y] = [a ?? swap(mine), b ?? swap(latest)];
    const key = keyOf(name, u.kind, id, x?.text, y?.text);
    const chosen = choice ? decisions[key] : undefined;
    const loser = chosen === "mine" ? "latest" : "mine";
    const side = chosen === "mine" ? latest : mine;
    if (chosen && side.undo(u.first, u.last)) {
      for (const x of moves[loser].parts.get(u.last + 1) ?? []) {
        moves[loser].dropped.set(side.own.items[x].id, u.id);
        for (let k = x; k <= side.own.items[x].pair; k++) drop(side, k);
      }
      moves[loser].forget(u);
      continue;
    }
    const from = base.items[u.first].from;
    stop({ kind: u.kind, file: name, id, key, base: base.text.slice(from, base.items[u.last].from + base.items[u.last].item.length), mine: x?.text ?? null, latest: y?.text ?? null, mineAt: x?.span ?? null, latestAt: y?.span ?? null, choice });
  }
  const heavy = (/** @type {number} */ fate) => fate !== KEEP && fate !== LAYOUT;
  const endOf = (/** @type {Side} */ s, /** @type {number} */ i) => {
    let j = i;
    while (s.inside[j + 1]) j++;
    return j;
  };
  /** What a side has in place of a stretch, null for nothing. @param {Side} s @param {number} from @param {number} to */
  const shown = (s, from, to) => {
    const list = [];
    for (let k = from; k <= to; k++) list.push(...(k > from ? (s.fresh.get(k) ?? []) : []), ...(s.runs.get(k) ?? []), ...(s.to[k] >= 0 ? [s.to[k]] : []));
    return list.length ? pieceOf(s, Math.min(...list), Math.max(...list)) : null;
  };
  /**
   * What a side put before an item as content of its own: the letters, words
   * and empty elements. The further parts of a split word belong to that word,
   * the anchors of comments and what opens or closes a mark to what they
   * surround, and entries stand side by side, as does in a companion whatever
   * has an identifier.
   * @param {Side} s @param {Moves} m @param {number} i
   */
  const added = (s, m, i) => {
    const run = s.fresh.get(i) ?? [];
    const parts = m.parts.get(i) ?? [];
    const rest = new Set(m.rest.values());
    /** @type {number[]} */
    const out = [];
    for (let k = 0; k < run.length; k++) {
      const x = s.own.items[run[k]];
      if (x.tag && !run.includes(x.pair)) continue;
      const end = x.tag ? run.indexOf(x.pair) : k;
      const apart = parts.includes(run[k]) || (x.id && (rest.has(x.id) || !main)) || (anchor && x.name === anchor) || s.own.units[x.unit]?.kind === "entry";
      // A mark around parts holds them, so it is looked into.
      if (!apart && x.tag === "start" && parts.some((p) => p > run[k] && p < x.pair)) continue;
      if (!apart) out.push(...run.slice(k, end + 1));
      k = Math.max(k, end);
    }
    return out;
  };
  /** Stops where both sides put something different before one item, since nothing says which comes first or whether both are meant. @param {number} i */
  const meet = (i) => {
    if (!mine.fresh.has(i) || !latest.fresh.has(i) || (i > 0 && base.items[i].unit >= 0 && base.items[i - 1].unit === base.items[i].unit)) return;
    const [x, y] = [added(mine, moves.mine, i), added(latest, moves.latest, i)];
    if (!x.length || !y.length || same(x.map((k) => mine.own.items[k]), y.map((k) => latest.own.items[k]))) return;
    const [a, b] = [pieceOf(mine, x[0], x[x.length - 1]), pieceOf(latest, y[0], y[y.length - 1])];
    const id = String(base.items[i].from);
    const key = keyOf(name, "place", id, a.text, b.text);
    const alone = (/** @type {Side} */ s, /** @type {"mine" | "latest"} */ who, /** @type {number[]} */ list) => list.length === s.fresh.get(i)?.length && !list.some((k) => (anchor && s.own.items[k].name === anchor) || noted[who].has(s.own.items[k].id));
    const choice = alone(mine, "mine", x) && alone(latest, "latest", y);
    if (choice && decisions[key]) {
      (decisions[key] === "mine" ? latest : mine).fresh.delete(i);
      return;
    }
    stop({ kind: "place", file: name, id, key, base: "", mine: a.text, latest: b.text, mineAt: a.span, latestAt: b.span, choice });
  };
  /** The same addition by both counts once, also where one side put it in place of what stands there. @param {Side} s the side that replaced @param {Side} other @param {Moves} m of the other @param {number} i */
  const repeated = (s, other, m, i) => {
    if (s.fate[i] !== REPLACED || heavy(other.fate[i])) return;
    const run = (s.runs.get(i) ?? []).map((k) => s.own.items[k]);
    for (const at of [i, endOf(s, i) + 1]) {
      const added = other.fresh.get(at);
      // The further parts of a split word belong to that word.
      if (!added || m.parts.has(at) || added.some((k) => other.own.items[k].tag && !added.includes(other.own.items[k].pair))) continue;
      if (same(added.map((k) => other.own.items[k]), run)) other.fresh.delete(at);
    }
  };
  for (let i = 0; i < base.items.length; i++) {
    repeated(mine, latest, moves.latest, i);
    repeated(latest, mine, moves.mine, i);
    const unit = base.items[i].unit;
    const [m, l] = [mine.fate[i], latest.fate[i]];
    const at = base.items[i].from;
    meet(i);
    if (heavy(m) && heavy(l) && unit < 0) {
      const gone = m === GONE && l === GONE && !mine.swapped[i] && !latest.swapped[i];
      const [x, y] = [mine.movedTo(i), latest.movedTo(i)];
      const moved = (x >= 0 || y >= 0) && !(x >= 0 && y >= 0 && alike(mine, x, latest, y) && once(mine, x, latest, y));
      if (gone && !moved) continue;
      if (m === CHANGED && l === CHANGED && mine.own.items[mine.to[i]].text === latest.own.items[latest.to[i]].text) continue;
      // The whole stretch either side wrote anew, so what is shown is what a decision takes back.
      let [from, to] = [i, i];
      for (let grown = true; grown; ) {
        grown = false;
        for (const s of [mine, latest]) {
          while (from > 0 && s.inside[from]) [from, grown] = [from - 1, true];
          while (s.inside[to + 1]) [to, grown] = [to + 1, true];
        }
      }
      const runs = [mine, latest].map((s) => (s.fate[i] === REPLACED && from === i && endOf(s, i) === to ? (s.runs.get(i) ?? []).map((k) => s.own.items[k]) : null));
      if (runs[0] && runs[1] && same(runs[0], runs[1]) && mine.undo(from, to)) {
        i = to;
        continue;
      }
      const elsewhere = (/** @type {Side} */ s) => {
        for (let k = from; k <= to; k++) if (s.movedTo(k) >= 0) return s.movedTo(k);
        return -1;
      };
      const [p, q] = [elsewhere(mine), elsewhere(latest)];
      const [a, b] = [shown(mine, from, to) ?? (p < 0 ? null : pieceOf(mine, p, p)), shown(latest, from, to) ?? (q < 0 ? null : pieceOf(latest, q, q))];
      const id = String(base.items[from].from);
      const key = keyOf(name, "place", id, a?.text, b?.text);
      const choice = p < 0 && q < 0;
      if (choice && decisions[key] && (decisions[key] === "mine" ? latest : mine).undo(from, to)) {
        i = to;
        continue;
      }
      stop({ kind: "place", file: name, id, key, base: base.text.slice(base.items[from].from, base.items[to].from + base.items[to].item.length), mine: a?.text ?? null, latest: b?.text ?? null, mineAt: a?.span ?? null, latestAt: b?.span ?? null, choice });
      i = to;
      continue;
    }
    // One side added something within a passage the other removed or wrote anew.
    for (const [adds, removes] of [[mine, latest], [latest, mine]]) {
      const run = adds.fresh.get(i);
      if (!run?.length || !removes.inside[i] || (unit >= 0 && i > 0 && base.items[i - 1].unit === unit)) continue;
      const first = adds.own.items[run[0]];
      const last = adds.own.items[run[run.length - 1]];
      const span = { from: first.from, to: last.from + last.item.length };
      const text = adds.own.text.slice(span.from, span.to);
      stop({ kind: "removed", file: name, id: String(at), mine: adds === mine ? text : null, latest: adds === latest ? text : null, mineAt: adds === mine ? span : null, latestAt: adds === latest ? span : null });
    }
  }
}

/**
 * The key of a stop a decision can settle. It holds both versions, so a
 * decision never counts for a version nobody has seen.
 * @param {string} file @param {string} kind @param {string} id @param {string | null | undefined} mine @param {string | null | undefined} latest
 */
const keyOf = (file, kind, id, mine, latest) => `${file}|${kind}|${id}|${JSON.stringify([mine ?? null, latest ?? null])}`;

/** The stretch of the common state from one item of a side to another, widened to whole words, since a comment may begin and end inside one. @param {Side} side @param {number} open @param {number} close */
function stretch(side, open, close) {
  const { items, units } = side.base;
  let from = side.at[open];
  let to = side.isNew[close] ? side.at[close] : side.at[close] + 1;
  if (items[from]?.unit >= 0) from = units[items[from].unit].first;
  if (to > 0 && items[to]?.unit >= 0 && items[to].unit === items[to - 1].unit) to = units[items[to].unit].last + 1;
  return { from, to, open, close };
}

/** The entries a side added or changed, with the stretch of the document between their anchors. @param {{ name: string, base: Reading, mine: Side, latest: Side }} main @param {{ name: string, base: Reading, mine: Side, latest: Side }[]} files @param {"mine" | "latest"} who @param {EntrySlot | null} apparatus */
function entriesOf(main, files, who, apparatus) {
  /** @type {(Cover & { fresh: boolean, end: number })[]} */
  const out = [];
  if (!apparatus) return out;
  const doc = main[who];
  const place = (/** @type {string} */ pointer) => (pointer.startsWith("#") ? doc.own.byId.get(pointer.slice(1)) : undefined);
  for (const f of files) {
    const side = f[who];
    side.own.units.forEach((u) => {
      if (u.kind !== "entry") return;
      const fresh = !!side.isNew[u.first];
      if (!fresh && !side.touches(f.base.units[f.base.items[side.at[u.first]].unit])) return;
      const tag = side.own.items[u.first].item;
      const [a, b] = [place(valueOf(tag, apparatus.from)), place(valueOf(tag, apparatus.to))];
      if (a === undefined || b === undefined) return;
      out.push({ kind: "entry", id: side.own.items[u.first].id || valueOf(tag, apparatus.from).slice(1), name: apparatus.entry, tag, ...stretch(doc, a, doc.own.items[b].pair), end: b, fresh });
    });
  }
  return out;
}

/** The anchors of the new entries of a side, each with its partner. @param {{ name: string, base: Reading, mine: Side, latest: Side }} main @param {{ name: string, base: Reading, mine: Side, latest: Side }[]} files @param {"mine" | "latest"} who @param {EntrySlot | null} apparatus */
const partners = (main, files, who, apparatus) => new Map(entriesOf(main, files, who, apparatus).filter((e) => e.fresh).flatMap((e) => /** @type {[number, number][]} */ ([[e.open, e.end], [e.end, e.open]])));

/**
 * Stops where one side removed a word on which the other newly commented or
 * put a mark, and where new marks of both sides cross or are of one kind and
 * meet, since the reader of the file could not tell them apart.
 * @param {{ name: string, base: Reading, mine: Side, latest: Side }} main @param {{ name: string, base: Reading, mine: Side, latest: Side }[]} files
 * @param {{ words: WordSlot | null, apparatus: EntrySlot | null, notes: { mine?: Passage[], latest?: Passage[] }, moves: { mine: Moves, latest: Moves }, names: Map<string, string> }} context
 * @param {(s: any) => void} stop
 */
function coverStops(main, files, { words, apparatus, notes, moves, names }, stop) {
  const marks = { mine: newMarks(main.mine), latest: newMarks(main.latest) };
  const parts = { mine: marksOnParts(main.mine, moves.mine), latest: marksOnParts(main.latest, moves.latest) };
  const { base } = main;
  for (const [who, other] of /** @type {const} */ ([["mine", "latest"], ["latest", "mine"]])) {
    const removes = main[other];
    /** @type {Cover[]} */
    const named = (notes[who] ?? []).flatMap((n) => {
      const [a, b] = [n.from, n.to].map((id) => main[who].own.byId.get(id));
      if (a === undefined || b === undefined) return [];
      return [{ kind: "note", id: n.id, name: "", tag: "", ...stretch(main[who], a, main[who].own.items[b].pair) }];
    });
    const covers = [...marks[who], ...entriesOf(main, files, who, apparatus).filter((e) => e.fresh), ...named];
    if (!covers.length) continue;
    /** @type {{ first: number, last: number, id: string, joined: number }[]} */
    const lost = [];
    if (words) {
      moves[other].words.forEach((u, n) => {
        if (moves[other].gone.has(n)) lost.push({ ...u, joined: -1 });
        else if (moves[other].joined.has(n)) lost.push({ ...u, joined: moves[other].words[/** @type {number} */ (moves[other].joined.get(n))].first });
      });
    } else {
      base.items.forEach((x, i) => {
        if (!x.tag && x.text && removes.fate[i] === GONE && !removes.swapped[i]) lost.push({ first: i, last: i, id: String(x.from), joined: -1 });
      });
    }
    for (const c of covers) {
      const word = lost.find((w) => w.first >= c.from && w.first < c.to && (w.joined < 0 || w.joined < c.from || w.joined >= c.to));
      if (!word) continue;
      const text = base.text.slice(base.items[word.first].from, base.items[word.last].from + base.items[word.last].item.length);
      const span = c.open >= 0 ? { from: main[who].own.items[c.open].from, to: main[who].own.items[c.close].from + main[who].own.items[c.close].item.length } : null;
      const shown = { [who]: span && main[who].own.text.slice(span.from, span.to), [`${who}At`]: span };
      stop({ kind: "removedUnder", file: main.name, id: word.id || String(base.items[word.first].from), entry: names.get(c.id) ?? (c.id || c.name), detail: c.kind, base: text, ...shown });
    }
  }
  const cut = (/** @type {"mine" | "latest"} */ who) => marks[who].map((c) => ({ ...c, from: moves[who].spot(main[who], c.open), to: moves[who].spot(main[who], c.close) }));
  for (const a of [...cut("mine"), ...parts.mine])
    for (const b of [...cut("latest"), ...parts.latest]) {
      if (a.from >= b.to || b.from >= a.to) continue;
      const level = a.from === b.from && a.to === b.to && !parts.mine.includes(a) && !parts.latest.includes(b);
      if (a.name === b.name && level && a.tag === b.tag) {
        // The same mark by both is one mark.
        for (const x of [a.open, a.close]) drop(main.mine, x);
        continue;
      }
      const crossed = (a.from < b.from && a.to < b.to) || (b.from < a.from && b.to < a.to);
      if (a.name !== b.name && !crossed) continue;
      const show = (/** @type {Side} */ s, /** @type {Cover} */ c) => ({ from: s.own.items[c.open].from, to: s.own.items[c.close].from + s.own.items[c.close].item.length });
      const [x, y] = [show(main.mine, a), show(main.latest, b)];
      stop({ kind: "mark", file: main.name, id: String(base.items[Math.floor(Math.max(a.from, b.from))].from), entry: `${a.open}/${b.open}`, mine: main.mine.own.text.slice(x.from, x.to), latest: main.latest.own.text.slice(y.from, y.to), mineAt: x, latestAt: y });
    }
}

/** Leaves a new item of a side out. @param {Side} side @param {number} x */
function drop(side, x) {
  for (const map of [side.fresh, side.runs])
    for (const [i, run] of map) if (run.includes(x)) map.set(i, run.filter((y) => y !== x));
}

/** The new or changed entries of one side whose words the other side changed. @param {{ name: string, base: Reading, mine: Side, latest: Side }} main @param {any[]} files @param {{ apparatus: EntrySlot | null, moves: { mine: Moves, latest: Moves } }} context */
function reviewed(main, files, { apparatus, moves }) {
  /** @type {{ file: string, id: string, entry: string, by: "mine" | "latest" }[]} */
  const out = [];
  for (const [who, other] of /** @type {const} */ ([["mine", "latest"], ["latest", "mine"]])) {
    for (const e of entriesOf(main, files, who, apparatus)) {
      const n = moves[other].words.findIndex((u, k) => u.first >= e.from && u.first < e.to && (moves[other].changed.has(k) || moves[other].gone.has(k)));
      if (n >= 0) out.push({ file: main.name, id: moves[other].words[n].id, entry: e.id, by: other });
    }
  }
  return out;
}

/**
 * The new items before one item of the common state in the order in which
 * both sides fit: what closes, what is complete in itself, what opens. Of two
 * that close the inner comes first, of two that open the outer. The further
 * parts of a word one side split come before everything the other put behind
 * that word, so a comment that ends there covers all of it.
 * @param {number} i @param {Side} latest @param {Side} mine @param {{ mine: Moves, latest: Moves }} moves @param {{ mine: Map<number, number>, latest: Map<number, number> }} ends
 * @returns {{ side: Side, x: number }[]}
 */
function ordered(i, latest, mine, moves, ends) {
  const both = [{ side: latest, m: moves.latest, e: ends.latest }, { side: mine, m: moves.mine, e: ends.mine }];
  const lists = both.map(({ side, m, e }) => {
    const items = side.own.items;
    const run = side.fresh.get(i) ?? [];
    /** @type {{ side: Side, x: number, upto: number, rank: number, depth: number, before?: any, led?: boolean }[]} `before` is the atom of the other side it has to stand before, `led` says that it goes with a closing one behind it */
    const atoms = [];
    for (let p = 0; p < run.length; p++) {
      const x = run[p];
      const it = items[x];
      let upto = x;
      let rank = 1;
      let depth = 0;
      if (it.tag === "end") {
        rank = 0;
        depth = -m.spot(side, it.pair);
      } else if (it.tag === "start" && run.includes(it.pair)) upto = it.pair;
      else if (it.tag === "start") {
        rank = 2;
        depth = -m.spot(side, it.pair);
      }
      const partner = e.get(x);
      if (partner !== undefined && rank === 1) {
        rank = partner < x ? 0 : 2;
        depth = -m.spot(side, partner);
      }
      if (m.parts.get(i)?.some((p) => p >= x && p <= upto)) rank = -1;
      atoms.push({ side, x, upto, rank, depth });
      while (p + 1 < run.length && run[p + 1] <= upto) p++;
    }
    // The order within a side stays: what stands before a further part or a closing item goes with it, and so does what follows an opening one.
    for (const rank of [0, -1]) {
      for (let p = atoms.length - 2; p >= 0; p--) if (atoms[p + 1].rank === rank && atoms[p].rank > rank) Object.assign(atoms[p], { rank, depth: atoms[p + 1].depth, led: rank === 0 });
    }
    for (let p = 1; p < atoms.length; p++) if (atoms[p - 1].rank === 2) Object.assign(atoms[p], { rank: 2, depth: atoms[p - 1].depth });
    return atoms;
  });
  const [l, own] = lists;
  // What both added alike at this place, white space aside, stands once.
  const items = (/** @type {typeof l[number]} */ a) => a.side.own.items.slice(a.x, a.upto + 1);
  // What stands before a part both split off alike stays before it.
  let part = null;
  for (const a of [...own].reverse()) {
    if (a.rank !== -1) continue;
    part = l.find((b) => b.rank === -1 && same(items(a), items(b))) ?? part;
    a.before = part;
  }
  const fitted = own.filter((a) => (Math.abs(a.rank - 1) === 1 && !a.side.own.items[a.x].id) || !l.some((b) => same(items(a), items(b))));
  /** Whether the white space before an atom says that it belongs to what precedes it (0), to what follows it (2) or to neither (1). @param {typeof l[number]} a */
  const lean = (a) => {
    const before = a.side.own.items[a.x].space;
    const after = a.side.own.items[a.upto + 1]?.space ?? "";
    return before === "" && after !== "" ? 0 : before !== "" && after === "" ? 2 : 1;
  };
  /** Whether an atom is complete in itself, so it closes no element. @param {typeof l[number]} a */
  const alone = (a) => a.side.own.items[a.x].tag === "empty" || a.upto > a.x;
  const mineFirst = (/** @type {typeof l[number]} */ m, /** @type {typeof l[number]} */ o) => {
    if (m.rank !== o.rank) return m.rank < o.rank;
    if (m.rank === -1) return m.before === o;
    // A comment of one side that ends here does not cover what the other put behind its last word.
    if (m.rank === 0 && !!m.led !== !!o.led && alone(m.led ? o : m)) return !m.led;
    if (m.rank === 0) return m.depth <= o.depth;
    if (m.rank === 2) return m.depth < o.depth;
    return m.rank === 1 && lean(m) < lean(o);
  };
  /** @type {{ side: Side, x: number }[]} */
  const out = [];
  let a = 0;
  let b = 0;
  while (a < l.length || b < fitted.length) {
    const atom = a >= l.length || (b < fitted.length && mineFirst(fitted[b], l[a])) ? fitted[b++] : l[a++];
    for (let x = atom.x; x <= atom.upto; x++) out.push({ side: atom.side, x });
  }
  return out;
}

/**
 * The merged text of one file.
 * @param {{ name: string, base: Reading, mine: Side, latest: Side }} f @param {{ mine: Moves, latest: Moves }} moves
 * @param {{ mine: Map<number, number>, latest: Map<number, number> }} ends the anchors of the new entries of each side, each with its partner
 * @returns {{ text: string, items: Item[], own: boolean[], broken: string }} `own` tells the items that come from the own text
 */
function assemble({ base, mine, latest }, moves, ends) {
  /** @type {string[]} */
  const out = [];
  /** @type {Item[]} */
  const items = [];
  /** @type {boolean[]} */
  const own = [];
  /** @type {string[]} */
  const open = [];
  let broken = "";
  /** The last item with letters, and whether white space stood between it and the item put last. */
  let lettersAt = -1;
  let apartNow = true;
  let spaced = true;
  const put = (/** @type {string} */ space, /** @type {Item} */ item, /** @type {boolean} */ byMe) => {
    spaced ||= space !== "";
    apartNow = spaced;
    out.push(space, item.text);
    items.push(item);
    own.push(byMe);
    if (!item.tag) {
      lettersAt = items.length - 1;
      spaced = false;
    }
    if (item.tag === "start") open.push(item.name);
    else if (item.tag === "end" && open.pop() !== item.name && !broken) broken = item.text;
  };
  /** The new item before. @type {{ side: Side, x: number } | null} */
  let last = null;
  /** Whether that item stands directly before the next word and has brought the space before it along. */
  let leading = false;
  /** Whether white space stands between an item of a side and the letters before it. @param {Side} s @param {number} x */
  const gap = (s, x) => {
    for (let k = x; k >= 0; k--) {
      if (s.own.items[k].space) return true;
      if (k < x && !s.own.items[k].tag) return false;
    }
    return true;
  };
  /** Each side kept a space beside what it removed, so two words that both sides keep apart stay apart. @param {number} i the item of the common state, put last @param {number} before the last item with letters before it @param {(s: Side) => number} at where a side has it */
  const mend = (i, before, at) => {
    if (apartNow || items[items.length - 1].tag || ![latest, mine].every((s) => at(s) < 0 || gap(s, at(s)))) return;
    // It goes behind the last element that ends here, so it never stands in a word.
    let k = before + 1;
    let depth = 0;
    for (let j = k; j < items.length - 1; j++) {
      if (items[j].tag === "start") depth++;
      else if (items[j].tag === "end" && --depth < 0) [k, depth] = [j + 1, 0];
    }
    out[2 * k] = base.items[i].space || " ";
  };
  for (let i = 0; i < base.items.length; i++) {
    const b = base.items[i];
    const fresh = mine.fresh.has(i) || latest.fresh.has(i) ? ordered(i, latest, mine, moves, ends) : [];
    for (const { side, x } of fresh) {
      const it = side.own.items[x];
      let space = it.space;
      const next = last?.side === side && last.x === x - 1;
      if (last && !next && leading) space = "";
      const before = lettersAt;
      put(space, it, side === mine);
      mend(i, before, (s) => (s === side ? x : -1));
      last = { side, x };
      leading = it.unit < 0 && (it.space !== "" || (next && leading)) && side.own.items[x + 1].space === "";
    }
    const by = [latest, mine].find((s) => s.fate[i] === REPLACED);
    if (by) {
      for (const x of by.runs.get(i) ?? []) {
        const it = by.own.items[x];
        const before = lettersAt;
        put(it.space, it, by === mine);
        mend(i, before, (s) => (s === by ? x : s.to[i]));
        last = { side: by, x };
      }
      leading = false;
      continue;
    }
    if (mine.fate[i] === GONE || latest.fate[i] === GONE) continue;
    // An item whose removal was taken back has no counterpart on that side.
    const l = latest.own.items[latest.to[i]] ?? b;
    const m = mine.own.items[mine.to[i]] ?? b;
    let space = latest.restored.has(i) ? m.space : mine.restored.has(i) || l.space !== b.space ? l.space : m.space;
    // The side of a new item says what white space follows it, as long as the same item follows there.
    if (last && last.side.to[i] === last.x + 1) {
      const after = last.side.own.items[last.x + 1].space;
      if (after !== b.space) space = after;
    }
    last = null;
    const item = mine.fate[i] === CHANGED ? m : latest.fate[i] === CHANGED ? l : latest.fate[i] === LAYOUT ? l : mine.fate[i] === LAYOUT ? m : b;
    const letterBefore = lettersAt;
    put(space, item, item === m && m !== b);
    if (b.text) mend(i, letterBefore, (s) => s.to[i]);
  }
  if (!broken && open.length) broken = `<${open[open.length - 1]}>`;
  return { text: out.join(""), items, own, broken };
}

/**
 * Stops where an element or an entry loses its last word only because each
 * side removed a part of them, so nobody has seen it empty.
 * @param {{ name: string, base: Reading, mine: Side, latest: Side }} main @param {{ name: string, base: Reading, mine: Side, latest: Side }[]} files
 * @param {{ mine: Moves, latest: Moves }} moves @param {EntrySlot | null} apparatus @param {(s: any) => void} stop
 */
function checkEmptied({ name, base, mine, latest }, files, moves, apparatus, stop) {
  const away = (/** @type {Moves} */ m) => [...m.gone, ...m.joined.keys()];
  const [own, theirs] = [new Set(away(moves.mine)), new Set(away(moves.latest))];
  if (!own.size || !theirs.size) return;
  const words = moves.mine.words;
  /** The words that begin in a stretch, as the numbers of the first and the one after the last. @param {number} from @param {number} to */
  const wordsIn = (from, to) => {
    const first = (/** @type {number} */ at) => {
      let lo = 0;
      let hi = words.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (words[mid].first < at) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };
    return [first(from), first(to)];
  };
  const emptied = (/** @type {number} */ from, /** @type {number} */ to) => {
    const [a, b] = wordsIn(from, to);
    let [m, l] = [0, 0];
    for (let n = a; n < b; n++) {
      if (!own.has(n) && !theirs.has(n)) return false;
      if (own.has(n)) m++;
      if (theirs.has(n)) l++;
    }
    return b > a && m < b - a && l < b - a;
  };
  const say = (/** @type {number} */ from, /** @type {number} */ to, /** @type {string} */ entry) => {
    const text = (/** @type {Side} */ s) => {
      const [a, b] = [s.to[from], s.to[to]];
      return a < 0 || b < 0 ? { text: null, at: null } : { text: s.own.text.slice(s.own.items[a].from, s.own.items[b].from + s.own.items[b].item.length), at: { from: s.own.items[a].from, to: s.own.items[b].from + s.own.items[b].item.length } };
    };
    const [m, l] = [text(mine), text(latest)];
    stop({ kind: "emptied", file: name, id: String(base.items[from].from), entry, base: base.text.slice(base.items[from].from, base.items[to].from + base.items[to].item.length), mine: m.text, latest: l.text, mineAt: m.at, latestAt: l.at });
  };
  // Only what holds a removed word can have lost its last one, and the elements around it are met on the way out.
  const removed = new Set([...own, ...theirs].map((n) => words[n].first));
  /** @type {number[]} */
  const open = [];
  /** @type {Set<number>} */
  const holders = new Set();
  base.items.forEach((x, i) => {
    if (removed.has(i)) for (let k = open.length - 1; k >= 0 && !holders.has(open[k]); k--) holders.add(open[k]);
    if (x.tag === "start") open.push(i);
    else if (x.tag === "end") open.pop();
  });
  for (const i of holders) if (mine.fate[i] !== GONE && latest.fate[i] !== GONE && emptied(i + 1, base.items[i].pair)) say(i, base.items[i].pair, base.items[i].name);
  if (!apparatus) return;
  for (const f of files) {
    for (const u of f.base.units) {
      if (u.kind !== "entry" || f.mine.to[u.first] < 0 || f.latest.to[u.first] < 0) continue;
      const [a, b] = [apparatus.from, apparatus.to].map((n) => base.byId.get(valueOf(f.base.items[u.first].item, n).replace(/^#/, "")));
      if (a !== undefined && b !== undefined && a < b && emptied(a, b)) say(a, base.items[b].pair, u.id || base.items[a].id);
    }
  }
}

/**
 * What the merge must not leave behind, compared with the state fetched and
 * the newest one, whose own faults do not stop anybody: an identifier given
 * twice, and a pointer whose target is gone.
 * @param {{ name: string, base: Reading, mine: Side, latest: Side }[]} files @param {Map<string, { items: Item[], own: boolean[] }>} merged @param {(id: string) => boolean} elsewhere @param {(s: any) => void} stop
 */
function checkIds(files, merged, elsewhere, stop) {
  const count = (/** @type {Item[][]} */ lists) => {
    /** @type {Map<string, number>} */
    const n = new Map();
    for (const list of lists) for (const x of list) if (x.id) n.set(x.id, (n.get(x.id) ?? 0) + 1);
    return n;
  };
  const now = count([...merged.values()].map((m) => m.items));
  const before = count(files.map((f) => f.base.items));
  const theirs = count(files.map((f) => f.latest.own.items));
  const own = count(files.map((f) => f.mine.own.items));
  for (const [id, n] of now) {
    if (n < 2 || n <= (before.get(id) ?? 0) || n <= (theirs.get(id) ?? 0)) continue;
    const at = files.find((f) => merged.get(f.name)?.items.some((x) => x.id === id));
    stop({ kind: "doubleId", file: at?.name ?? "", id, by: n <= (own.get(id) ?? 0) ? "mine" : "both" });
  }
  const removed = [...theirs.keys()].some((id) => !now.has(id));
  const known = new Set(files.flatMap((f) => f.base.items.flatMap((x) => (x.tag && x.tag !== "end" ? pointed(x.item) : []))));
  /** @type {Set<string>} */
  const said = new Set();
  for (const f of files) {
    const m = merged.get(f.name);
    m?.items.forEach((x, i) => {
      if (!x.tag || x.tag === "end" || !(m.own[i] || removed)) return;
      for (const id of pointed(x.text)) {
        if (now.has(id) || said.has(id)) continue;
        // A pointer that named nothing in the state fetched, or names nothing in the newest state, is no fault of this merge.
        const lost = theirs.has(id) || (m.own[i] && (own.has(id) || !known.has(id)));
        if (!lost || elsewhere(id)) continue;
        said.add(id);
        stop({ kind: "lostPointer", file: f.name, id, by: own.has(id) ? "both" : "mine", mine: x.text });
      }
    });
  }
}
