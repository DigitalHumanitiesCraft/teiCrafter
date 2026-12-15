// Proposals of an outside producer such as an LLM agent (ADR-015, ADR-016):
// read from a proposal file, anchored in the open document, shown over their
// passages without changing the text, and decided one by one. Nothing is
// written for a proposal until a person accepts it; accepting writes the
// markup with the producer and the review named in @resp. Nothing here knows
// an edition: the actions and the declarations come from the caller.

import { Decoration, EditorView, StateEffect, StateField } from "../vendor/codemirror/codemirror.js";
import { findElement, readAttribute, referenceEnd, scan, textProblem } from "./lib/xmlscan.js";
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

/** A character of a word: a letter, digit or mark. */
const WORD = /^[\p{L}\p{N}\p{M}]$/u;
/** What joins two words into one when a letter follows it: hyphens and apostrophes, in their typographic forms too. */
const JOINER = /^[-\u2010\u2011\u00ad'\u2019\u02bc]$/u;
/** A character beside an edge that may begin or end markup or a reference, which only the scanner can place. */
const MARKUP = /^[<>&;]$/;

/** The character, a surrogate pair whole, at or before a position. @param {string} text @param {number} pos */
const characterAt = (text, pos) => String.fromCodePoint(/** @type {number} */ (text.codePointAt(pos)));
/** @param {string} text @param {number} pos */
const characterBefore = (text, pos) => {
  const low = text.charCodeAt(pos - 1);
  return characterAt(text, low >= 0xdc00 && low <= 0xdfff && pos >= 2 ? pos - 2 : pos - 1);
};

/**
 * The nearest character of character data beyond an edge, with the tokens of
 * the scanner skipped inside the element that holds the passage, or why there
 * is none: "edge" at the end of the text, "boundary" at the tag of that
 * element, at an empty element or a doctype, "unclear" inside a token, at a
 * bare "<" or ">", at a reference, in a CDATA section or where the scanner
 * stopped reading. `reach` is how far the walk read, exclusive: the far end of
 * what it stopped at, so an edit on this side of it can change the answer.
 * @param {import("./lib/xmlscan.js").Scan} s @param {number} at @param {"start" | "end"} side
 * @returns {{ c: string, at: number, reach: number } | { why: "edge" | "boundary" | "unclear", reach: number }}
 */
function beyond(s, at, side) {
  const text = s.text;
  const back = side === "start";
  let depth = 0;
  for (let pos = at; ; ) {
    const stop = (/** @type {"edge" | "boundary" | "unclear"} */ why, /** @type {number} */ reach) => ({ why, reach });
    const one = back ? pos - 1 : pos + 1;
    if (back ? pos === 0 : pos === text.length) return stop("edge", one);
    if (s.error && s.error.at <= pos) return stop("unclear", one);
    const inside = s.tokens.find((t) => t.from < pos && pos < t.to);
    if (inside) return stop("unclear", back ? inside.from : inside.to);
    const t = s.tokens.find((x) => (back ? x.to === pos : x.from === pos));
    if (t) {
      const far = back ? t.from : t.to;
      const opens = back ? t.kind === "end" : t.kind === "start";
      const closes = back ? t.kind === "start" : t.kind === "end";
      if (opens) depth++;
      else if (closes) {
        if (depth === 0) return stop("boundary", far);
        depth--;
      } else if (t.kind === "cdata") return stop("unclear", far);
      else if (t.kind !== "comment" && t.kind !== "pi") return stop("boundary", far);
      pos = far;
      continue;
    }
    const c = back ? characterBefore(text, pos) : characterAt(text, pos);
    // A markup character outside every token the scanner read is a tag being typed or one it could not read.
    if (c === "<" || c === ">") return stop("unclear", one);
    // A reference stands for a character nobody reads here, so it is not classified.
    if (!back && c === "&") return stop("unclear", Math.max(one, referenceEnd(text, pos).to));
    if (back && c === ";") {
      // A reference holds no "&" but its first character, so the last one before the ";" is the only one that can open it.
      const amp = text.lastIndexOf("&", pos - 2);
      if (amp >= 0 && referenceEnd(text, amp).to === pos) return stop("unclear", amp);
    }
    return { c, at: back ? pos - c.length : pos, reach: back ? pos - c.length : pos + c.length };
  }
}

/**
 * How far the judgement of an edge reads, exclusive: to the nearest character
 * beyond it, or beyond a hyphen or an apostrophe to the one after that, or to
 * whatever the walk stopped at.
 * @param {import("./lib/xmlscan.js").Scan} s @param {number} at @param {"start" | "end"} side
 */
function reachOf(s, at, side) {
  const next = beyond(s, at, side);
  if ("why" in next || !JOINER.test(next.c)) return next.reach;
  return beyond(s, side === "start" ? next.at : next.at + next.c.length, side).reach;
}

/**
 * The same as `reachOf` where the characters beside the edge are plain text,
 * read from the document without a scan, which typing elsewhere then never
 * needs; null where one of them may be markup or a reference, or the text
 * ends, so only the scanner can tell.
 * @param {import("../vendor/codemirror/codemirror.js").Text} doc @param {number} at @param {"start" | "end"} side
 */
function plainReach(doc, at, side) {
  let pos = at;
  for (let step = 0; step < 2; step++) {
    const near = side === "start" ? doc.sliceString(Math.max(0, pos - 2), pos) : doc.sliceString(pos, pos + 2);
    if (!near) return null;
    const c = side === "start" ? characterBefore(near, near.length) : characterAt(near, 0);
    if (MARKUP.test(c)) return null;
    pos = side === "start" ? pos - c.length : pos + c.length;
    if (!JOINER.test(c)) return pos;
  }
  return pos;
}

/**
 * Whether a proposal still stands at one edge after an edit there. The tag
 * rule comes first: a start tag opening exactly at its start or an end tag
 * closing exactly at its end means markup wraps the passage, and a neighbour
 * that cannot be classified withdraws it too. Then the passage may not have
 * become part of a word: its character at the edge and the nearest character
 * of character data beyond it, tags skipped, may not both be letters, digits
 * or marks, nor be joined by a hyphen or an apostrophe with a letter beyond.
 * @param {import("./lib/xmlscan.js").Scan} s the scan of the new text
 * @param {number} at the edge in the new text @param {"start" | "end"} side
 * @param {string} own the character of the passage at that edge
 */
function edgeHolds(s, at, side, own) {
  const next = beyond(s, at, side);
  if ("why" in next && next.why === "unclear") return false;
  const tag = s.tokens.find((t) => (side === "start" ? t.to === at : t.from === at));
  if (tag && (side === "start" ? tag.kind !== "end" : tag.kind !== "start")) return false;
  if ("why" in next || !WORD.test(own)) return true;
  if (WORD.test(next.c)) return false;
  if (!JOINER.test(next.c)) return true;
  const further = beyond(s, side === "start" ? next.at : next.at + next.c.length, side);
  if ("why" in further) return further.why !== "unclear";
  return !/^\p{L}$/u.test(further.c);
}

/**
 * The nearest character beyond an edge, with the one beyond it where it is a
 * hyphen or an apostrophe, or null where there is none: what `edgeHolds`
 * judges, to tell whether an edit changed it.
 * @param {import("./lib/xmlscan.js").Scan} s @param {number} at @param {"start" | "end"} side
 */
const neighbourAt = (s, at, side) => {
  const next = beyond(s, at, side);
  if ("why" in next) return null;
  if (!JOINER.test(next.c)) return next.c;
  const further = beyond(s, side === "start" ? next.at : next.at + next.c.length, side);
  return next.c + ("why" in further ? `[${further.why}]` : further.c);
};

/**
 * The pending proposals of the open document. Positions follow the edits. An
 * edit withdraws a proposal when it changes a character of its passage. An
 * edit at an edge, or behind the tags and the hyphen or apostrophe that stand
 * against it, is judged by `edgeHolds`, unless the nearest character beyond
 * the edge is the same as before it, as when an acceptance is undone. So
 * accepting a proposal leaves an adjacent one, tags or a letter written at an
 * edge by hand withdraw it, „Alle ersetzen“ on the spaces around it leaves it,
 * and „Graz“ turned into „Grazer“, „Nizza“ joined to a word through a tag, a
 * hyphen or an apostrophe withdraw it.
 */
export const proposalField = StateField.define({
  create: () => /** @type {Proposal[]} */ ([]),
  update(list, tr) {
    let next = list;
    if (tr.docChanged) {
      /** @type {import("./lib/xmlscan.js").Scan | null} */
      let after = null;
      /** @type {import("./lib/xmlscan.js").Scan | null} */
      let before = null;
      // Read and scanned only when an edit comes near an edge, which is rare while typing.
      const scanAfter = () => (after ??= scan(tr.newDoc.toString()));
      const scanBefore = () => (before ??= scan(tr.startState.doc.toString()));
      next = list.flatMap((p) => {
        let inside = false;
        tr.changes.iterChanges((fromA, toA) => {
          if (fromA < p.to && toA > p.from) inside = true;
        });
        if (inside) return [];
        const from = tr.changes.mapPos(p.from, 1);
        const to = tr.changes.mapPos(p.to, -1);
        // An edit is near an edge when it lies within what the judgement of that edge reads in the new text.
        /** @type {number | null} */
        let startReach = null;
        /** @type {number | null} */
        let endReach = null;
        let nearStart = false;
        let nearEnd = false;
        tr.changes.iterChanges((_fromA, _toA, fromB, toB) => {
          if (toB <= from && !nearStart) {
            startReach ??= plainReach(tr.newDoc, from, "start") ?? reachOf(scanAfter(), from, "start");
            if (toB > startReach) nearStart = true;
          }
          if (fromB >= to && !nearEnd) {
            endReach ??= plainReach(tr.newDoc, to, "end") ?? reachOf(scanAfter(), to, "end");
            if (fromB < endReach) nearEnd = true;
          }
        });
        const holds = (/** @type {number} */ at, /** @type {number} */ old, /** @type {"start" | "end"} */ side) => {
          const now = neighbourAt(scanAfter(), at, side);
          if (now !== null && now === neighbourAt(scanBefore(), old, side)) return true;
          return edgeHolds(scanAfter(), at, side, side === "start" ? characterAt(p.text, 0) : characterBefore(p.text, p.text.length));
        };
        if ((nearStart && !holds(from, p.from, "start")) || (nearEnd && !holds(to, p.to, "end"))) return [];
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
