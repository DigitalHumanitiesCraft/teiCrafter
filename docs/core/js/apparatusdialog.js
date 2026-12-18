// The dialog of a stand-off apparatus (TC-EDT-19): for the caret or the
// selection it lists every entry whose range covers it, with its type and
// texts, and creates, edits and deletes entries. The edits of the document
// and of the companion that holds the entries enter the editor as one
// transaction, so one undo takes them back together. Its findings go to the
// status area with those of the other checks.

import { covering, deleteEdits, findings, newEntryEdits, readApparatus, textEdit, typeLabel } from "./apparatus.js";
import { companionEdit, companionsOf } from "./companions.js";
import { APP_EDIT } from "./editor.js";
import { POINTING, rootOf } from "./includes.js";
import { t } from "./labels.js";
import { decodeValue } from "./lib/escape.js";
import { readTag, scan } from "./lib/xmlscan.js";
import { $, setStatus } from "./ui.js";

/** Decoded value of a named attribute on the start tag at `at`, or null. @param {string} text @param {number} at @param {string} name */
function tagAttr(text, at, name) {
  const attr = readTag(text, at).tag?.attributes.find((a) => a.name === name);
  return attr ? decodeValue(text.slice(attr.valueFrom, attr.valueTo)).trim() : null;
}

/**
 * Whether `source` holds a real (non-comment, non-CDATA, non-PI) `slot.in`
 * element containing a `slot.container` element for inline stand-off fallback.
 * @param {string | import("./lib/xmlscan.js").Scan} source
 * @param {{ in?: string | null, container: string }} slot
 */
export function hasInlineStandOff(source, slot) {
  if (!slot.in) return false;
  if (typeof source === "string" && (!source.includes(`<${slot.in}`) || !source.includes(`<${slot.container}`))) return false;
  const s = typeof source === "string" ? scan(source) : source;
  let depth = 0;
  for (const tok of s.tokens) {
    if (tok.kind === "start" && tok.name === slot.in) depth++;
    else if (tok.kind === "end" && tok.name === slot.in && depth > 0) depth--;
    else if (depth > 0 && (tok.kind === "start" || tok.kind === "empty") && tok.name === slot.container) return true;
  }
  return false;
}

/** Comment, CDATA, DOCTYPE and processing-instruction delimiters that can hide or reveal markup. */
const QUIET_DELIMITERS = /<!--|-->|<!\[CDATA\[|\]\]>|<!DOCTYPE|<\?|\?>/;

/**
 * Whether `pos` in `doc` lies inside an unclosed start or end tag whose name
 * is in `names`, scanning back up to `limit` characters while skipping `>`
 * inside quoted attribute values.
 * @param {{ sliceString(from: number, to: number): string }} doc
 * @param {number} pos @param {readonly string[]} names @param {number} [limit]
 */
function insideTagNamed(doc, pos, names, limit = 4096) {
  const scanLead = (/** @type {string} */ lead, /** @type {number} */ from) => {
    let quote = "";
    let openLt = -1;
    for (let i = from; i < lead.length; i++) {
      const ch = lead[i];
      if (quote) {
        if (ch === quote) quote = "";
      } else if (openLt >= 0) {
        if (ch === '"' || ch === "'") quote = ch;
        else if (ch === ">") openLt = -1;
      } else if (ch === "<") {
        openLt = i;
      }
    }
    return { openLt, quote };
  };
  const probe = Math.min(256, limit);
  let leadFrom = Math.max(0, pos - probe);
  let lead = doc.sliceString(leadFrom, pos);
  let firstLt = lead.lastIndexOf("<");
  let res = firstLt >= 0 ? scanLead(lead, firstLt) : { openLt: -1, quote: "" };
  if (leadFrom > 0 && probe < limit && (firstLt < 0 || res.quote)) {
    leadFrom = Math.max(0, pos - limit);
    lead = doc.sliceString(leadFrom, pos);
    res = scanLead(lead, 0);
  }
  const { openLt } = res;
  if (openLt < 0) return false;
  const start = lead.startsWith("</", openLt) ? openLt + 2 : openLt + 1;
  for (const name of names) {
    if (!name || !lead.startsWith(name, start)) continue;
    const next = lead[start + name.length];
    if (next === undefined || next === " " || next === "\t" || next === "\n" || next === "\r" || next === "/" || next === ">") return true;
  }
  return false;
}

