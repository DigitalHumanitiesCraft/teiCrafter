// The check of an edition against core/edition.schema.json and the values
// the core takes for the slots an edition leaves out. Free of the DOM, so the
// unit tests run it as the page does. The checker reads the part of JSON
// Schema the slot schema uses, and the mark x-function for a slot that takes
// a function, which JSON Schema cannot describe, and the mark x-labels for
// the slot whose keys are those of the texts of the core.

/**
 * @typedef {{ slot: string, reason: string, hint: string }} Problem
 * @typedef {Record<string, any>} Schema
 */

import { ENGLISH, list, t } from "./labels.js";
import { escapeText } from "./lib/escape.js";
import { PAGE_MARKER } from "./template.js";

const TYPES = {
  string: (/** @type {unknown} */ v) => typeof v === "string",
  boolean: (/** @type {unknown} */ v) => typeof v === "boolean",
  number: (/** @type {unknown} */ v) => typeof v === "number" && Number.isFinite(v),
  integer: (/** @type {unknown} */ v) => Number.isInteger(v),
  array: (/** @type {unknown} */ v) => Array.isArray(v),
  object: (/** @type {unknown} */ v) => typeof v === "object" && v !== null && !Array.isArray(v),
};
/** The words for a type of JSON, by the key of its text. */
const NAMES = { string: "edition.type.string", boolean: "edition.type.boolean", number: "edition.type.number", integer: "edition.type.integer", array: "edition.type.array", object: "edition.type.object" };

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
    problems.push({ slot: "edition.js", reason: t("edition.noObject"), hint: t("edition.noObjectHint") });
    return problems;
  }
  visit(edition, schema, "", schema, problems);
  if (!problems.length) problems.push(...newEntryProblems(edition.registers ?? {}));
  if (!problems.some((p) => p.slot.startsWith("apparatus"))) problems.push(...apparatusProblems(/** @type {Record<string, any>} */ (edition)));
  return problems;
}

/**
 * What the form of a new register entry needs beyond its schema: a register
 * file of the computer to write into, the fields of identifier, name and
 * kind, and patterns a browser can read, so a form never fails at every entry.
 * @param {Record<string, any>} registers
 * @returns {Problem[]}
 */
function newEntryProblems(registers) {
  /** @type {Problem[]} */
  const problems = [];
  for (const [key, r] of Object.entries(registers)) {
    if (!r.newEntry) continue;
    const slot = `registers.${key}.newEntry`;
    if (!r.local) problems.push({ slot, reason: t("edition.newEntryLocal"), hint: "" });
    const named = new Set(r.newEntry.map((/** @type {{ field: string }} */ x) => x.field));
    for (const field of [r.fields?.id ?? "id", r.fields?.name ?? "name", ...(r.kinds ? [r.kinds.field] : [])]) {
      if (!named.has(field)) problems.push({ slot, reason: t("edition.newEntryField", { field }), hint: "" });
    }
    for (const x of r.newEntry) {
      if (!x.pattern) continue;
      try {
        new RegExp(x.pattern, "u");
      } catch (err) {
        problems.push({ slot: `${slot}.${x.field}`, reason: t("edition.newEntryPattern", { reason: err instanceof Error ? err.message : String(err) }), hint: "" });
      }
    }
  }
  return problems;
}

/**
 * What the slot apparatus needs beyond its own form: a companion role for
 * the file it names, and a text that is the content of the entry standing
 * alone, since a second text would have no element to stand in.
 * @param {Record<string, any>} edition @returns {Problem[]}
 */
