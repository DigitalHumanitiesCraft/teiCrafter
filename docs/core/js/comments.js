// What the comment field shows, read from texts alone: the entries of the
// apparatus and the open notes of a document in the order of its text, each
// with its words and its place, and what the field asks of them. It runs in
// the check worker for a long document and for the other documents of a
// folder, so it knows neither the DOM nor the editor.

import { attributeChange, readAttribute, scan } from "./lib/xmlscan.js";
import { decodeValue, escapeAttribute, escapeText, forbiddenCharacter } from "./lib/escape.js";
import { readApparatus, wordSpans } from "./apparatus.js";
import { manuscriptPlaces } from "./manuscript.js";
import { t } from "./labels.js";

/**
 * @typedef {import("./lib/xmlscan.js").Scan} Scan
 * @typedef {import("./workfile.js").Note & { type?: string, further?: Record<string, string>, words?: string, near?: boolean }} OpenNote
 *   a note of the work file. `type` and `further` hold what is known of the later entry, the texts after the first by the key
 *   of their field, `words` the words as they were when it was written, and `near` says that `from` and `to` name the
 *   neighbourhood, since the words themselves have no identifier
 * @typedef {{
 *   kind: "entry" | "note", key: string, index: number, type: string, texts: string[], person: string,
 *   from: number, to: number, words: string, place: string, shared: boolean, follows: boolean, note: OpenNote | null,
 * }} Item
 *   an entry or a note. `from` is -1 where it has no place, `shared` an entry whose texts belong to several, `follows` one that takes its place from the entry it names
 */

/** The name of a text field in a note. @param {import("./apparatus.js").TextField} f @param {number} i */
export const fieldKey = (f, i) => f.value ?? f.element ?? String(i);

/** The texts of a note in the order of the fields. @param {OpenNote} note @param {import("./apparatus.js").TextField[]} fields */
export const noteTexts = (note, fields) => fields.map((f, i) => (i ? (note.further?.[fieldKey(f, i)] ?? "") : note.text));

/** What tells an entry apart and stays: its identifier, else its two anchors, since two entries may begin at one. @param {{ id: string, start: string | null, end: string | null }} e @param {number} index */
export const entryKey = (e, index) => e.id || (e.start && e.end ? `${e.start} ${e.end}` : `#${index}`);

/** What the edition adds for the writer at the end of a text. @param {string} text @param {string} person @param {string | undefined} append */
export function signed(text, person, append) {
  const body = text.trim();
  if (!body || !append || !person.trim() || signature(append)?.test(body)) return body;
  return body + append.replace("{writer}", () => person.trim());
}

/** The pattern of the writer at the end of a text, null where the edition names none. @param {string | undefined} append */
function signature(append) {
  if (!append?.includes("{writer}")) return null;
  const [before, after] = append.trim().split("{writer}").map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`${before}(\\p{L}[^(){}\\[\\]]{0,23})${after}$`, "u");
}

/**
 * How the text marks its words: the element of a word, and the elements of
 * which only the first child is read, as a choice of two spellings.
 * @typedef {{ element: string, firstChild?: string[] }} WordForm
 */