/**
 * Checks whether `doc` contains all literal `needles` using bounded slices
 * so a multi-megabyte document is never materialized as one string.
 * @param {{ length: number, sliceString(from: number, to: number): string }} doc
 * @param {string[]} needles
 */
function docContainsAll(doc, needles) {
  const remaining = needles.filter(Boolean);
  if (!remaining.length) return true;
  const overlap = Math.max(...remaining.map((n) => n.length)) - 1;
  const chunk = 65536;
  const len = doc.length;
  for (let pos = 0; pos < len; pos += chunk) {
    const slice = doc.sliceString(pos, Math.min(len, pos + chunk + overlap));
    for (let i = remaining.length - 1; i >= 0; i--) {
      if (slice.includes(remaining[i])) remaining.splice(i, 1);
    }
    if (!remaining.length) return true;
  }
  return false;
}

/**
 * Extracts resolved anchor ranges and reports whether the underlying XML scans
 * succeeded so callers know if incremental offset mapping is sound.
 * @param {Pick<import("./apparatus.js").Slot, "container" | "entry" | "from" | "to" | "anchor">} slot
 * @param {() => string} readDoc @param {string} entriesText
 * @param {import("./lib/xmlscan.js").Scan | null} [docScan]
 * @returns {{ ranges: { from: number, to: number, start: string, end: string }[], mappable: boolean }}
 */
function scanCoverRangesWithStatus(slot, readDoc, entriesText, docScan = null) {
  if (!entriesText.includes(`<${slot.container}`) || !entriesText.includes(`<${slot.entry}`)) return { ranges: [], mappable: true };
  const e = docScan && docScan.text === entriesText ? docScan : scan(entriesText);
  if (e.error) return { ranges: [], mappable: false };
  /** @type {{ start: string, end: string }[]} */
  const pairs = [];
  /** @type {{ name: string, isContainer: boolean }[]} */
  const stack = [];
  let containers = 0;
  for (const tok of e.tokens) {
    if (tok.kind === "end") {
      const open = stack.pop();
      if (!open || open.name !== tok.name) return { ranges: [], mappable: false };
      continue;
    }
    if (tok.kind !== "start" && tok.kind !== "empty") continue;
    const parent = stack.at(-1);
    const isContainer = tok.name === slot.container;
    if (isContainer) {
      containers++;
      if (containers > 1) return { ranges: [], mappable: false };
    } else if (tok.name === slot.entry && parent?.isContainer) {
      const start = tagAttr(entriesText, tok.from, slot.from);
      const end = tagAttr(entriesText, tok.from, slot.to);
      if (start?.startsWith("#") && end?.startsWith("#")) pairs.push({ start, end });
    }
    if (tok.kind === "start") stack.push({ name: tok.name, isContainer });
  }
  if (!pairs.length) return { ranges: [], mappable: true };
  const docText = readDoc();
  const same = entriesText === docText;
  const d = same ? e : (docScan ?? scan(docText));
  if (d.error) return { ranges: [], mappable: false };
  /** @type {Map<string, { from: number, to: number } | null>} */
  const anchors = new Map();
  for (let i = 0; i < d.tokens.length; i++) {
    const tok = d.tokens[i];
    if (tok.name !== slot.anchor || (tok.kind !== "start" && tok.kind !== "empty")) continue;
    const id = tagAttr(docText, tok.from, "xml:id");
    if (!id) continue;
    const next = d.tokens[i + 1];
    const pair = tok.kind === "start" && next?.kind === "end" && next.name === tok.name && next.from === tok.to;
    anchors.set(id, anchors.has(id) ? null : { from: tok.from, to: pair ? next.to : tok.to });
  }
  /** @type {{ from: number, to: number, start: string, end: string }[]} */
  const ranges = [];
  for (const p of pairs) {
    const a = anchors.get(p.start.slice(1));
    const b = anchors.get(p.end.slice(1));
    if (a && b && a.from <= b.from) ranges.push({ from: a.from, to: b.to, start: p.start, end: p.end });
  }
  return { ranges, mappable: true };
}

