// Proposals of an outside producer such as an LLM agent:
// read from a proposal file, anchored in the open document, shown over their
// passages without changing the text, and decided one by one. Nothing is
// written for a proposal until a person accepts it; accepting writes the
// markup with the producer and the review named in @resp. Nothing here knows
// an edition: the actions and the declarations come from the caller.

import { Decoration, EditorView, StateEffect, StateField } from "../vendor/codemirror/codemirror.js";
import { entryFor, wrapping } from "./actions.js";
import { findElement, readAttribute, referenceEnd, scan } from "./lib/xmlscan.js";
import { passageAt } from "./menu.js";
import { unreadable } from "./state.js";
import { t } from "./labels.js";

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
 * The index of the first token that starts at or after a position, by
 * bisection: the scanner reads its tokens in text order, none inside another.
 * @param {import("./lib/xmlscan.js").Token[]} tokens @param {number} pos
 */
function firstFrom(tokens, pos) {
  let lo = 0;
  let hi = tokens.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tokens[mid].from < pos) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * The token a position lies inside, and the one that ends at it (start side)
 * or begins at it (end side), each or undefined.
 * @param {import("./lib/xmlscan.js").Scan} s @param {number} pos @param {"start" | "end"} side
 */
function tokensAt(s, pos, side) {
  const i = firstFrom(s.tokens, pos);
  const before = s.tokens[i - 1];
  const inside = before && before.to > pos ? before : undefined;
  const touching = side === "start" ? (before?.to === pos ? before : undefined) : s.tokens[i]?.from === pos ? s.tokens[i] : undefined;
  return { inside, touching };
}

/**
 * The nearest character of character data beyond an edge, with the tokens of
 * the scanner skipped inside the element that holds the passage, or why there
 * is none: "edge" at the end of the text, "boundary" at the tag of that
 * element, at an empty element or a doctype, "unclear" inside a token, at a
 * bare "<" or ">", at a reference, in a CDATA section or where the scanner
 * stopped reading. `reach` is how far the walk read, exclusive: the far end of
 * what it stopped at, so an edit on this side of it can change the answer.
 * `cut` marks a walk that met the place where the scanner stopped.
 * @param {import("./lib/xmlscan.js").Scan} s @param {number} at @param {"start" | "end"} side
 * @returns {{ c: string, at: number, reach: number } | { why: "edge" | "boundary" | "unclear", reach: number, cut?: true }}
 */
