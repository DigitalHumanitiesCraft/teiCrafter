// Proposals of an outside producer such as an LLM agent (ADR-015, ADR-016):
// read from a proposal file, anchored in the open document, shown over their
// passages without changing the text, and decided one by one. Nothing is
// written for a proposal until a person accepts it; accepting writes the
// markup with the producer and the review named in @resp. Nothing here knows
// an edition: the actions and the declarations come from the caller.

import { Decoration, EditorView, StateEffect, StateField } from "../vendor/codemirror/codemirror.js";
import { findElement, readAttribute, scan, textProblem } from "./lib/xmlscan.js";
import { unreadable } from "./state.js";

/**
 * @typedef {{ kind: string, id?: string, label?: string, source?: string }} Basis
 * @typedef {{ id: string, from: number, to: number, element: string, attributes: Record<string, string>, text: string, basis: Basis[], doubt: string }} Proposal
 * @typedef {{ id: string, xml: string }} Declaration a respStmt the markup points to
 */

/** Replaces the proposals of the document. */
export const setProposals = StateEffect.define();
/** Drops one proposal by its id: a rejection, and the acceptance, which names the proposal it decides. */
export const dropProposal = StateEffect.define();

/** What may stand against a passage: white space and punctuation. A letter, digit or mark there withdraws it. */
const SEPARATOR = /[\p{Z}\p{P}\p{S}\t\n\r]/u;

/**
 * Whether what now stands directly against one edge of a passage leaves the
 * proposal standing: white space or punctuation, an end tag before its start
 * or a start tag after its end. A letter or digit makes the passage part of a
 * longer word, a start tag opening at its start or an end tag closing at its
 * end makes markup wrap it, and a neighbour that cannot be classified, inside
 * a tag, a reference or text the scanner cannot read, withdraws it as well.
 * @param {() => import("./lib/xmlscan.js").Scan} scanned the scan of the new text
 * @param {number} at the edge in the new text @param {"start" | "end"} side
 */
