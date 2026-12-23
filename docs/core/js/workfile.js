// The work file of a document (TC-COL-02): who works on which section, the
// open notes, the places a comment refers to outside its passage, the
// records of checks and the faults that came with the data. It lies beside
// the document as JSON, is merged record by record and never enters the
// published file. What a module of a later version wrote and this one does
// not know is kept. The module knows neither the DOM nor the texts of the
// interface.

import { scan } from "./lib/xmlscan.js";
import { plainTag, readItems, valueOf } from "./merge.js";

export const FORMAT = "teicrafter-work";
export const VERSION = 1;
/** The lists of records. A record has a string `id` that is never given again. */
const LISTS = /** @type {const} */ (["sections", "notes", "places", "checks", "faults"]);

/**
 * @typedef {{ element: string } | { pages: [string, string] }} Place a section: an element by its xml:id, or the pages from one page number to another
 * @typedef {{ id: string, place: Place, label?: string, person?: string, since?: string }} Section `person` is absent or "" while nobody works on it
 * @typedef {{ id: string, from: string, to: string, text: string, by: string, at: string, for?: string, state: "open" | "settled" }} Note
 *   an open note at the words from the xml:id `from` to the xml:id `to`
 * @typedef {{ id: string, entry: string, from: string, to: string }} EntryPlace the words a comment refers to outside its passage; `entry` is its xml:id or the identifier of its first anchor
 * @typedef {{ kind: "document" | "section" | "entry", id: string }} What
 * @typedef {{ id: string, who: string, at: string, what: What, respect: string, state: string, commit: string, checksum: string, faults?: string[] }} Check
 *   who checked what in which respect with which result, on which commit; `faults` are the known faults taken along
 * @typedef {{ format: string, version: number, document: string, sections: Section[], notes: Note[], places: EntryPlace[], checks: Check[], faults: { id: string }[] } & Record<string, any>} Work
 * @typedef {{ words?: boolean, elements?: string[], entries?: boolean, whole?: boolean }} Respect
 *   what a check covers: the words with their readings, elements of these names with the words they hold, the
 *   entries of the apparatus with the places they refer to, or everything
 */

/** @param {string} document its file name @returns {Work} */
export const emptyWork = (document) => ({ format: FORMAT, version: VERSION, document, sections: [], notes: [], places: [], checks: [], faults: [] });

/**
 * Reads a work file. A missing file is an empty one. A file of a later
 * version is read, and `readOnly` says that it must not be written.
 * @param {string | null} text @param {string} document
 * @returns {{ work: Work | null, readOnly: boolean, problem: "" | "json" | "format" | "records" }}
 */
export function readWork(text, document) {
  if (text === null) return { work: emptyWork(document), readOnly: false, problem: "" };
  const none = (/** @type {"json" | "format" | "records"} */ problem) => ({ work: null, readOnly: true, problem });
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return none("json");
  }
  if (!isRecord(data) || data.format !== FORMAT || !Number.isInteger(data.version) || data.version < 1) return none("format");
  /** @type {Work} */
  const work = { ...emptyWork(document), ...data };
  for (const list of LISTS) {
    const records = work[list];
    if (!Array.isArray(records) || !records.every((r) => isRecord(r) && typeof r.id === "string" && r.id) || new Set(records.map((r) => r.id)).size !== records.length) return none("records");
  }
  if (!work.sections.every((s) => isPlace(s.place)) || !work.notes.every((n) => typeof n.from === "string" && typeof n.to === "string") || !work.checks.every((c) => isRecord(c.what) && typeof c.checksum === "string")) return none("records");
  return { work, readOnly: data.version > VERSION, problem: "" };
}

/** @param {Work} work */
export const writeWork = (work) => `${JSON.stringify(work, null, 2)}\n`;