function apparatusProblems({ apparatus, companions }) {
  if (!apparatus) return [];
  /** @type {Problem[]} */
  const problems = [];
  if (apparatus.in && !Object.hasOwn(companions?.roles ?? {}, apparatus.in)) problems.push({ slot: join("apparatus", "in"), reason: t("edition.apparatusRole", { root: apparatus.in }), hint: t("edition.apparatusRoleHint") });
  if (apparatus.ids.start === apparatus.ids.end) problems.push({ slot: join("apparatus", "ids"), reason: t("edition.apparatusSameIds"), hint: t("edition.apparatusSameIdsHint") });
  if (apparatus.texts.length > 1 && apparatus.texts.some((/** @type {{ element?: string }} */ f) => !f.element)) problems.push({ slot: join("apparatus", "texts"), reason: t("edition.apparatusContent"), hint: t("edition.apparatusContentHint") });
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
  // The description of the slot in the schema is English, a text of the core that stays as written.
  const hint = (/** @type {string} */ expected) => [expected, resolved.description].filter(Boolean).join(" ");
  if (resolved["x-function"]) {
    if (typeof value !== "function") problems.push({ slot, reason: t("edition.notFunction"), hint: hint(t("edition.expectFunction", { signature: resolved["x-function"] })) });
    return;
  }
  // A slot may take one of several types, such as false or an object; the type the value has decides how it is read further.
  const types = /** @type {(keyof typeof TYPES)[]} */ ([resolved.type ?? []].flat());
  const type = types.find((t) => TYPES[t](value));
  if (types.length && !type) {
    problems.push({ slot, reason: t("edition.is", { value: describe(value) }), hint: hint(t("edition.expect", { types: list(types.map((type) => t(NAMES[type])), "disjunction") })) });
    return;
  }
  if (type === "string") {
    const s = /** @type {string} */ (value);
    if (resolved.minLength && s.length < resolved.minLength) problems.push({ slot, reason: t("edition.empty"), hint: hint(t("edition.expectNonEmpty")) });
    else if (resolved.pattern && !new RegExp(resolved.pattern, "u").test(s)) problems.push({ slot, reason: t("edition.notForm", { pattern: resolved.pattern }), hint: hint("") });
    else if (resolved.enum && !resolved.enum.includes(s)) problems.push({ slot, reason: t("edition.is", { value: describe(s) }), hint: hint(t("edition.expectOneOf", { values: list(resolved.enum, "disjunction") })) });
    if (resolved["x-regex"]) {
      const flags = typeof parent?.flags === "string" && /^[gimsuy]*$/.test(parent.flags) ? parent.flags : "";
      try {
        new RegExp(s, flags);
      } catch (err) {
        problems.push({ slot, reason: t("edition.notRegex", { error: err instanceof Error ? err.message : String(err) }), hint: hint(t("edition.expectRegex")) });
      }
    }
  }
  if ((type === "number" || type === "integer") && ((resolved.minimum !== undefined && /** @type {number} */ (value) < resolved.minimum) || (resolved.maximum !== undefined && /** @type {number} */ (value) > resolved.maximum))) {
    problems.push({ slot, reason: t("edition.is", { value: String(value) }), hint: hint(t("edition.expectRange", { minimum: resolved.minimum, maximum: resolved.maximum })) });
  }
  if (type === "array") {
    const list = /** @type {unknown[]} */ (value);
    if (resolved.minItems && list.length < resolved.minItems) problems.push({ slot, reason: t("edition.empty"), hint: hint(t("edition.expectItems", { count: resolved.minItems })) });
    if (resolved.items) list.forEach((item, i) => visit(item, resolved.items, `${slot}[${i}]`, root, problems));
  }
  if (type === "object") {
    const object = /** @type {Record<string, unknown>} */ (value);
    const properties = resolved.properties ?? {};
    for (const name of resolved.required ?? []) {
      if (!(name in object) || object[name] === undefined) problems.push({ slot: join(path, name), reason: t("edition.missing"), hint: hint(slot === "edition" ? t("edition.editionNeeds", { name }) : t("edition.slotNeeds", { slot, name })) });
    }
    for (const [name, child] of Object.entries(object)) {
      if (child === undefined) continue;
      if (resolved["x-labels"] && !Object.hasOwn(ENGLISH, name)) {
        problems.push({ slot: join(path, name), reason: t("edition.unknownLabel"), hint: t("edition.unknownLabelHint") });
        continue;
      }
      if (resolved["x-labels"]) {
        const wrong = placesOf(child).filter((place) => !placesOf(ENGLISH[name]).includes(place));
        if (wrong.length) problems.push({ slot: join(path, name), reason: t("edition.unknownPlace", { places: list(wrong.map((p) => `{${p}}`)) }), hint: placesOf(ENGLISH[name]).length ? t("edition.knownPlaces", { places: list(placesOf(ENGLISH[name]).map((p) => `{${p}}`)) }) : t("edition.noPlaces") });
      }
      if (resolved.propertyNames?.pattern && !new RegExp(resolved.propertyNames.pattern, "u").test(name)) {
        problems.push({ slot: join(path, name), reason: t("edition.nameNotForm", { pattern: resolved.propertyNames.pattern }), hint: hint("") });
        continue;
      }
      if (Object.hasOwn(properties, name)) visit(child, properties[name], join(path, name), root, problems, object);
      else if (resolved.additionalProperties === false) problems.push({ slot: join(path, name), reason: t("edition.unknownSlot"), hint: t("edition.knownSlots", { slots: Object.keys(properties).join(", ") }) });
      else if (TYPES.object(resolved.additionalProperties)) visit(child, resolved.additionalProperties, join(path, name), root, problems);
    }
  }
}