/**
 * Extracts resolved anchor ranges for apparatus entries using the comment-,
 * CDATA- and PI-aware XML scanner, matching `readApparatus` without building
 * the full dialog model.
 * @param {Pick<import("./apparatus.js").Slot, "container" | "entry" | "from" | "to" | "anchor">} slot
 * @param {string} docText @param {string} entriesText
 * @param {import("./lib/xmlscan.js").Scan | null} [docScan]
 * @returns {{ from: number, to: number, start: string, end: string }[]}
 */
export function scanCoverRanges(slot, docText, entriesText, docScan = null) {
  return scanCoverRangesWithStatus(slot, () => docText, entriesText, docScan).ranges;
}

/** The identifiers a text declares, as the display reads them; a reader that only feeds a finding stays tolerant. @param {string} text */
const declaredIds = (text) => new Set([...text.matchAll(/\bxml:id\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/g)].map((m) => (m[1] ?? m[2]).trim()));

/**
 * @param {{
 *   slot: import("./apparatus.js").Slot,
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   shown: (s: import("./lib/xmlscan.js").Scan) => { from: number, to: number } | { why: string },
 *   name: () => string,
 *   report: (state: "ok" | "error" | "", message: string) => void,
 *   reading: boolean,
 * }} options `shown` bounds the part of the document the text view shows,
 *   `name` gives the file name of the document, and the reading version
 *   shows the entries and changes none
 */
