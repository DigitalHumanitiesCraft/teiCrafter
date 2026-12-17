// The scope of the working state and its acceptance. By default it is the
// whole document, recorded in revisionDesc/@status. An edition may keep it
// per division instead (slot `acceptance`): each outermost element of a named
// kind with its xml:id, such as the books of a codex. An acceptance then adds
// one change with status="approved" whose @target names every division of
// the document, and a withdrawal one with status="draft"; revisionDesc/@status
// stays as it is. A document is accepted when the latest change naming each
// of its divisions accepts it, so two files holding different divisions of
// one codex are accepted apart and their records merge without a conflict.
// Options of the slot let an edition continue the records of an earlier
// editor byte for byte: the divisions of the body alone, the state read from
// the first division, a withdrawal that repeats the targets of the acceptance
// it withdraws, with the editor and a fixed note, and the state kept per
// division only in a document assembled through xi:include.
// The scanner reads what decides a write, and the parser of the browser,
// which did not plan the edits, reads the same facts for the check before it.

import { decodeValue, escapeAttribute, escapeText, forbiddenCharacter } from "./lib/escape.js";
import { readAttribute, readTag, scan } from "./lib/xmlscan.js";
import { XINCLUDE } from "./includes.js";
import { t } from "./labels.js";
import { acceptanceEdits, recordEdits, revisionChanges, storedStatus, unreadable, withdrawalEdits } from "./state.js";

const TEI_NS = "http://www.tei-c.org/ns/1.0";
const XML_NS = "http://www.w3.org/XML/1998/namespace";

/**
 * @typedef {{ date: string, note: string, who?: string }} Change
 * @typedef {{
 *   divisions: string | null,
 *   divided: (text: string) => boolean,
 *   withdrawalNote: string | null,
 *   withdrawalWho: boolean,
 *   status: (text: string) => string,
 *   domStatus: (doc: Document) => string,
 *   acceptance: (text: string, change: Change) => import("./state.js").Edits & { targets: string[] },
 *   withdrawal: (text: string, change: Change) => import("./state.js").Edits,
 * }} Scope
 * `divisions` is the element of the divisions, null for the whole document;
 * `divided` says whether a text keeps its state per division; a withdrawal
 * is written with `withdrawalNote` where it is set, and names the editor
 * where `withdrawalWho` says so; `status` reads the stored state with the scanner, `domStatus` with a
 * parser; `acceptance` and `withdrawal` plan their records, and `targets` are
 * the identifiers an acceptance points to, which the check before writing
 * finds once each.
 */

/** The working state of the whole document, in revisionDesc/@status. @type {Scope} */
export const WHOLE = {
  divisions: null,
  divided: () => false,
  withdrawalNote: null,
  withdrawalWho: false,
  status: (text) => storedStatus(text),
  domStatus(doc) {
    const header = doc.getElementsByTagNameNS(TEI_NS, "teiHeader")[0];
    const desc = header ? [...header.children].find((el) => el.localName === "revisionDesc" && el.namespaceURI === TEI_NS) : null;
    return desc?.getAttribute("status") ?? "";
  },
  acceptance: (text, change) => ({ ...acceptanceEdits(text, change), targets: [] }),
  withdrawal: (text) => withdrawalEdits(text),
};

/**
 * @typedef {{
 *   divisions: string,
 *   inside?: "text" | "body",
 *   read?: "all" | "first",
 *   withdraw?: "own" | "recorded",
 *   withdrawalNote?: string,
 *   withdrawalWho?: boolean,
 *   onlyIncluded?: boolean,
 * }} Slot
 */

/**
 * The scope an edition sets: the whole document without the slot, else its
 * divisions.
 * @param {Slot | null | undefined} slot
 * @returns {Scope}
 */
