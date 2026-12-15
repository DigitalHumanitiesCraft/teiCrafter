// The working state of a document (ADR-006, ADR-008, ADR-011): from not
// well-formed through open spots and validation to accepted. Pure functions on
// text, so the document list tool and the browser check can use them as well.

import { decodeValue } from "./lib/escape.js";
import { attributeChange, elementAttribute, findElement, readAttribute, scan } from "./lib/xmlscan.js";

/**
 * @typedef {{ key: string, label: string, find: (text: string) => { from: number, to: number }[], action?: string }} Detector
 * A kind of open editorial work: `find` returns its ranges in a text, and
 * `action` names the menu action that resolves it, absent while the edition
 * has no rule for it yet.
 */

/**
 * Comments, CDATA sections and processing instructions, which hold no markup;
 * an unterminated one runs to the end of the text.
 * @param {string} text
 */
function nonMarkup(text) {
  return [...text.matchAll(/<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<\?[\s\S]*?(?:\?>|$)/g)].map((m) => ({
    from: m.index ?? 0,
    to: (m.index ?? 0) + m[0].length,
  }));
}

/**
 * Ranges of a text that hold no transcription: the header and whatever holds
 * no markup. Open work is looked for outside them.
 * @param {string} text
 */
function quietRanges(text) {
  const ranges = nonMarkup(text);
  const markup = blank(text, ranges);
  const header = /<teiHeader(?=[\s>])/.exec(markup);
  if (header) {
    const end = markup.indexOf("</teiHeader>", header.index);
    ranges.push({ from: header.index, to: end < 0 ? text.length : end + "</teiHeader>".length });
  }
  return ranges;
}

/**
 * The text with the given ranges replaced by spaces of the same length, so
 * offsets stay valid while their content can no longer match.
 * @param {string} text @param {{ from: number, to: number }[]} ranges
 */
function blank(text, ranges) {
  const parts = [];
  let at = 0;
  for (const { from, to } of [...ranges].sort((x, y) => x.from - y.from)) {
    if (to <= at) continue;
    parts.push(text.slice(at, Math.max(at, from)), " ".repeat(to - Math.max(at, from)));
    at = to;
  }
  parts.push(text.slice(at));
  return parts.join("");
}

/**
 * Open editorial work: what the detectors find in the transcription, outside
 * header, comments, CDATA and processing instructions, in document order.
 * @param {string} text @param {Detector[]} detectors
 * @param {(detector: Detector) => void} [onStep] told each detector before it runs
 * @returns {{ from: number, to: number, key: string }[]}
 */
export function openSpots(text, detectors, onStep) {
  const searched = blank(text, quietRanges(text));
  const spots = [];
  for (const d of detectors) {
    onStep?.(d);
    for (const r of d.find(searched)) spots.push({ from: r.from, to: r.to, key: d.key });
  }
  return spots.sort((a, b) => a.from - b.from || b.to - a.to);
}

/**
 * The ranges of a global regular expression's matches, for detectors.
 * @param {RegExp} pattern with the g flag
 * @returns {(text: string) => { from: number, to: number }[]}
 */
export const matchesOf = (pattern) => (text) => [...text.matchAll(pattern)].map((m) => ({ from: m.index ?? 0, to: (m.index ?? 0) + m[0].length }));

/**
 * The badge for the working state. Only "approved" is stored; "ready" is
 * computed, and "changed" marks an accepted document edited since. A check
 * that is still running is "checking" and states no count; a check that
 * ended without a result is null. Either way the text is neither well-formed
 * nor malformed and its open spots are not zero, so it is never ready and
 * never accepted. While the first check of an opened, unedited file runs,
 * `recorded` is the status the file records, and an accepted file is shown
 * as accepted with the running check named; only an edited text is in
 * progress.
 * @param {{ wellFormed: boolean | null | "checking", valid: boolean, open: number | null | "checking", status: string, recorded?: string, changedSinceAcceptance: boolean, withdrawalBlocked?: boolean }} facts
 * @returns {{ state: "approved" | "changed" | "error" | "draft" | "checking" | "ready", label: string, detail: string }}
 */