export function createApparatusDialog({ slot, editor, shown, name, report, reading }) {
  const dialog = /** @type {HTMLDialogElement} */ ($("apparatus-dialog"));
  const form = /** @type {HTMLFormElement} */ ($("apparatus-form"));
  const button = $("apparatus-button");
  const list = $("apparatus-list");
  const fields = $("apparatus-fields");
  const status = $("apparatus-status");
  const apply = $("apparatus-apply");
  $("apparatus-label").textContent = slot.label;
  button.hidden = false;
  apply.hidden = reading;
  // The reasons of the editor name what is missing, as the other dialogs do, so the browser does not stop the form first.
  form.noValidate = true;
  $("apparatus-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    form.onsubmit = null;
    list.replaceChildren();
    fields.replaceChildren();
    editor.focus();
  });

  /** The root of each companion by its text, so a large facsimile is not scanned again on every finding. @type {WeakMap<object, string>} */
  const roots = new WeakMap();
  /** @param {import("./companions.js").Companion} c */
  const rootOfCompanion = (c) => {
    let root = roots.get(c.doc);
    if (root === undefined) roots.set(c.doc, (root = rootOf(c.doc.toString())));
    return root;
  };

  /**
   * Cached presence of an inline `<standOff>` holding `<slot.container>` for
   * the current document, updated incrementally on edits so keystrokes never
   * materialize a large document when no companion and no inline stand-off exist.
   * When `uncertain` is true (a parse error stopped `scan()` before reaching
   * `<standOff>`), any subsequent edit re-checks rather than staying stale.
   * @type {{ doc: any, present: boolean, uncertain: boolean } | null}
   */
  let inlineState = null;

  /** @param {any} doc @returns {{ present: boolean, uncertain: boolean }} */
  function detectInline(doc) {
    if (slot.in !== "standOff") return { present: false, uncertain: false };
    if (!docContainsAll(doc, [`<${slot.in}`, `<${slot.container}`])) return { present: false, uncertain: false };
    const s = scan(doc.toString());
    const present = hasInlineStandOff(s, slot);
    return { present, uncertain: !present && !!s.error };
  }

  /** @param {any} doc */
  function isInlinePresent(doc) {
    if (slot.in !== "standOff") return false;
    if (inlineState && inlineState.doc === doc) return inlineState.present;
    const { present, uncertain } = detectInline(doc);
    inlineState = { doc, present, uncertain };
    return present;
  }

  /** The document, the file of the entries and the companion that holds them, as `state` holds them. @param {import("../vendor/codemirror/codemirror.js").EditorState} [state] */
  function source(state = editor.state) {
    if (!slot.in) {
      const doc = state.doc.toString();
      return { state, doc, entries: doc, missing: "", companion: null, nl: "\n", file: name() };
    }
    const found = companionsOf(state).filter((c) => rootOfCompanion(c) === slot.in);
    if (found.length === 1) {
      const [companion] = found;
      return { state, doc: state.doc.toString(), entries: companion.doc.toString(), missing: "", companion, nl: companion.separator, file: companion.name };
    }
    if (found.length === 0 && isInlinePresent(state.doc)) {
      const doc = state.doc.toString();
      return { state, doc, entries: doc, missing: "", companion: null, nl: "\n", file: name() };
    }
    return { state, doc: "", entries: null, missing: t(found.length ? "apparatus.severalFiles" : "apparatus.noFile", { root: slot.in }), companion: null, nl: "\n", file: "" };
  }

  /** Whether two (doc, companions) snapshots hold the same document and companion texts. @param {any} docA @param {readonly import("./companions.js").Companion[]} x @param {any} docB @param {readonly import("./companions.js").Companion[]} y */
  const sameSnapshot = (docA, x, docB, y) => docA === docB && x.length === y.length && x.every((c, i) => c.doc === y[i].doc);

  /** Whether two states hold the same document and companions; the list of companions is a new value after any edit of one. @param {import("../vendor/codemirror/codemirror.js").EditorState} a @param {import("../vendor/codemirror/codemirror.js").EditorState} b */
  const sameFiles = (a, b) => sameSnapshot(a.doc, companionsOf(a), b.doc, companionsOf(b));

  /** @type {{ doc: any, companions: readonly import("./companions.js").Companion[], model: import("./apparatus.js").Model, src: ReturnType<typeof source>, findings: { message: string, line: number, column: number }[] | null } | null} */
  let memo = null;
  /** The apparatus as `state` holds it, read again only when the document or a companion changed. @param {import("../vendor/codemirror/codemirror.js").EditorState} [state] */
  function current(state = editor.state) {
    const companions = companionsOf(state);
    if (memo && sameSnapshot(memo.doc, memo.companions, state.doc, companions)) return memo;
    const src = source(state);
    const model = src.entries === null
      ? /** @type {import("./apparatus.js").Model} */ ({ problem: src.missing, scan: { tokens: [], error: null }, same: false, file: "", anchors: new Map(), form: "empty", container: null, entries: [] })
      : readApparatus(slot, src.doc, src.entries, src.missing);
    const next = { doc: state.doc, companions, model, src, findings: null };
    memo = next;
    return next;
  }

  /**
   * Lightweight cached anchor ranges for coveringAnchors(), keyed by
   * (doc, companions) so caret moves, scrolling and non-anchor edits never run
   * a full XML scan.
   * @type {{ doc: any, companions: readonly import("./companions.js").Companion[], ranges: { from: number, to: number, start: string, end: string }[], fromCompanion: boolean, mappable: boolean } | null}
   */
  let coverMemo = null;
  /** @param {import("../vendor/codemirror/codemirror.js").EditorState} state */
  function coverRanges(state) {
    const companions = companionsOf(state);
    if (coverMemo && sameSnapshot(coverMemo.doc, coverMemo.companions, state.doc, companions)) return coverMemo.ranges;
    if (memo && sameSnapshot(memo.doc, memo.companions, state.doc, companions)) {
      const ranges = memo.model.problem
        ? []
        : memo.model.entries.flatMap((e) => (e.range && e.start && e.end ? [{ from: e.range.from, to: e.range.to, start: e.start, end: e.end }] : []));
      coverMemo = { doc: state.doc, companions, ranges, fromCompanion: !!memo.src.companion, mappable: !memo.model.problem };
      return ranges;
    }
    /** @type {string | null} */
    let entriesText = null;
    /** @type {string | null} */
    let docText = null;
    /** @type {import("./lib/xmlscan.js").Scan | null} */
    let docScan = null;
    let fromCompanion = false;
    const readDoc = () => (docText ??= state.doc.toString());
    if (!slot.in) {
      entriesText = readDoc();
    } else {
      const found = companions.filter((c) => rootOfCompanion(c) === slot.in);
      if (found.length === 1) {
        entriesText = found[0].doc.toString();
        fromCompanion = true;
      } else if (found.length === 0 && isInlinePresent(state.doc)) {
        const text = readDoc();
        docScan = scan(text);
        if (hasInlineStandOff(docScan, slot)) entriesText = text;
      }
    }
    const result = entriesText !== null ? scanCoverRangesWithStatus(slot, readDoc, entriesText, docScan) : { ranges: [], mappable: false };
    coverMemo = { doc: state.doc, companions, ranges: result.ranges, fromCompanion, mappable: result.mappable };
    return result.ranges;
  }

  /** @type {{ doc: any, companions: readonly import("./companions.js").Companion[], items: { message: string, line: number, column: number }[] } | null} */
  let findingsMemo = null;

  /** Resets document-scoped caches when a new document opens. @param {any} doc */
  function onOpen(doc) {
    memo = null;
    coverMemo = null;
    findingsMemo = null;
    if (slot.in !== "standOff") {
      inlineState = { doc, present: false, uncertain: false };
    } else if (inlineState?.doc !== doc) {
      const { present, uncertain } = detectInline(doc);
      inlineState = { doc, present, uncertain };
    }
  }

  /**
   * Advances `inlineState`, `coverMemo` and `findingsMemo` in O(edit + ranges)
   * when a prose edit touches no stand-off, apparatus or anchor markup.
   * @param {any} changes @param {any} beforeDoc @param {any} doc
   */
  function onChange(changes, beforeDoc, doc) {
    if (!changes || beforeDoc === doc) return;
    const needInline = slot.in === "standOff" && inlineState?.doc === beforeDoc;
    const needCover = !!(coverMemo && coverMemo.doc === beforeDoc && coverMemo.mappable);
    const needFindings = !!(findingsMemo && findingsMemo.doc === beforeDoc);
    if (!needCover && coverMemo && coverMemo.doc === beforeDoc) coverMemo = null;
    if (!needInline && !needCover && !needFindings) return;
    const inlineMargin = Math.max((slot.in?.length ?? 0) + 2, slot.container.length + 2, slot.entry.length + 2, 10);
    const anchorOpen = `<${slot.anchor}`;
    const anchorClose = `</${slot.anchor}`;
    const coverMargin = Math.max(anchorClose.length, inlineMargin);
    const inlineTags = [/** @type {string} */ (slot.in), slot.container, slot.entry].filter(Boolean);
    const anchorTags = [slot.anchor, ...inlineTags];
    let inlineDirty = !!(needInline && inlineState?.uncertain);
    let coverDirty = false;
    let findingsDirty = false;
    changes.iterChangedRanges((/** @type {number} */ fromA, /** @type {number} */ toA, /** @type {number} */ fromB, /** @type {number} */ toB) => {
      if (toA - fromA > 4096 || toB - fromB > 4096) {
        inlineDirty = true;
        coverDirty = true;
        findingsDirty = true;
        return;
      }
      /** @type {boolean | null} */
      let inBeforeInline = null;
      /** @type {boolean | null} */
      let inAfterInline = null;
      const beforeInAnchor = () => (inBeforeInline ??= insideTagNamed(beforeDoc, fromA, anchorTags));
      const afterInAnchor = () => (inAfterInline ??= insideTagNamed(doc, fromB, anchorTags));
      if (needInline && !inlineDirty) {
        const before = beforeDoc.sliceString(Math.max(0, fromA - inlineMargin), Math.min(beforeDoc.length, toA + inlineMargin));
        const after = doc.sliceString(Math.max(0, fromB - inlineMargin), Math.min(doc.length, toB + inlineMargin));
        if (
          before.includes(/** @type {string} */ (slot.in)) || after.includes(/** @type {string} */ (slot.in)) ||
          before.includes(slot.container) || after.includes(slot.container) ||
          QUIET_DELIMITERS.test(before) || QUIET_DELIMITERS.test(after) ||
          (beforeInAnchor() && insideTagNamed(beforeDoc, fromA, inlineTags)) ||
          (afterInAnchor() && insideTagNamed(doc, fromB, inlineTags))
        ) {
          inlineDirty = true;
        }
      }
      if ((needCover || needFindings) && (!coverDirty || !findingsDirty)) {
        const removed = beforeDoc.sliceString(fromA, toA);
        const inserted = doc.sliceString(fromB, toB);
        const before = beforeDoc.sliceString(Math.max(0, fromA - coverMargin), Math.min(beforeDoc.length, toA + coverMargin));
        const after = doc.sliceString(Math.max(0, fromB - coverMargin), Math.min(doc.length, toB + coverMargin));
        const touchesMarkup =
          removed.includes("<") || inserted.includes("<") ||
          removed.includes(">") || inserted.includes(">") ||
          removed.includes("#") || inserted.includes("#") ||
          before.includes(anchorOpen) || after.includes(anchorOpen) ||
          before.includes(anchorClose) || after.includes(anchorClose) ||
          before.includes("xml:id") || after.includes("xml:id") ||
          (!!slot.in && (before.includes(slot.in) || after.includes(slot.in))) ||
          before.includes(slot.container) || after.includes(slot.container) ||
          before.includes(slot.entry) || after.includes(slot.entry) ||
          QUIET_DELIMITERS.test(before) || QUIET_DELIMITERS.test(after) ||
          beforeInAnchor() || afterInAnchor();
        if (touchesMarkup) {
          coverDirty = true;
          findingsDirty = true;
        }
      }
    });
    if (needInline) {
      inlineState = inlineDirty ? null : { doc, present: /** @type {{ doc: any, present: boolean, uncertain: boolean }} */ (inlineState).present, uncertain: false };
    }
    if (needCover) {
      if (coverDirty) {
        coverMemo = null;
      } else {
        const prev = /** @type {NonNullable<typeof coverMemo>} */ (coverMemo);
        coverMemo = {
          doc,
          companions: prev.companions,
          ranges: prev.ranges.map((r) => ({ ...r, from: changes.mapPos(r.from, 1), to: changes.mapPos(r.to, -1) })),
          fromCompanion: prev.fromCompanion,
          mappable: true,
        };
      }
    }
    if (needFindings) {
      if (findingsDirty) {
        findingsMemo = null;
      } else {
        const prev = /** @type {NonNullable<typeof findingsMemo>} */ (findingsMemo);
        findingsMemo = { doc, companions: prev.companions, items: prev.items };
      }
    }
  }

  /**
   * Applies edits of the document and of the companion of the entries as one
   * transaction, refused when either changed since they were planned.
   * @param {ReturnType<typeof source>} src @param {{ text: { from: number, to: number, insert: string }[], entries: { from: number, to: number, insert: string }[], caret?: number }} edits
   */
  function write(src, edits) {
    if (!sameFiles(src.state, editor.state)) throw new Error(t("apparatus.changed"));
    const effects = src.companion && edits.entries.length ? [companionEdit(src.companion, edits.entries)] : [];
    const changes = editor.state.changes(edits.text);
    editor.dispatch({ changes, effects, userEvent: APP_EDIT, ...(edits.caret === undefined ? {} : { selection: { anchor: changes.mapPos(edits.caret, 1) } }) });
  }

  /** A labelled field of the form. @param {string} label @param {HTMLElement} control */
  const field = (label, control) => {
    const wrap = Object.assign(document.createElement("label"), { className: "field" });
    wrap.append(Object.assign(document.createElement("span"), { className: "field-label", textContent: label }), control);
    return wrap;
  };
  const textarea = (/** @type {import("./apparatus.js").TextField} */ f) => {
    const area = Object.assign(document.createElement("textarea"), { rows: 3, required: !!f.required });
    if (f.attribute === "xml:lang" && f.value) area.lang = f.value;
    return area;
  };

  /** Builds the form of a new entry: the type from the list and one field per text. */
  function newEntryForm() {
    /** @type {HTMLSelectElement | null} */
    let select = null;
    const controls = [];
    if (slot.type) {
      select = document.createElement("select");
      select.required = true;
      select.add(new Option(t("apparatus.chooseType"), ""));
      for (const v of slot.type.values) if (v.offered) select.add(new Option(v.label, v.value));
      controls.push(field(t("apparatus.type"), select));
    }
    const areas = slot.texts.map((f) => textarea(f));
    controls.push(...slot.texts.map((f, i) => field(f.label, areas[i])));
    fields.replaceChildren(...controls);
    return { select, areas };
  }

  button.addEventListener("click", () => {
    const { model, src } = current();
    const { from, to, text } = editor.selection();
    const quote = text.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    $("apparatus-title").textContent = quote ? t("apparatus.title", { label: slot.label, quote: quote.length > 60 ? `${quote.slice(0, 59)}…` : quote }) : slot.label;
    list.replaceChildren();
    setStatus(status, model.problem ? "error" : "", model.problem || (reading ? t("apparatus.readOnly") : ""));
    const items = model.problem ? [] : covering(model, slot, from, to);
    let form0 = reading || model.problem ? null : newEntryForm();
    if (!form0) fields.replaceChildren();
    apply.textContent = t("apparatus.add");
    apply.disabled = !!model.problem;
    /** @type {{ field: import("./apparatus.js").Field, area: HTMLTextAreaElement } | null} */
    let editing = null;

    for (const item of items) {
      const article = document.createElement("article");
      const head = document.createElement("strong");
      head.textContent = item.entry.type ? typeLabel(slot, item.entry.type) : slot.type ? t("apparatus.withoutType") : "";
      if (head.textContent) article.append(head);
      item.texts.forEach((f, i) => {
        if (!f.shown) return;
        const p = document.createElement("p");
        const spec = slot.texts[i];
        if (spec?.attribute === "xml:lang" && spec.value) p.lang = spec.value;
        p.append(Object.assign(document.createElement("span"), { className: "apparatus-note", textContent: `${f.label}: ` }), f.shown);
        article.append(p);
      });
      if (item.entry.same) article.append(Object.assign(document.createElement("p"), { className: "apparatus-note", textContent: t("apparatus.sharedFrom", { attribute: slot.sameAs ?? "" }) }));
      if (item.sharedBy.length) article.append(Object.assign(document.createElement("p"), { className: "apparatus-note", textContent: t("apparatus.sharedBy", { count: item.sharedBy.length, attribute: slot.sameAs ?? "" }) }));
      if (!reading) {
        const actions = Object.assign(document.createElement("div"), { className: "apparatus-actions" });
        item.texts.forEach((f) => {
          if (!f.span) return;
          const edit = Object.assign(document.createElement("button"), { type: "button", className: "link-button", textContent: t("apparatus.edit", { label: f.label }) });
          edit.addEventListener("click", () => {
            if (form0 && (form0.select?.value || form0.areas.some((a) => a.value))) return setStatus(status, "error", t("apparatus.finishFirst"));
            const area = textarea({ label: f.label, required: f.required });
            area.value = f.value;
            fields.replaceChildren(field(f.label, area));
            form0 = null;
            editing = { field: f, area };
            for (const b of list.querySelectorAll("button")) /** @type {HTMLButtonElement} */ (b).disabled = true;
            apply.textContent = t("apparatus.applyText");
            setStatus(status, "", t("apparatus.editing", { label: f.label }));
            area.focus();
          });
          actions.append(edit);
        });
        const remove = Object.assign(document.createElement("button"), { type: "button", className: "link-button", textContent: t("apparatus.delete") });
        remove.addEventListener("click", () => {
          try {
            write(src, deleteEdits(model, slot, item.entry, [src.doc, ...companionsOf(src.state).map((c) => c.doc.toString())]));
            dialog.close();
            report("ok", t("apparatus.deleted"));
          } catch (err) {
            setStatus(status, "error", err instanceof Error ? err.message : String(err));
          }
        });
        actions.append(remove);
        article.append(actions);
      }
      list.append(article);
    }
    if (!items.length && !model.problem) list.append(Object.assign(document.createElement("p"), { textContent: t("apparatus.none") }));

    form.onsubmit = (event) => {
      event.preventDefault();
      try {
        if (editing) {
          write(src, { text: model.same ? textEdit(model, editing.field, editing.area.value, src.nl) : [], entries: model.same ? [] : textEdit(model, editing.field, editing.area.value, src.nl) });
          dialog.close();
          report("ok", t("apparatus.edited"));
          return;
        }
        if (!form0) return;
        const files = [src.doc, ...companionsOf(src.state).map((c) => c.doc.toString())];
        const edits = newEntryEdits(model, slot, {
          from,
          to,
          type: form0.select?.value ?? "",
          texts: form0.areas.map((a) => a.value),
          key: crypto.randomUUID(),
          taken: (id) => files.some((f) => f.includes(id)),
          shown,
          nl: src.nl,
        });
        write(src, edits);
        dialog.close();
        report("ok", t("apparatus.added"));
      } catch (err) {
        setStatus(status, "error", err instanceof Error ? err.message : String(err));
      }
    };
    dialog.showModal();
    // The heading takes the focus, so that Enter on opening deletes nothing.
    $("apparatus-title").focus();
  });

  return {
    onOpen,
    onChange,
    /** Anchor xml:ids of apparatus entries covering `pos` in `state`, so folded XML attributes stay visible around the caret. */
    coveringAnchors(state, pos) {
      return coverRanges(state)
        .filter((r) => r.from <= pos && pos <= r.to)
        .flatMap((r) => [r.start, r.end]);
    },
    /** The findings of the apparatus for the status area, without a line to jump to. */
    findings() {
      const state = editor.state;
      const companions = companionsOf(state);
      if (findingsMemo && sameSnapshot(findingsMemo.doc, findingsMemo.companions, state.doc, companions)) return findingsMemo.items;
      const memoized = current(state);
      if (memoized.findings) {
        findingsMemo = { doc: state.doc, companions, items: memoized.findings };
        return memoized.findings;
      }
      const { model, src } = memoized;
      // A missing companion is said when the document opens, and an unreadable file by the checks of the files; what only the apparatus knows is said here.
      const own = [t("apparatus.notUnique", { container: slot.container }), t("apparatus.severalFiles", { root: slot.in ?? "" })];
      if (model.problem) {
        const items = own.includes(model.problem) ? [{ message: `${slot.label}: ${model.problem}`, line: 0, column: 0 }] : [];
        findingsMemo = { doc: state.doc, companions, items };
        return (memoized.findings = items);
      }
      // A pointer of a companion in an attribute the check of the files reads, and that names nothing in any file, is reported there.
      const declared = slot.in ? new Set([src.doc, ...companionsOf(src.state).map((c) => c.doc.toString())].flatMap((text) => [...declaredIds(text)])) : null;
      const local = (/** @type {string} */ name) => name.slice(name.indexOf(":") + 1);
      const elsewhere = declared ? (/** @type {string} */ id, /** @type {string} */ attribute) => !declared.has(id) && POINTING.has(local(attribute)) : undefined;
      const items = findings(model, slot, src.file, elsewhere).map((f) => ({ message: f.message, line: 0, column: 0 }));
      findingsMemo = { doc: state.doc, companions, items };
      return (memoized.findings = items);
    },
  };
}