/** @param {any} x @returns {x is Record<string, any>} */
const isRecord = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
/** @param {any} p */
const isPlace = (p) => isRecord(p) && (typeof p.element === "string" || (Array.isArray(p.pages) && p.pages.length === 2 && p.pages.every((/** @type {any} */ n) => typeof n === "string")));

/** Whether two values of JSON are equal, whatever the order of their keys. @param {any} a @param {any} b @returns {boolean} */
function equal(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => equal(x, b[i]));
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]));
}

/**
 * @typedef {{ key: string, kind: "record", list: string, id: string, field: string, base: any, mine: any, latest: any, choice: true }} WorkStop
 *   both changed the same field of a record, or one removed what the other changed. The words of a note or place count
 *   as one field "from to". `key` holds both versions, and `decisions` settle the stop by it
 */

/**
 * Puts the own changes of the work file on top of the newest one, record by
 * record and field by field, and carries notes and places over the changes of
 * the text. An own note follows what the others did to its words, a note
 * nobody touched follows the own changes. Of two persons who took the same
 * section the first to hand in has it, so its person never stops.
 * @param {{ base: Work, mine: Work, latest: Work, decisions?: Record<string, "mine" | "latest">, follow?: { mine: import("./merge.js").Follow, latest: import("./merge.js").Follow, both: import("./merge.js").Follow } }} request
 * @returns {{ ok: true, work: Work, placeless: string[], taken: { id: string, person: string }[] } | { ok: false, stops: WorkStop[] }} `placeless` are the notes and places none of whose words is left; they keep their old place. `taken` are the sections the own state gave to somebody else than the newest one, with the person who has them
 */
export function mergeWork({ base, mine, latest, decisions = {}, follow }) {
  /** @type {WorkStop[]} */
  const stops = [];
  /** The version a person decided for, or a stop. @param {string} list @param {string} id @param {string} field @param {any} b @param {any} m @param {any} l */
  const clash = (list, id, field, b, m, l) => {
    const key = `work|${list}|${id}|${field}|${JSON.stringify([m ?? null, l ?? null])}`;
    if (decisions[key]) return decisions[key] === "mine" ? m : l;
    stops.push({ key, kind: "record", list, id, field, base: b ?? null, mine: m ?? null, latest: l ?? null, choice: true });
  };
  /** @param {string} list @param {string} id @param {Record<string, any>} b @param {Record<string, any>} m @param {Record<string, any>} l @param {string[]} [leave] */
  const fields = (list, id, b, m, l, leave = []) => {
    /** @type {[string, any][]} */
    const out = [];
    const ends = (/** @type {Record<string, any>} */ r) => ({ from: r.from, to: r.to });
    const differ = (/** @type {Record<string, any>} */ x, /** @type {Record<string, any>} */ y) => !equal(ends(x), ends(y));
    // One end from each side could name words nobody meant, or run backwards.
    const range = (list === "notes" || list === "places") && differ(m, b) && differ(l, b) && differ(m, l) ? (clash(list, id, "from to", ends(b), ends(m), ends(l)) ?? ends(l)) : null;
    for (const k of new Set([...Object.keys(l), ...Object.keys(m)])) {
      const [x, y, z] = [b, m, l].map((r) => (Object.hasOwn(r, k) ? r[k] : undefined));
      let value = z;
      if (!leave.includes(k) && !equal(y, x)) {
        if (equal(z, x) || equal(z, y)) value = y;
        else if (!range || (k !== "from" && k !== "to")) value = clash(list, id, k, x, y, z);
      }
      if (range && (k === "from" || k === "to")) value = range[k];
      if (value !== undefined) out.push([k, value]);
    }
    return Object.fromEntries(out);
  };
  const lists = [...new Set([base, mine, latest].flatMap((w) => Object.keys(w).filter((k) => /** @type {readonly string[]} */ (LISTS).includes(k) || (Array.isArray(w[k]) && w[k].length > 0 && w[k].every((/** @type {any} */ r) => isRecord(r) && typeof r.id === "string")))))];
  const work = /** @type {Work} */ (fields("", "", base, mine, latest, lists));
  /** @type {string[]} */
  const placeless = [];
  /** @type {{ id: string, person: string }[]} */
  const taken = [];
  /** An own section record without its change of person where the newest state changed the person first. @param {Section | undefined} b @param {Section} m @param {Section} l */
  const firstHas = (b, m, l) => {
    const [was, own, has] = [b, m, l].map((s) => s?.person ?? "");
    if (has === was || own === was) return m;
    if (own !== has) taken.push({ id: l.id, person: has });
    const { person: _person, since: _since, ...rest } = m;
    return { ...rest, ...("person" in l ? { person: l.person } : {}), ...("since" in l ? { since: l.since } : {}) };
  };
  for (const list of lists) {
    const [b, m, l] = [base, mine, latest].map((w) => new Map((w[list] ?? []).map((/** @type {any} */ r) => [r.id, r])));
    const out = [];
    for (const id of new Set([...l.keys(), ...m.keys()])) {
      const [x, y, z] = [b.get(id), m.get(id), l.get(id)];
      let record;
      if (!y) {
        // Removed here, or new on the other side.
        if (!x) record = z;
        else if (!equal(x, z)) record = clash(list, id, "", x, null, z);
      } else if (!z) {
        if (!x) record = y;
        else if (!equal(x, y)) record = clash(list, id, "", x, y, null);
      } else record = equal(x, y) ? z : fields(list, id, x ?? {}, list === "sections" ? firstHas(x, y, z) : y, z);
      if (!record) continue;
      if (follow && (list === "notes" || list === "places")) {
        const own = y && (!x || x.from !== y.from || x.to !== y.to) && record.from === y.from && record.to === y.to;
        const step = own ? follow.latest : z && x && z.from === x.from && z.to === x.to ? follow.both : follow.mine;
        const place = step(record.from, record.to);
        if (!place) placeless.push(id);
        else if (place.from !== record.from || place.to !== record.to) record = { ...record, ...place };
      }
      out.push(record);
    }
    work[list] = out;
  }
  return stops.length ? { ok: false, stops } : { ok: true, work, placeless, taken };
}

