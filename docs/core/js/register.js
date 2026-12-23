// The registers of an edition: a register file served with the edition, a
// register file of the data the person opened on the computer, which the
// editor writes new entries into, or the entries of a list in the document
// itself. Search is a substring test on folded fields, so no search library
// is needed. The references of the open document are counted by the forms
// the action registry gives an attribute that points into a register.

import { decodeValue } from "./lib/escape.js";
import { readAttribute, readTag, scan } from "./lib/xmlscan.js";
import { t } from "./labels.js";

/** NFD diacritic strip plus German umlaut folding, shared with the build tool. */
export function fold(/** @type {string} */ s) {
  return s
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

/**
 * @typedef {{ id: string, name: string, rawName?: string, kind?: string, dates?: string, search: string } & Record<string, any>} RegisterPerson
 * an entry of a register: `kind` where the register holds entries of several
 * kinds, `dates` what is shown beside the name, such as life dates or a seat,
 * `search` the folded words it is found by; a register file may carry more
 * fields, which the edition reads
 * @typedef {{
 *   label?: string, file?: string, local?: string, element?: string, name?: string, prefix?: string, spacedIds?: boolean,
 *   fields?: { id?: string, name?: string },
 *   kinds?: { field: string, attribute: string, values: { value: string, label: string }[], caseInsensitive?: boolean },
 *   newEntry?: { field: string, label: string, pattern?: string, required?: boolean }[],
 *   authorities?: { authority: string, field: string, types?: Record<string, string> }[],
 *   ref?: (id: string) => string, idOf?: (ref: string) => string, isId?: (value: string) => boolean,
 * }} RegisterSource a register as the edition declares it (edition.schema.json),
 *   as far as this module reads it
 */

/** The served register files by address, each read once. @type {Map<string, Promise<any[]>>} */
const served = new Map();
/** The served lists that have arrived, for the questions that must be answered at once. @type {Map<string, any[]>} */
const arrived = new Map();
/** The entries made from a list, by the field names they were read with. @type {WeakMap<object, Map<string, RegisterPerson[]>>} */
const made = new WeakMap();
/** The text of a register file of the computer by its file name, or null while none is open (useLocalRegisters). */
let localText = (/** @type {string} */ _name) => /** @type {string | null} */ (null);
/** Writes an updated text of a register file of the computer, or null when not wired (useLocalRegisters). */
let writeLocalText = /** @type {((name: string, text: string) => void) | null} */ (null);

/**
 * Lets the registers read (and optionally write) the register files of the
 * computer, which the save path holds.
 * @param {(name: string) => string | null} read
 * @param {((name: string, text: string) => void) | null} [write]
 */
export function useLocalRegisters(read, write = null) {
  localText = read;
  writeLocalText = write;
}

/** A register named by the address of its file alone, as the older callers give it. @param {RegisterSource | string} r */
const sourceOf = (r) => (typeof r === "string" ? { file: r } : r);

/** @param {string} url */
function load(url) {
  if (!served.has(url)) {
    // Revalidated, so that after an update no register of the old version is read.
    const request = fetch(url, { cache: "no-cache" }).then((r) => {
      if (!r.ok) throw new Error(t("register.notLoaded", { status: String(r.status) }));
      return r.json().then((j) => {
        const list = listOf(j);
        if (!list) throw new Error(t("register.noList"));
        arrived.set(url, list);
        return list;
      });
    });
    request.catch(() => served.delete(url));
    served.set(url, request);
  }
  return /** @type {Promise<any[]>} */ (served.get(url));
}

/** The list of entries of a register file, or null. @param {any} json */
const listOf = (json) => {
  const list = json?.persons ?? json?.entries;
  return Array.isArray(list) ? list : null;
};

/** The field names of the identifier, the name and the kind of an entry of a register file. @param {RegisterSource} r */
const fieldsOf = (r) => ({ id: r.fields?.id ?? "id", name: r.fields?.name ?? "name", kind: r.kinds?.field ?? "" });

/**
 * Resolves a kind value to the canonical configured kind value of the register.
 * When `kinds.caseInsensitive` is true, compares case-insensitively against
 * configured values; otherwise returns the value unchanged.
 * @param {RegisterSource} r @param {string | undefined} value
 * @returns {string | undefined}
 */
export function canonicalKind(r, value) {
  if (value === undefined || !r.kinds?.caseInsensitive) return value;
  const lowered = value.toLowerCase();
  return r.kinds.values.find((v) => v.value.toLowerCase() === lowered)?.value ?? value;
}

/**
 * The entries of a list of a register file, read with its field names: the
 * identifier and the name as text, the kind where the register has kinds,
 * and the folded words of the search, which a prebuilt file may carry.
 * @param {any[]} list @param {RegisterSource} r
 */
function entriesOf(list, r) {
  const f = fieldsOf(r);
  const key = JSON.stringify({ ...f, ci: !!r.kinds?.caseInsensitive, ...(r.kinds?.caseInsensitive ? { values: r.kinds.values.map((v) => v.value) } : {}) });
  let byFields = made.get(list);
  if (!byFields) made.set(list, (byFields = new Map()));
  let entries = byFields.get(key);
  if (!entries) {
    entries = list
      .filter((x) => x && typeof x === "object")
      .map((x) => {
        const id = String(x[f.id] ?? "");
        const rawName = String(x[f.name] ?? "");
        const name = rawName || id;
        const kind = f.kind ? canonicalKind(r, String(x[f.kind] ?? "")) : undefined;
        return { ...x, id, name, rawName, ...(f.kind ? { kind } : {}), search: typeof x.search === "string" && f.id === "id" ? x.search : fold(`${name} ${id}`) };
      });
    byFields.set(key, entries);
  }
  return entries;
}

/** The parsed register files of the computer by their text and register shape, so a search does not parse the file again. @type {Map<string, any[]>} */
const parsedLocal = new Map();

/** The list of the register file of the computer, or null while none is open. @param {RegisterSource} r */
function localList(r) {
  if (!r.local) return null;
  const text = localText(r.local);
  if (text === null) return null;
  const cacheKey = `${JSON.stringify({ ...fieldsOf(r), ci: !!r.kinds?.caseInsensitive, kinds: r.kinds?.values.map((v) => v.value) ?? null })}\0${text}`;
  let list = parsedLocal.get(cacheKey);
  if (!list) {
    list = parseRegisterFile(text, r).list;
    parsedLocal.clear();
    parsedLocal.set(cacheKey, list);
  }
  return list;
}

/**
 * The entries of a register file: the one of the computer where it is open,
 * else the one served with the edition, else none.
 * @param {RegisterSource | string} source
 * @returns {Promise<RegisterPerson[]>}
 */
export async function registerEntries(source) {
  const r = sourceOf(source);
  const local = localList(r);
  if (local) return entriesOf(local, r);
  if (!r.file) return [];
  return entriesOf(await load(r.file), r);
}

/** The file a register reads from the computer alone, while it is not open there; "" otherwise. @param {RegisterSource} r */
export const missingFile = (r) => (r.local && !r.file && localText(r.local) === null ? r.local : "");

/**
 * The entries of a register file as far as they are read already, for a
 * question that must be answered at once, as whether a typed identifier
 * stands in it; null before the served file has arrived.
 * @param {RegisterSource} r
 */
export function knownEntries(r) {
  const local = localList(r);
  if (local) return entriesOf(local, r);
  const list = r.file ? arrived.get(r.file) : null;
  return list ? entriesOf(list, r) : r.file ? null : [];
}

/** Whether a register reads its entries from a file, served or of the computer, rather than from the document. @param {RegisterSource} r */
export const isFileRegister = (r) => !!(r.file || r.local);

/** The prefix of a reference before the identifier: "#" for a register of the document, none for a register file, unless the edition names one. @param {RegisterSource} r */
const prefixOf = (r) => r.prefix ?? (isFileRegister(r) ? "" : "#");

/**
 * The references a value holds: each word one, or the whole value where one
 * of the registers it may name an entry of has identifiers with spaces,
 * since such a value cannot be told apart into several.
 * @param {string} value @param {(RegisterSource | undefined)[]} registers
 */
export const referencesOf = (value, registers) => (registers.some((r) => r?.spacedIds) ? [value.trim()] : value.split(/\s+/)).filter(Boolean);

/** The reference an identifier of the register is written as. @param {RegisterSource} r @param {string} id */
export const refOf = (r, id) => (r.ref ? r.ref(id) : `${prefixOf(r)}${id}`);

/**
 * The identifier a reference names in the register, or "" where it is not of
 * its form. A bare identifier is no address with a scheme and no pointer
 * into a document, so a value such as https://… or #note1 in an attribute
 * that also takes other pointers names no entry of the register.
 * @param {RegisterSource} r @param {string} ref
 */
export function idOfRef(r, ref) {
  if (r.idOf) return r.idOf(ref);
  const prefix = prefixOf(r);
  if (!ref.startsWith(prefix)) return "";
  const id = ref.slice(prefix.length);
  return !prefix && (/^[a-z][a-z0-9+.-]*:/i.test(id) || id.startsWith("#")) ? "" : id;
}

/**
 * Whether a value is an identifier of the register: by the rule of the
 * edition where it gives one, else by an entry of the register file or of
 * the list in the document that holds it.
 * @param {RegisterSource} r @param {string} value @param {() => string} docText
 */
export function isIdOf(r, value, docText) {
  if (r.isId) return r.isId(value);
  const entries = isFileRegister(r) ? knownEntries(r) : documentEntries(docText(), /** @type {any} */ (r));
  return !!entries?.some((e) => e.id === value);
}

/**
 * Entries containing every query word, surnames starting with the first word first.
 * @param {RegisterSource | string} r @param {string} query @param {string[]} ignore words such as forms of address
 * @returns {Promise<RegisterPerson[]>}
 */
export async function searchRegister(r, query, ignore = []) {
  const skip = new Set(ignore.map(fold));
  const words = fold(query)
    .split(/[^a-z0-9-]+/)
    .filter((w) => w && !skip.has(w));
  if (!words.length) return [];
  return searchEntries(await registerEntries(r), query, ignore);
}

/**
 * The entry with this identifier, of the kind where one is given, or null.
 * @param {RegisterSource | string} r @param {string} id @param {string} [kind]
 * @returns {Promise<RegisterPerson | null>}
 */
export async function registerEntry(r, id, kind) {
  const src = sourceOf(r);
  const wanted = canonicalKind(src, kind);
  return (await registerEntries(src)).find((p) => p.id === id && (wanted === undefined || p.kind === undefined || p.kind === wanted)) ?? null;
}

/** The query without ignored words, for handing on to another search. */
export function cleanQuery(/** @type {string} */ query, /** @type {string[]} */ ignore = []) {
  const skip = new Set(ignore.map(fold));
  return query
    .split(/\s+/)
    .filter((w) => w && !skip.has(fold(w.replace(/[.,]$/, ""))))
    .join(" ");
}

/**
 * The entries of a register in the document: every element of the selected
 * name that carries an xml:id, with the text of its first child of the named
 * kind as its name. Read from the text in the editor with the scanner, so an
 * entry written in the XML view is offered at once; a text the scanner cannot
 * read to its end yields the entries before that place.
 * @param {string} text the document
 * @param {{ element: string, name?: string }} selection
 * @returns {RegisterPerson[]}
 */
export function documentEntries(text, { element, name }) {
  const { tokens } = scan(text);
  /** @type {RegisterPerson[]} */
  const entries = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if ((t.kind !== "start" && t.kind !== "empty") || t.name !== element) continue;
    const id = readId(text.slice(t.from, t.to));
    if (!id) continue;
    let label = "";
    if (t.kind === "start" && name) {
      // The first child of the named kind before the element closes.
      let depth = 0;
      for (let j = i + 1; j < tokens.length; j++) {
        const u = tokens[j];
        if (u.kind === "start") depth++;
        if (u.kind === "end") {
          if (depth === 0) break;
          depth--;
        }
        if (u.kind === "start" && u.name === name) {
          const close = tokens.slice(j + 1).find((v) => v.kind === "end" && v.name === name);
          if (close) label = text.slice(u.to, close.from).replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
          break;
        }
      }
    }
    entries.push({ id, name: label || id, search: fold(`${label} ${id}`) });
  }
  return entries;
}

