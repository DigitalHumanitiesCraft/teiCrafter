// A stand-off apparatus (TC-EDT-19): entries in one container element that
// point with two attributes to a pair of anchors in the text, such as
// standOff/listApp/app with @from and @to or a noteGrp of notes with @target
// and @targetEnd. The entries stand in the open document or in a companion.
// Everything that decides where the editor writes is read with the scanner,
// and the edits are planned on the text, so the caller applies those of the
// document and of a companion as one undo step. A pointer that names no
// anchor is a finding and is never attached to a nearby place.

import { decodeValue, escapeAttribute, escapeText, forbiddenCharacter } from "./lib/escape.js";
import { passageRange, readTag, referenceEnd, scan } from "./lib/xmlscan.js";
import { pointsTo } from "./tei.js";
import { t } from "./labels.js";

/**
 * @typedef {{ label: string, element?: string, attribute?: string, value?: string, required?: boolean, always?: boolean, wanted?: boolean }} TextField
 * @typedef {{
 *   label: string, in?: string | null, container: string, entry: string, from: string, to: string,
 *   sameAs?: string, anchor: string, ids: { start: string, end: string },
 *   type?: { attribute: string, values: { value: string, label: string, offered?: boolean }[] } | null,
 *   texts: TextField[], word?: string, outside?: string[], anchorForm?: "pair" | "empty", indent?: string,
 * }} Slot
 * @typedef {{ from: number, to: number, insert: string }} Change
 * @typedef {{ from: number, to: number }} Span
 * @typedef {{ shown: string, value: string, span: Span | null, required: boolean, label: string, add?: { from: number, to: number, before: string, after: string } }} Field
 *   a text of an entry: as shown, as the person edits it, and the content it is written to, null where it is not edited;
 *   `add` says how a wanted text the entry has no element or only an empty one for is written
 * @typedef {{
 *   from: number, to: number, lead: number, start: string | null, end: string | null,
 *   type: string, same: string, id: string, range: Span | null, fields: Field[],
 * }} Entry
 *   an entry: its element, the white space before it, its pointers, type, @sameAs and xml:id, the anchors
 *   it resolves to from the start of the first to the end of the second, and its texts
 * @typedef {{
 *   problem: string, scan: import("./lib/xmlscan.js").Scan, same: boolean, file: string,
 *   anchors: Map<string, (Span & { removable: boolean }) | null>, form: "empty" | "pair",
 *   container: { at: number, indent: string, from: number, to: number } | null, entries: Entry[],
 * }} Model
 */

const STEP = "  ";

/** The character a reference writes, or the reference itself where it names another entity. @param {string} ref */
function decodeReference(ref) {
  const decoded = decodeValue(ref);
  return decoded === ref ? ref : decoded;
}

/**
 * The content as written, cut into what a text field shows as one piece: a
 * reference with the character it writes, any other code unit as itself, and
 * a carriage return, written or referenced, as a line feed that takes a line
 * feed after it into its piece, since a text field shows CR LF as one line.
 * @param {string} raw
 */
export function pieces(raw) {
  /** @type {{ from: number, to: number, shown: string }[]} */
  const out = [];
  let cr = false;
  for (let i = 0; i < raw.length; ) {
    const end = raw[i] === "&" ? referenceEnd(raw, i).to : -1;
    const length = end > 0 ? end - i : 1;
    const shown = end > 0 ? decodeReference(raw.slice(i, end)) : raw[i];
    const last = out.at(-1);
    if (cr && last && shown === "\n") last.to = i + length;
    else out.push({ from: i, to: i + length, shown: shown === "\r" ? "\n" : shown });
    cr = shown === "\r";
    i += length;
  }
  return out;
}

/** The text of a piece of markup as a reader sees it: tags left out, references resolved, white space closed up. @param {string} raw */
export function shownText(raw) {
  const s = scan(raw);
  let plain = "";
  let at = 0;
  for (const tok of s.tokens) {
    plain += raw.slice(at, tok.from) + (tok.kind === "cdata" ? raw.slice(tok.from + 9, tok.to - 3) : "");
    at = tok.to;
  }
  plain += raw.slice(at);
  return pieces(plain).map((p) => p.shown).join("").replace(/\s+/g, " ").trim();
}

/** The value of an attribute of the tag at `at`, decoded, or null. @param {string} text @param {number} at @param {string} name */
function attribute(text, at, name) {
  const a = readTag(text, at).tag?.attributes.find((x) => x.name === name);
  return a ? decodeValue(text.slice(a.valueFrom, a.valueTo)).trim() : null;
}

