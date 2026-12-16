// The check of an edition against core/edition.schema.json and the values
// the core takes for the slots an edition leaves out. Free of the DOM, so the
// unit tests run it as the page does. The checker reads the part of JSON
// Schema the slot schema uses, and the mark x-function for a slot that takes
// a function, which JSON Schema cannot describe.

/**
 * @typedef {{ slot: string, reason: string, hint: string }} Problem
 * @typedef {Record<string, any>} Schema
 */

import { PAGE_MARKER } from "./template.js";

const TYPES = {
  string: (/** @type {unknown} */ v) => typeof v === "string",
  boolean: (/** @type {unknown} */ v) => typeof v === "boolean",
  number: (/** @type {unknown} */ v) => typeof v === "number" && Number.isFinite(v),
  integer: (/** @type {unknown} */ v) => Number.isInteger(v),
  array: (/** @type {unknown} */ v) => Array.isArray(v),
  object: (/** @type {unknown} */ v) => typeof v === "object" && v !== null && !Array.isArray(v),
};
const NAMES = { string: "eine Zeichenkette", boolean: "true oder false", number: "eine Zahl", integer: "eine ganze Zahl", array: "eine Liste", object: "ein Objekt" };

/**
 * Every problem of an edition, each naming its slot, what is wrong and what
 * is expected. An empty list means the editor may start.
 * @param {unknown} edition the default export of edition/edition.js
 * @param {Schema} schema the parsed edition.schema.json
 * @returns {Problem[]}
 */
export function checkEdition(edition, schema) {
  /** @type {Problem[]} */
  const problems = [];
  if (!TYPES.object(edition)) {
    problems.push({ slot: "edition.js", reason: "exportiert kein Objekt als default", hint: "Erwartet wird `export default { name: \"…\", … }`." });
    return problems;
  }
  visit(edition, schema, "", schema, problems);
  return problems;
}

/**
 * @param {unknown} value @param {Schema} node @param {string} path
 * @param {Schema} root @param {Problem[]} problems
 * @param {Record<string, unknown>} [parent] the object that holds the value, whose `flags` belong to a pattern
 */
function visit(value, node, path, root, problems, parent) {
  const resolved = node.$ref ? { ...resolve(root, node.$ref), description: node.description ?? resolve(root, node.$ref).description } : node;
  const slot = path || "edition";
  const hint = (/** @type {string} */ expected) => [expected, resolved.description].filter(Boolean).join(" ");
  if (resolved["x-function"]) {
    if (typeof value !== "function") problems.push({ slot, reason: "ist keine Funktion", hint: hint(`Erwartet wird eine Funktion ${resolved["x-function"]}.`) });
    return;
  }
  // A slot may take one of several types, such as false or an object; the type the value has decides how it is read further.
  const types = /** @type {(keyof typeof TYPES)[]} */ ([resolved.type ?? []].flat());
  const type = types.find((t) => TYPES[t](value));
  if (types.length && !type) {
    problems.push({ slot, reason: `ist ${describe(value)}`, hint: hint(`Erwartet wird ${types.map((t) => NAMES[t]).join(" oder ")}.`) });
    return;
  }
  if (type === "string") {
    const s = /** @type {string} */ (value);
    if (resolved.minLength && s.length < resolved.minLength) problems.push({ slot, reason: "ist leer", hint: hint("Erwartet wird eine Zeichenkette, die nicht leer ist.") });
    else if (resolved.pattern && !new RegExp(resolved.pattern, "u").test(s)) problems.push({ slot, reason: `hat nicht die Form ${resolved.pattern}`, hint: hint("") });
    if (resolved["x-regex"]) {
      const flags = typeof parent?.flags === "string" && /^[gimsuy]*$/.test(parent.flags) ? parent.flags : "";
      try {
        new RegExp(s, flags);
      } catch (err) {
        problems.push({ slot, reason: `ist kein gültiger regulärer Ausdruck (${err instanceof Error ? err.message : err})`, hint: hint("Erwartet wird ein regulärer Ausdruck in der Schreibweise von JavaScript.") });
      }
    }
  }
  if ((type === "number" || type === "integer") && ((resolved.minimum !== undefined && /** @type {number} */ (value) < resolved.minimum) || (resolved.maximum !== undefined && /** @type {number} */ (value) > resolved.maximum))) {
    problems.push({ slot, reason: `ist ${value}`, hint: hint(`Erwartet wird eine Zahl von ${resolved.minimum} bis ${resolved.maximum}.`) });
  }
  if (type === "array") {
    const list = /** @type {unknown[]} */ (value);
    if (resolved.minItems && list.length < resolved.minItems) problems.push({ slot, reason: "ist leer", hint: hint(`Erwartet werden mindestens ${resolved.minItems} Einträge.`) });
    if (resolved.items) list.forEach((item, i) => visit(item, resolved.items, `${slot}[${i}]`, root, problems));
  }
  if (type === "object") {
    const object = /** @type {Record<string, unknown>} */ (value);
    const properties = resolved.properties ?? {};
    for (const name of resolved.required ?? []) {
      if (!(name in object) || object[name] === undefined) problems.push({ slot: join(path, name), reason: "fehlt", hint: hint(`${slot === "edition" ? "Die Edition" : slot} braucht ${name}.`) });
    }
    for (const [name, child] of Object.entries(object)) {
      if (child === undefined) continue;
      if (resolved.propertyNames?.pattern && !new RegExp(resolved.propertyNames.pattern, "u").test(name)) {
        problems.push({ slot: join(path, name), reason: `hat als Name nicht die Form ${resolved.propertyNames.pattern}`, hint: hint("") });
        continue;
      }
      if (Object.hasOwn(properties, name)) visit(child, properties[name], join(path, name), root, problems, object);
      else if (resolved.additionalProperties === false) problems.push({ slot: join(path, name), reason: "ist kein bekannter Slot", hint: `Bekannt sind ${Object.keys(properties).join(", ")}.` });
      else if (TYPES.object(resolved.additionalProperties)) visit(child, resolved.additionalProperties, join(path, name), root, problems);
    }
  }
}