/**
 * The problems of the slot projectRules against its file as the start of the
 * editor and the edition check read it: a file that cannot be read in the
 * subset the editor evaluates, and a phase the slot names that it lacks.
 * Without this check a typo in a phase would make every document unacceptable.
 * @param {{ automatic?: { phase: string }, onRequest?: { phase: string }[] }} slot
 * @param {{ phases: string[] } | { error: string }} read what js/schematron.js inspectRules gave, or why it failed
 * @returns {Problem[]}
 */
export function rulesProblems(slot, read) {
  if ("error" in read) return [{ slot: "projectRules.url", reason: t("edition.rulesUnreadable", { error: read.error }), hint: t("edition.rulesHint") }];
  /** @type {[string, string][]} */
  const named = [...(slot.automatic ? [/** @type {[string, string]} */ (["projectRules.automatic.phase", slot.automatic.phase])] : []), ...(slot.onRequest ?? []).map((p, i) => /** @type {[string, string]} */ ([`projectRules.onRequest[${i}].phase`, p.phase]))];
  // #ALL and #DEFAULT name every pattern and the default phase, which every Schematron has.
  return named
    .filter(([, phase]) => !["#ALL", "#DEFAULT"].includes(phase) && !read.phases.includes(phase))
    .map(([path, phase]) => ({ slot: path, reason: t("edition.noSuchPhase", { phase }), hint: read.phases.length ? t("edition.knownPhases", { phases: list(read.phases) }) : t("edition.rulesHint") }));
}

/** The places {name} of a text or of its plural forms. @param {unknown} entry @returns {string[]} */
const placesOf = (entry) => [...new Set(Object.values(typeof entry === "string" ? { entry } : (entry ?? {})).flatMap((text) => [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1])))];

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
  if (Array.isArray(value)) return t("edition.type.array");
  if (typeof value === "function") return t("edition.type.function");
  if (typeof value === "object") return t("edition.type.object");
  return t(typeof value === "string" ? "edition.theString" : "edition.theValue", { value: JSON.stringify(value) });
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
 * The template of the core for a new document. Its places {{publication}}
 * and {{source}} take texts in the language of the edition, which the person
 * replaces and which count as open work until then.
 */
export const NEW_DOCUMENT = { template: "core/templates/tei.xml", fields: [] };

/**
 * The slot newDocument as the composition root reads it: null when the
 * edition switches it off with false, the template of the core when the
 * edition says nothing or true, else the edition's with the rules of the core for
 * plain text where it gives none.
 * @param {boolean | Record<string, any> | undefined} slot
 */
function newDocumentOf(slot) {
  if (slot === false) return null;
  const core = slot === undefined || slot === true;
  const texts = core ? { publication: t("newdoc.publicationMissing"), source: t("newdoc.sourceMissing") } : {};
  // The texts stand escaped in the document, as open work finds them.
  const chosen = core ? { ...NEW_DOCUMENT, placeholders: Object.values(texts).map(escapeText), texts } : slot;
  return { fields: [], placeholders: [], texts: {}, ...chosen, text: { lineBreaks: true, pageMarker: PAGE_MARKER, ...chosen.text } };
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
    imageService: () => null,
    externalTargets: null,
    companions: null,
    apparatus: null,
    documentDate: withoutDate,
    elements: [],
    actions: null,
    schemas: [TEI_ALL],
    projectRules: null,
    registers: {},
    authorities: {},
    searchText: (/** @type {string} */ text) => text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
    footer: [],
    editorRecord: null,
    acceptance: null,
    goTo: null,
    folder: null,
    review: null,
    openWork: {},
    otherElements: true,
    dateWords: { months: {} },
    passages: null,
    words: null,
    ...edition,
    newDocument: newDocumentOf(edition.newDocument),
    textView: { ...TEXT_VIEW, ...edition.textView },
    facsimileZones: edition.facsimileZones ? { lineBreak: edition.textView?.lineBreak ?? TEXT_VIEW.lineBreak, attribute: "facs", type: null, ...edition.facsimileZones } : null,
    // The completion of end tags (TC-FID-04) stays on unless the edition switches it off.
    xmlView: { completeEndTags: true, ...edition.xmlView },
  };
}