/** The words of a stretch as a reader reads them, one space between them. @param {Scan} s @param {number} from @param {number} to @param {WordForm | null} form */
export function wordsIn(s, from, to, form) {
  const { text, tokens } = s;
  let lo = 0;
  let hi = tokens.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tokens[mid].to <= from) lo = mid + 1;
    else hi = mid;
  }
  let out = "";
  let at = from;
  let depth = 0;
  // A stretch may begin inside a word, which the nearest tag of a word before it tells.
  let before = lo - 1;
  while (form && before >= 0 && tokens[before].name !== form.element) before--;
  let inWord = form && before >= 0 && tokens[before].kind === "start" ? 1 : 0;
  /** The choices around the place, by the depth of their children, and whether the first child has ended. @type {{ depth: number, done: boolean }[]} */
  const choices = [];
  const add = (/** @type {number} */ to) => {
    // White space inside a word is layout.
    if (to > at && !choices.some((c) => c.done)) out += inWord ? text.slice(at, to).replace(/\s+/g, "") : text.slice(at, to);
  };
  for (let i = lo; i < tokens.length && tokens[i].from < to; i++) {
    const tok = tokens[i];
    add(tok.from);
    at = tok.to;
    if (tok.kind === "cdata") out += text.slice(tok.from + 9, tok.to - 3);
    if (tok.kind === "start") {
      depth++;
      if (form?.firstChild?.includes(tok.name)) choices.push({ depth, done: false });
      if (tok.name === form?.element && inWord++ === 0) out += " ";
    } else if (tok.kind === "end") {
      depth--;
      const choice = choices.at(-1);
      if (choice && depth < choice.depth) choices.pop();
      else if (choice && depth === choice.depth) choice.done = true;
      if (tok.name === form?.element) {
        inWord = Math.max(0, inWord - 1);
        out += " ";
      }
    }
  }
  add(to);
  return decodeValue(out).replace(/\s+/g, " ").trim();
}

/** Whether two readings of the same words differ in more than white space. @param {string} a @param {string} b */
export const differ = (a, b) => a.replace(/\s+/g, "") !== b.replace(/\s+/g, "");

/** The elements with an xml:id, from the start tag to the end tag, for the identifiers asked for, or all. @param {Scan} s @param {Set<string> | null} [wanted] */
function identified(s, wanted = null) {
  /** @type {Map<string, { from: number, to: number, name: string }>} */
  const found = new Map();
  /** @type {string[]} */
  const open = [];
  for (const tok of s.tokens) {
    if (tok.kind === "end") {
      const id = open.pop();
      const span = id && found.get(id);
      if (span) span.to = tok.to;
      continue;
    }
    if (tok.kind !== "start" && tok.kind !== "empty") continue;
    let id = "";
    if (s.text.slice(tok.from, tok.to).includes("xml:id")) {
      const { attribute } = readAttribute(s.text, tok.from, "xml:id");
      if (attribute) id = decodeValue(s.text.slice(attribute.valueFrom, attribute.valueTo)).trim();
    }
    if (found.has(id) || (wanted && !wanted.has(id))) id = "";
    if (id) found.set(id, { from: tok.from, to: tok.to, name: tok.name });
    if (tok.kind === "start") open.push(id);
  }
  return found;
}

/** Where a note stands: from the first word it names to the last, or at the one that is left, null where neither is. @param {ReturnType<typeof identified>} ids @param {{ from: string, to: string }} note */
function spanOf(ids, note) {
  const a = ids.get(note.from);
  const b = ids.get(note.to);
  if (!a && !b) return null;
  return a && b && a.from <= b.from ? { from: a.from, to: b.to } : (a ?? b ?? null);
}

/**
 * The words a selection or a caret stands for: whole words where the text
 * marks them, the selection as it is where it does not. Null where there is
 * no word.
 * @param {Scan} s @param {string} word @param {number} from @param {number} to
 */
export function wordRange(s, word, from, to) {
  if (!word) return from < to ? { from, to } : null;
  const touched = wordSpans(s, word).filter((w) => (from === to ? w.from <= from && from < w.to : w.from < to && w.to > from));
  return touched.length ? { from: touched[0].from, to: /** @type {{ to: number }} */ (touched.at(-1)).to } : null;
}

/**
 * The identifiers a note keeps for a stretch: its first and its last word.
 * Where one has none, the nearest words before and after that have one, or
 * the innermost element with an identifier, and `near` says so. Null where
 * nothing around the stretch has an identifier.
 * @param {Scan} s @param {string} word @param {number} from @param {number} to
 * @returns {{ from: string, to: string, near: boolean } | null}
 */