/**
 * The stretch of the document each section covers. A section by pages ends
 * where the page after its last one begins. Sections that the text does not
 * hold are left out.
 * @param {string} text @param {Work} work @param {string} [pageBreak]
 * @returns {{ section: Section, from: number, to: number }[]}
 */
export function sectionSpans(text, work, pageBreak = "pb") {
  const elements = new Set(work.sections.flatMap((s) => ("element" in s.place ? [s.place.element] : [])));
  /** @type {Map<string, { from: number, to: number }>} */
  const spans = new Map();
  /** @type {{ n: string, from: number }[]} */
  const pages = [];
  /** @type {string[]} */
  const open = [];
  let end = text.length;
  /** @type {number[]} */
  const starts = [];
  for (const t of scan(text).tokens) {
    if (t.kind === "end") {
      const id = open.pop();
      const from = starts.pop() ?? 0;
      if (id) spans.set(id, { from, to: t.to });
      if (t.name === "body") end = t.from;
      continue;
    }
    if (t.kind !== "start" && t.kind !== "empty") continue;
    const tag = text.slice(t.from, t.to);
    if (t.name === pageBreak) pages.push({ n: valueOf(tag, "n"), from: t.from });
    const id = tag.includes("xml:id") ? valueOf(tag, "xml:id") : "";
    if (t.kind === "start") {
      open.push(elements.has(id) ? id : "");
      starts.push(t.from);
    } else if (elements.has(id)) spans.set(id, { from: t.from, to: t.to });
  }
  return work.sections.flatMap((section) => {
    const place = section.place;
    if ("element" in place) {
      const span = spans.get(place.element);
      return span ? [{ section, ...span }] : [];
    }
    const first = pages.findIndex((p) => p.n === place.pages[0]);
    const last = pages.findLastIndex((p) => p.n === place.pages[1]);
    return first < 0 || last < first ? [] : [{ section, from: pages[first].from, to: pages[last + 1]?.from ?? end }];
  });
}

