// The search in the Integrated Authority File of the German National Library
// (GND) through lobid-gnd, and in Wikidata, as lookups for the slot
// `authorities`. An edition copies this file beside its edition.js:
//
//   import { gnd, gndPattern, wikidata, wikidataPattern } from "./authorities.js";
//
//   authorities: { gnd, wikidata },
//   registers: { names: { ...,
//     newEntry: [ ...,
//       { field: "gnd", label: "GND", pattern: gndPattern, required: false },
//       { field: "wikidata", label: "Wikidata", pattern: wikidataPattern, required: false } ],
//     authorities: [
//       { authority: "gnd", field: "gnd", types: { person: "Person", place: "PlaceOrGeographicName", people: "EthnographicName" } },
//       { authority: "wikidata", field: "wikidata", types: { person: "person", place: "place", people: "people" } } ] } }
//
// The core asks only after a click, sends no cookie and no referrer, and says
// beforehand which hosts it asks. A page with a content security policy names
// both hosts under connect-src.
//
// What the requests rest on:
// - https://lobid.org/gnd/api: q searches the records, filter=type:… restricts
//   the kind of entity, size the number of hits, format=json the answer. The
//   data are CC0, and https://lobid.org/usage-policy/ asks to name lobid.
// - https://www.wikidata.org/w/api.php?action=help&modules=wbsearchentities:
//   searches labels and aliases of one language and returns label and
//   description. The dates and kinds stand in the claims, which
//   wbgetentities returns for up to 50 identifiers. origin=* admits a request
//   from any page without a login.
//
// On 2026-12-22 lobid.org answered a headless test browser with the page of
// its bot protection instead of data, while a request outside a browser got
// the data. Try the search in the browsers of the edition before relying on it.

export const gndPattern = "[0-9]+(?:-[0-9X]|X)?";
export const wikidataPattern = "Q[1-9][0-9]*";

/** How many hits a search shows. */
const SHOWN = 8;

/** The words of a period in the language of the interface. */
const PERIOD = {
  de: { to: "bis", from: "ab", until: "bis", bce: "v. Chr." },
  en: { to: "to", from: "from", until: "until", bce: "BCE" },
};

/**
 * The years of two dates, such as "1749 bis 1832". Both services write a year
 * before our era as a negative number.
 * @param {string | undefined} start @param {string | undefined} end @param {string} language
 */
function period(start, end, language) {
  const words = PERIOD[/** @type {"de" | "en"} */ (language)] ?? PERIOD.en;
  const year = (/** @type {string | undefined} */ date) => {
    const m = /^([+-]?)0*(\d+)/.exec(date ?? "");
    return m ? `${m[2]}${m[1] === "-" ? ` ${words.bce}` : ""}` : "";
  };
  const [a, b] = [year(start), year(end)];
  return a && b ? `${a} ${words.to} ${b}` : a ? `${words.from} ${a}` : b ? `${words.until} ${b}` : "";
}

/** A text of at most 160 characters, cut between words. @param {string} text */
const short = (text) => (text.length <= 160 ? text : `${text.slice(0, 160).replace(/\s+\S*$/, "")} …`);