/** The xml:id of a start tag, decoded, or "". @param {string} tag */
function readId(tag) {
  const { attribute } = readAttribute(tag, 0, "xml:id");
  return attribute ? decodeValue(tag.slice(attribute.valueFrom, attribute.valueTo)).trim() : "";
}

/**
 * Entries containing every query word, those whose name begins with the first word first.
 * @param {RegisterPerson[]} entries @param {string} query @param {string[]} ignore @param {number} [limit]
 */
export function searchEntries(entries, query, ignore = [], limit = 8) {
  const skip = new Set(ignore.map(fold));
  const words = fold(query)
    .split(/[^a-z0-9-]+/)
    .filter((w) => w && !skip.has(w));
  // An empty query lists the register of the document, which is short.
  return entries
    .filter((p) => words.every((w) => p.search.includes(w)))
    .sort((a, b) => Number(!fold(a.name).startsWith(words[0] ?? "")) - Number(!fold(b.name).startsWith(words[0] ?? "")) || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/** The key of an entry among the entries of several kinds. @param {string | undefined} kind @param {string} id */
export const entryKey = (kind, id) => `${kind ?? ""}\n${id}`;

/**
 * Reads a register file of the computer, which the editor may write: a JSON
 * object whose `entries` (or `persons`) is a list of objects, each with an
 * identifier and a name as text, a kind of the register where it has kinds,
 * and no identifier twice among the entries of one kind.
 * @param {string} text @param {RegisterSource} r
 * @returns {{ json: any, list: any[] }}
 * @throws {Error} naming what the file lacks
 */
export function parseRegisterFile(text, r) {
  let json;
  try {
    json = JSON.parse(text);
  } catch (err) {
    throw new Error(t("register.notJson", { reason: err instanceof Error ? err.message : String(err) }));
  }
  const list = listOf(json);
  if (!list) throw new Error(t("register.noList"));
  const f = fieldsOf(r);
  const kinds = r.kinds ? new Set(r.kinds.values.map((v) => v.value)) : null;
  const seen = new Set();
  for (const [i, x] of list.entries()) {
    const id = x?.[f.id];
    if (!x || typeof x !== "object" || typeof id !== "string" || !id || typeof x[f.name] !== "string") throw new Error(t("register.badEntry", { number: i + 1, id: f.id, name: f.name }));
    const rawKind = kinds ? x[f.kind] : "";
    const kind = kinds && typeof rawKind === "string" ? canonicalKind(r, rawKind) : rawKind;
    if (kinds && !kinds.has(kind)) throw new Error(t("register.badKind", { number: i + 1, kind: String(rawKind ?? ""), field: f.kind }));
    const key = entryKey(kinds ? kind : "", id);
    if (seen.has(key)) throw new Error(t("register.twice", { id }));
    seen.add(key);
  }
  return { json, list };
}

/**
 * Why the values of the form of a new entry make no entry of the register,
 * or "": a required field left empty, a value outside the pattern of its
 * field or the kinds of the register, and an identifier the register holds
 * for that kind already.
 * @param {RegisterSource} r @param {Record<string, string>} values @param {RegisterPerson[]} entries
 */
export function newEntryProblem(r, values, entries) {
  const f = fieldsOf(r);
  for (const field of r.newEntry ?? []) {
    const value = values[field.field] ?? "";
    if (!value) {
      if (field.required !== false) return t("register.fieldRequired", { label: field.label });
      continue;
    }
    if (value !== value.trim()) return t("register.fieldSpace", { label: field.label });
    if (field.pattern && !new RegExp(`^(?:${field.pattern})$`, "u").test(value)) return t("register.fieldPattern", { label: field.label, value });
  }
  if (!values[f.id]) return t("register.fieldRequired", { label: f.id });
  // A reference holds its pointers apart by white space, so an identifier with a space could never be named, unless the register says so.
  if (!r.spacedIds && /\s/.test(values[f.id])) return t("register.idSpace", { id: values[f.id] });
  if (/[^\S ]/.test(values[f.id])) return t("register.idOtherSpace", { id: values[f.id] });
  const kind = r.kinds ? canonicalKind(r, values[f.kind]) : undefined;
  if (r.kinds && !r.kinds.values.some((v) => v.value === kind)) return t("register.fieldRequired", { label: f.kind });
  if (entries.some((e) => e.id === values[f.id] && (kind === undefined || canonicalKind(r, e.kind) === kind))) return t("register.exists", { id: values[f.id] });
  return "";
}

/**
 * The text of a register file with one entry added at the end of its list,
 * written in the form of the entry before it, its indentation and line
 * breaks, so that the file changes by the entry alone. The result is read
 * back and must hold the list as before with the entry after it.
 * @param {string} text the register file @param {Record<string, string>} entry
 * @returns {string}
 * @throws {Error} where the list cannot be found or the result would hold something else
 */
export function insertEntry(text, entry) {
  const span = listSpan(text);
  if (!span) throw new Error(t("register.noList"));
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const inner = text.slice(span.open + 1, span.close);
  const lastEnd = span.open + 1 + inner.trimEnd().length;
  const empty = !inner.trim();
  // The indentation of an element is that of its line; the step inside it, where it spans lines, that of its first field.
  const lineStart = (/** @type {number} */ at) => text.lastIndexOf("\n", at - 1) + 1;
  const indentAt = (/** @type {number} */ at) => /^[ \t]*/.exec(text.slice(lineStart(at)))?.[0] ?? "";
  let written;
  if (empty) {
    const outer = indentAt(span.open);
    const indent = `${outer}  `;
    written = `${eol}${indent}${JSON.stringify(entry, null, 2).replace(/\n/g, `${eol}${indent}`)}${eol}${outer}`;
    text = text.slice(0, span.open + 1) + written + text.slice(span.close);
  } else {
    const lastStart = span.lastStart;
    const indent = indentAt(lastStart);
    const element = text.slice(lastStart, lastEnd);
    const multiline = /\r?\n/.test(element);
    let form;
    if (multiline) {
      const fieldIndent = /\r?\n([ \t]*)/.exec(element)?.[1] ?? `${indent}  `;
      const step = fieldIndent.startsWith(indent) && fieldIndent.length > indent.length ? fieldIndent.slice(indent.length) : "  ";
      form = JSON.stringify(entry, null, step).replace(/\n/g, `${eol}${indent}`);
    } else form = JSON.stringify(entry);
    // Elements on lines of their own take a line of their own, elements on one line stand after a space.
    const between = /\r?\n/.test(text.slice(span.open + 1, lastStart)) ? `${eol}${indent}` : " ";
    text = `${text.slice(0, lastEnd)},${between}${form}${text.slice(lastEnd)}`;
  }
  return text;
}

/**
 * Where the list of entries of a register file stands: the offsets of its
 * brackets and the start of its last element. The text is read as JSON
 * tokens, so a bracket inside a string is no bracket.
 * @param {string} text
 * @returns {{ open: number, close: number, lastStart: number } | null}
 */
function listSpan(text) {
  let depth = 0;
  let key = "";
  let expectKey = false;
  /** Whether the next value inside the list begins an element. */
  let atElement = false;
  /** @type {{ open: number, lastStart: number } | null} */
  let found = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (/\s/.test(c)) continue;
    if (found && depth === 2 && atElement && c !== "]") {
      found.lastStart = i;
      atElement = false;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      if (depth === 1 && expectKey) key = JSON.parse(text.slice(i, j + 1));
      expectKey = false;
      i = j;
    } else if (c === "{" || c === "[") {
      if (depth === 1 && c === "[" && (key === "entries" || key === "persons") && !found) {
        found = { open: i, lastStart: -1 };
        atElement = true;
      }
      depth++;
      if (c === "{" && depth === 1) expectKey = true;
    } else if (c === "}" || c === "]") {
      depth--;
      if (found && depth === 1 && c === "]") return { open: found.open, close: i, lastStart: found.lastStart };
    } else if (c === ",") {
      if (depth === 1) expectKey = true;
      if (found && depth === 2) atElement = true;
    }
  }
  return null;
}

/**
 * The register file with a new entry from the values of its form, and the
 * entry as the register reads it.
 * @param {RegisterSource} r @param {string} text the register file as the editor holds it @param {Record<string, string>} values
 * @returns {{ text: string, entry: RegisterPerson }}
 * @throws {Error} with the reason no entry was added
 */
export function withEntry(r, text, values) {
  const { list } = parseRegisterFile(text, r);
  const before = entriesOf(list, r);
  const problem = newEntryProblem(r, values, before);
  if (problem) throw new Error(problem);
  // Every field of the form in its order, an optional one left empty as "", so each new entry has the fields of the others.
  /** @type {Record<string, string>} */
  const raw = {};
  for (const field of r.newEntry ?? []) {
    const value = values[field.field] ?? "";
    raw[field.field] = r.kinds && field.field === r.kinds.field ? (canonicalKind(r, value) ?? value) : value;
  }
  const next = insertEntry(text, raw);
  // The new text must hold the list as it was with the entry after it, and nothing else.
  const read = listOf(JSON.parse(next));
  if (!read || JSON.stringify(read) !== JSON.stringify([...list, raw]) || JSON.stringify({ ...JSON.parse(next), entries: 0, persons: 0 }) !== JSON.stringify({ ...JSON.parse(text), entries: 0, persons: 0 })) throw new Error(t("register.notInserted"));
  const entry = entriesOf([raw], r)[0];
  return { text: next, entry };
}

/** Advances past JSON whitespace starting at `i`. @param {string} text @param {number} i */
function skipWs(text, i) {
  while (i < text.length && (text[i] === " " || text[i] === "\t" || text[i] === "\r" || text[i] === "\n")) i++;
  return i;
}

/** Advances past a JSON string starting at its opening quote `i`, returning the index after the closing quote, or -1. @param {string} text @param {number} i */
function skipString(text, i) {
  let j = i + 1;
  while (j < text.length) {
    if (text[j] === "\\") j += 2;
    else if (text[j] === '"') return j + 1;
    else j++;
  }
  return -1;
}

/** Advances past any valid JSON value starting at `i`, returning the index after it, or -1. @param {string} text @param {number} i */
function skipValue(text, i) {
  i = skipWs(text, i);
  if (i >= text.length) return -1;
  const c = text[i];
  if (c === '"') return skipString(text, i);
  if (c === "{") {
    i = skipWs(text, i + 1);
    if (text[i] === "}") return i + 1;
    while (i < text.length) {
      if (text[i] !== '"') return -1;
      i = skipString(text, i);
      if (i < 0) return -1;
      i = skipWs(text, i);
      if (text[i] !== ":") return -1;
      i = skipValue(text, i + 1);
      if (i < 0) return -1;
      i = skipWs(text, i);
      if (text[i] === "}") return i + 1;
      if (text[i] !== ",") return -1;
      i = skipWs(text, i + 1);
    }
    return -1;
  }
  if (c === "[") {
    i = skipWs(text, i + 1);
    if (text[i] === "]") return i + 1;
    while (i < text.length) {
      i = skipValue(text, i);
      if (i < 0) return -1;
      i = skipWs(text, i);
      if (text[i] === "]") return i + 1;
      if (text[i] !== ",") return -1;
      i = skipWs(text, i + 1);
    }
    return -1;
  }
  let j = i;
  while (j < text.length && !/[\s,}\]]/.test(text[j])) j++;
  return j > i ? j : -1;
}