/** The section an offset belongs to, the innermost where they lie in each other. @param {ReturnType<typeof sectionSpans>} spans @param {number} at */
export const sectionAt = (spans, at) => spans.filter((s) => s.from <= at && at < s.to).sort((a, b) => a.to - a.from - (b.to - b.from))[0]?.section ?? null;

/**
 * The work file after a person takes a section, also from somebody else.
 * Nothing is locked, so whoever asks shows first who has it. Null where there
 * is no such section or it is theirs already.
 * @param {Work} work @param {string} id @param {string} person @param {string} since @returns {Work | null}
 */
export function takeSection(work, id, person, since) {
  const section = work.sections.find((s) => s.id === id);
  if (!section || section.person === person) return null;
  return { ...work, sections: work.sections.map((s) => (s === section ? { ...s, person, since } : s)) };
}

/** The work file after a person gives a section back, or passes it on to `to`; null where it is not theirs. @param {Work} work @param {string} id @param {string} person @param {string} since @param {string} [to] @returns {Work | null} */
export function passSection(work, id, person, since, to = "") {
  const section = work.sections.find((s) => s.id === id);
  if (!section || section.person !== person) return null;
  const { person: _person, since: _since, ...free } = section;
  return { ...work, sections: work.sections.map((s) => (s === section ? (to ? { ...free, person: to, since } : free) : s)) };
}

/**
 * What a check of a respect covers, as records that can be compared later.
 * White space between elements never counts. A mark holds the identifiers of
 * its words and a word its letters and readings, so a new link of a name
 * leaves the words as they were. A comment holds its text and its passage, and
 * it belongs to the section its passage begins in, wherever its text stands.
 * @param {{ files: Record<string, string | null>, main: string, what: What, respect: Respect, work: Work, words?: any, apparatus?: any, pageBreak?: string }} request
 * @returns {{ key: string, value: string }[] | null} null where the text cannot be read or does not hold what was checked
 */