function beyond(s, at, side) {
  const text = s.text;
  const back = side === "start";
  let depth = 0;
  for (let pos = at; ; ) {
    const stop = (/** @type {"edge" | "boundary" | "unclear"} */ why, /** @type {number} */ reach) => ({ why, reach });
    const one = back ? pos - 1 : pos + 1;
    if (back ? pos === 0 : pos === text.length) return stop("edge", one);
    if (s.error && s.error.at <= pos) return { why: "unclear", reach: one, cut: true };
    const { inside, touching: t } = tokensAt(s, pos, side);
    if (inside) return stop("unclear", back ? inside.from : inside.to);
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
 * What the judgement of one edge reads: the nearest character of character
 * data beyond it, with the one after it where it is a hyphen or an
 * apostrophe, or why there is none; whether a tag stands at the edge that
 * wraps the passage; and how far the walk read, `reach`, exclusive. `firm`
 * is false where the walk met the place where the scanner stopped, which an
 * edit anywhere before can move.
 * @typedef {{ c: string, further?: { c: string } | { why: string } } | { why: string }} Beside
 * @typedef {{ beside: Beside, wraps: boolean, reach: number, firm: boolean }} Edge
 */

/**
 * The edge read from the document without a scan, where the characters beside
 * it are plain text: no token begins with anything but "<" nor ends with
 * anything but ">", so none stands there. Null where one of them may be markup
 * or a reference, or the text ends, so only the scanner can tell.
 * @param {import("../vendor/codemirror/codemirror.js").Text} doc @param {number} at @param {"start" | "end"} side
 * @returns {Edge | null}
 */
function plainEdge(doc, at, side) {
  const chars = [];
  let pos = at;
  for (let step = 0; step < 2; step++) {
    const near = side === "start" ? doc.sliceString(Math.max(0, pos - 2), pos) : doc.sliceString(pos, pos + 2);
    if (!near) return null;
    const c = side === "start" ? characterBefore(near, near.length) : characterAt(near, 0);
    if (MARKUP.test(c)) return null;
    chars.push(c);
    pos = side === "start" ? pos - c.length : pos + c.length;
    if (!JOINER.test(c)) break;
  }
  const [c, after] = chars;
  return { beside: after === undefined ? { c } : { c, further: { c: after } }, wraps: false, reach: pos, firm: true };
}

/**
 * The edge as the judgement reads it, from the scan of the text, made once,
 * or, to tell only how far it reads, from the document where the characters
 * beside it are plain text. Judging needs the scan even then: where the
 * scanner stopped before the edge, the neighbour cannot be classified.
 * @param {import("../vendor/codemirror/codemirror.js").Text} doc @param {() => import("./lib/xmlscan.js").Scan} scanned
 * @param {number} at @param {"start" | "end"} side @param {boolean} judged
 * @returns {Edge}
 */
function measure(doc, scanned, at, side, judged) {
  const plain = judged ? null : plainEdge(doc, at, side);
  if (plain) return plain;
  const s = scanned();
  const tag = tokensAt(s, at, side).touching;
  // The tag rule: only a start tag after the passage or an end tag before it may stand at an edge.
  const wraps = !!tag && (side === "start" ? tag.kind !== "end" : tag.kind !== "start");
  const next = beyond(s, at, side);
  if ("why" in next || !JOINER.test(next.c)) return { beside: "why" in next ? { why: next.why } : { c: next.c }, wraps, reach: next.reach, firm: !("cut" in next) };
  const further = beyond(s, side === "start" ? next.at : next.at + next.c.length, side);
  return { beside: { c: next.c, further: "why" in further ? { why: further.why } : { c: further.c } }, wraps, reach: further.reach, firm: !("cut" in further) };
}

/**
 * Whether a proposal still stands at one edge after an edit there. The tag
 * rule comes first: a start tag opening exactly at its start or an end tag
 * closing exactly at its end means markup wraps the passage, and a neighbour
 * that cannot be classified withdraws it too. Then the passage may not have
 * become part of a word: its character at the edge and the nearest character
 * of character data beyond it, tags skipped, may not both be letters, digits
 * or marks, nor be joined by a hyphen or an apostrophe with a letter beyond.
 * @param {Edge} edge the edge in the new text @param {string} own the character of the passage at that edge
 */
function edgeHolds({ beside, wraps }, own) {
  if ("why" in beside && beside.why === "unclear") return false;
  if (wraps) return false;
  if ("why" in beside || !WORD.test(own)) return true;
  if (WORD.test(beside.c)) return false;
  if (!beside.further) return true;
  if ("why" in beside.further) return beside.further.why !== "unclear";
  return !/^\p{L}$/u.test(beside.further.c);
}

/**
 * What `edgeHolds` judges beyond an edge as one string, or null where there is
 * no character: to tell whether an edit changed it.
 * @param {Edge} edge
 */
const neighbour = ({ beside }) => {
  if ("why" in beside) return null;
  if (!beside.further) return beside.c;
  return beside.c + ("why" in beside.further ? `[${beside.further.why}]` : beside.further.c);
};

/** Characters whose insertion or removal can move where a token or reference begins or ends: those of "<", ">", "-->", "?>", "]]>", "&", ";", the brackets of a doctype and the quotes of an attribute value. */
const RETOKENISES = /[<>?\-[\]"'&;]/;

/**
 * What the judgement of each edge of a pending list read, in the text that
 * list belongs to, by index. Kept beside the list, which other parts read as
 * plain proposals, and valid for it alone, since every update makes a new one.
 * @type {WeakMap<Proposal[], { start: Edge, end: Edge }[]>}
 */
const measured = new WeakMap();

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
 *
 * Typing stays cheap with many proposals: what each edge read is kept, and an
 * edge is read again only where an edit lies within what it read, where the
 * scanner stopped in it, or where the edit can move tokens. The text is then
 * scanned at most once for all of them, and only where such an edge has
 * markup beside it or an edit comes near an edge and is judged.
 */
export const proposalField = StateField.define({
  create: () => /** @type {Proposal[]} */ ([]),
  update(list, tr) {
    let next = list;
    let edges = measured.get(list);
    /** @type {import("./lib/xmlscan.js").Scan | null} */
    let after = null;
    const scanned = () => (after ??= scan(tr.newDoc.toString()));
    if (tr.docChanged) {
      let retokenises = false;
      tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
        if (!retokenises) retokenises = RETOKENISES.test(inserted.toString()) || RETOKENISES.test(tr.startState.doc.sliceString(fromA, toA));
      });
      /** @type {Proposal[]} */
      const kept = [];
      /** @type {{ start: Edge, end: Edge }[]} */
      const keptEdges = [];
      list.forEach((p, i) => {
        let inside = false;
        tr.changes.iterChanges((fromA, toA) => {
          if (fromA < p.to && toA > p.from) inside = true;
        });
        if (inside) return;
        const from = tr.changes.mapPos(p.from, 1);
        const to = tr.changes.mapPos(p.to, -1);
        const was = edges?.[i];
        // An edge is read again where an edit may have changed what its judgement
        // reads: within it, before it where the scanner stopped in it, and
        // wherever the edit can move tokens, which also moves those behind the passage.
        let againStart = !was || retokenises;
        let againEnd = !was || retokenises;
        tr.changes.iterChanges((fromA, toA) => {
          if (toA <= p.from && (!was?.start.firm || toA > was.start.reach)) againStart = true;
          if (fromA >= p.to && (!was?.end.firm || fromA < was.end.reach)) againEnd = true;
        });
        // A kept reach is the position of the character the walk ended at, which an edit outside the walk only moves.
        let start = againStart ? measure(tr.newDoc, scanned, from, "start", false) : { ...was.start, reach: tr.changes.mapPos(was.start.reach, 1) };
        let end = againEnd ? measure(tr.newDoc, scanned, to, "end", false) : { ...was.end, reach: tr.changes.mapPos(was.end.reach, -1) };
        // An edit is near an edge when it lies within what the judgement of that edge reads in the new text.
        let nearStart = false;
        let nearEnd = false;
        if (againStart || againEnd) {
          tr.changes.iterChanges((fromA, toA, fromB, toB) => {
            if (againStart && toB <= from && (toB > start.reach || (was && toA > was.start.reach))) nearStart = true;
            if (againEnd && fromB >= to && (fromB < end.reach || (was && fromA < was.end.reach))) nearEnd = true;
          });
        }
        const holds = (/** @type {Edge} */ now, /** @type {Edge | undefined} */ before, /** @type {string} */ own) => {
          const beside = neighbour(now);
          if (beside !== null && before && beside === neighbour(before)) return true;
          return edgeHolds(now, own);
        };
        if (nearStart) start = measure(tr.newDoc, scanned, from, "start", true);
        if (nearEnd) end = measure(tr.newDoc, scanned, to, "end", true);
        if (nearStart && !holds(start, was?.start, characterAt(p.text, 0))) return;
        if (nearEnd && !holds(end, was?.end, characterBefore(p.text, p.text.length))) return;
        kept.push({ ...p, from, to });
        keptEdges.push({ start, end });
      });
      next = kept;
      edges = keptEdges;
    }
    for (const e of tr.effects) {
      if (e.is(setProposals)) {
        // A list of its own, so what is kept beside it belongs to this text alone.
        next = [.../** @type {Proposal[]} */ (e.value)];
        edges = next.map((p) => ({ start: measure(tr.newDoc, scanned, p.from, "start", false), end: measure(tr.newDoc, scanned, p.to, "end", false) }));
      }
      if (e.is(dropProposal)) {
        const keep = next.map((p) => p.id !== e.value);
        next = next.filter((_, i) => keep[i]);
        edges = edges?.filter((_, i) => keep[i]);
      }
    }
    if (next !== list && edges) measured.set(next, edges);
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
 * @typedef {(action: import("./actions.js").LoadedAction, attrs: Record<string, string>) => string} ValuesCheck
 *   why the values of a proposal cannot be written by its action, or "", by
 *   the rules the dialog holds to (valuesProblem in js/valueeditors.js)
 */

/**
 * Why a raw proposal cannot be used, or "". Its values pass the same rules
 * as values typed in the dialog, so a proposal writes nothing the dialog
 * would refuse.
 * @param {any} raw
 * @param {import("./actions.js").LoadedAction[]} actions
 * @param {ValuesCheck} [values]
 */
function refusal(raw, actions, values) {
  if (!raw || typeof raw !== "object") return t("proposals.noEntry");
  if (typeof raw.text !== "string" || !raw.text.trim()) return t("proposals.noText");
  const state = raw.verdict ?? raw.status;
  if (state !== undefined && !PENDING.has(state)) return t("proposals.state", { state });
  if ("reviewer" in raw || "review" in raw || "accepted" in raw) return t("proposals.holdsReview");
  const attrs = raw.attributes ?? {};
  if (typeof attrs !== "object" || Array.isArray(attrs)) return t("proposals.attributesUnreadable");
  for (const [name, value] of Object.entries(attrs)) {
    if (name === "resp") return t("proposals.resp");
    if (typeof value !== "string") return t("proposals.notText", { name });
  }
  const action = typeof raw.element === "string" ? entryFor(wrapping(actions), raw.element, attrs) : undefined;
  if (!action) return t("proposals.noAction", { element: String(raw.element) });
  if (values) return values(action, attrs);
  const unknown = Object.keys(attrs).find((name) => !(action.attributes ?? []).some((a) => a.name === name) && !Object.hasOwn(action.fixed ?? {}, name));
  return unknown ? t("proposals.foreignAttribute", { name: unknown, element: raw.element }) : "";
}

/**
 * Where a proposal stands in the text: at its offsets when the text there is
 * still the proposed one, else at the occurrence whose context matches best,
 * else at its numbered occurrence. A passage counts from the start tag of the
 * first body on, so a later text of a group and the back count as well. It
 * is placed where an action could wrap it as a selection, by the rule of
 * passages (passageAt), so its boundaries move over the tags of the elements
 * it would cut and the markup it holds is what the edition admits; one that
 * is no passage is not placed, and one the scanner cannot read up to gets the
 * reason instead.
 * @param {any} raw @param {string} text with line breaks as \n
 * @param {{ scanned: import("./lib/xmlscan.js").Scan, bodyFrom: number, unreadFrom: number, passage: import("./menu.js").PassageRules }} place
 *   the scan of `text`, where the first body's content starts (-1 without
 *   one), where reading stopped before it (-1 if it did not) and the rules of
 *   passages of the edition
 * @returns {{ from: number, to: number } | { why: string } | null}
 */
function anchor(raw, text, { scanned, bodyFrom, unreadFrom, passage }) {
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
  const p = passageAt(scanned, from, to, passage);
  return p.problem ? null : { from: p.from, to: p.to };
}

/**
 * Reads a proposal file for the open document.
 * @param {any} json the parsed file
 * @param {string} text the document with line breaks as \n, whose positions are the editor's
 * @param {{ documentId: string, actions: import("./actions.js").LoadedAction[], values?: ValuesCheck, passage?: import("./menu.js").PassageRules }} options
 *   `passage` the rules of passages as the action menu applies them, by default only the line-break element lb
 * @returns {{ placed: Proposal[], stale: { id: string, text: string }[], refused: { id: string, why: string }[], producer: string }}
 */
export function readProposals(json, text, { documentId, actions, values, passage = { only: ["lb"], blocks: [] } }) {
  if (!json || typeof json !== "object" || !Array.isArray(json.proposals)) throw new Error(t("proposals.notAFile"));
  if (json.document && documentId && json.document !== documentId) throw new Error(t("proposals.otherDocument", { document: json.document, opened: documentId }));
  const scanned = scan(text);
  const body = findElement(scanned, ["body"]);
  const place = { scanned, bodyFrom: body.element?.start.to ?? -1, unreadFrom: body.element ? -1 : body.at, passage };
  /** @type {Proposal[]} */
  const placed = [];
  const stale = [];
  const refused = [];
  for (const [i, raw] of json.proposals.entries()) {
    const id = String(raw?.id ?? `#${i + 1}`);
    if (raw?.verdict === "reject") continue;
    const why = refusal(raw, actions, values);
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
  if (!element) return { edits: [], reason: t("proposals.noTitleStmt") };
  if (element.end?.kind !== "end") return { edits: [], reason: t("proposals.emptyTitleStmt") };
  const end = element.end.from;
  const lineStart = text.lastIndexOf("\n", end) + 1;
  const indent = /^[ \t]*/.exec(text.slice(lineStart))?.[0] ?? "";
  const lines = missing.map((d) => `${indent}  ${d.xml}\n`).join("");
  if (/^[ \t]*$/.test(text.slice(lineStart, end))) return { edits: [{ from: lineStart, to: lineStart, insert: lines }], reason: "" };
  return { edits: [{ from: end, to: end, insert: `\n${lines}${indent}` }], reason: "" };
}
