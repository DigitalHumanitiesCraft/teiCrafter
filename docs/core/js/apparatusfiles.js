// The files of a stand-off apparatus (TC-EDT-19) as the editor holds them: it
// reads the entries, creates, edits and deletes them, and gives their
// findings to the status area with those of the other checks. The edits of the
// document and of the companion that holds the entries enter the editor as
// one transaction, so one undo takes them back together. The comment field
// (js/commentfield.js) shows them.

import { covering, deleteEdits, findings, newEntryEdits, orphanAnchors, readApparatus, textEdit, wantedTexts } from "./apparatus.js";
import { addedText, changedType, entryKey } from "./comments.js";
import { companionEdit, companionsOf, pointedOf } from "./companions.js";
import { APP_EDIT } from "./editor.js";
import { POINTING, rootOf } from "./includes.js";
import { list as joined, t } from "./labels.js";
import { pointedIds } from "./tei.js";
import { decodeValue } from "./lib/escape.js";
import { keepsReferences, openTagAt, QUIET_DELIMITERS, readTag, scan, startsTagName } from "./lib/xmlscan.js";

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

/**
 * Whether `pos` in `doc` lies inside an unclosed start or end tag whose name
 * is in `names`, scanning back up to `limit` characters while skipping `>`
 * inside quoted attribute values.
 * @param {{ sliceString(from: number, to: number): string }} doc
 * @param {number} pos @param {readonly string[]} names @param {number} [limit]
 */
function insideTagNamed(doc, pos, names, limit = 4096) {
  const head = openTagAt(doc, pos, limit);
  return !!head && names.some((name) => startsTagName(head, name));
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
 * the full model.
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
 * }} options `shown` bounds the part of the document the text view shows, and
 *   `name` gives the file name of the document
 */