/**
 * Where the element `targetIndex` of top-level array `listKey` stands, with the
 * end of the element before it and the start of the one after it, -1 for
 * none, and the offset behind the opening bracket of the list. Null where the
 * list has no such element.
 * @param {string} text @param {string} listKey @param {number} targetIndex
 * @returns {{ start: number, end: number, before: number, after: number, open: number } | null}
 */
function elementSpan(text, listKey, targetIndex) {
  let i = skipWs(text, 0);
  if (text[i] !== "{") return null;
  i = skipWs(text, i + 1);
  let listStart = -1;
  while (i < text.length && text[i] !== "}") {
    if (text[i] !== '"') return null;
    const keyEnd = skipString(text, i);
    if (keyEnd < 0) return null;
    const key = JSON.parse(text.slice(i, keyEnd));
    i = skipWs(text, keyEnd);
    if (text[i] !== ":") return null;
    const valStart = skipWs(text, i + 1);
    const valEnd = skipValue(text, valStart);
    if (valEnd < 0) return null;
    if (key === listKey && text[valStart] === "[") listStart = valStart;
    i = skipWs(text, valEnd);
    if (text[i] === ",") i = skipWs(text, i + 1);
    else if (text[i] !== "}") return null;
  }
  if (listStart < 0) return null;
  i = skipWs(text, listStart + 1);
  let before = -1;
  for (let idx = 0; i < text.length && text[i] !== "]"; idx++) {
    const start = i;
    const end = skipValue(text, start);
    if (end < 0) return null;
    i = skipWs(text, end);
    const more = text[i] === ",";
    if (more) i = skipWs(text, i + 1);
    else if (text[i] !== "]") return null;
    if (idx === targetIndex) return { start, end, before, after: more ? i : -1, open: listStart + 1 };
    before = end;
  }
  return null;
}