/** The line of each offset, counted as XML counts lines, in one pass over the text. @param {string} text */
function lineIndex(text) {
  const starts = [0];
  for (const m of text.matchAll(/\r\n|\r|\n/g)) starts.push((m.index ?? 0) + m[0].length);
  return (/** @type {number} */ at) => {
    let lo = 0;
    let hi = starts.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (starts[mid] <= at) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
}

/** The outermost elements of a name, start tag to end tag, as the scanner reads them. @param {import("./lib/xmlscan.js").Scan} s @param {string} name */
export function wordSpans(s, name) {
  /** @type {Span[]} */
  const out = [];
  let depth = 0;
  let start = 0;
  for (const tok of s.tokens) {
    if (tok.name !== name || (tok.kind !== "start" && tok.kind !== "end")) continue;
    if (tok.kind === "start" && depth++ === 0) start = tok.from;
    else if (tok.kind === "end" && depth > 0 && --depth === 0) out.push({ from: start, to: tok.to });
  }
  return out;
}

/** The indentation of the line an offset stands on, where only white space precedes it there. @param {string} text @param {number} at */
function indentAt(text, at) {
  const start = Math.max(text.lastIndexOf("\n", at - 1), text.lastIndexOf("\r", at - 1)) + 1;
  const before = text.slice(start, at);
  return /^[ \t]*$/.test(before) ? before : "";
}

/**
 * The apparatus of a document: its anchors in the document and its entries
 * in the container of the file that holds them. `entries` is the document
 * itself where the entries stand in it, and null where their companion is
 * missing; `problem` then says why nothing can be read or written.
 * @param {Slot} slot @param {string} doc the document with LF breaks @param {string | null} entries
 * @param {string} [missing] the reason when entries is null
 * @returns {Model}
 */
export function readApparatus(slot, doc, entries, missing = "") {
  const s = scan(doc);
  /** @type {Model} */
  const model = { problem: "", scan: s, same: entries === doc, file: entries ?? "", anchors: new Map(), form: "empty", container: null, entries: [] };
  if (s.error) return { ...model, problem: t("apparatus.unreadable", { file: t("apparatus.theDocument"), reason: s.error.reason }) };
  let first = true;
  s.tokens.forEach((tok, i) => {
    if (tok.name !== slot.anchor || (tok.kind !== "start" && tok.kind !== "empty")) return;
    const id = attribute(doc, tok.from, "xml:id");
    if (first) model.form = tok.kind === "start" ? "pair" : "empty";
    first = false;
    if (!id) return;
    // An anchor with an end tag right after its start tag is removed whole; one that holds anything is never removed.
    const next = s.tokens[i + 1];
    const pair = tok.kind === "start" && next?.kind === "end" && next.name === tok.name && next.from === tok.to;
    const removable = tok.kind === "empty" || pair;
    model.anchors.set(id, model.anchors.has(id) ? null : { from: tok.from, to: pair ? next.to : tok.to, removable });
  });
  if (entries === null) return { ...model, problem: missing };
  const e = model.same ? s : scan(entries);
  if (e.error) return { ...model, problem: t("apparatus.unreadable", { file: t("apparatus.theFile"), reason: e.error.reason }) };

  /** @type {{ name: string, from: number, to: number, role: "container" | "entry" | "child" | "", entry?: any, child?: any }[]} */
  const stack = [];
  let containers = 0;
  /** @type {{ start: number, to: number, end: number } | null} */
  let container = null;
  /** @type {any[]} */
  const found = [];
  for (const tok of e.tokens) {
    if (tok.kind !== "start" && tok.kind !== "empty" && tok.kind !== "end") {
      for (const f of stack) if (f.role === "entry") f.entry.markup = true;
      for (const f of stack) if (f.role === "child") f.child.markup = true;
      continue;
    }
    if (tok.kind === "end") {
      const open = stack.pop();
      if (!open || open.name !== tok.name) return { ...model, problem: t("apparatus.unreadable", { file: t("apparatus.theFile"), reason: t("apparatus.mismatch", { name: tok.name }) }) };
      if (open.role === "entry") Object.assign(open.entry, { to: tok.to, content: { from: open.to, to: tok.from } });
      if (open.role === "child") Object.assign(open.child, { to: tok.to, content: { from: open.to, to: tok.from } });
      if (open.role === "container" && container) container.end = tok.from;
      continue;
    }
    // Any element inside an entry or one of its texts is markup there.
    for (const f of stack) if (f.role === "entry") f.entry.markup = true;
    for (const f of stack) if (f.role === "child") f.child.markup = true;
    const parent = stack.at(-1);
    /** @type {"container" | "entry" | "child" | ""} */
    let role = "";
    let entry = null;
    let child = null;
    if (tok.name === slot.container) {
      containers++;
      role = "container";
      if (!container) container = { start: tok.from, to: tok.to, end: tok.kind === "empty" ? -1 : tok.to };
    } else if (tok.name === slot.entry && parent?.role === "container") {
      role = "entry";
      entry = { from: tok.from, to: tok.to, content: null, markup: false, children: [] };
      found.push(entry);
    } else if (parent?.role === "entry") {
      role = "child";
      child = { name: tok.name, from: tok.from, to: tok.to, content: null, markup: false };
      parent.entry.children.push(child);
    }
    if (tok.kind === "start") stack.push({ name: tok.name, from: tok.from, to: tok.to, role, entry, child });
  }
  if (containers > 1) return { ...model, problem: t("apparatus.notUnique", { container: slot.container }) };
  const file = /** @type {string} */ (entries);

  /**
   * How a wanted text that has no content is written: into its one empty
   * element, else as an element of its own after the last text or as the
   * first in an entry without any.
   * @param {TextField} f @param {any[]} children the elements of this text @param {any} x the entry
   */
  const addition = (f, children, x) => {
    if (children.length > 1) return null;
    const [child] = children;
    // An element with a comment alone in it is changed in the XML view.
    if (child?.content) return null;
    const close = `</${f.element}>`;
    if (child) return { from: child.to - 2, to: child.to, before: ">", after: close };
    const open = `<${f.element}${f.attribute ? ` ${f.attribute}="${escapeAttribute(f.value ?? "")}"` : ""}>`;
    const last = x.children.at(-1);
    if (last) {
      const indent = indentAt(file, last.from);
      return { from: last.to, to: last.to, before: `${indent ? `\n${indent}` : ""}${open}`, after: close };
    }
    // An entry with text or a comment beside its missing element is changed in the XML view.
    if (x.content && file.slice(x.content.from, x.content.to).trim()) return null;
    const indent = indentAt(file, x.from);
    const before = `${indent ? `\n${indent}${STEP}` : ""}${open}`;
    const end = `${close}${indent ? `\n${indent}` : ""}</${slot.entry}>`;
    return x.content ? { from: x.content.from, to: x.to, before, after: end } : { from: x.to - 2, to: x.to, before: `>${before}`, after: end };
  };
  model.entries = found.map((x) => {
    const read = (/** @type {string} */ name) => attribute(file, x.from, name);
    // The white space before the entry goes with it, as it came with it.
    let lead = x.from;
    while (lead > 0 && /\s/.test(file[lead - 1])) lead--;
    const fields = slot.texts.map((f) => {
      const base = { required: !!f.required, label: f.label };
      if (!f.element) {
        const raw = x.content ? file.slice(x.content.from, x.content.to) : "";
        const span = x.content && !x.markup ? x.content : null;
        const add = f.wanted && !x.content ? { add: { from: x.to - 2, to: x.to, before: ">", after: `</${slot.entry}>` } } : {};
        return { ...base, shown: shownText(raw), value: span ? pieces(raw).map((p) => p.shown).join("") : "", span, ...add };
      }
      const children = x.children.filter((/** @type {any} */ c) => c.name === f.element && (!f.attribute || attribute(file, c.from, f.attribute) === (f.value ?? "")));
      const shown = children.map((/** @type {any} */ c) => (c.content ? shownText(file.slice(c.content.from, c.content.to)) : "")).filter(Boolean).join(" ");
      const only = children.length === 1 && children[0].content && !children[0].markup ? children[0].content : null;
      const field = { ...base, shown, value: only ? pieces(file.slice(only.from, only.to)).map((p) => p.shown).join("") : "", span: only };
      const add = f.wanted && !only && !shown ? addition(f, children, x) : null;
      return add ? { ...field, add } : field;
    });
    const start = read(slot.from);
    const end = read(slot.to);
    const anchor = (/** @type {string | null} */ p) => (p?.startsWith("#") ? model.anchors.get(p.slice(1)) : undefined);
    const a = anchor(start);
    const b = anchor(end);
    return {
      from: x.from,
      to: x.to,
      lead,
      start,
      end,
      type: slot.type ? (read(slot.type.attribute) ?? "") : "",
      same: slot.sameAs ? (read(slot.sameAs) ?? "") : "",
      id: read("xml:id") ?? "",
      range: a && b && a.from <= b.from ? { from: a.from, to: b.to } : null,
      fields,
    };
  });
  if (container) {
    const last = model.entries.at(-1);
    const span = { from: container.start, to: container.end };
    model.container = container.end < 0 ? null : last ? { ...span, at: last.to, indent: indentAt(file, last.from) } : { ...span, at: container.to, indent: indentAt(file, container.start) + STEP };
  }
  return model;
}

/**
 * The entries whose range covers a selection, or a caret, from the outside
 * in. An entry with @sameAs shows the texts of the entry it names, and texts
 * shared so are not edited from either place. An entry that names another
 * and has no range of its own follows the entry it names.
 * @param {Model} model @param {Slot} slot @param {number} from @param {number} to
 */
export function covering(model, slot, from, to) {
  const byId = new Map(model.entries.filter((e) => e.id).map((e) => [`#${e.id}`, e]));
  /** @param {Entry} entry */
  const item = (entry) => {
    const target = entry.same ? byId.get(entry.same) : undefined;
    const sharedBy = entry.id ? model.entries.filter((e) => e.same === `#${entry.id}`) : [];
    const shared = !!entry.same || sharedBy.length > 0;
    const texts = (target ?? entry).fields.map((f) => (shared ? { ...f, span: null, add: entry.same ? undefined : f.add } : f));
    return { entry, typeLabel: typeLabel(slot, entry.type), texts, sharedBy, target };
  };
  return model.entries
    .filter((e) => e.range && (from === to ? e.range.from <= from && from <= e.range.to : e.range.from < to && e.range.to > from))
    .sort((a, b) => /** @type {Span} */ (a.range).from - /** @type {Span} */ (b.range).from || /** @type {Span} */ (b.range).to - /** @type {Span} */ (a.range).to)
    .flatMap((entry) => [item(entry), ...(entry.id ? model.entries.filter((e) => !e.range && e.same === `#${entry.id}`).map(item) : [])]);
}

/**
 * The entries that lack a text the edition wants, in the order of their
 * ranges. An entry that shows the texts of another is counted with that one,
 * and one without a range has no place in the text to go to.
 * @param {Model} model @param {Slot} slot
 * @returns {{ from: number, to: number, entry: Entry }[]}
 */
export function wantedTexts(model, slot) {
  if (model.problem || !slot.texts.some((f) => f.wanted)) return [];
  const ids = new Set(model.entries.filter((e) => e.id).map((e) => `#${e.id}`));
  return model.entries
    .flatMap((entry) => (entry.range && !ids.has(entry.same) && slot.texts.some((f, i) => f.wanted && !entry.fields[i].shown) ? [{ ...entry.range, entry }] : []))
    .sort((a, b) => a.from - b.from || b.to - a.to);
}

/** The label of a type in the list of the edition, or the value as written. @param {Slot} slot @param {string} type */
export const typeLabel = (slot, type) => slot.type?.values.find((v) => v.value === type)?.label ?? type;

/**
 * What the apparatus says about itself as findings: a pointer that names no
 * anchor or several, an entry that ends before it begins or lacks a pointer,
 * a @sameAs that names no entry, and a type outside the list of the edition.
 * A pointer that another check already reports, as the check of the files
 * against each other reports one that names nothing in any file, is left to
 * it (`elsewhere`, asked with the identifier and the attribute).
 * @param {Model} model @param {Slot} slot @param {string} file the name of the file of the entries
 * @param {(id: string, attribute: string) => boolean} [elsewhere]
 * @returns {{ at: number, line: number, message: string, inLine: (line: number) => string }[]}
 *   `at` is where the entry begins in the file, and `inLine` words the
 *   message for the line an edit before the entry has moved it to
 */
export function findings(model, slot, file, elsewhere = () => false) {
  if (model.problem) return [];
  const ids = new Set(model.entries.filter((e) => e.id).map((e) => `#${e.id}`));
  const known = new Set(slot.type?.values.map((v) => v.value) ?? []);
  /** @type {ReturnType<typeof findings>} */
  const out = [];
  const lineOf = lineIndex(model.file);
  for (const e of model.entries) {
    const line = lineOf(e.from);
    const say = (/** @type {string} */ key, /** @type {Record<string, string>} */ values = {}) => {
      const inLine = (/** @type {number} */ n) => t(key, { label: slot.label, line: n, file, ...values });
      out.push({ at: e.from, line, message: inLine(line), inLine });
    };
    if (e.start !== null || e.end !== null || !e.same) {
      for (const [name, pointer] of /** @type {[string, string | null][]} */ ([[slot.from, e.start], [slot.to, e.end]])) {
        if (pointer === null) {
          say("apparatus.noPointer", { attribute: name });
          continue;
        }
        const id = pointer.startsWith("#") ? pointer.slice(1) : "";
        const anchor = id ? model.anchors.get(id) : undefined;
        if (anchor) continue;
        if (anchor === undefined && id && elsewhere(id, name)) continue;
        say(anchor === null ? "apparatus.anchorTwice" : "apparatus.noAnchor", { attribute: name, pointer, anchor: slot.anchor });
      }
      const a = e.start?.startsWith("#") ? model.anchors.get(e.start.slice(1)) : null;
      const b = e.end?.startsWith("#") ? model.anchors.get(e.end.slice(1)) : null;
      if (a && b && a.from > b.from) say("apparatus.reversed");
    }
    if (e.same && !ids.has(e.same) && !(e.same.startsWith("#") && elsewhere(e.same.slice(1), slot.sameAs ?? ""))) say("apparatus.sameAsNowhere", { attribute: slot.sameAs ?? "", pointer: e.same });
    if (slot.type && !known.has(e.type)) say(e.type ? "apparatus.typeUnknown" : "apparatus.noPointer", { type: e.type, attribute: slot.type.attribute });
  }
  return out;
}

/**
 * The anchors of the document in the form a new entry gives them, start or
 * end template with a key, that no entry and no other pointer of the files
 * names, each as a notice at its position. A save that stopped after the file
 * of the entries leaves such anchors where an entry was deleted, and a
 * delivered document may hold them too, so they stand against nothing. An
 * identifier given twice is left to the schema.
 * @param {Model} model @param {Slot} slot @param {string} file the name of the file of the entries
 * @param {() => Set<string>} pointed the identifiers the files point to, asked only where an anchor without an entry is found
 * @returns {{ at: number, severity: "warning", message: string }[]}
 */
export function orphanAnchors(model, slot, file, pointed) {
  if (model.problem) return [];
  const forms = [slot.ids.start, slot.ids.end].map((template) => template.split("{key}"));
  const named = new Set(model.entries.flatMap((e) => [e.start, e.end]));
  const alone = [...model.anchors].filter(([id, anchor]) => anchor && !named.has(`#${id}`) && forms.some(([before, after]) => id.length > before.length + after.length && id.startsWith(before) && id.endsWith(after)));
  if (!alone.length) return [];
  const others = pointed();
  return alone
    .filter(([id]) => !others.has(id))
    .map(([id, anchor]) => ({
      at: /** @type {Span} */ (anchor).from,
      severity: "warning",
      message: t(model.same ? "apparatus.orphan" : "apparatus.orphanSaved", { label: slot.label, anchor: slot.anchor, id, file }),
    }));
}

/**
 * The edits that create an entry for a selection: an anchor at each end, in
 * the form the anchors of the document already have, and the entry after the
 * last one of the container, in its indentation. A boundary moves over the
 * tags of an element the selection would cut, as for a passage (TC-EDT-03),
 * and the range may hold breaks, marks and the anchors of other entries,
 * also crossing their ranges, since anchors are milestones. In one file the
 * entry is an edit of the document as well.
 * @param {Model} model @param {Slot} slot
 * @param {{
 *   from: number, to: number, type: string, texts: string[], key: string,
 *   taken: (id: string) => boolean,
 *   shown: (s: import("./lib/xmlscan.js").Scan) => { from: number, to: number } | { why: string },
 *   nl: string,
 * }} request `key` makes the identifiers unique, `taken` says whether a file
 *   already holds an identifier, `shown` bounds the part the text view shows,
 *   and `nl` is the line separator of the file of the entries
 * @returns {{ text: Change[], entries: Change[], caret: number }} `caret` is where the end anchor goes, in the document before the edits
 * @throws {Error} with the reason in the language of the interface
 */
export function newEntryEdits(model, slot, { from, to, type, texts, key, taken, shown, nl }) {
  if (model.problem) throw new Error(model.problem);
  if (!model.container) throw new Error(t("apparatus.noContainer", { container: slot.container }));
  let lo = Math.min(from, to);
  let hi = Math.max(from, to);
  if (slot.word) {
    // The range takes every word the selection touches, or the word of the caret, whole, so the anchors stand outside the word elements.
    const words = wordSpans(model.scan, slot.word).filter((w) => (lo === hi ? w.from <= lo && lo < w.to : w.from < hi && w.to > lo));
    if (!words.length) throw new Error(t("apparatus.noWord", { word: slot.word }));
    lo = words[0].from;
    hi = /** @type {Span} */ (words.at(-1)).to;
  }
  // Word boundaries are tag boundaries, so the anchors stand at them as they are; otherwise a boundary moves over the tags of an element it would cut.
  const p = { ...(slot.word ? { from: lo, to: hi } : passageRange(model.scan, lo, hi)) };
  if ("reason" in p && p.reason) throw new Error(t("apparatus.boundary"));
  if ("text" in p && !p.text) throw new Error(t("apparatus.empty"));
  if (slot.outside?.length) {
    // An anchor inside one of these elements goes outside it, so that both anchors stand on one level; elements inside each other are left one after the other.
    const around = slot.outside.flatMap((name) => wordSpans(model.scan, name));
    for (let moved = true; moved; ) {
      moved = false;
      for (const span of around) {
        if (span.from < p.from && p.from < span.to) [p.from, moved] = [span.from, true];
        if (span.from < p.to && p.to < span.to) [p.to, moved] = [span.to, true];
      }
    }
  }
  const part = shown(model.scan);
  if (!("from" in part)) throw new Error(part.why);
  if (p.from < part.from || p.to > part.to) throw new Error(t("apparatus.outside"));
  // In one file the text view may show the container, whose entries take no anchors.
  if (model.same && p.from < model.container.to && p.to > model.container.from) throw new Error(t("apparatus.inContainer", { container: slot.container }));
  if (slot.type && !slot.type.values.some((v) => v.offered && v.value === type)) throw new Error(t("apparatus.typeMissing"));
  slot.texts.forEach((f, i) => {
    const value = texts[i] ?? "";
    if (f.required && !value.trim()) throw new Error(t("apparatus.required", { label: f.label }));
    const bad = forbiddenCharacter(value);
    if (bad) throw new Error(t("apparatus.forbidden", { character: bad }));
  });
  const start = slot.ids.start.replace("{key}", key);
  const end = slot.ids.end.replace("{key}", key);
  if (taken(start) || taken(end)) throw new Error(t("apparatus.idTaken", { id: taken(start) ? start : end }));
  const pair = slot.anchorForm ? slot.anchorForm === "pair" : model.form === "pair";
  const anchor = (/** @type {string} */ id) => (pair ? `<${slot.anchor} xml:id="${id}"></${slot.anchor}>` : `<${slot.anchor} xml:id="${id}"/>`);
  const body = (/** @type {string} */ value) => escapeText(value.trim()).replace(/\r\n|\r|\n/g, nl);
  const typed = slot.type ? ` ${slot.type.attribute}="${escapeAttribute(type)}"` : "";
  const open = `<${slot.entry} ${slot.from}="#${start}" ${slot.to}="#${end}"${typed}>`;
  const { at } = model.container;
  const indent = slot.indent ?? model.container.indent;
  const element = slot.texts[0] && !slot.texts[0].element
    ? `${open}${body(texts[0] ?? "")}</${slot.entry}>`
    : [
        open,
        // An empty text is written only where it is required or the edition always writes its element.
        ...slot.texts.flatMap((f, i) => (f.required || f.always || (texts[i] ?? "").trim() ? [`${STEP}<${f.element}${f.attribute ? ` ${f.attribute}="${escapeAttribute(f.value ?? "")}"` : ""}>${body(texts[i] ?? "")}</${f.element}>`] : [])),
        `</${slot.entry}>`,
      ].join(nl + indent);
  const text = [
    { from: p.from, to: p.from, insert: anchor(start) },
    { from: p.to, to: p.to, insert: anchor(end) },
  ];
  const entry = { from: at, to: at, insert: nl + indent + element };
  return model.same ? { text: [...text, entry].sort((a, b) => a.from - b.from), entries: [], caret: p.to } : { text, entries: [entry], caret: p.to };
}

/** How many steps the difference of a text may take before the edit is refused rather than written whole. */
const DIFF_BUDGET = 10_000_000;

/**
 * The pairs of a piece of the old text and a token of the new one that a
 * shortest edit keeps, in order, or null beyond DIFF_BUDGET. Myers'
 * difference in linear space: the middle snake of the forward and the
 * backward search splits the problem, and each half is solved the same way.
 * @param {string[]} a @param {string[]} b
 * @returns {[number, number][] | null}
 */
function keptPairs(a, b) {
  /** @type {[number, number][]} */
  const pairs = [];
  let steps = 0;

  /** @param {number} a0 @param {number} a1 @param {number} b0 @param {number} b1 @returns {[number, number] | null | undefined} */
  function middle(a0, a1, b0, b1) {
    const n = a1 - a0;
    const m = b1 - b0;
    const maxD = Math.ceil((n + m) / 2);
    const offset = maxD;
    const size = 2 * maxD;
    const v1 = new Int32Array(size).fill(-1);
    const v2 = new Int32Array(size).fill(-1);
    v1[offset + 1] = 0;
    v2[offset + 1] = 0;
    const delta = n - m;
    const front = delta % 2 !== 0;
    let k1start = 0;
    let k1end = 0;
    let k2start = 0;
    let k2end = 0;
    for (let d = 0; d < maxD; d++) {
      for (let k1 = -d + k1start; k1 <= d - k1end; k1 += 2) {
        const k1o = offset + k1;
        const from = k1 === -d || (k1 !== d && v1[k1o - 1] < v1[k1o + 1]) ? v1[k1o + 1] : v1[k1o - 1] + 1;
        let x1 = from;
        let y1 = x1 - k1;
        while (x1 < n && y1 < m && a[a0 + x1] === b[b0 + y1]) {
          x1++;
          y1++;
        }
        steps += 1 + x1 - from;
        if (steps > DIFF_BUDGET) return null;
        v1[k1o] = x1;
        if (x1 > n) k1end += 2;
        else if (y1 > m) k1start += 2;
        else if (front) {
          const k2o = offset + delta - k1;
          if (k2o >= 0 && k2o < size && v2[k2o] !== -1 && x1 >= n - v2[k2o]) return [a0 + x1, b0 + y1];
        }
      }
      for (let k2 = -d + k2start; k2 <= d - k2end; k2 += 2) {
        const k2o = offset + k2;
        const from = k2 === -d || (k2 !== d && v2[k2o - 1] < v2[k2o + 1]) ? v2[k2o + 1] : v2[k2o - 1] + 1;
        let x2 = from;
        let y2 = x2 - k2;
        while (x2 < n && y2 < m && a[a0 + n - x2 - 1] === b[b0 + m - y2 - 1]) {
          x2++;
          y2++;
        }
        steps += 1 + x2 - from;
        if (steps > DIFF_BUDGET) return null;
        v2[k2o] = x2;
        if (x2 > n) k2end += 2;
        else if (y2 > m) k2start += 2;
        else if (!front) {
          const k1o = offset + delta - k2;
          if (k1o >= 0 && k1o < size && v1[k1o] !== -1) {
            const x1 = v1[k1o];
            const y1 = offset + x1 - k1o;
            if (x1 >= n - x2) return [a0 + x1, b0 + y1];
          }
        }
      }
    }
    return undefined;
  }

  /** @param {number} a0 @param {number} a1 @param {number} b0 @param {number} b1 @returns {boolean} */
  function walk(a0, a1, b0, b1) {
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) pairs.push([a0++, b0++]);
    let s = 0;
    while (a1 - s > a0 && b1 - s > b0 && a[a1 - 1 - s] === b[b1 - 1 - s]) s++;
    if (a0 < a1 - s && b0 < b1 - s) {
      const split = middle(a0, a1 - s, b0, b1 - s);
      if (split === null) return false;
      if (split && !(walk(a0, split[0], b0, split[1]) && walk(split[0], a1 - s, split[1], b1 - s))) return false;
    }
    for (let k = s; k > 0; k--) pairs.push([a1 - k, b1 - k]);
    return true;
  }

  return walk(0, a.length, 0, b.length) ? pairs : null;
}