export function workingState({ wellFormed, valid, open, status, recorded = "", changedSinceAcceptance, withdrawalBlocked = false }) {
  // A file whose withdrawal cannot be written is saved as accepted, so it is shown so.
  if (status === "approved" && (wellFormed === true || withdrawalBlocked)) {
    if (!changedSinceAcceptance) return { state: "approved", label: "Abgenommen", detail: "" };
    return { state: "changed", label: "Abgenommen", detail: withdrawalBlocked ? "seither geändert, die Rücknahme lässt sich nicht schreiben" : "seither geändert" };
  }
  if (wellFormed === "checking") return { state: "checking", label: recorded === "approved" ? "Abgenommen" : "In Bearbeitung", detail: "Wohlgeformtheit wird geprüft" };
  if (wellFormed === null) return { state: "draft", label: "In Bearbeitung", detail: "Wohlgeformtheit nicht geprüft" };
  if (!wellFormed) return { state: "error", label: "In Bearbeitung", detail: "nicht wohlgeformt" };
  if (open === "checking") return { state: "checking", label: "In Bearbeitung", detail: "offene Stellen werden geprüft" };
  if (open === null) return { state: "draft", label: "In Bearbeitung", detail: "offene Stellen nicht geprüft" };
  if (open) return { state: "draft", label: "In Bearbeitung", detail: open === 1 ? "1 offene Stelle" : `${open} offene Stellen` };
  if (!valid) return { state: "draft", label: "In Bearbeitung", detail: "noch nicht validiert" };
  return { state: "ready", label: "Bereit zur Abnahme", detail: "" };
}

/**
 * @typedef {{ edits: { from: number, to: number, insert: string }[], reason: string }} Edits
 * Point changes to the same starting text, or none and a German reason why
 * the place to write could not be determined. No edits and no reason means
 * that there is nothing to write.
 */

/**
 * Why nothing is written: the text cannot be read from an offset on. The
 * caller names what was not written.
 * @param {string} text @param {number} at
 */
export function unreadable(text, at) {
  let line = 1;
  for (let i = text.indexOf("\n"); i >= 0 && i < at; i = text.indexOf("\n", i + 1)) line++;
  return `Der Text lässt sich ab Zeile ${line} nicht eindeutig lesen`;
}

/**
 * Text edits recording an acceptance: revisionDesc/@status="approved" and a
 * change with the date, either in the existing revisionDesc (inside its
 * listChange if there is one) or in a new revisionDesc at the end of the
 * header. Tags inside comments, CDATA and processing instructions do not
 * count, and attribute values may hold ">" and either quote.
 * @param {string} text with LF line breaks
 * @param {{ date: string, note: string, who?: string }} change who is the
 *   xml:id of the pseudonymous editor, when one is set
 * @returns {Edits}
 */
export function acceptanceEdits(text, { date, note, who }) {
  const by = who ? ` who="#${who}"` : "";
  const s = scan(text);
  const place = changePlace(s);
  return "reason" in place ? { edits: [], reason: place.reason } : changeEdits(s, place, `<change when="${date}" status="approved"${by}>${note}</change>`, "approved");
}

/**
 * Text edits recording that a pseudonymous editor worked on the document on a
 * day: one change per editor and day in the revisionDesc, placed as an
 * acceptance is, so saving again on the same day adds nothing. The working
 * state in revisionDesc/@status stays as it is.
 * @param {string} text with LF line breaks
 * @param {{ date: string, who: string, note: string }} change who is an xml:id
 * @returns {Edits}
 */
export function workChangeEdits(text, { date, who, note }) {
  const s = scan(text);
  const place = changePlace(s);
  if ("reason" in place) return { edits: [], reason: place.reason };
  const value = (/** @type {number} */ at, /** @type {string} */ name) => {
    const { attribute } = readAttribute(text, at, name);
    return attribute && text.slice(attribute.valueFrom, attribute.valueTo);
  };
  for (const t of place.inside) {
    if (t.name === "change" && t.kind !== "end" && value(t.from, "when") === date && value(t.from, "who") === `#${who}`) return { edits: [], reason: "" };
  }
  return changeEdits(s, place, `<change when="${date}" who="#${who}">${note}</change>`, null);
}