export function contentOf({ files, main, what, respect, work, words = null, apparatus = null, pageBreak = "pb" }) {
  const slots = { words, apparatus };
  const read = Object.entries(files).filter(([, text]) => text !== null).map(([name, text]) => ({ name, ...readItems(/** @type {string} */ (text), slots) }));
  if (read.some((r) => !r.reading)) return null;
  const doc = read.find((r) => r.name === main)?.reading;
  if (!doc) return null;
  let span = { from: 0, to: doc.text.length };
  if (what.kind === "section") {
    const found = sectionSpans(doc.text, work, pageBreak).find((s) => s.section.id === what.id);
    if (!found) return null;
    span = found;
  }
  const within = (/** @type {number} */ from) => what.kind !== "entry" && from >= span.from && from < span.to;
  /** The comments of a file and whether they belong to what is checked. One whose passage is not in the text belongs to the document, and to every section where all of it is checked. @param {typeof read[number]} r @param {boolean} [lost] */
  const entriesOf = (r, lost = false) =>
    (apparatus ? (r.reading?.units ?? []) : []).filter((u) => u.kind === "entry").map((u) => {
      const items = /** @type {NonNullable<typeof r.reading>} */ (r.reading).items.slice(u.first, u.last + 1);
      const [start, end] = [apparatus.from, apparatus.to].map((name) => valueOf(items[0].item, name).replace(/^#/, ""));
      const id = u.id || start;
      const [from, to] = [doc.byId.get(start), doc.byId.get(end)];
      const belongs = what.kind === "entry" ? what.id === id : from === undefined ? lost || what.kind === "document" : within(doc.items[from].from);
      return { unit: u, items, id, from, to, belongs };
    });
  const readings = words ? [...new Set([...(words.readings ?? []), ...(words.splitReset ?? []), ...(words.splitKeep ?? []), ...(words.field ? [words.field.attribute] : [])])] : [];
  const { items, units } = doc;
  /** @type {{ key: string, value: string }[]} */
  const out = [];
  const letters = (/** @type {number} */ a, /** @type {number} */ b) => {
    let s = "";
    for (let i = a; i <= b; i++) {
      const x = items[i];
      if (!x.tag) s += x.text;
      // A comment that begins or ends at a word leaves its letters alone.
      else if (x.name !== words?.element && x.name !== apparatus?.anchor) s += x.tag === "end" ? `</${x.name}>` : plainTag(x.text);
    }
    return s;
  };
  const wordsIn = (/** @type {number} */ a, /** @type {number} */ b) => units.filter((u) => u.kind === "word" && u.first >= a && u.first <= b);
  if (respect.whole) {
    for (const r of read) {
      const list = r.reading?.items ?? [];
      const entries = new Map(entriesOf(r, true).map((e) => [r.reading?.units.indexOf(e.unit) ?? -1, e.belongs]));
      list.forEach((x) => {
        // What stands around the comments of another file belongs to no section alone and counts for each.
        if (x.item && (entries.get(x.unit) ?? (r.name === main ? within(x.from) : what.kind !== "entry"))) out.push({ key: "", value: x.tag && x.tag !== "end" ? plainTag(x.item) : x.item });
      });
    }
  }
  if (respect.words && words) {
    for (const u of units) {
      const x = items[u.first];
      if (u.kind === "word" && within(x.from)) out.push({ key: u.id ? `word ${u.id}` : "", value: JSON.stringify([letters(u.first, u.last), ...readings.map((r) => valueOf(x.item, r))]) });
    }
  } else if (respect.words) {
    for (const x of items) if (!x.tag && x.item && within(x.from)) out.push({ key: "", value: x.item });
  }
  if (respect.elements?.length) {
    items.forEach((x, i) => {
      if ((x.tag !== "start" && x.tag !== "empty") || !respect.elements?.includes(x.name) || !within(x.from)) return;
      const held = words ? wordsIn(i, x.pair).map((u) => u.id || letters(u.first, u.last)) : items.slice(i, x.pair + 1).filter((y) => !y.tag).map((y) => y.item);
      out.push({ key: x.id ? `${x.name} ${x.id}` : "", value: JSON.stringify([plainTag(x.item), ...held]) });
    });
  }
  if ((respect.entries || respect.whole) && apparatus) {
    /** The words and letters from one place to another, so the same comment on another word is another content. @param {number | undefined} from @param {number | undefined} to */
    const passage = (from, to) => {
      if (from === undefined || to === undefined) return "";
      /** @type {[string, string][]} */
      const held = [];
      for (let i = from; i <= to; i++) {
        const x = items[i];
        if (x.tag || !x.item) continue;
        const id = x.unit < 0 ? "" : units[x.unit].id;
        const last = held[held.length - 1];
        if (id && last?.[0] === id) last[1] += x.item;
        else held.push([id, x.item]);
      }
      return JSON.stringify(held);
    };
    for (const r of read) {
      for (const e of entriesOf(r)) {
        if (!e.belongs) continue;
        if (respect.entries) out.push({ key: `entry ${e.id}`, value: e.items.map((x) => (x.tag && x.tag !== "end" ? plainTag(x.item) : x.item)).join(" ") });
        out.push({ key: `passage ${e.id}`, value: passage(e.from, e.to) });
        for (const p of work.places.filter((q) => q.entry === e.id)) {
          const [a, b] = [doc.byId.get(p.from), doc.byId.get(p.to)];
          out.push({ key: `place ${p.id}`, value: a === undefined || b === undefined ? "" : letters(a, items[b].pair) });
        }
      }
    }
  }
  return out;
}

/** The checksum a check record keeps. @param {{ key: string, value: string }[]} content @returns {Promise<string>} */
export async function checksumOf(content) {
  const bytes = new TextEncoder().encode(JSON.stringify(content.map((c) => [c.key, c.value])));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The faults a check finds, told apart by whether they came with the data.
 * Those are shown and taken along by a deliberate step, only the others
 * stand in the way.
 * @param {Work} work @param {string[]} found the keys of the faults of the text as it is
 */
export function sortFaults(work, found) {
  const known = new Set(work.faults.map((f) => f.id));
  const all = [...new Set(found)];
  return { known: all.filter((f) => known.has(f)), fresh: all.filter((f) => !known.has(f)) };
}

/**
 * Adds a check record. It is refused while the text has a fault that did not
 * come with the data, and while a known one was not taken along.
 * @param {Work} work @param {Omit<Check, "faults">} check @param {{ found?: string[], taken?: string[] }} [faults]
 * @returns {{ work: Work, refused: "" | "fresh" | "known", faults: string[] }}
 */
export function addCheck(work, check, { found = [], taken = [] } = {}) {
  const { known, fresh } = sortFaults(work, found);
  if (fresh.length) return { work, refused: "fresh", faults: fresh };
  const open = known.filter((f) => !taken.includes(f));
  if (open.length) return { work, refused: "known", faults: open };
  return { work: { ...work, checks: [...work.checks, { ...check, ...(known.length ? { faults: known } : {}) }] }, refused: "", faults: [] };
}

/**
 * Where a respect stands: open without a record, checked while the checksum
 * of the newest record fits and it says so, rejected where it fits with any
 * other result, changed otherwise. The newest record is the one with the
 * latest time, since a merge puts the records of others first. The answer comes from the
 * text as it is, so a merge can never leave a document checked that holds a
 * change nobody checked.
 * @param {Work} work @param {What} what @param {string} respect @param {string} checksum of the text as it is
 * @returns {{ state: "open" | "checked" | "rejected" | "changed", check: Check | null }}
 */
export function checkState(work, what, respect, checksum) {
  const time = (/** @type {Check} */ c) => Date.parse(c.at) || 0;
  /** @type {Check | null} */
  let check = null;
  for (const c of work.checks) if (c.what.kind === what.kind && c.what.id === what.id && c.respect === respect && (!check || time(c) >= time(check))) check = c;
  return { state: !check ? "open" : check.checksum !== checksum ? "changed" : check.state === "checked" ? "checked" : "rejected", check };
}

/**
 * What changed between the content a record covers and the content as it is.
 * The content then is read from the commit the record names.
 * @param {{ key: string, value: string }[]} then @param {{ key: string, value: string }[]} now
 * @returns {{ key: string, before: string | null, after: string | null }[]} what has no identifier is compared as a whole, so a moved place of it does not show
 */
export function changesSince(then, now) {
  /** @type {{ key: string, before: string | null, after: string | null }[]} */
  const out = [];
  const before = new Map(then.filter((c) => c.key).map((c) => [c.key, c.value]));
  const after = new Map(now.filter((c) => c.key).map((c) => [c.key, c.value]));
  for (const [key, value] of before) if (after.get(key) !== value) out.push({ key, before: value, after: after.get(key) ?? null });
  for (const [key, value] of after) if (!before.has(key)) out.push({ key, before: null, after: value });
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const c of then) if (!c.key) counts.set(c.value, (counts.get(c.value) ?? 0) + 1);
  for (const c of now) if (!c.key) counts.set(c.value, (counts.get(c.value) ?? 0) - 1);
  for (const [value, n] of counts) for (let k = Math.abs(n); k > 0; k--) out.push({ key: "", before: n > 0 ? value : null, after: n > 0 ? null : value });
  return out;
}