/**
 * The edits that change one text of an entry by its difference: the pieces
 * the new text keeps stay as written, so a character reference among them
 * is not resolved, and each run of removed pieces or added text is one edit
 * with its text escaped. Counted in the file of the entries.
 * @param {Model} model @param {Field} field @param {string} value @param {string} nl the line separator of that file
 * @returns {Change[]}
 * @throws {Error} where the text is unchanged, empty and required, holds a forbidden character or is too large to align
 */
export function textEdit(model, field, value, nl) {
  const { span, add } = field;
  if (!span && add) {
    if (!value.trim()) throw new Error(t("apparatus.unchanged"));
    const bad = forbiddenCharacter(value);
    if (bad) throw new Error(t("apparatus.forbidden", { character: bad }));
    return [{ from: add.from, to: add.to, insert: (add.before + escapeText(value.trim()).replace(/\r\n|\r/g, "\n") + add.after).replace(/\n/g, nl) }];
  }
  if (!span) throw new Error(t("apparatus.notEditable"));
  if (field.required && !value.trim()) throw new Error(t("apparatus.required", { label: field.label }));
  const raw = model.file.slice(span.from, span.to);
  const a = pieces(raw);
  if (value === a.map((p) => p.shown).join("")) throw new Error(t("apparatus.unchanged"));
  const bad = forbiddenCharacter(value);
  if (bad) throw new Error(t("apparatus.forbidden", { character: bad }));
  const edits = pieceEdits(a, value, span.from, raw.length, nl);
  if (!edits) throw new Error(t("apparatus.tooLarge"));
  return edits;
}