export function acceptanceScope(slot) {
  if (!slot) return WHOLE;
  const element = slot.divisions;
  const inBody = slot.inside === "body";
  const first = slot.read === "first";
  const options = { divisions: element, withdrawalNote: slot.withdrawalNote ?? null, withdrawalWho: !!slot.withdrawalWho };
  const divisions = (/** @type {string} */ text) => divisionsOf(text, element, inBody);
  // The checks ask after every answer, so the last reading is kept for the same text.
  let last = { text: /** @type {string | null} */ (null), status: "" };
  /** @type {Scope} */
  const divided = {
    ...options,
    divided: () => true,
    status(text) {
      if (last.text !== text) last = { text, status: stateOf(latestOf(revisionChanges(text)), divisions(text), first) };
      return last.status;
    },
    domStatus(doc) {
      const header = doc.getElementsByTagNameNS(TEI_NS, "teiHeader")[0];
      const desc = header ? [...header.children].find((el) => el.localName === "revisionDesc" && el.namespaceURI === TEI_NS) : null;
      const changes = desc ? [...desc.getElementsByTagNameNS(TEI_NS, "change")].filter((c) => c.hasAttribute("status") && c.hasAttribute("target")).map((c) => ({ status: c.getAttribute("status") ?? "", target: c.getAttribute("target") ?? "" })) : [];
      const outermost = [...doc.getElementsByTagNameNS(TEI_NS, element)].filter((el) => !within(el, "teiHeader") && !within(el, element) && (!inBody || firstBody(doc)?.contains(el)));
      const ids = outermost.map((el) => el.getAttributeNS(XML_NS, "id"));
      const named = /** @type {string[]} */ (ids.filter((id) => id !== null));
      return stateOf(latestOf({ changes, reason: "" }), { ids: named, missing: ids.includes(null) ? 0 : -1, reason: "", before: named }, first);
    },
    acceptance(text, { date, note, who }) {
      const refuse = (/** @type {string} */ reason) => ({ edits: [], reason, targets: [] });
      const bad = [date, note, who ?? ""].map(forbiddenCharacter).find(Boolean);
      if (bad) return refuse(t("state.badCharacter", { character: bad }));
      const read = divisions(text);
      if (read.reason) return refuse(read.reason);
      if (read.missing >= 0) return refuse(t("scope.divisionWithoutId", { element, line: lineOf(text, read.missing) }));
      if (!read.ids.length) return refuse(t("scope.noDivision", { element }));
      const by = who ? ` who="#${escapeAttribute(who, '"')}"` : "";
      const targets = read.ids.map((id) => `#${id}`).join(" ");
      const edits = recordEdits(text, (pfx) => `<${pfx}change when="${escapeAttribute(date, '"')}" status="approved"${by} target="${escapeAttribute(targets, '"')}">${escapeText(note)}</${pfx}change>`);
      return { ...edits, targets: edits.edits.length ? read.ids : [] };
    },
    withdrawal(text, { date, note, who }) {
      const records = revisionChanges(text);
      if (records.reason) return { edits: [], reason: records.reason };
      const latest = latestOf(records);
      const approved = [...latest].filter(([, record]) => record.status === "approved").map(([pointer]) => pointer);
      if (!approved.length) return { edits: [], reason: "" };
      // Only the divisions of this document are withdrawn, so a record of another book in its header stays as it is.
      // Where the divisions cannot be read, nothing tells which acceptances are this document's, so the withdrawal waits and its reason is shown.
      const read = divisions(text);
      // Repeating the acceptance needs the first division alone, so a fault in the body after it does not stop it.
      if (read.reason && !(slot.withdraw === "recorded" && read.before.length)) return { edits: [], reason: read.reason };
      // Repeating the acceptance, a withdrawal names what the latest record of the first division named, as the earlier editor wrote it.
      const recorded = slot.withdraw === "recorded" ? latest.get(`#${read.before[0]}`) : undefined;
      const targets = slot.withdraw === "recorded" ? (recorded?.status === "approved" ? [recorded.target] : []) : approved.filter((pointer) => read.ids.includes(pointer.slice(1)));
      if (!targets.length) return { edits: [], reason: "" };
      const bad = [date, note, who ?? ""].map(forbiddenCharacter).find(Boolean);
      if (bad) return { edits: [], reason: t("state.badCharacter", { character: bad }) };
      const by = who ? ` who="#${escapeAttribute(who, '"')}"` : "";
      return recordEdits(text, (pfx) => `<${pfx}change when="${escapeAttribute(date, '"')}" status="draft"${by} target="${escapeAttribute(targets.join(" "), '"')}">${escapeText(note)}</${pfx}change>`);
    },
  };
  if (!slot.onlyIncluded) return divided;
  // Kept per division only in a document assembled through xi:include; any other keeps the state of the whole document.
  const included = includedBook;
  const pick = (/** @type {string} */ text) => (included(text) ? divided : WHOLE);
  return {
    ...options,
    divided: included,
    status: (text) => pick(text).status(text),
    domStatus: (doc) => ([...doc.getElementsByTagNameNS(XINCLUDE, "include")].some((el) => el.tagName === "xi:include" && el.hasAttribute("href")) ? divided : WHOLE).domStatus(doc),
    acceptance: (text, change) => pick(text).acceptance(text, change),
    withdrawal: (text, change) => pick(text).withdrawal(text, change),
  };
}

