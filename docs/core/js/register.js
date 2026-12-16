// Search in the registers of an edition: a prebuilt register file
// (edition/register/*.json) or the entries of a list in the document itself.
// Matching is a substring test on folded fields, so no search library is needed.

import { decodeValue } from "./lib/escape.js";
import { readAttribute, scan } from "./lib/xmlscan.js";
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
 * @typedef {{ id: string, name: string, dates?: string, search: string } & Record<string, any>} RegisterPerson
 * an entry of a register: `dates` holds what is shown beside the name, such
 * as life dates or a seat, `search` the folded words it is found by; a
 * register file may carry more fields, which the edition reads
 */

/** @type {Map<string, Promise<RegisterPerson[]>>} */
const cache = new Map();

/** @param {string} url */
function load(url) {
  if (!cache.has(url)) {
    // Revalidated, so that after an update no register of the old version is read.
    const request = fetch(url, { cache: "no-cache" }).then((r) => {
      if (!r.ok) throw new Error(t("register.notLoaded", { status: String(r.status) }));
      return r.json().then((j) => j.persons ?? j.entries);
    });
    request.catch(() => cache.delete(url));
    cache.set(url, request);
  }
  return /** @type {Promise<RegisterPerson[]>} */ (cache.get(url));
}

/**
 * Entries containing every query word, surnames starting with the first word first.
 * @param {string} url @param {string} query @param {string[]} ignore words such as forms of address
 * @returns {Promise<RegisterPerson[]>}
 */
export async function searchRegister(url, query, ignore = []) {
  const skip = new Set(ignore.map(fold));
  const words = fold(query)
    .split(/[^a-z0-9-]+/)
    .filter((w) => w && !skip.has(w));
  if (!words.length) return [];
  const persons = await load(url);
  return persons
    .filter((p) => words.every((w) => p.search.includes(w)))
    // Names that begin with the first word come first, then alphabetically.
    .sort((a, b) => Number(!fold(a.name).startsWith(words[0])) - Number(!fold(b.name).startsWith(words[0])) || a.name.localeCompare(b.name))
    .slice(0, 8);
}

/**
 * The entry with this identifier, or null.
 * @param {string} url @param {string} id
 * @returns {Promise<RegisterPerson | null>}
 */
export async function registerEntry(url, id) {
  return (await load(url)).find((p) => p.id === id) ?? null;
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
 * @param {RegisterPerson[]} entries @param {string} query @param {string[]} ignore
 */
export function searchEntries(entries, query, ignore = []) {
  const skip = new Set(ignore.map(fold));
  const words = fold(query)
    .split(/[^a-z0-9-]+/)
    .filter((w) => w && !skip.has(w));
  // An empty query lists the register of the document, which is short.
  return entries
    .filter((p) => words.every((w) => p.search.includes(w)))
    .sort((a, b) => Number(!fold(a.name).startsWith(words[0] ?? "")) - Number(!fold(b.name).startsWith(words[0] ?? "")) || a.name.localeCompare(b.name))
    .slice(0, 8);
}