/**
 * The change that gives direct property `fieldName` of element `targetIndex`
 * of top-level array `listKey` a text: its JSON string token replaced, or,
 * where the element lacks the property, added after its last one with the
 * white space of that one. Null where the value is no text or the list has
 * no such element.
 * @param {string} text @param {string} listKey @param {number} targetIndex @param {string} fieldName @param {string} value
 * @returns {{ from: number, to: number, insert: string } | null}
 */
function fieldChange(text, listKey, targetIndex, fieldName, value) {
  const entryStart = elementSpan(text, listKey, targetIndex)?.start ?? -1;
  if (entryStart < 0 || text[entryStart] !== "{") return null;
  let i = skipWs(text, entryStart + 1);
  /** @type {{ from: number, to: number, insert: string } | null} */
  let found = null;
  let present = false;
  let last = { before: "", between: "", to: -1 };
  let beforeKey = entryStart + 1;
  while (i < text.length && text[i] !== "}") {
    if (text[i] !== '"') return null;
    const keyStart = i;
    const keyEnd = skipString(text, i);
    if (keyEnd < 0) return null;
    const key = JSON.parse(text.slice(i, keyEnd));
    i = skipWs(text, keyEnd);
    if (text[i] !== ":") return null;
    const valStart = skipWs(text, i + 1);
    const valEnd = skipValue(text, valStart);
    if (valEnd < 0) return null;
    if (key === fieldName) present = true;
    if (key === fieldName && text[valStart] === '"') found = { from: valStart, to: valEnd, insert: JSON.stringify(value) };
    last = { before: text.slice(beforeKey, keyStart), between: text.slice(keyEnd, valStart), to: valEnd };
    i = skipWs(text, valEnd);
    if (text[i] === ",") {
      beforeKey = i + 1;
      i = skipWs(text, i + 1);
    } else if (text[i] !== "}") return null;
  }
  if (present || last.to < 0) return found;
  return { from: last.to, to: last.to, insert: `,${last.before}${JSON.stringify(fieldName)}${last.between}${JSON.stringify(value)}` };
}