/**
 * The edits that turn the pieces of a text (pieces) into a new text, each
 * run of removed pieces or added text as one edit with its text escaped, or
 * null where the difference is too large to work out.
 * @param {{ from: number, to: number, shown: string }[]} a @param {string} value
 * @param {number} start where the text stands in its file @param {number} length the end of the pieces, counted from `start`
 * @param {string} nl the line separator of that file
 * @returns {Change[] | null}
 */
export function pieceEdits(a, value, start, length, nl) {
  // A piece of several code units, as an astral character or a reference to an entity, is one token where the new text holds it.
  const long = [...new Set(a.map((p) => p.shown).filter((x) => x.length > 1))];
  const b = [];
  for (let i = 0; i < value.length; ) {
    const x = long.find((l) => value.startsWith(l, i)) ?? value[i];
    b.push(x);
    i += x.length;
  }
  const kept = keptPairs(a.map((p) => p.shown), b);
  if (!kept) return null;
  kept.push([a.length, b.length]);
  /** @type {Change[]} */
  const edits = [];
  let i = 0;
  let j = 0;
  const offset = (/** @type {number} */ k) => start + (k < a.length ? a[k].from : length);
  for (const [ki, kj] of kept) {
    if (ki > i || kj > j) edits.push({ from: offset(i), to: ki > i ? start + a[ki - 1].to : offset(i), insert: escapeText(b.slice(j, kj).join("")).replace(/\r\n|\r|\n/g, nl) });
    i = ki + 1;
    j = kj + 1;
  }
  return edits;
}