export function noteAnchor(s, word, from, to) {
  const ids = [...identified(s)].map(([id, span]) => ({ id, ...span }));
  if (word) {
    const words = wordSpans(s, word).filter((w) => w.from < to && w.to > from);
    const idAt = new Map(ids.filter((x) => x.name === word).map((x) => [x.from, x.id]));
    const first = words.length ? idAt.get(words[0].from) : undefined;
    const last = words.length ? idAt.get(/** @type {{ from: number }} */ (words.at(-1)).from) : undefined;
    if (first && last) return { from: first, to: last, near: false };
    const before = first ?? ids.findLast((x) => x.name === word && x.from <= from)?.id;
    const after = last ?? ids.find((x) => x.name === word && x.to >= to)?.id;
    if (before || after) return { from: before ?? /** @type {string} */ (after), to: after ?? /** @type {string} */ (before), near: true };
  }
  const around = ids.filter((x) => x.from <= from && x.to >= to).at(-1);
  return around ? { from: around.id, to: around.id, near: true } : null;
}

/**
 * Reads the entries and the open notes of a document, in the order of its
 * text, those without a place at the end.
 * @param {{
 *   slot: import("./apparatus.js").Slot & { writer?: { label: string, append?: string } },
 *   text: string, entries: string | null, missing?: string, notes?: OpenNote[],
 *   words?: WordForm | null, view?: import("./manuscript.js").ManuscriptView | null,
 * }} request `entries` is null where the file of the entries is missing, then `missing` says why, and the same text where they stand in the document
 * @returns {{ items: Item[], problem: string }}
 */
export function readComments({ slot, text, entries, missing = "", notes = [], words = null, view = null }) {
  const model = readApparatus(slot, text, entries, missing);
  const s = model.scan;
  const person = signature(slot.writer?.append);
  const byId = new Map(model.entries.flatMap((e) => (e.id ? [[`#${e.id}`, e]] : [])));
  const named = new Set(model.entries.map((e) => e.same).filter(Boolean));
  /** @type {Item[]} */
  const items = model.entries.map((e, index) => {
    const target = e.same ? byId.get(e.same) : undefined;
    const range = e.range ?? target?.range ?? null;
    const texts = (target ?? e).fields.map((f) => f.shown);
    return {
      kind: "entry", key: entryKey(e, index), index, type: e.type, texts,
      person: (person && texts.map((x) => person.exec(x)?.[1]).find(Boolean)) || "",
      from: range?.from ?? -1, to: range?.to ?? -1, words: range ? wordsIn(s, range.from, range.to, words) : "", place: "",
      shared: !!e.same || (!!e.id && named.has(`#${e.id}`)), follows: !e.range && !!target, note: null,
    };
  });
  const open = s.error ? [] : notes;
  const ids = open.length ? identified(s, new Set(open.flatMap((n) => [n.from, n.to]))) : new Map();
  for (const [index, note] of notes.entries()) {
    const span = s.error ? null : spanOf(ids, note);
    items.push({
      kind: "note", key: note.id, index, type: note.type ?? "", texts: noteTexts(note, slot.texts), person: note.by ?? "",
      from: span?.from ?? -1, to: span?.to ?? -1, words: span && !note.near ? wordsIn(s, span.from, span.to, words) : (note.words ?? ""), place: "",
      shared: false, follows: false, note,
    });
  }
  const placed = items.filter((x) => x.from >= 0).sort((a, b) => a.from - b.from || b.to - a.to);
  if (view && placed.length) {
    const starts = [0];
    for (const m of text.matchAll(/\r\n|\r|\n/g)) starts.push(m.index + m[0].length);
    let line = 0;
    const points = placed.map((x) => {
      while (line + 1 < starts.length && starts[line + 1] <= x.from) line++;
      // A column of 1 would stand for the whole line of the file.
      return { line: line + 1, column: Math.max(2, x.from - starts[line] + 1) };
    });
    manuscriptPlaces(text, view, points).forEach((place, i) => (placed[i].place = place));
  }
  return { items: [...placed, ...items.filter((x) => x.from < 0)], problem: model.problem };
}