/**
 * Replaces only the JSON string tokens of the name and of other text fields
 * of the entry matching `(kind, id)` in a raw register JSON file, preserving
 * indentation, line endings, key order, all other fields and all untouched
 * bytes. A field the entry lacks is added after its last one, unless it stays
 * empty. Read back and verified against the parsed structure before returning.
 * @param {string} text @param {RegisterSource} r @param {string | undefined} kind @param {string} id @param {string} nextName
 * @param {Record<string, string>} [others] further fields, such as the identifier of an authority
 * @returns {{ text: string, entry: RegisterPerson }}
 * @throws {Error} with the reason the entry could not be updated
 */
export function updateEntry(text, r, kind, id, nextName, others = {}) {
  const f = fieldsOf(r);
  for (const [field, value] of Object.entries({ ...others, [f.name]: nextName })) {
    const spec = r.newEntry?.find((x) => x.field === field);
    const label = spec?.label ?? field;
    if (typeof value !== "string" || (!value.trim() && (field === f.name || (spec && spec.required !== false)))) throw new Error(t("register.fieldRequired", { label }));
    if (value !== value.trim()) throw new Error(t("register.fieldSpace", { label }));
    if (value && spec?.pattern && !new RegExp(`^(?:${spec.pattern})$`, "u").test(value)) throw new Error(t("register.fieldPattern", { label, value }));
  }
  const { json, list } = parseRegisterFile(text, r);
  const wantedKind = r.kinds ? canonicalKind(r, kind) : undefined;
  const index = list.findIndex((x) => String(x[f.id] ?? "") === id && (!r.kinds || canonicalKind(r, String(x[f.kind] ?? "")) === wantedKind));
  if (index < 0) throw new Error(t("register.notFound", { id }));
  const wanted = Object.entries({ [f.name]: nextName, ...others }).filter(([field, value]) => (list[index][field] ?? "") !== value);
  if (!wanted.length) return { text, entry: entriesOf([list[index]], r)[0] };
  const listKey = Array.isArray(json?.persons) ? "persons" : "entries";
  let next = text;
  for (const [field, value] of wanted) {
    const change = fieldChange(next, listKey, index, field, value);
    if (!change) throw new Error(t("register.notUpdated"));
    next = next.slice(0, change.from) + change.insert + next.slice(change.to);
  }
  const nextJson = JSON.parse(next);
  const read = listOf(nextJson);
  const expectedList = list.map((item, i) => (i === index ? { ...item, ...Object.fromEntries(wanted) } : item));
  if (!read || JSON.stringify(read) !== JSON.stringify(expectedList) || JSON.stringify({ ...nextJson, entries: 0, persons: 0 }) !== JSON.stringify({ ...json, entries: 0, persons: 0 })) {
    throw new Error(t("register.notUpdated"));
  }
  return { text: next, entry: entriesOf([read[index]], r)[0] };
}

