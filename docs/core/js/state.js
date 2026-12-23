// The working state of a document: from not
// well-formed through open spots and validation to accepted. Pure functions on
// text, so the document list tool and the browser check can use them as well.

import { decodeValue, escapeAttribute, escapeText, forbiddenCharacter } from "./lib/escape.js";
import { attributeChange, readAttribute, readTag, scan } from "./lib/xmlscan.js";
import { t } from "./labels.js";

const TEI_NS = "http://www.tei-c.org/ns/1.0";

/**
 * @typedef {{ key: string, label: string, find: (text: string) => { from: number, to: number }[], action?: string, header?: boolean }} Detector
 * A kind of open editorial work: `find` returns its ranges in a text, and
 * `action` names the menu action that resolves it, absent while the edition
 * has no rule for it yet. `header` lets it search the header as well, as the
 * placeholders of a template do.
 */

/**
 * Comments, CDATA sections, processing instructions and the document type
 * declaration with its internal subset, which hold no markup of the
 * transcription; an unterminated one runs to the end of the text. Inside the
 * subset a literal, a comment or a processing instruction is read whole, so
 * a "]>" in one of them does not end it.
 * @param {string} text
 */
function nonMarkup(text) {
  return [...text.matchAll(/<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<\?[\s\S]*?(?:\?>|$)|<!DOCTYPE(?:"[^"]*"|'[^']*'|[^[>"'])*(?:\[(?:"[^"]*"|'[^']*'|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|[^\]"'<]|["'<])*?(?:\]\s*>|$)|>|$)/g)].map((m) => ({
    from: m.index ?? 0,
    to: (m.index ?? 0) + m[0].length,
  }));
}

/**
 * Ranges of a text that hold no transcription: the header, the standOff with
 * its lists of persons and places, whose names are the entries of a register
 * and no marks, and whatever holds no markup. Open work is looked for outside
 * them.
 * @param {string} text
 */