/** The GND through lobid-gnd. The type is an entity type of the GND ontology, or "" for every one. */
export const gnd = {
  label: "GND",
  host: "lobid.org",
  idExample: "118540238",
  isId: (/** @type {string} */ value) => new RegExp(`^${gndPattern}$`).test(value),
  ref: (/** @type {string} */ id) => `https://d-nb.info/gnd/${id}`,
  idOf: (/** @type {string} */ ref) => /^https?:\/\/d-nb\.info\/gnd\/([0-9X-]+)$/.exec(ref)?.[1] ?? "",
  /** @param {string} query @param {string} type @param {{ fold: (s: string) => string, json: (url: string) => Promise<any>, language: string }} helpers */
  async search(query, type, { fold, json, language }) {
    // The search reads operators and signs of its query language, which a name does not mean.
    const words = query.replace(/[^\p{L}\p{M}\p{N}'’]+/gu, " ").replace(/\b(?:AND|OR|NOT)\b/g, " ").trim();
    if (!words) return [];
    const answer = await json(`https://lobid.org/gnd/search?q=${encodeURIComponent(words)}${type ? `&filter=${encodeURIComponent(`type:${type}`)}` : ""}&size=20&format=json`);
    // The service also finds the words in professions and descriptions, so an entry named as asked comes first.
    const asked = fold(words).split(/\s+/);
    const holds = (/** @type {string} */ name) => asked.every((w) => fold(name).split(/[^\p{L}\p{N}]+/u).includes(w));
    const plain = (/** @type {string} */ name) => fold(name.replace(/\s*[<(][^>)]*[>)]/g, "")).trim();
    const rank = (/** @type {any} */ m) => (plain(m.preferredName) === fold(words) ? 0 : holds(m.preferredName) ? 1 : (m.variantName ?? []).some(holds) ? 2 : 3);
    const hits = answer.member
      .map((/** @type {any} */ m) => ({ m, rank: rank(m) }))
      .sort((/** @type {any} */ a, /** @type {any} */ b) => a.rank - b.rank)
      .slice(0, SHOWN)
      .map((/** @type {any} */ { m }) => ({
        id: m.gndIdentifier,
        name: m.preferredName,
        dates: period(m.dateOfBirth?.[0] ?? m.dateOfEstablishment?.[0], m.dateOfDeath?.[0] ?? m.dateOfTermination?.[0], language),
        info: short(m.biographicalOrHistoricalInformation?.[0] ?? m.definition?.[0] ?? [...(m.professionOrOccupation ?? []), ...(m.geographicAreaCode ?? [])].slice(0, 3).map((x) => x.label).join(", ")),
      }));
    return { hits, total: answer.totalItems };
  },
};

/** The value of the best claim of a property that is not deprecated. @param {any} entity @param {string} property */
function claim(entity, property) {
  const all = (entity?.claims?.[property] ?? []).filter((/** @type {any} */ c) => c.rank !== "deprecated");
  return (all.find((/** @type {any} */ c) => c.rank === "preferred") ?? all[0])?.mainsnak?.datavalue?.value;
}

/** Wikidata. The type is "person", "place", "people" or "", which orders the hits, since the search knows no kinds. */
export const wikidata = {
  label: "Wikidata",
  host: "www.wikidata.org",
  idExample: "Q5879",
  isId: (/** @type {string} */ value) => new RegExp(`^${wikidataPattern}$`).test(value),
  ref: (/** @type {string} */ id) => `http://www.wikidata.org/entity/${id}`,
  idOf: (/** @type {string} */ ref) => /^https?:\/\/www\.wikidata\.org\/(?:entity|wiki)\/(Q[1-9]\d*)$/.exec(ref)?.[1] ?? "",
  /** @param {string} query @param {string} type @param {{ json: (url: string) => Promise<any>, language: string }} helpers */
  async search(query, type, { json, language }) {
    const api = "https://www.wikidata.org/w/api.php?origin=*&format=json&action=";
    const answer = await json(`${api}wbsearchentities&type=item&limit=10&language=${language}&uselang=${language}&search=${encodeURIComponent(query)}`);
    /** @type {any[]} */
    const found = answer.search;
    if (!found.length) return [];
    // The dates and the kind come from a second request with the identifiers found; without it the hits still name and describe.
    const entities = await json(`${api}wbgetentities&props=claims&ids=${found.map((h) => h.id).join("%7C")}`).then((a) => a.entities ?? {}, () => ({}));
    const kindOf = (/** @type {any} */ e) => (!e ? "" : claim(e, "P31")?.id === "Q5" || claim(e, "P569") || claim(e, "P570") ? "person" : claim(e, "P625") ? "place" : "people");
    // A date of a century or less precise names a year it does not mean.
    const date = (/** @type {any} */ e, /** @type {string} */ p) => (claim(e, p)?.precision >= 9 ? claim(e, p).time : undefined);
    return found
      .map((h) => ({ h, e: entities[h.id] }))
      .sort((a, b) => Number(!!type && kindOf(a.e) !== type) - Number(!!type && kindOf(b.e) !== type))
      .slice(0, SHOWN)
      .map(({ h, e }) => ({ id: h.id, name: h.label ?? h.id, dates: period(date(e, "P569"), date(e, "P570"), language), info: short(h.description ?? "") }));
  },
};