/**
 * The register file without one entry, which goes with the comma and the
 * white space that part it from its neighbour, so every other byte stays.
 * Read back and verified against the parsed structure before returning.
 * @param {string} text @param {RegisterSource} r @param {string | undefined} kind @param {string} id
 * @returns {string}
 * @throws {Error} with the reason the entry could not be taken out
 */
export function removeEntry(text, r, kind, id) {
  const f = fieldsOf(r);
  const { json, list } = parseRegisterFile(text, r);
  const wanted = r.kinds ? canonicalKind(r, kind) : undefined;
  const index = list.findIndex((x) => x[f.id] === id && (!r.kinds || canonicalKind(r, x[f.kind]) === wanted));
  if (index < 0) throw new Error(t("register.notFound", { id }));
  const span = elementSpan(text, Array.isArray(json?.persons) ? "persons" : "entries", index);
  if (!span) throw new Error(t("register.notUpdated"));
  const [from, to] = span.after >= 0 ? [span.start, span.after] : [span.before >= 0 ? span.before : span.open, span.end];
  const next = text.slice(0, from) + text.slice(to);
  const read = JSON.parse(next);
  if (JSON.stringify(listOf(read)) !== JSON.stringify(list.filter((_, i) => i !== index)) || JSON.stringify({ ...read, entries: 0, persons: 0 }) !== JSON.stringify({ ...json, entries: 0, persons: 0 })) throw new Error(t("register.notUpdated"));
  return next;
}