/**
 * The edits that delete an entry: the entry with the white space before it,
 * and each of its anchors that no other pointer of the files names. Refused
 * while another entry names it through @sameAs.
 * @param {Model} model @param {Slot} slot @param {Entry} entry
 * @param {string[]} files the texts of the document and its companions
 * @returns {{ text: Change[], entries: Change[] }}
 */
export function deleteEdits(model, slot, entry, files) {
  if (model.problem) throw new Error(model.problem);
  if (entry.id && model.entries.some((e) => e.same === `#${entry.id}`)) throw new Error(t("apparatus.sharedRefused", { attribute: slot.sameAs ?? "sameAs" }));
  const removed = { from: entry.lead, to: entry.to, insert: "" };
  const rest = model.file.slice(0, entry.lead) + model.file.slice(entry.to);
  const others = [...files.filter((f) => f !== model.file), rest];
  /** @type {Change[]} */
  const text = [];
  for (const pointer of new Set([entry.start, entry.end])) {
    if (!pointer?.startsWith("#")) continue;
    const anchor = model.anchors.get(pointer.slice(1));
    if (!anchor?.removable || others.some((f) => pointsTo(f, pointer.slice(1)))) continue;
    text.push({ from: anchor.from, to: anchor.to, insert: "" });
  }
  return model.same ? { text: [...text, removed].sort((a, b) => a.from - b.from), entries: [] } : { text, entries: [removed] };
}