/** @param {string} path @param {string} name */
const join = (path, name) => (path ? `${path}.${name}` : name);

/** @param {Schema} root @param {string} ref a pointer of the form #/$defs/name */
function resolve(root, ref) {
  const node = ref.replace(/^#\//, "").split("/").reduce((/** @type {any} */ n, key) => n?.[key], root);
  if (!node) throw new Error(`edition.schema.json: ${ref} is not defined`);
  return node;
}

/** @param {unknown} value */
function describe(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "eine Liste";
  if (typeof value === "function") return "eine Funktion";
  if (typeof value === "object") return "ein Objekt";
  return `${typeof value === "string" ? "die Zeichenkette" : "der Wert"} ${JSON.stringify(value)}`;
}

/** The date of a document where the edition reads none: no date, so no incomplete date is completed. */
export const withoutDate = () => null;

/** The TEI All schema of the core, for an edition that names none. Its path is relative to the page that starts the editor. */
export const TEI_ALL = { url: "core/schemas/tei-p5-4.11.0/tei_all.rng", label: "TEI All (P5 4.11.0)", fallback: true };

/** The text view of the core, which an edition changes property by property. */
const TEXT_VIEW = {
  root: "body",
  lineBreak: "lb",
  pageBreak: "pb",
  blocks: ["div", "p", "head", "ab", "lg", "l", "list", "item", "opener", "closer", "dateline", "salute", "signed", "postscript", "note", "table", "row", "fw"],
  cells: ["cell"],
  marks: null,
  delimiters: [],
  badges: [],
};

/**
 * The template of the core for a new document, with the texts in it that the
 * person replaces and that count as open work until then.
 */
export const NEW_DOCUMENT = {
  template: "core/templates/tei.xml",
  fields: [],
  placeholders: ["Angaben zur Veröffentlichung fehlen noch.", "Beschreibung der Quelle fehlt noch."],
};

/**
 * The slot newDocument as the composition root reads it: null when the
 * edition switches it off with false, the template of the core when the
 * edition says nothing or true, else the edition's with the rules of the core for
 * plain text where it gives none.
 * @param {boolean | Record<string, any> | undefined} slot
 */
function newDocumentOf(slot) {
  if (slot === false) return null;
  const chosen = slot === undefined || slot === true ? NEW_DOCUMENT : slot;
  return { fields: [], placeholders: [], ...chosen, text: { lineBreaks: true, pageMarker: PAGE_MARKER, ...chosen.text } };
}

/**
 * The edition with the value of the core for every slot it leaves out. A slot
 * whose feature is off stays null, and the composition root asks for it
 * before it uses it.
 * @param {Record<string, any>} edition an edition that passed checkEdition
 */
export function withDefaults(edition) {
  return {
    product: "teiCrafter",
    storageKey: "teicrafter",
    documents: null,
    collections: [],
    titleParts: (/** @type {string} */ title) => ({ title, shelfmark: "" }),
    manifestFor: () => null,
    documentDate: withoutDate,
    elements: [],
    actions: null,
    schemas: [TEI_ALL],
    registers: {},
    authorities: {},
    searchText: (/** @type {string} */ text) => text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
    footer: [],
    editorRecord: null,
    review: null,
    openWork: {},
    otherElements: true,
    dateWords: { months: {} },
    ...edition,
    newDocument: newDocumentOf(edition.newDocument),
    textView: { ...TEXT_VIEW, ...edition.textView },
  };
}