function quietRanges(text) {
  const ranges = nonMarkup(text);
  const markup = blank(text, ranges);
  for (const name of ["teiHeader", "standOff"]) {
    for (const start of markup.matchAll(new RegExp(`<${name}(?=[\\s>])`, "g"))) {
      const end = markup.indexOf(`</${name}>`, start.index);
      ranges.push({ from: start.index, to: end < 0 ? text.length : end + name.length + 3 });
    }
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
 * header (unless a detector asks for it), comments, CDATA, processing instructions and the document type
 * declaration, in document order.
 * @param {string} text @param {Detector[]} detectors
 * @param {(detector: Detector) => void} [onStep] told each detector before it runs
 * @returns {{ from: number, to: number, key: string }[]}
 */
export function openSpots(text, detectors, onStep) {
  const searched = blank(text, quietRanges(text));
  const withHeader = detectors.some((d) => d.header) ? blank(text, nonMarkup(text)) : "";
  const spots = [];
  for (const d of detectors) {
    onStep?.(d);
    for (const r of d.find(d.header ? withHeader : searched)) spots.push({ from: r.from, to: r.to, key: d.key });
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
 * progress. `rules` names why a text without schema findings is still not
 * valid: the automatic phase of the project rules failed or did not answer.
 * `open` counts places of open work, `faults` what a check of the pointers and
 * companions found that was not in the opened files, and `known` what stood
 * in them already: it is named and leaves the text ready, since an
 * acceptance takes it along by a step of its own.
 * @param {{ wellFormed: boolean | null | "checking", valid: boolean, rules?: "" | "failed" | "unchecked", open: number | null | "checking", faults?: number, known?: number, status: string, recorded?: string, changedSinceAcceptance: boolean, withdrawalBlocked?: boolean }} facts
 * @returns {{ state: "approved" | "changed" | "error" | "draft" | "checking" | "ready", label: string, detail: string }}
 */
export function workingState({ wellFormed, valid, rules = "", open, faults = 0, known = 0, status, recorded = "", changedSinceAcceptance, withdrawalBlocked = false }) {
  // A file whose withdrawal cannot be written is saved as accepted, so it is shown so.
  if (status === "approved" && (wellFormed === true || withdrawalBlocked)) {
    if (!changedSinceAcceptance) return { state: "approved", label: t("state.approved"), detail: "" };
    return { state: "changed", label: t("state.approved"), detail: withdrawalBlocked ? t("state.changedBlocked") : t("state.changed") };
  }
  if (wellFormed === "checking") return { state: "checking", label: recorded === "approved" ? t("state.approved") : t("state.draft"), detail: t("state.checkingWellFormed") };
  if (wellFormed === null) return { state: "draft", label: t("state.draft"), detail: t("state.wellFormedUnchecked") };
  if (!wellFormed) return { state: "error", label: t("state.draft"), detail: t("state.notWellFormed") };
  if (open === "checking") return { state: "checking", label: t("state.draft"), detail: t("state.checkingSpots") };
  if (open === null) return { state: "draft", label: t("state.draft"), detail: t("state.spotsUnchecked") };
  if (open || faults) return { state: "draft", label: t("state.draft"), detail: [open && t("state.open", { count: open }), faults && t("state.faults", { count: faults })].filter(Boolean).join(", ") };
  if (!valid) return { state: "draft", label: t("state.draft"), detail: rules === "failed" ? t("state.rulesFailed") : rules === "unchecked" ? t("state.rulesUnchecked") : t("state.notValidated") };
  return { state: "ready", label: t("state.ready"), detail: known ? t("state.known", { count: known }) : "" };
}

/**
 * @typedef {{ edits: { from: number, to: number, insert: string }[], reason: string }} Edits
 * Point changes to the same starting text, or none and a reason why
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
  return t("state.unreadable", { line });
}

/** The first forbidden XML 1.0 character in any of `values`, as a refusal reason, or "". @param {string[]} values */
function forbiddenReason(values) {
  for (const v of values) {
    const bad = forbiddenCharacter(v);
    if (bad) return t("state.badCharacter", { character: bad });
  }
  return "";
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
  const bad = forbiddenReason([date, who ?? "", note]);
  if (bad) return { edits: [], reason: bad };
  const s = scan(text);
  const place = changePlace(s);
  if ("reason" in place) return { edits: [], reason: place.reason };
  const pfx = place.prefix;
  const by = who ? ` who="#${escapeAttribute(who, '"')}"` : "";
  return changeEdits(s, place, `<${pfx}change when="${escapeAttribute(date, '"')}" status="approved"${by}>${escapeText(note)}</${pfx}change>`, "approved");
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
  const bad = forbiddenReason([date, who, note]);
  if (bad) return { edits: [], reason: bad };
  const s = scan(text);
  const place = changePlace(s);
  if ("reason" in place) return { edits: [], reason: place.reason };
  const value = (/** @type {number} */ at, /** @type {string} */ name) => {
    const { attribute } = readAttribute(text, at, name);
    return attribute ? decodeValue(text.slice(attribute.valueFrom, attribute.valueTo)) : null;
  };
  for (const entry of place.inside) {
    if (entry.local === "change" && entry.ns === TEI_NS && entry.token.kind !== "end" && value(entry.token.from, "when") === date && value(entry.token.from, "who") === `#${who}`) {
      return { edits: [], reason: "" };
    }
  }
  const pfx = place.prefix;
  return changeEdits(s, place, `<${pfx}change when="${escapeAttribute(date, '"')}" who="#${escapeAttribute(who, '"')}">${escapeText(note)}</${pfx}change>`, null);
}

/**
 * Text edits that add one change element to the revisionDesc, placed as an
 * acceptance is; revisionDesc/@status stays as it is. `change` writes the
 * element with its values escaped, given the prefix the TEI namespace has
 * there. For a working state kept per division (js/scope.js).
 * @param {string} text with LF line breaks @param {(prefix: string) => string} change
 * @returns {Edits}
 */
export function recordEdits(text, change) {
  const s = scan(text);
  const place = changePlace(s);
  if ("reason" in place) return { edits: [], reason: place.reason };
  return changeEdits(s, place, change(place.prefix), null);
}

/**
 * The status and target of every change in the revisionDesc of the first TEI
 * teiHeader that carries both, in document order and decoded as a parser
 * reads them, and a reason where the header cannot be read that far.
 * @param {string} text
 * @returns {{ changes: { status: string, target: string }[], reason: string }}
 */
export function revisionChanges(text) {
  const { desc, inside, reason } = findHeaderRevision(text);
  const changes = [];
  if (desc) {
    for (const entry of inside) {
      if (entry.local !== "change" || entry.ns !== TEI_NS || entry.token.kind === "end") continue;
      const status = readAttribute(text, entry.token.from, "status").attribute;
      const target = readAttribute(text, entry.token.from, "target").attribute;
      if (status && target) changes.push({ status: decodeValue(text.slice(status.valueFrom, status.valueTo)), target: decodeValue(text.slice(target.valueFrom, target.valueTo)) });
    }
  }
  return { changes, reason };
}

/**
 * @typedef {{ start: import("./lib/xmlscan.js").Token, end: import("./lib/xmlscan.js").Token | null, index: number, prefix: string, defaultNs: string }} NsElement
 * @typedef {{ token: import("./lib/xmlscan.js").Token, local: string, ns: string }} NsToken
 */

/**
 * Finds the first teiHeader in the TEI namespace and its direct revisionDesc
 * child in the TEI namespace, tracking default and prefixed namespace
 * declarations. Stops as soon as that header closes, so constructs after it
 * (including member headers in a teiCorpus or errors in the body) never
 * affect the header read.
 * @param {string | import("./lib/xmlscan.js").Scan} source
 * @returns {{ header: NsElement | null, desc: NsElement | null, inside: NsToken[], reason: string, at: number }}
 */
function findHeaderRevision(source) {
  const s = typeof source === "string" ? scan(source) : source;
  /** @type {{ name: string, local: string, ns: string, defaultNs: string, prefixes: Map<string, string> }[]} */
  const open = [];
  /** @type {NsElement | null} */
  let header = null;
  let headerDepth = -1;
  /** @type {NsElement | null} */
  let desc = null;
  let descDepth = -1;
  /** @type {NsToken[]} */
  const inside = [];
  for (let i = 0; i < s.tokens.length; i++) {
    const t = s.tokens[i];
    if (t.kind === "end") {
      const top = open.pop();
      if (!top || top.name !== t.name) return { header, desc, inside, reason: unreadable(s.text, t.from), at: t.from };
      if (desc && !desc.end) {
        inside.push({ token: t, local: top.local, ns: top.ns });
        if (open.length === descDepth) desc.end = t;
      }
      if (header && !header.end && open.length === headerDepth) {
        header.end = t;
        break;
      }
      continue;
    }
    if (t.kind !== "start" && t.kind !== "empty") continue;
    const parent = open.at(-1);
    let defaultNs = parent?.defaultNs ?? "";
    let prefixes = parent?.prefixes ?? new Map();
    if (s.text.slice(t.from, t.to).includes("xmlns")) {
      const { tag } = readTag(s.text, t.from);
      if (tag) {
        let cloned = false;
        for (const a of tag.attributes) {
          const val = decodeValue(s.text.slice(a.valueFrom, a.valueTo));
          if (a.name === "xmlns") defaultNs = val;
          else if (a.name.startsWith("xmlns:")) {
            if (!cloned) {
              prefixes = new Map(prefixes);
              cloned = true;
            }
            prefixes.set(a.name.slice(6), val);
          }
        }
      }
    }
    const colon = t.name.indexOf(":");
    const prefix = colon > 0 ? t.name.slice(0, colon) : "";
    const local = colon > 0 ? t.name.slice(colon + 1) : t.name;
    const ns = prefix ? (prefixes.get(prefix) ?? "") : defaultNs;
    if (!header && local === "teiHeader" && ns === TEI_NS) {
      header = { start: t, end: t.kind === "empty" ? t : null, index: i, prefix, defaultNs };
      headerDepth = open.length;
      if (t.kind === "empty") break;
    } else if (header && !header.end && !desc && open.length === headerDepth + 1 && local === "revisionDesc" && ns === TEI_NS) {
      desc = { start: t, end: t.kind === "empty" ? t : null, index: i, prefix, defaultNs };
      descDepth = open.length;
      inside.push({ token: t, local, ns });
    } else if (desc && !desc.end) {
      inside.push({ token: t, local, ns });
    }
    if (t.kind === "start") open.push({ name: t.name, local, ns, defaultNs, prefixes });
  }
  if (header?.end) return { header, desc, inside, reason: "", at: -1 };
  if (s.error) return { header, desc, inside, reason: unreadable(s.text, s.error.at), at: s.error.at };
  if (header) return { header, desc, inside, reason: unreadable(s.text, header.start.from), at: header.start.from };
  return { header: null, desc: null, inside: [], reason: "", at: -1 };
}

/**
 * Where a change goes: the revisionDesc of the first TEI teiHeader with the
 * markup inside it, else the end tag of that header. Only the header is read,
 * so a construct the scanner cannot read in the body does not stop the record.
 * @param {import("./lib/xmlscan.js").Scan} s
 * @returns {{ reason: string } | { desc: NsElement | null, inside: NsToken[], headerEnd: import("./lib/xmlscan.js").Token, prefix: string }}
 */
function changePlace(s) {
  const { header, desc, inside, reason, at } = findHeaderRevision(s);
  if (!header) return { reason: reason || t("state.noHeader") };
  const headerEnd = header.end;
  if (!headerEnd) return { reason: reason || unreadable(s.text, at >= 0 ? at : header.start.from) };
  if (headerEnd.kind !== "end") return { reason: t("state.emptyHeader") };
  if (desc && !desc.end) return { reason: reason || unreadable(s.text, at >= 0 ? at : desc.start.from) };
  const host = desc ?? header;
  const prefix = host.defaultNs === TEI_NS ? "" : host.prefix ? `${host.prefix}:` : "";
  return { desc, inside, headerEnd, prefix };
}

/**
 * Inserts one change element into the revisionDesc, creating it at the end of
 * the header when it is missing, and sets its status when one is given.
 * @param {import("./lib/xmlscan.js").Scan} s
 * @param {{ desc: NsElement | null, inside: NsToken[], headerEnd: import("./lib/xmlscan.js").Token, prefix: string }} place
 * @param {string} change @param {string | null} status
 * @returns {Edits}
 */
function changeEdits(s, { desc, inside, headerEnd, prefix }, change, status) {
  const { text } = s;
  if (desc?.end) {
    const tag = text.slice(desc.start.from, desc.start.to);
    let open = tag;
    if (status !== null) {
      const existing = readAttribute(tag, 0, "status");
      if (!existing.attribute || decodeValue(tag.slice(existing.attribute.valueFrom, existing.attribute.valueTo)) !== status) {
        const set = attributeChange(tag, 0, "status", () => status);
        if (!set.change) return { edits: [], reason: unreadable(text, desc.start.from) };
        open = tag.slice(0, set.change.from) + set.change.insert + tag.slice(set.change.to);
      }
    }
    const indent = indentBefore(text, desc.start.from);
    // An empty <revisionDesc/> becomes an element holding the change.
    if (desc.start.kind === "empty") {
      return { edits: [{ from: desc.start.from, to: desc.start.to, insert: `${open.slice(0, -2)}>\n${indent}  ${change}\n${indent}</${desc.start.name}>` }], reason: "" };
    }
    let at = desc.end.from;
    for (const entry of inside) if (entry.token.kind === "end" && entry.local === "listChange" && entry.ns === TEI_NS) at = entry.token.from;
    const before = indentBefore(text, at);
    const edits = [{ from: at, to: at, insert: `  ${change}\n${before}` }];
    if (open !== tag) edits.push({ from: desc.start.from, to: desc.start.to, insert: open });
    return { edits, reason: "" };
  }
  const end = headerEnd.from;
  const lineStart = text.lastIndexOf("\n", end) + 1;
  const indent = /^[ \t]*/.exec(text.slice(lineStart))?.[0] ?? "";
  const element = `<${prefix}revisionDesc${status === null ? "" : ` status="${status}"`}>\n${indent}    ${change}\n${indent}  </${prefix}revisionDesc>`;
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
 * @typedef {{ wellFormed: boolean, ids: Map<string, number>, status: string, divisions?: boolean }} Facts
 * What a reader finds in a text for the check before writing: each xml:id
 * with its count and the stored working state, both as a parser reads them.
 * `divisions` says that the state is kept per division (js/scope.js).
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
  return { wellFormed: false, ids, status: storedStatus(s) };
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
  if (wasWellFormed && !facts.wellFormed) return t("state.wouldBreak");
  // The scanner counts only up to the first construct it cannot read, so a pointer needs the parser.
  if (pointers.length && !facts.wellFormed) return t("state.pointerUnchecked");
  for (const id of pointers) {
    const n = facts.ids.get(id) ?? 0;
    if (n !== 1) return n ? t("state.idTimes", { id, n }) : t("state.idMissing", { id });
  }
  if (status !== undefined && facts.status !== status) return t(facts.divisions ? "state.divisionStatusAfter" : "state.statusAfter", { found: facts.status, expected: status });
  return "";
}

/**
 * The stored working state, revisionDesc/@status of the first TEI teiHeader,
 * read as the editor and the check worker read it: comments do not count,
 * either quote works, and prefixes bound to the TEI namespace match; ""
 * without one. The document index tool uses it, so the list and the editor
 * agree.
 * @param {string | import("./lib/xmlscan.js").Scan} text
 */
export function storedStatus(text) {
  const s = typeof text === "string" ? scan(text) : text;
  const { desc } = findHeaderRevision(s);
  if (!desc) return "";
  const { attribute } = readAttribute(s.text, desc.start.from, "status");
  return attribute ? decodeValue(s.text.slice(attribute.valueFrom, attribute.valueTo)) : "";
}

/**
 * The edit that withdraws an acceptance by setting revisionDesc/@status of
 * the first TEI teiHeader to "draft", so a file changed after its acceptance
 * never claims it. No edit when the stored status is not "approved", and a
 * reason when the text cannot be read as far as the revisionDesc.
 * @param {string} text
 * @returns {Edits}
 */
export function withdrawalEdits(text) {
  const { desc, reason } = findHeaderRevision(text);
  if (!desc) return { edits: [], reason };
  const read = readAttribute(text, desc.start.from, "status");
  if (read.reason) return { edits: [], reason: unreadable(text, desc.start.from) };
  const status = read.attribute;
  // Compared as a parser reads it, so an acceptance written through a character reference is withdrawn as well.
  if (!status || decodeValue(text.slice(status.valueFrom, status.valueTo)) !== "approved") return { edits: [], reason: "" };
  return { edits: [{ from: status.valueFrom, to: status.valueTo, insert: "draft" }], reason: "" };
}