function edgeHolds(scanned, at, side) {
  const s = scanned();
  const text = s.text;
  if (side === "start" ? at === 0 : at === text.length) return true;
  if (s.error && s.error.at <= at) return false;
  if (s.tokens.some((t) => t.from < at && at < t.to)) return false;
  const tag = s.tokens.find((t) => (side === "start" ? t.to === at : t.from === at));
  if (tag) return side === "start" ? tag.kind === "end" : tag.kind === "start";
  const c = side === "start" ? text[at - 1] : text[at];
  // A markup character outside every tag the scanner read is a tag being typed or one it could not read.
  if (c === "<" || c === ">") return false;
  // A reference stands for a character nobody reads here, so it is not classified.
  if (side === "end" ? c === "&" : c === ";" && /&#?[\p{L}\p{N}_.:-]*$/u.test(text.slice(Math.max(0, at - 40), at - 1))) return false;
  return SEPARATOR.test(c);
}

/**
 * The pending proposals of the open document. Positions follow the edits. An
 * edit withdraws a proposal when it changes a character of its passage. An
 * edit that touches an edge without changing the passage, an insertion there
 * or a replacement or deletion whose old range ends at its start or begins at
 * its end, is judged by what then stands directly against that edge
 * (`edgeHolds`): so accepting a proposal leaves an adjacent one, tags or a
 * letter written at an edge by hand withdraw it, „Alle ersetzen“ on the
 * spaces around it leaves it, and „Graz“ turned into „Grazer“ withdraws it.
 */
export const proposalField = StateField.define({
  create: () => /** @type {Proposal[]} */ ([]),
  update(list, tr) {
    let next = list;
    if (tr.docChanged) {
      /** @type {import("./lib/xmlscan.js").Scan | null} */
      let cached = null;
      // Read and scanned only when an edit touches an edge, which is rare while typing.
      const scanned = () => (cached ??= scan(tr.newDoc.toString()));
      next = list.flatMap((p) => {
        let inside = false;
        let atStart = false;
        let atEnd = false;
        tr.changes.iterChanges((fromA, toA) => {
          if (fromA < p.to && toA > p.from) inside = true;
          else {
            if (toA === p.from) atStart = true;
            if (fromA === p.to) atEnd = true;
          }
        });
        if (inside) return [];
        const from = tr.changes.mapPos(p.from, 1);
        const to = tr.changes.mapPos(p.to, -1);
        if ((atStart && !edgeHolds(scanned, from, "start")) || (atEnd && !edgeHolds(scanned, to, "end"))) return [];
        return [{ ...p, from, to }];
      });
    }
    for (const e of tr.effects) {
      if (e.is(setProposals)) next = /** @type {Proposal[]} */ (e.value);
      if (e.is(dropProposal)) next = next.filter((p) => p.id !== e.value);
    }
    return next;
  },
  provide: (field) =>
    EditorView.decorations.from(field, (list) =>
      Decoration.set(
        list.map((p) => Decoration.mark({ class: "cm-proposal", attributes: { "data-proposal": p.id } }).range(p.from, p.to)),
        true,
      ),
    ),
});

/** A proposal may name its producer's state, never a review: that is the person's act. */
const PENDING = new Set(["proposed", "proposed-open", "propose", "needs_expert"]);

/**
 * Why a raw proposal cannot be used, or "".
 * @param {any} raw
 * @param {{ element: string, attributes: { name: string }[] }[]} actions
 */
function refusal(raw, actions) {
  if (!raw || typeof raw !== "object") return "kein Eintrag";
  if (typeof raw.text !== "string" || !raw.text.trim()) return "ohne Text";
  const state = raw.verdict ?? raw.status;
  if (state !== undefined && !PENDING.has(state)) return `Zustand „${state}“: Annehmen ist der Prüfung vorbehalten`;
  if ("reviewer" in raw || "review" in raw || "accepted" in raw) return "enthält eine Prüfung, die der Prüfung vorbehalten ist";
  const action = actions.find((a) => a.element === raw.element);
  if (!action) return `kein Element mit Aktion: ${raw.element}`;
  const attrs = raw.attributes ?? {};
  if (typeof attrs !== "object") return "Attribute unlesbar";
  for (const [name, value] of Object.entries(attrs)) {
    if (name === "resp") return "@resp setzt der Editor beim Annehmen";
    if (!action.attributes.some((a) => a.name === name)) return `@${name} gehört nicht zur Aktion für <${raw.element}>`;
    if (typeof value !== "string") return `@${name} ist kein Text`;
  }
  return "";
}

/**
 * Where a proposal stands in the text: at its offsets when the text there is
 * still the proposed one, else at the occurrence whose context matches best,
 * else at its numbered occurrence. A passage counts from the start tag of the
 * first body on, so a later text of a group and the back count as well. One
 * that is not character data, or that crosses markup other than empty
 * line-break elements, cannot be marked and is not placed; one the scanner
 * cannot read up to gets the reason instead.
 * @param {any} raw @param {string} text with line breaks as \n
 * @param {{ scanned: import("./lib/xmlscan.js").Scan, bodyFrom: number, unreadFrom: number, crossable: string }} place
 *   the scan of `text`, where the first body's content starts (-1 without
 *   one), where reading stopped before it (-1 if it did not) and the name of
 *   the line-break element a passage may span
 * @returns {{ from: number, to: number } | { why: string } | null}
 */
function anchor(raw, text, { scanned, bodyFrom, unreadFrom, crossable }) {
  const lf = (/** @type {unknown} */ s) => (typeof s === "string" ? s.replace(/\r\n?/g, "\n") : "");
  const wanted = lf(raw.text);
  const offsets = raw.offset ?? raw.range;
  let from = -1;
  if (offsets && text.slice(offsets.from, offsets.from + wanted.length) === wanted) from = offsets.from;
  else {
    const found = [];
    for (let i = text.indexOf(wanted); i >= 0; i = text.indexOf(wanted, i + 1)) found.push(i);
    const before = lf(raw.context?.before);
    const after = lf(raw.context?.after);
    const score = (/** @type {number} */ i) =>
      Number(!!before && text.slice(Math.max(0, i - before.length), i) === before) + Number(!!after && text.slice(i + wanted.length, i + wanted.length + after.length) === after);
    const best = Math.max(0, ...found.map(score));
    const candidates = best ? found.filter((i) => score(i) === best) : found;
    const nth = Number.isInteger(raw.occurrence) ? raw.occurrence - 1 : 0;
    from = candidates.length === 1 ? candidates[0] : best ? candidates[0] : found[nth] ?? -1;
  }
  if (from < 0) return null;
  const to = from + wanted.length;
  if (unreadFrom >= 0) return { why: unreadable(text, unreadFrom) };
  if (bodyFrom < 0 || from < bodyFrom) return null;
  if (scanned.error && to > scanned.error.at) return { why: unreadable(text, scanned.error.at) };
  if (textProblem(scanned, from, to, crossable)) return null;
  return { from, to };
}

/**
 * Reads a proposal file for the open document.
 * @param {any} json the parsed file
 * @param {string} text the document with line breaks as \n, whose positions are the editor's
 * @param {{ documentId: string, actions: { element: string, attributes: { name: string }[] }[], lineBreak?: string }} options
 * @returns {{ placed: Proposal[], stale: { id: string, text: string }[], refused: { id: string, why: string }[], producer: string }}
 */
export function readProposals(json, text, { documentId, actions, lineBreak = "lb" }) {
  if (!json || typeof json !== "object" || !Array.isArray(json.proposals)) throw new Error("Das ist keine Vorschlagsdatei: Es fehlt die Liste „proposals“.");
  if (json.document && documentId && json.document !== documentId) throw new Error(`Die Vorschläge gehören zu ${json.document}, geöffnet ist ${documentId}.`);
  const scanned = scan(text);
  const body = findElement(scanned, ["body"]);
  const place = { scanned, bodyFrom: body.element?.start.to ?? -1, unreadFrom: body.element ? -1 : body.at, crossable: lineBreak };
  /** @type {Proposal[]} */
  const placed = [];
  const stale = [];
  const refused = [];
  for (const [i, raw] of json.proposals.entries()) {
    const id = String(raw?.id ?? `#${i + 1}`);
    if (raw?.verdict === "reject") continue;
    const why = refusal(raw, actions);
    if (why) {
      refused.push({ id, why });
      continue;
    }
    const at = anchor(raw, text, place);
    if (at && "why" in at) {
      refused.push({ id, why: at.why });
      continue;
    }
    // Two proposals on overlapping passages cannot both become markup.
    if (!at || placed.some((p) => p.from < at.to && at.from < p.to)) {
      stale.push({ id, text: String(raw.text) });
      continue;
    }
    placed.push({
      id,
      ...at,
      element: raw.element,
      attributes: { ...(raw.attributes ?? {}) },
      text: text.slice(at.from, at.to),
      basis: Array.isArray(raw.basis) ? raw.basis.filter((b) => b && typeof b === "object") : [],
      doubt: typeof raw.doubt === "string" ? raw.doubt : "",
    });
  }
  const producer = json.producer ?? json.run ?? {};
  return {
    placed: placed.sort((a, b) => a.from - b.from),
    stale,
    refused,
    producer: [producer.kind, producer.model].filter((s) => typeof s === "string" && s).join(", "),
  };
}

/**
 * The edits that declare the given respStmt elements in the titleStmt of the
 * header where no element carries their identifier, each on a line of its own
 * before its end tag. A reason instead when an identifier is missing and the
 * scanner cannot read the whole text, since it might be declared further on.
 * @param {string} text with line breaks as \n
 * @param {Declaration[]} declarations
 * @returns {import("./state.js").Edits}
 */
export function declarationEdits(text, declarations) {
  const s = scan(text);
  const ids = new Set();
  for (const t of s.tokens) {
    if (t.kind !== "start" && t.kind !== "empty") continue;
    const { attribute } = readAttribute(text, t.from, "xml:id");
    if (attribute) ids.add(text.slice(attribute.valueFrom, attribute.valueTo));
  }
  const missing = declarations.filter((d) => !ids.has(d.id));
  if (!missing.length) return { edits: [], reason: "" };
  if (s.error) return { edits: [], reason: unreadable(text, s.error.at) };
  const { element, reason, at } = findElement(s, ["teiHeader", "fileDesc", "titleStmt"]);
  if (reason) return { edits: [], reason: unreadable(text, at) };
  if (!element) return { edits: [], reason: "Das Dokument hat kein titleStmt im teiHeader, in dem die Rollen stehen könnten" };
  if (element.end?.kind !== "end") return { edits: [], reason: "Das titleStmt ist leer geschrieben, daher haben die Rollen keinen Platz" };
  const end = element.end.from;
  const lineStart = text.lastIndexOf("\n", end) + 1;
  const indent = /^[ \t]*/.exec(text.slice(lineStart))?.[0] ?? "";
  const lines = missing.map((d) => `${indent}  ${d.xml}\n`).join("");
  if (/^[ \t]*$/.test(text.slice(lineStart, end))) return { edits: [{ from: lineStart, to: lineStart, insert: lines }], reason: "" };
  return { edits: [{ from: end, to: end, insert: `\n${lines}${indent}` }], reason: "" };
}
