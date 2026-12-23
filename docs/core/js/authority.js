// Asking an authority of the edition (slot `authorities`): the request of a
// search goes to the one host the authority names, without cookies and
// without the address of the page, ends after a time limit, and every
// failure is said in plain words. The answer comes from a service that may
// change, so each hit is read with suspicion: one without a name or with an
// identifier the authority does not know is not shown. The core knows no
// service itself; the edition builds the address and reads the answer.

import { language, t } from "./labels.js";

/** How long an answer may take, in milliseconds. */
const LIMIT = 20000;
/** How many answers are kept while the page is open, so repeating a search asks no service again. */
const KEPT = 50;

/**
 * @typedef {{ id: string, name: string, dates?: string, info?: string } & Record<string, any>} Hit
 * @typedef {import("./valueeditors.js").Authority} Authority
 */

/** The answers received, by address. @type {Map<string, any>} */
const kept = new Map();

/**
 * Reads the JSON answer of an address of one host.
 * @param {string} host @param {string} url @param {number} limit
 * @returns {Promise<any>}
 * @throws {Error} with the reason in plain words
 */
async function readJson(host, url, limit) {
  const address = new URL(url);
  if (address.protocol !== "https:" || address.host !== host) throw new Error(t("authority.otherHost", { host, other: address.host }));
  if (kept.has(url)) return structuredClone(kept.get(url));
  let text;
  try {
    const answer = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(limit) });
    if (answer.status === 429) throw new Error(t("authority.tooMany", { host }));
    if (!answer.ok) throw new Error(t("authority.status", { host, status: String(answer.status) }));
    text = await answer.text();
  } catch (err) {
    // The browser gives no reason for a request that never arrived.
    if (err instanceof TypeError) throw new Error(t("authority.unreachable", { host }));
    if (err instanceof DOMException) throw new Error(t("authority.timeout", { host }));
    throw err;
  }
  const json = JSON.parse(text);
  if (kept.size >= KEPT) kept.delete(kept.keys().next().value ?? "");
  kept.set(url, json);
  return structuredClone(json);
}

/**
 * The hits of an authority for a name.
 * @param {Authority} a @param {string} query @param {string} type the kind of entry, in the words of the authority, or "" for every kind
 * @param {{ fold: (s: string) => string, limit?: number }} helpers
 * @returns {Promise<{ hits: Hit[], total: number }>} the hits shown and the number the authority has
 * @throws {Error} with the reason there is no answer, in plain words
 */
export async function askAuthority(a, query, type, { fold, limit = LIMIT }) {
  const from = a.host ?? a.label;
  let answer;
  try {
    answer = await /** @type {NonNullable<Authority["search"]>} */ (a.search)(query, type, { fold, language: language(), json: (url) => readJson(a.host ?? "", url, limit) });
  } catch (err) {
    // An answer of another form fails where the edition or the JSON parser reads it.
    if (err instanceof TypeError || err instanceof SyntaxError) throw new Error(t("authority.changed", { host: from }));
    throw err;
  }
  /** @type {any[] | undefined} */
  const all = Array.isArray(answer) ? answer : answer?.hits;
  // A search without a declared host reads its answer by itself and keeps its own form of identifier.
  const hits = Array.isArray(all) ? all.filter((h) => typeof h?.name === "string" && h.name && typeof h.id === "string" && (!a.host || a.isId(h.id))) : [];
  if (!Array.isArray(all) || (all.length && !hits.length)) throw new Error(t("authority.changed", { host: from }));
  const total = Array.isArray(answer) ? hits.length : Number(answer?.total);
  return { hits, total: total >= hits.length ? total : hits.length };
}