/**
 * Where a change goes: the revisionDesc of the header with the markup inside
 * it, else the end tag of the header. Only the header is read, so a construct
 * the scanner cannot read in the body does not stop the record.
 * @param {import("./lib/xmlscan.js").Scan} s
 * @returns {{ reason: string } | { desc: import("./lib/xmlscan.js").Element | null, inside: import("./lib/xmlscan.js").Token[], headerEnd: import("./lib/xmlscan.js").Token }}
 */
function changePlace(s) {
  const header = findElement(s, ["teiHeader"]);
  if (!header.element) return { reason: header.reason ? unreadable(s.text, header.at) : "Das Dokument hat keinen teiHeader, in dem der Eintrag stehen könnte" };
  const headerEnd = header.element.end;
  if (!headerEnd) return { reason: unreadable(s.text, header.at) };
  if (headerEnd.kind !== "end") return { reason: "Der teiHeader ist leer geschrieben, daher hat der Eintrag keinen Platz" };
  const last = s.tokens.indexOf(headerEnd, header.element.index);
  const own = { text: s.text, tokens: s.tokens.slice(header.element.index, last + 1), error: null };
  const { element: desc, reason, at } = findElement(own, ["teiHeader", "revisionDesc"]);
  if (reason) return { reason: unreadable(s.text, at) };
  const inside = desc?.end ? own.tokens.slice(desc.index, own.tokens.indexOf(desc.end, desc.index) + 1) : [];
  return { desc, inside, headerEnd };
}

/**
 * Inserts one change element into the revisionDesc, creating it at the end of
 * the header when it is missing, and sets its status when one is given.
 * @param {import("./lib/xmlscan.js").Scan} s
 * @param {{ desc: import("./lib/xmlscan.js").Element | null, inside: import("./lib/xmlscan.js").Token[], headerEnd: import("./lib/xmlscan.js").Token }} place
 * @param {string} change @param {string | null} status
 * @returns {Edits}
 */
function changeEdits(s, { desc, inside, headerEnd }, change, status) {
  const { text } = s;
  if (desc?.end) {
    const tag = text.slice(desc.start.from, desc.start.to);
    let open = tag;
    if (status !== null) {
      const set = attributeChange(tag, 0, "status", () => status);
      if (!set.change) return { edits: [], reason: unreadable(text, desc.start.from) };
      open = tag.slice(0, set.change.from) + set.change.insert + tag.slice(set.change.to);
    }
    const indent = indentBefore(text, desc.start.from);
    // An empty <revisionDesc/> becomes an element holding the change.
    if (desc.start.kind === "empty") {
      return { edits: [{ from: desc.start.from, to: desc.start.to, insert: `${open.slice(0, -2)}>\n${indent}  ${change}\n${indent}</revisionDesc>` }], reason: "" };
    }
    let at = desc.end.from;
    for (const t of inside) if (t.kind === "end" && t.name === "listChange") at = t.from;
    const before = indentBefore(text, at);
    const edits = [{ from: at, to: at, insert: `  ${change}\n${before}` }];
    if (open !== tag) edits.push({ from: desc.start.from, to: desc.start.to, insert: open });
    return { edits, reason: "" };
  }
  const end = headerEnd.from;
  const lineStart = text.lastIndexOf("\n", end) + 1;
  const indent = /^[ \t]*/.exec(text.slice(lineStart))?.[0] ?? "";
  const element = `<revisionDesc${status === null ? "" : ` status="${status}"`}>\n${indent}    ${change}\n${indent}  </revisionDesc>`;
  // revisionDesc is the last child of the header, so it goes right before the
  // closing tag, on a line of its own when that tag shares its line with content.
  if (/^[ \t]*$/.test(text.slice(lineStart, end))) return { edits: [{ from: lineStart, to: lineStart, insert: `${indent}  ${element}\n` }], reason: "" };
  return { edits: [{ from: end, to: end, insert: `\n${indent}  ${element}\n${indent}` }], reason: "" };
}

