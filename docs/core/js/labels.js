// The texts of the interface in the language the edition names. English comes
// with this module, so every module, a worker before its first request and a
// unit test have it, and an error before the edition is loaded is English.
// boot.js sets the language of the edition before the interface is built; a
// worker sets the texts it receives as data in a request. A text is looked up
// when it is shown, never when a module loads, since a module may load before
// the language is set.

import en from "../labels/en.json" with { type: "json" };

/**
 * A text, or its forms by the plural category of Intl.PluralRules, chosen by
 * the value `count`. A place `{name}` takes the value of that name as text.
 * @typedef {string | Record<string, string>} Entry
 * @typedef {{ language: string, labels: Record<string, Entry> }} Labels
 */

/** The languages the core ships. */
export const LANGUAGES = ["en", "de"];
/** The English texts, whose keys are every key the core knows. */
export const ENGLISH = /** @type {Record<string, Entry>} */ (en);

let current = /** @type {Labels} */ ({ language: "en", labels: ENGLISH });
let plurals = new Intl.PluralRules("en");
// Grouping from five digits, so a year or a line number below 10000 stays as written.
let numbers = new Intl.NumberFormat("en", { useGrouping: "min2" });
let dates = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "medium" });

/**
 * Sets the language and its texts, with the single texts an edition overrides.
 * @param {string} language @param {Record<string, Entry>} labels @param {Record<string, Entry>} [overrides]
 */
export function setLabels(language, labels, overrides = {}) {
  current = { language, labels: { ...labels, ...overrides } };
  plurals = new Intl.PluralRules(language);
  numbers = new Intl.NumberFormat(language, { useGrouping: "min2" });
  dates = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "medium" });
}

/** The language of the interface. */
export const language = () => current.language;

/** The language and texts as data, which a request to a worker carries. @returns {Labels} */
export const labelsData = () => current;

/** Takes the texts a request to a worker carries, once for each new set. @param {Labels | undefined} data */
export function takeLabels(data) {
  if (data && data.labels !== current.labels) setLabels(data.language, data.labels);
}

/** @param {unknown} value */
function format(value) {
  if (typeof value === "number") return numbers.format(value);
  if (value instanceof Date) return dates.format(value);
  return String(value);
}

/**
 * The text of a key with its values put in as text. An unknown key stands for
 * itself, which the unit test of the labels prevents.
 * @param {string} key @param {Record<string, unknown>} [values]
 */
export function t(key, values = {}) {
  const entry = current.labels[key] ?? key;
  const text = typeof entry === "string" ? entry : (entry[plurals.select(Number(values.count))] ?? entry.other);
  return text.replace(/\{(\w+)\}/g, (place, name) => (Object.hasOwn(values, name) ? format(values[name]) : place));
}

/**
 * A list of words joined as the language joins them, "a, b and c".
 * @param {string[]} items @param {"conjunction" | "disjunction"} [type]
 */
export const list = (items, type = "conjunction") => new Intl.ListFormat(current.language, { type }).format(items);