export function createApparatusFiles({ slot, editor, shown, name }) {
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

  /** The companion that holds the entries, null where the document holds them, or in `missing` why neither does. @param {import("../vendor/codemirror/codemirror.js").EditorState} state @returns {{ companion: import("./companions.js").Companion | null, missing: string }} */
  function holder(state) {
    if (!slot.in) return { companion: null, missing: "" };
    const found = companionsOf(state).filter((c) => rootOfCompanion(c) === slot.in);
    if (found.length === 1) return { companion: found[0], missing: "" };
    if (found.length === 0 && isInlinePresent(state.doc)) return { companion: null, missing: "" };
    return { companion: null, missing: t(found.length ? "apparatus.severalFiles" : "apparatus.noFile", { root: slot.in }) };
  }

  /** The document, the file of the entries and the companion that holds them, as `state` holds them. @param {import("../vendor/codemirror/codemirror.js").EditorState} [state] */
  function source(state = editor.state) {
    const { companion, missing } = holder(state);
    if (missing) return { state, doc: "", entries: null, missing, companion, nl: "\n", file: "" };
    const doc = state.doc.toString();
    return companion
      ? { state, doc, entries: companion.doc.toString(), missing, companion, nl: companion.separator, file: companion.name }
      : { state, doc, entries: doc, missing, companion, nl: "\n", file: name() };
  }

  /** Whether two (doc, companions) snapshots hold the same document and companion texts. @param {any} docA @param {readonly import("./companions.js").Companion[]} x @param {any} docB @param {readonly import("./companions.js").Companion[]} y */
  const sameSnapshot = (docA, x, docB, y) => docA === docB && x.length === y.length && x.every((c, i) => c.doc === y[i].doc);

  /** Whether two states hold the same document and companions; the list of companions is a new value after any edit of one. @param {import("../vendor/codemirror/codemirror.js").EditorState} a @param {import("../vendor/codemirror/codemirror.js").EditorState} b */
  const sameFiles = (a, b) => sameSnapshot(a.doc, companionsOf(a), b.doc, companionsOf(b));

  /** @type {{ doc: any, companions: readonly import("./companions.js").Companion[], model: import("./apparatus.js").Model, src: ReturnType<typeof source>, findings: Item[] | null } | null} */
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
   * a full XML scan. `said` keeps the words of entries already asked for by
   * the ranges over their place, while the entries stand in a companion.
   * @type {{ doc: any, companions: readonly import("./companions.js").Companion[], ranges: { from: number, to: number, start: string, end: string }[], fromCompanion: boolean, mappable: boolean, said: Map<string, string> } | null}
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
      coverMemo = { doc: state.doc, companions, ranges, fromCompanion: !!memo.src.companion, mappable: !memo.model.problem, said: new Map() };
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
    coverMemo = { doc: state.doc, companions, ranges: result.ranges, fromCompanion, mappable: result.mappable, said: new Map() };
    return result.ranges;
  }

  /**
   * A finding of the apparatus; `at` is the position in the document of one
   * that stands in it, which follows the edits before it. One about an entry
   * of the document names its line in the message (`inLine`) and has no place
   * to jump to.
   * @typedef {{ message: string, line: number, column: number, severity?: string, at?: number, inLine?: (line: number) => string }} Item
   */
  /** @param {Item[]} items the findings with their lines in the document as it stands */
  const placed = (items) => {
    const inText = items.filter((item) => item.at !== undefined);
    if (!inText.length) return items;
    const places = editor.placesOf(inText.map((item) => /** @type {number} */ (item.at)))[Symbol.iterator]();
    return items.map((item) => {
      if (item.at === undefined) return item;
      const place = places.next().value;
      return item.inLine ? { ...item, message: item.inLine(place.line) } : { ...item, ...place };
    });
  };

  /** The identifiers the files of a source point to. @param {ReturnType<typeof source>} src */
  const pointedIn = (src) => {
    const all = pointedIds(src.doc);
    for (const c of companionsOf(src.state)) for (const id of pointedOf(c)) all.add(id);
    return all;
  };

  /** @type {{ doc: any, companions: readonly import("./companions.js").Companion[], items: Item[], wanted: { from: number, to: number }[] } | null} */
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
        // In text, and in a value that holds no identifier and no pointer, an edit changes neither anchors nor entries, whatever stands beside it.
        const plain = !beforeInAnchor() && !afterInAnchor() && keepsReferences(beforeDoc, fromA, toA) && keepsReferences(doc, fromB, toB);
        const touchesMarkup = !plain && (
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
          beforeInAnchor() || afterInAnchor());
        if (touchesMarkup) {
          coverDirty = true;
          findingsDirty = true;
        }
        // An anchor without an entry is one no pointer of the text names, so an edit beside a pointer counts as well. In a tag without one only the text of a value is followed, since any other change may mend a tag that could not be read, and in a text of an entry not even that, since a value chooses the text.
        const near = (/** @type {any} */ text, /** @type {number} */ from, /** @type {number} */ to) => {
          const around = text.sliceString(Math.max(0, from - 256), Math.min(text.length, to + 256));
          const open = openTagAt(text, from);
          if (!open) return QUIET_DELIMITERS.test(around) && around.includes("#");
          if (/["']/.test(text.sliceString(from, to)) || !/["']/.test(open.replace(/"[^"]*"|'[^']*'/g, "")) || slot.texts.some((f) => f.element && startsTagName(open, f.element))) return true;
          const rest = text.sliceString(from, Math.min(text.length, to + 4096));
          const end = rest.indexOf(">", to - from);
          return end < 0 || (open + rest.slice(0, end)).includes("#");
        };
        // The first letter in an element without text, or the last one gone, may fill or empty a text the edition wants.
        const fills = slot.texts.some((f) => f.wanted) && />\s*$/.test(beforeDoc.sliceString(Math.max(0, fromA - 256), fromA)) && /^\s*</.test(beforeDoc.sliceString(toA, toA + 256));
        findingsDirty ||= needFindings && (fills || near(beforeDoc, fromA, toA) || near(doc, fromB, toB));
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
          said: prev.fromCompanion ? prev.said : new Map(),
        };
      }
    }
    if (needFindings) {
      if (findingsDirty) {
        findingsMemo = null;
      } else {
        const prev = /** @type {NonNullable<typeof findingsMemo>} */ (findingsMemo);
        findingsMemo = {
          doc,
          companions: prev.companions,
          items: prev.items.map((item) => (item.at === undefined ? item : { ...item, at: changes.mapPos(item.at, 1) })),
          wanted: prev.wanted.map((w) => ({ from: changes.mapPos(w.from, 1), to: changes.mapPos(w.to, -1) })),
        };
      }
    }
  }

  /**
   * Applies edits of the document and of the companion of the entries as one
   * transaction, refused when either changed since they were planned.
   * @param {ReturnType<typeof source>} src @param {{ text: { from: number, to: number, insert: string }[], entries: { from: number, to: number, insert: string }[], caret?: number }} edits
   * @param {any[]} [more] effects that belong to the same undo step
   */
  function write(src, edits, more = []) {
    if (!sameFiles(src.state, editor.state)) throw new Error(t("apparatus.changed"));
    const effects = [...(src.companion && edits.entries.length ? [companionEdit(src.companion, edits.entries)] : []), ...more];
    const changes = editor.state.changes(edits.text);
    editor.dispatch({ changes, effects, userEvent: APP_EDIT, ...(edits.caret === undefined ? {} : { selection: { anchor: changes.mapPos(edits.caret, 1) } }) });
  }

  /** The edit that writes several missing texts at the one place they share. @param {import("./apparatus.js").Model} model @param {ReturnType<typeof source>} src @param {number} at the number of the entry @param {number[]} fields @param {string[]} texts */
  function inTurn(model, src, at, fields, texts) {
    const { from, to } = /** @type {{ from: number, to: number }} */ (model.entries[at].fields[fields[0]].add);
    let file = model.file;
    for (const i of fields) {
      const now = readApparatus(slot, model.same ? file : src.doc, file);
      for (const c of textEdit(now, now.entries[at].fields[i], texts[i], src.nl)) file = file.slice(0, c.from) + c.insert + file.slice(c.to);
    }
    return { from, to, insert: file.slice(from, file.length - (model.file.length - to)) };
  }

  /** The texts of the document and its companions. @param {ReturnType<typeof source>} src */
  const filesOf = (src) => [src.doc, ...companionsOf(src.state).map((c) => c.doc.toString())];

  /**
   * An entry as the files hold it now, by the key and the number the comment
   * field knows it by, with its texts as they can be edited: `added` says
   * that the entry has no element for a text yet.
   * @param {string} key @param {number} index
   */
  function entry(key, index) {
    const { model, src } = current();
    if (model.problem) throw new Error(model.problem);
    const same = model.entries.map((e, i) => ({ e, i })).filter(({ e, i }) => entryKey(e, i) === key);
    // Two entries with one identifier are told apart by their number.
    const found = same.length === 1 ? same[0].e : same.find(({ i }) => i === index)?.e;
    if (!found) throw new Error(t("apparatus.changed"));
    const shared = !!found.same || (!!found.id && model.entries.some((e) => e.same === `#${found.id}`));
    // A wanted text that is missing changes nothing either entry shows, so it is written also where another shares it.
    const fields = found.fields.map((f, i) => ({ value: f.value, shown: f.shown, editable: (!!f.add && !found.same) || (!shared && (!!f.span || (!f.shown && !!addedText(model.file, slot, found, slot.texts[i], "x", src.nl)))) }));
    // A number changes with every entry before it, so what it finds has to be compared with what the person saw.
    return { model, src, found, fields, sure: same.length === 1 && !/^#\d+$/.test(key) };
  }

  return {
    /**
     * Where the entries of a state stand, for the check worker, which holds a
     * copy of the document: the text of the companion with them, or null where
     * they stand in the document or, with the reason in `missing`, nowhere.
     * @param {import("../vendor/codemirror/codemirror.js").EditorState} [state] @returns {{ entries: any, missing: string }}
     */
    where(state = editor.state) {
      const { companion, missing } = holder(state);
      return { entries: companion?.doc ?? null, missing };
    },
    /** The apparatus as it stands, with the reason why nothing can be written, or "". */
    get problem() {
      const { model } = current();
      return model.problem || (model.container ? "" : t("apparatus.noContainer", { container: slot.container }));
    },
    /** The document as the scanner reads it. */
    scan: () => (current().src.entries === null ? scan(editor.state.doc.toString()) : current().model.scan),
    entry,
    /**
     * Creates an entry over a range with its anchors, in one undo step.
     * @param {{ from: number, to: number, type: string, texts: string[] }} request @param {any[]} [more] @returns {string} the key of the entry
     */
    add({ from, to, type, texts }, more) {
      const { model, src } = current();
      const files = filesOf(src);
      const key = crypto.randomUUID();
      write(src, newEntryEdits(model, slot, { from, to, type, texts, key, taken: (id) => files.some((f) => f.includes(id)), shown, nl: src.nl }), more);
      return entryKey({ id: "", start: `#${slot.ids.start.replace("{key}", key)}`, end: `#${slot.ids.end.replace("{key}", key)}` }, -1);
    },
    /**
     * Changes the kind and the texts of an entry in one undo step, each by its
     * difference. `was` holds the texts as the person began to edit them.
     * @param {string} key @param {number} index @param {{ type: string | null, texts: string[], was: string[] }} next `type` is null where the kind stays
     * @returns {boolean} whether anything changed
     */
    change(key, index, { type, texts, was }) {
      const { model, src, found, fields } = entry(key, index);
      if (fields.some((f, i) => f.value !== was[i])) throw new Error(t("apparatus.changed"));
      // In an entry without any element the missing texts take one place, so each is written into what the one before left.
      const missing = texts.flatMap((value, i) => (value.trim() && found.fields[i].add ? [i] : []));
      const place = found.fields[missing[0]]?.add;
      const inOne = missing.length > 1 && place && place.from < place.to && missing.every((i) => found.fields[i].add?.from === place.from);
      const edits = texts.flatMap((value, i) => {
        if (value === was[i]) return [];
        // Another entry may have come to share the text since the form opened.
        if (!fields[i].editable) throw new Error(t("apparatus.changed"));
        if (inOne && missing.includes(i)) return i === missing[0] ? [inTurn(model, src, model.entries.indexOf(found), missing, texts)] : [];
        if (found.fields[i].span || (found.fields[i].add && value.trim())) return textEdit(model, found.fields[i], value, src.nl);
        const added = value.trim() ? addedText(model.file, slot, found, slot.texts[i], value, src.nl) : null;
        return added ? [added] : [];
      });
      if (type !== null && type !== found.type) {
        const typed = changedType(model.file, slot, found, type);
        if (typed) edits.push(typed);
      }
      if (!edits.length) return false;
      edits.sort((a, b) => a.from - b.from);
      write(src, { text: model.same ? edits : [], entries: model.same ? [] : edits });
      return true;
    },
    /** Deletes an entry with its anchors, unless it may be another than the one the person saw. @param {string} key @param {number} index @param {{ type: string, texts: string[] }} seen */
    remove(key, index, seen) {
      const { model, src, found, sure } = entry(key, index);
      const shows = (found.same && model.entries.find((e) => `#${e.id}` === found.same)) || found;
      if (!sure && (found.type !== seen.type || shows.fields.some((f, i) => f.shown !== seen.texts[i]))) throw new Error(t("apparatus.changed"));
      write(src, deleteEdits(model, slot, found, filesOf(src)));
    },
    onOpen,
    onChange,
    /**
     * The entries that lack a text the edition wants, as places of the
     * document, and what they are called among the open places; null where
     * the edition wants none.
     */
    wanted() {
      const labels = slot.texts.filter((f) => f.wanted).map((f) => f.label);
      if (!labels.length) return null;
      // Read with the findings, which follow the edits without reading the document again.
      this.findings();
      return { key: "apparatus", label: t("work.wanted", { label: slot.label, texts: joined(labels, "disjunction") }), places: findingsMemo?.wanted ?? [] };
    },
    /** The entry at a place wanted() names, as the comment field knows it, or null. @param {{ from: number, to: number }} place */
    wantedAt({ from, to }) {
      const { model } = current();
      const found = wantedTexts(model, slot).find((w) => w.from === from && w.to === to)?.entry;
      const index = found ? model.entries.indexOf(found) : -1;
      return found ? { key: entryKey(found, index), index, from, to } : null;
    },
    /** Anchor xml:ids of apparatus entries covering `pos` in `state`, so folded XML attributes stay visible around the caret. */
    coveringAnchors(state, pos) {
      return coverRanges(state)
        .filter((r) => r.from <= pos && pos <= r.to)
        .flatMap((r) => [r.start, r.end]);
    },
    /** The entries over a place in the words of the first of them, or "". @param {number} pos */
    shownAt(pos) {
      // The ranges are cheap to ask; the entries are read only where one covers the place.
      const over = coverRanges(editor.state).filter((r) => r.from <= pos && pos <= r.to).map((r) => `${r.start} ${r.end}`).join(" ");
      if (!over) return "";
      const known = coverMemo?.said.get(over);
      if (known !== undefined) return known;
      const { model } = current();
      // Nothing is known of the entries while the text cannot be read, so nothing is kept for later.
      if (model.problem) return "";
      const texts = covering(model, slot, pos, pos).map((item) => item.texts.find((f) => f.shown)?.shown ?? "").filter(Boolean);
      const words = texts.length ? `${slot.label}: ${texts[0]}${texts.length > 1 ? ` ${t("apparatus.others", { count: texts.length - 1 })}` : ""}` : "";
      coverMemo?.said.set(over, words);
      return words;
    },
    /** The findings of the apparatus for the status area: those about an entry without a line to jump to, then the anchors without an entry at their places. */
    findings() {
      const state = editor.state;
      const companions = companionsOf(state);
      if (findingsMemo && sameSnapshot(findingsMemo.doc, findingsMemo.companions, state.doc, companions)) return placed(findingsMemo.items);
      const memoized = current(state);
      if (memoized.findings) {
        findingsMemo = { doc: state.doc, companions, items: memoized.findings, wanted: wantedTexts(memoized.model, slot) };
        return placed(memoized.findings);
      }
      const { model, src } = memoized;
      // A missing companion is said when the document opens, and an unreadable file by the checks of the files; what only the apparatus knows is said here.
      const own = [t("apparatus.notUnique", { container: slot.container }), t("apparatus.severalFiles", { root: slot.in ?? "" })];
      if (model.problem) {
        const items = own.includes(model.problem) ? [{ message: `${slot.label}: ${model.problem}`, line: 0, column: 0 }] : [];
        findingsMemo = { doc: state.doc, companions, items, wanted: [] };
        return (memoized.findings = items);
      }
      // A pointer of a companion in an attribute the check of the files reads, and that names nothing in any file, is reported there.
      const declared = slot.in ? new Set([src.doc, ...companionsOf(src.state).map((c) => c.doc.toString())].flatMap((text) => [...declaredIds(text)])) : null;
      const local = (/** @type {string} */ name) => name.slice(name.indexOf(":") + 1);
      const elsewhere = declared ? (/** @type {string} */ id, /** @type {string} */ attribute) => !declared.has(id) && POINTING.has(local(attribute)) : undefined;
      /** @type {Item[]} */
      const items = [...findings(model, slot, src.file, elsewhere).map((f) => ({ message: f.message, line: 0, column: 0, ...(model.same ? { at: f.at, inLine: f.inLine } : {}) })), ...orphanAnchors(model, slot, src.file, () => pointedIn(src)).map((o) => ({ ...o, line: 0, column: 0 }))];
      findingsMemo = { doc: state.doc, companions, items, wanted: wantedTexts(model, slot) };
      memoized.findings = items;
      return placed(items);
    },
  };
}