/** The spaces and tabs that end at an offset, read backwards so a long run costs no more than its length. @param {string} text @param {number} at */
function indentBefore(text, at) {
  let i = at;
  while (i > 0 && (text[i - 1] === " " || text[i - 1] === "\t")) i--;
  return text.slice(i, at);
}

/**
 * @typedef {{ wellFormed: boolean, ids: Map<string, number>, status: string }} Facts
 * What a reader finds in a text for the check before writing: each xml:id
 * with its count and revisionDesc/@status, both as a parser reads them.
 */

/**
 * The facts of a text a parser refuses, read by the scanner with values
 * decoded as a parser would decode them. Identifiers after the first
 * construct the scanner cannot read are not counted; such a text is not
 * well-formed, and a parser refuses it whatever they are.
 * @param {string} text
 * @returns {Facts}
 */
export function scannedFacts(text) {
  const s = scan(text);
  /** @type {Map<string, number>} */
  const ids = new Map();
  for (const t of s.tokens) {
    if (t.kind !== "start" && t.kind !== "empty") continue;
    const { attribute } = readAttribute(text, t.from, "xml:id");
    if (!attribute) continue;
    const id = decodeValue(text.slice(attribute.valueFrom, attribute.valueTo));
    ids.set(id, (ids.get(id) ?? 0) + 1);
  }
  return { wellFormed: false, ids, status: decodeValue(storedStatus(s)) };
}

/**
 * Why a text after programmatic edits (editor record, role declaration,
 * acceptance, withdrawal) must not be written, in German, or "". The scanner
 * planned the edits, so for a well-formed text the facts come from a parser
 * that did not. A text the parser refuses is read by the scanner instead,
 * which serves a withdrawal, since it points to nothing; a record that
 * points to an identifier needs the parser. No ranges are compared, since
 * the code that planned them would also confirm them.
 * @param {Facts} facts of the text after the edits
 * @param {{ wasWellFormed: boolean, pointers?: string[], status?: string }} expected
 *   `pointers` are the identifiers the new records point to, `status` the
 *   stored status the edits must leave
 */
export function writeProblem(facts, { wasWellFormed, pointers = [], status }) {
  if (wasWellFormed && !facts.wellFormed) return "der Text wäre danach nicht mehr wohlgeformt";
  // The scanner counts only up to the first construct it cannot read, so a pointer needs the parser.
  if (pointers.length && !facts.wellFormed) return "der Text ist nicht wohlgeformt, daher lässt sich der Verweis nicht prüfen";
  for (const id of pointers) {
    const n = facts.ids.get(id) ?? 0;
    if (n !== 1) return `die Kennung ${id}, auf die der Eintrag verweist, steht ${n ? `${n}-mal` : "nicht"} als xml:id im Dokument`;
  }
  if (status !== undefined && facts.status !== status) return `revisionDesc/@status lautet danach „${facts.status}“ statt „${status}“`;
  return "";
}

/**
 * The stored working state, revisionDesc/@status, read as the editor reads it:
 * comments do not count and either quote works; "" without one. The document
 * index tool uses it, so the list and the editor agree.
 * @param {string | import("./lib/xmlscan.js").Scan} text
 */
export function storedStatus(text) {
  return elementAttribute(text, ["revisionDesc"], "status").value ?? "";
}

/**
 * The edit that withdraws an acceptance by setting revisionDesc/@status to
 * "draft", so a file changed after its acceptance never claims it. No edit
 * when the stored status is not "approved", and a reason when the text
 * cannot be read as far as the revisionDesc.
 * @param {string} text
 * @returns {Edits}
 */
export function withdrawalEdits(text) {
  const { element, reason, at } = findElement(text, ["revisionDesc"]);
  if (!element) return { edits: [], reason: reason ? unreadable(text, at) : "" };
  const read = readAttribute(text, element.start.from, "status");
  if (read.reason) return { edits: [], reason: unreadable(text, element.start.from) };
  const status = read.attribute;
  // Compared as a parser reads it, so an acceptance written through a character reference is withdrawn as well.
  if (!status || decodeValue(text.slice(status.valueFrom, status.valueTo)) !== "approved") return { edits: [], reason: "" };
  return { edits: [{ from: status.valueFrom, to: status.valueTo, insert: "draft" }], reason: "" };
}