/**
 * Updates the name, and further text fields where given, of an existing entry in an open local register file and hands
 * the byte-preserving updated text to the writer for the next guarded save.
 * @param {RegisterSource} r @param {string | undefined} kind @param {string} id @param {string} nextName
 * @param {(name: string, text: string) => void} [write] @param {Record<string, string>} [others]
 * @returns {{ text: string, entry: RegisterPerson }}
 */
export function editLocalEntry(r, kind, id, nextName, write, others = {}) {
  if (!r.local) throw new Error(t("data.notOpen", { name: "" }));
  const text = localText(r.local);
  if (text === null) throw new Error(t("data.notOpen", { name: r.local }));
  const writer = write ?? writeLocalText;
  if (!writer) throw new Error(t("data.notOpen", { name: r.local }));
  const updated = updateEntry(text, r, kind, id, nextName, others);
  if (updated.text !== text) writer(r.local, updated.text);
  return updated;
}

/**
 * The places where an attribute rule of the action registry points into a
 * register: the element of the action, its fixed values and the attribute.
 * @typedef {{ element: string, fixed: Record<string, string>, attribute: string, registers?: (RegisterSource | undefined)[] }} ReferenceForm
 *   `registers` are all the registers the attribute may name an entry of, which decide whether white space parts its value
 * @param {{ element: string, fixed?: Record<string, string>, fields: { name: string, registers?: string[] }[] }[]} actions
 * @param {string} key the register @param {Record<string, RegisterSource>} [registers]
 * @returns {ReferenceForm[]}
 */