/**
 * Whether a text is a book file in the sense of the earlier editor: it holds
 * an element written xi:include with an @href. Read past a construct the
 * scanner cannot read, such as a Git conflict in the header, by scanning on
 * after it, so such a text keeps its state per division and its withdrawal
 * says why it waits.
 * @param {string} text
 */
function includedBook(text) {
  if (!text.includes("<xi:include")) return false;
  for (let offset = 0; offset < text.length; ) {
    const part = text.slice(offset);
    const s = scan(part);
    if (s.tokens.some((tk) => tk.name === "xi:include" && (tk.kind === "start" || tk.kind === "empty") && readAttribute(part, tk.from, "href").attribute)) return true;
    if (!s.error || /is not closed$/.test(s.error.reason)) return false;
    offset += s.error.at + 1;
  }
  return false;
}

/**
 * Whether a text may claim an acceptance: any status attribute whose value,
 * decoded, is "approved". Read without the scanner, so it answers for a text
 * the scanner cannot read; it may say yes for a text that claims nothing,
 * never no for one whose header claims an acceptance.
 * @param {string} text
 */
export function mayClaim(text) {
  for (const m of text.matchAll(/\bstatus\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) if (decodeValue(m[1] ?? m[2] ?? "").trim() === "approved") return true;
  return false;
}

/**
 * The latest record for each pointer, by the last change in document order
 * whose @target names it, with its status and its whole @target.
 * @param {{ changes: { status: string, target: string }[] }} records
 */
function latestOf({ changes }) {
  /** @type {Map<string, { status: string, target: string }>} */
  const latest = new Map();
  // Pointers are separated by the white space of XML only.
  for (const record of changes) for (const pointer of record.target.split(/[ \t\r\n]+/)) if (pointer.startsWith("#")) latest.set(pointer, record);
  return latest;
}

/**
 * The stored state of a document kept per division: "approved" when the
 * latest change naming each of its divisions accepts it, else "draft" where
 * any change records a state, else "". A division without identifier is never
 * accepted, and neither is a document without divisions. Where the text
 * cannot be read as far as its divisions, it claims an acceptance as long as
 * its header records one, so the badge shows the claim beside the fault.
 * Read from the first division alone (`first`), the state is the status of
 * the latest record naming the first division with an identifier, "" where
 * none does.
 * @param {Map<string, { status: string }>} latest @param {{ ids: string[], missing: number, reason: string, before: string[] }} read @param {boolean} first
 */
function stateOf(latest, read, first) {
  const recorded = [...latest.values()].map((r) => r.status);
  // The first division read before a fault decides as well as one read to the end.
  if (first && read.before.length) return latest.get(`#${read.before[0]}`)?.status ?? "";
  if (read.reason) return recorded.includes("approved") ? "approved" : recorded.length ? "draft" : "";
  if (first) return latest.get(`#${read.ids[0]}`)?.status ?? "";
  if (read.ids.length && read.missing < 0 && read.ids.every((id) => latest.get(`#${id}`)?.status === "approved")) return "approved";
  return recorded.length ? "draft" : "";
}

/**
 * The xml:id of the outermost elements named `element` outside the teiHeader,
 * with `inBody` only those inside the body, as the scanner reads them, in
 * document order; `missing` is the offset of
 * the first such element without one, else -1, and `reason` says from where
 * the text cannot be read. Elements are matched by local name in the TEI
 * namespace, tracking default and prefixed declarations as a parser does, so
 * a div of an example in another namespace is no division.
 * @param {string} text @param {string} element @param {boolean} inBody
 * `before` holds the identifiers read before the place the text cannot be
 * read from, so the first division is known where the body breaks after it.
 * @returns {{ ids: string[], missing: number, reason: string, before: string[] }}
 */
function divisionsOf(text, element, inBody) {
  const s = scan(text);
  /** @type {string[]} */
  const ids = [];
  let missing = -1;
  /** Whether the body was opened, so a later body, of a group or a floating text, holds no division. */
  let bodySeen = false;
  const fails = (/** @type {number} */ at) => ({ ids: [], missing: -1, reason: unreadable(text, at), before: ids });
  /** The open elements, each with the namespaces in scope and whether it is the teiHeader, the body or a division. @type {{ name: string, defaultNs: string, prefixes: Map<string, string>, header: boolean, body: boolean, division: boolean }[]} */
  const open = [];
  for (const token of s.tokens) {
    if (token.kind === "end") {
      const top = open.pop();
      if (!top || top.name !== token.name) return fails(token.from);
      continue;
    }
    if (token.kind !== "start" && token.kind !== "empty") continue;
    const parent = open.at(-1);
    let defaultNs = parent?.defaultNs ?? "";
    let prefixes = parent?.prefixes ?? new Map();
    const tag = text.slice(token.from, token.to).includes("xmlns") ? readTag(text, token.from).tag : null;
    for (const a of tag?.attributes ?? []) {
      if (a.name !== "xmlns" && !a.name.startsWith("xmlns:")) continue;
      const value = decodeValue(text.slice(a.valueFrom, a.valueTo));
      if (a.name === "xmlns") defaultNs = value;
      else prefixes = new Map(prefixes).set(a.name.slice(6), value);
    }
    const colon = token.name.indexOf(":");
    const local = colon > 0 ? token.name.slice(colon + 1) : token.name;
    const tei = (colon > 0 ? prefixes.get(token.name.slice(0, colon)) : defaultNs) === TEI_NS;
    const inHeader = open.some((o) => o.header);
    const inDivision = open.some((o) => o.division);
    const division = tei && local === element && !inHeader && !inDivision && (!inBody || open.some((o) => o.body));
    const body = tei && local === "body" && !bodySeen;
    if (tei && local === "body") bodySeen = true;
    if (division) {
      const { attribute } = readAttribute(text, token.from, "xml:id");
      if (attribute) ids.push(decodeValue(text.slice(attribute.valueFrom, attribute.valueTo)));
      else if (missing < 0) missing = token.from;
    }
    if (token.kind === "start") open.push({ name: token.name, defaultNs, prefixes, header: tei && local === "teiHeader", body, division });
  }
  if (s.error) return fails(s.error.at);
  // An element left open means the divisions after it were not read to their end.
  return open.length ? fails(text.length) : { ids, missing, reason: "", before: ids };
}

/** The first body of a document in the TEI namespace. @param {Document} doc */
const firstBody = (doc) => doc.getElementsByTagNameNS(TEI_NS, "body")[0] ?? null;

/** Whether an ancestor of an element has a local name in the TEI namespace. @param {Element} el @param {string} local */
function within(el, local) {
  for (let up = el.parentElement; up; up = up.parentElement) if (up.localName === local && up.namespaceURI === TEI_NS) return true;
  return false;
}

/** The 1-based line of an offset. @param {string} text @param {number} at */
function lineOf(text, at) {
  let line = 1;
  for (let i = text.indexOf("\n"); i >= 0 && i < at; i = text.indexOf("\n", i + 1)) line++;
  return line;
}