/** The kinds and persons of a list, for its filters. @param {Item[]} items */
export const facets = (items) => ({
  types: [...new Set(items.map((x) => x.type))],
  persons: [...new Set(items.map((x) => x.person).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
});

/** A text as the search compares it: without case and marks above or below a letter. @param {string} text */
export const searchable = (text) => text.toLowerCase().replace(/ß/g, "ss").replace(/ſ/g, "s").normalize("NFKD").replace(/\p{M}+/gu, "");

/**
 * The items that hold every word of a search, in their texts or in the
 * words they stand at, with a kind and a person where those are chosen.
 * @param {(Item & { search?: string })[]} items @param {{ query?: string, type?: string | null, person?: string }} filter `type` is null for every kind
 */
export function matching(items, { query = "", type = null, person = "" }) {
  const wanted = searchable(query).split(/\s+/).filter(Boolean);
  return items.filter((x) => {
    if ((type !== null && x.type !== type) || (person && x.person !== person)) return false;
    if (!wanted.length) return true;
    x.search ??= searchable([...x.texts, x.words].join("\n"));
    return wanted.every((w) => /** @type {string} */ (x.search).includes(w));
  });
}

/**
 * The edit that gives an entry a text it has no element for yet: its element
 * behind those the entry has, or the content of an element written empty.
 * @param {string} file @param {import("./apparatus.js").Slot} slot @param {{ from: number, to: number }} entry
 * @param {import("./apparatus.js").TextField} field @param {string} value @param {string} nl
 * @returns {import("./apparatus.js").Change | null} null where the entry holds the element in a form that is not edited here
 */
export function addedText(file, slot, entry, field, value, nl) {
  if (!field.element) return null;
  const bad = forbiddenCharacter(value);
  if (bad) throw new Error(t("apparatus.forbidden", { character: bad }));
  const s = scan(file.slice(entry.from, entry.to));
  const body = escapeText(value.trim()).replace(/\r\n|\r|\n/g, nl);
  let depth = 0;
  let last = null;
  for (const tok of s.tokens) {
    if (tok.kind === "end") {
      depth--;
      if (depth === 1) last = tok;
      continue;
    }
    if (tok.kind !== "start" && tok.kind !== "empty") continue;
    if (depth === 1 && tok.name === field.element) {
      const { attribute } = field.attribute ? readAttribute(s.text, tok.from, field.attribute) : { attribute: undefined };
      if (!field.attribute || (attribute && decodeValue(s.text.slice(attribute.valueFrom, attribute.valueTo)) === (field.value ?? ""))) {
        if (tok.kind !== "empty") return null;
        const slash = s.text.lastIndexOf("/", tok.to);
        return { from: entry.from + slash, to: entry.from + tok.to, insert: `>${body}</${field.element}>` };
      }
    }
    if (depth === 1 && tok.kind === "empty") last = tok;
    if (tok.kind === "start") depth++;
  }
  if (!last) return null;
  const start = file.lastIndexOf("\n", entry.from + s.text.indexOf("<", 1)) + 1;
  const indent = /^[ \t]*/.exec(file.slice(start))?.[0] ?? "";
  const at = entry.from + last.to;
  const attribute = field.attribute ? ` ${field.attribute}="${escapeAttribute(field.value ?? "")}"` : "";
  // A file that breaks its lines before the texts of an entry gets a line for the new one.
  const own = start > entry.from ? nl + indent : "";
  return { from: at, to: at, insert: `${own}<${field.element}${attribute}>${body}</${field.element}>` };
}

/** The edit that changes the kind of an entry. @param {string} file @param {import("./apparatus.js").Slot} slot @param {{ from: number }} entry @param {string} type */
export function changedType(file, slot, entry, type) {
  if (!slot.type?.values.some((v) => v.offered && v.value === type)) throw new Error(t("apparatus.typeMissing"));
  const { change, reason } = attributeChange(file, entry.from, slot.type.attribute, (quote) => escapeAttribute(type, quote));
  if (reason) throw new Error(reason);
  return change;
}