export function referenceForms(actions, key, registers = {}) {
  /** @type {ReferenceForm[]} */
  const forms = [];
  for (const a of actions) {
    for (const f of a.fields ?? []) {
      if (!f.registers?.includes(key)) continue;
      const named = f.registers.map((k) => registers[k]);
      const form = forms.find((x) => x.element === a.element && x.attribute === f.name && JSON.stringify(x.fixed) === JSON.stringify(a.fixed ?? {}));
      if (form) form.registers?.push(...named);
      else forms.push({ element: a.element, fixed: a.fixed ?? {}, attribute: f.name, registers: named });
    }
  }
  return forms;
}

/**
 * Every element of a document with one of the names, in the order they end:
 * its name, the values of its attributes, where its tag begins, and the range of its content, which
 * is empty for an empty tag. A text the scanner cannot read to its end yields
 * the elements that end before.
 * @param {string} text @param {Set<string>} names
 * @returns {{ name: string, value: (attribute: string) => string | null, at: number, from: number, to: number }[]}
 */
export function elementsNamed(text, names) {
  /** @type {{ name: string, value: (attribute: string) => string | null, at: number, from: number, to: number }[]} */
  const found = [];
  /** Per open element: what is found once it ends, or null for one of another name. @type {(typeof found[number] | null)[]} */
  const open = [];
  for (const token of scan(text).tokens) {
    if (token.kind === "end") {
      const closed = open.pop();
      if (closed) found.push({ ...closed, to: token.from });
      continue;
    }
    if (token.kind !== "start" && token.kind !== "empty") continue;
    const tag = names.has(token.name) ? readTag(text, token.from).tag : null;
    const value = (/** @type {string} */ name) => {
      const a = tag?.attributes.find((x) => x.name === name);
      return a ? decodeValue(text.slice(a.valueFrom, a.valueTo)) : null;
    };
    const element = tag ? { name: token.name, value, at: token.from, from: token.to, to: token.to } : null;
    if (token.kind === "start") open.push(element);
    else if (element) found.push(element);
  }
  return found;
}

/**
 * The keys (entryKey) of the entries an element names in a register, each
 * once: by every form it has, whose attribute names an identifier, each
 * pointer of a value of several counting. The kind is the value of the
 * attribute the register names for kinds, on the element or fixed by the form.
 * @param {RegisterSource} r @param {ReferenceForm[]} forms @param {string} name @param {(attribute: string) => string | null} value
 * @returns {string[]}
 */
export function referenceKeys(r, forms, name, value) {
  /** @type {Set<string>} */
  const keys = new Set();
  const matchesFixed = (/** @type {string} */ n, /** @type {string} */ v) => {
    const actual = value(n);
    if (actual === null) return false;
    return n === r.kinds?.attribute ? canonicalKind(r, actual) === canonicalKind(r, v) : actual === v;
  };
  for (const form of forms) {
    if (form.element !== name || Object.entries(form.fixed).some(([n, v]) => !matchesFixed(n, v))) continue;
    const kind = r.kinds ? canonicalKind(r, value(r.kinds.attribute) ?? form.fixed[r.kinds.attribute] ?? "") : undefined;
    for (const ref of referencesOf(value(form.attribute) ?? "", [r, ...(form.registers ?? [])])) {
      const id = idOfRef(r, ref);
      if (id) keys.add(entryKey(kind, id));
    }
  }
  return [...keys];
}

/**
 * The references of a document into a register, by the key of the entry
 * they name (referenceKeys), nested elements each on their own. Each
 * reference holds the range of the content of its element.
 * @param {string} text @param {RegisterSource} r @param {ReferenceForm[]} forms
 * @returns {Map<string, { from: number, to: number, element: string }[]>}
 */
export function referencesIn(text, r, forms) {
  /** @type {Map<string, { from: number, to: number, element: string }[]>} */
  const found = new Map();
  if (!forms.length) return found;
  for (const { name, value, from, to } of elementsNamed(text, new Set(forms.map((f) => f.element))))
    for (const key of referenceKeys(r, forms, name, value)) {
      const list = found.get(key) ?? [];
      list.push({ from, to, element: name });
      found.set(key, list);
    }
  return found;
}
