// Folded identifiers in the XML view (TC-EDT-18): the attributes an edition
// names, such as xml:id and facs, are not drawn, and one marker stands for
// them on their element, with their values as its tooltip. A switch shows them
// all, and a click on a marker shows those of its element. Shown regardless
// are the attributes of the element around the caret and of the elements its
// pointers name. Folding is display only and never changes the document, so
// it reads only the visible part, tag by tag through the scanner's readTag; a
// "<" in a comment that reads as a tag is folded like one, which hides nothing
// the switch does not show again. An edit of the person that would remove a
// folded attribute is refused with the reason, since the person cannot see
// what it removes; showing the attributes lets it through.

import { Decoration, EditorState, EditorView, RangeSetBuilder, StateEffect, ViewPlugin, WidgetType } from "../vendor/codemirror/codemirror.js";
import { companionsOf } from "./companions.js";
import { decodeValue } from "./lib/escape.js";
import { readTag } from "./lib/xmlscan.js";

/** The steps in which the start of a tag that crosses the start of a visible range is looked for. */
const MARGIN = 2048;
/** How far before the caret the element around it, and beside a visible range a tag that crosses its edge, is read. */
const REACH = 1 << 16;

const refold = StateEffect.define();
/** Shows the folded attributes of the start tag that begins at the offset. */
const unfold = StateEffect.define();

class FoldMark extends WidgetType {
  /** @param {string} tip */
  constructor(tip) {
    super();
    this.tip = tip;
  }
  /** @param {FoldMark} other */
  eq(other) {
    return other.tip === this.tip;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-fold-ids";
    el.textContent = "#";
    el.title = this.tip;
    el.setAttribute("aria-label", this.tip);
    return el;
  }
  ignoreEvent() {
    return false;
  }
}

/**
 * The start or empty tags of a text that begin in [from, to), read by readTag.
 * @param {string} text @param {number} from @param {number} to
 */
function* tagsIn(text, from, to) {
  for (let i = text.indexOf("<", from); i >= 0 && i < to; i = text.indexOf("<", i + 1)) {
    if (!/[A-Za-z_:]/.test(text[i + 1] ?? "")) continue;
    const { tag } = readTag(text, i);
    if (tag) {
      yield tag;
      i = tag.to - 1;
    }
  }
}

/**
 * The start tag of the element around a position: the tag the position lies
 * in, or the last start tag before it whose element is still open there,
 * read within REACH; null where none is found.
 * @param {string} text the text from `base` on @param {number} pos offset in `text`
 */
function elementAround(text, pos, truncated = false) {
  /** @type {import("./lib/xmlscan.js").Tag[]} */
  const open = [];
  for (let i = text.indexOf("<"); i >= 0 && i < pos; i = text.indexOf("<", i + 1)) {
    if (text[i + 1] === "/") {
      const end = text.indexOf(">", i);
      if (end < 0 || end >= pos) break;
      open.pop();
      i = end;
      continue;
    }
    if (!/[A-Za-z_:]/.test(text[i + 1] ?? "")) continue;
    const { tag, error } = readTag(text, i);
    if (!tag) {
      if (truncated && error && /is not closed$/.test(error.reason)) return null;
      continue;
    }
    if (tag.to > pos) return tag;
    if (!tag.empty) open.push(tag);
    i = tag.to - 1;
  }
  return open.at(-1) ?? null;
}

/** Whether two companion lists from companionsOf represent the same companion state. @param {readonly any[]} a @param {readonly any[]} b */
const sameCompanions = (a, b) => a === b || (a.length === 0 && b.length === 0);

/** The ids an attribute value points to: each "#id" among its white-space separated parts. @param {string} value */
const pointers = (value) => value.split(/\s+/).filter((v) => v.startsWith("#")).map((v) => v.slice(1));

/**
 * The folding of the attributes `names` in the XML view.
 * @param {string[]} names
 * @param {(message: string) => void} [onRefuse]
 * @param {string} [refusal]
 * @param {{ extraTargets?: (state: EditorState, pos: number) => Iterable<string> }} [options]
 */
export function foldedIds(names, onRefuse = (/** @type {string} */ _message) => {}, refusal = "", { extraTargets } = {}) {
  let showAll = false;
  /** Start tags whose attributes a click on their marker showed, by offset, mapped through edits. */
  let opened = /** @type {number[]} */ ([]);
  /**
   * Cached caret context keyed by (doc, head, companionState) so viewportChanged
   * scroll updates never re-read around the caret or re-run extraTargets.
   * @type {{ doc: any, head: number, companions: readonly any[], value: { at: number, shown: Set<string> } } | null}
   */
  let cachedContext = null;

  /**
   * What stays in view around the caret: the start tag of its element, the
   * ids that element points to, and any extra targets for the caret position.
   * @param {EditorState} state
   */
  function caretContext(state) {
    const { doc } = state;
    const head = state.selection.main.head;
    const companions = companionsOf(state);
    if (cachedContext && cachedContext.doc === doc && cachedContext.head === head && sameCompanions(cachedContext.companions, companions)) {
      return cachedContext.value;
    }
    const nearEnd = Math.min(doc.length, head + 256);
    let base = Math.max(0, head - 512);
    let window = doc.sliceString(base, nearEnd);
    let caret = elementAround(window, head - base, nearEnd < doc.length);
    if (!caret && (base > 0 || nearEnd < doc.length)) {
      base = Math.max(0, head - REACH);
      window = doc.sliceString(base, Math.min(doc.length, head + MARGIN));
      caret = elementAround(window, head - base);
    }
    const shown = new Set(caret ? caret.attributes.flatMap((a) => pointers(decodeValue(window.slice(a.valueFrom, a.valueTo)))) : []);
    if (extraTargets) {
      for (const id of extraTargets(state, head) ?? []) {
        const clean = id.startsWith("#") ? id.slice(1) : id;
        if (clean) shown.add(clean);
      }
    }
    const value = {
      at: caret ? base + caret.from : -1,
      // The elements the caret's element points to, and extra targets at the caret, keep their identifiers in view.
      shown,
    };
    cachedContext = { doc, head, companions, value };
    return value;
  }

  /**
   * The folds of the start tags that cross [from, to): clamped to MARGIN
   * around [from, to] so scrolling reads only the visible window plus a small
   * margin (never +REACH).
   * @param {import("../vendor/codemirror/codemirror.js").Text} doc @param {number} from @param {number} to
   * @param {{ at: number, shown: Set<string> }} context @param {number} [done] tags that begin before it are already read
   */
  function* foldsIn(doc, from, to, context, done = 0) {
    const near = Math.max(0, from - MARGIN);
    const end = Math.min(doc.length, to + MARGIN);
    let raw = doc.sliceString(near, end);
    let lt = raw.lastIndexOf("<", from - near);
    let start;
    let text;
    if (lt >= 0) {
      start = near + lt;
      text = lt > 0 ? raw.slice(lt) : raw;
    } else if (near > 0) {
      // Only when no `<` lies within MARGIN before `from` (e.g. a multi-kilobyte start tag crossing `from`),
      // search further back up to REACH to find its opening `<`.
      const far = Math.max(0, from - REACH);
      const back = doc.sliceString(far, near);
      const farLt = back.lastIndexOf("<");
      if (farLt >= 0) {
        start = far + farLt;
        text = back.slice(farLt) + raw;
      } else {
        start = from;
        text = raw.slice(from - near);
      }
    } else {
      start = from;
      text = raw.slice(from - near);
    }
    if (end < doc.length) {
      const open = text.lastIndexOf("<", to - start);
      if (open >= 0 && (text.indexOf(">", open + 1) < 0 || (/[A-Za-z_:]/.test(text[open + 1] ?? "") && /is not closed$/.test(readTag(text, open).error?.reason ?? "")))) {
        text += doc.sliceString(end, Math.min(doc.length, to + REACH));
      }
    }
    for (const tag of tagsIn(text, 0, to - start)) {
      const at = start + tag.from;
      if (at < done || start + tag.to <= from) continue;
      if (at === context.at || opened.includes(at)) continue;
      const value = (/** @type {import("./lib/xmlscan.js").Attribute} */ a) => decodeValue(text.slice(a.valueFrom, a.valueTo));
      const id = tag.attributes.find((a) => a.name === "xml:id");
      if (id && context.shown.has(value(id))) continue;
      // An attribute written over several source lines stays, since folding it would hide a line end.
      const hidden = tag.attributes.filter((a) => names.includes(a.name) && !text.slice(a.nameFrom, a.valueTo).includes("\n"));
      if (!hidden.length) continue;
      const ranges = hidden.map((a, i) => {
        // The spaces before each attribute on its line go with it, so the marker stands where the first one began; a line end stays.
        let lead = a.nameFrom;
        while (lead > tag.from && /[ \t]/.test(text[lead - 1])) lead--;
        return { from: start + (i === 0 ? a.nameFrom : lead), to: start + a.valueTo + 1 };
      });
      const attributes = hidden.map((a) => ({ from: start + a.nameFrom, to: start + a.valueTo + 1 }));
      yield { at, end: start + tag.to, tip: hidden.map((a) => `${a.name}: ${value(a)}`).join(", "), ranges, attributes };
    }
  }

  /** @param {EditorView} view */
  function decorations(view) {
    const builder = new RangeSetBuilder();
    if (showAll) return builder.finish();
    const context = caretContext(view.state);
    let done = 0;
    for (const { from, to } of view.visibleRanges) {
      for (const fold of foldsIn(view.state.doc, from, to, context, done)) {
        done = fold.end;
        fold.ranges.forEach((r, i) => builder.add(r.from, r.to, i === 0 ? Decoration.replace({ widget: new FoldMark(fold.tip) }) : Decoration.replace({})));
      }
    }
    return builder.finish();
  }

  const plugin = ViewPlugin.fromClass(
    class {
      /** @param {EditorView} view */
      constructor(view) {
        // A new document, or the XML view shown again after edits in the text view, starts folded.
        opened = [];
        this.decorations = decorations(view);
      }
      /** @param {import("../vendor/codemirror/codemirror.js").ViewUpdate} u */
      update(u) {
        if (u.docChanged) opened = opened.map((at) => u.changes.mapPos(at, 1));
        for (const tr of u.transactions) for (const e of tr.effects) if (e.is(unfold)) opened = [...opened, e.value];
        const hasOwnEffect = u.transactions.some((tr) => tr.effects.some((e) => e.is(refold) || e.is(unfold)));
        const companionsChanged = Boolean(extraTargets) && !sameCompanions(companionsOf(u.startState), companionsOf(u.state));
        if (companionsChanged) cachedContext = null;
        if (u.docChanged || u.viewportChanged || u.selectionSet || hasOwnEffect || companionsChanged) {
          this.decorations = decorations(u.view);
        }
      }
    },
    {
      decorations: (v) => v.decorations,
      eventHandlers: {
        // A click on a marker shows the attributes of its element.
        mousedown(event, view) {
          const mark = event.target instanceof Element ? event.target.closest(".cm-fold-ids") : null;
          if (!(mark instanceof HTMLElement)) return false;
          event.preventDefault();
          // The start tag of the marker is the last "<" before it, since an attribute value holds none.
          const pos = view.posAtDOM(mark);
          const before = view.state.doc.sliceString(Math.max(0, pos - REACH), pos);
          const lt = before.lastIndexOf("<");
          if (lt >= 0) view.dispatch({ effects: unfold.of(pos - before.length + lt) });
          return true;
        },
      },
    },
  );

  // An edit of the person that removes part of a folded attribute, in view or
  // not, is refused, since the person does not see what would go; the folds
  // are read again over the removed ranges, under the state the edit starts
  // from. A line moved with its keys loses nothing, and a replacement of the
  // search panel changes what the person searched for, so both pass, as do
  // undo and redo, which repeat steps of the person.
  const guard = EditorState.transactionFilter.of((tr) => {
    if (showAll || !tr.docChanged || tr.isUserEvent("input.replace") || !["input", "delete", "move.drop"].some((kind) => tr.isUserEvent(kind))) return tr;
    let removes = false;
    tr.changes.iterChangedRanges((fromA, toA) => {
      if (toA > fromA) removes = true;
    });
    if (!removes) return tr;
    const context = caretContext(tr.startState);
    let hidden = false;
    tr.changes.iterChangedRanges((fromA, toA) => {
      if (hidden || toA <= fromA) return;
      for (const fold of foldsIn(tr.startState.doc, fromA, toA, context)) {
        if (fold.attributes.some((r) => r.from < toA && r.to > fromA)) {
          hidden = true;
          return;
        }
      }
    });
    if (!hidden) return tr;
    queueMicrotask(() => onRefuse(refusal));
    return [];
  });

  return {
    /** Goes into the XML view's presentation. */
    extension: [
      plugin,
      guard,
      EditorView.theme({ ".cm-fold-ids": { paddingInline: "0.25em", marginInline: "0.15em", borderRadius: "3px", fontSize: "0.85em", color: "var(--muted)", backgroundColor: "color-mix(in oklch, var(--muted) 14%, transparent)" } }),
    ],
    /** Whether every folded attribute shows. */
    get shown() {
      return showAll;
    },
    /** Shows or folds them all. @param {EditorView} view @param {boolean} on */
    show(view, on) {
      showAll = on;
      opened = [];
      view.dispatch({ effects: refold.of(null) });
    },
    /** The folded tags in [from, to) under `state`, empty when every folded attribute shows. @param {EditorState} state @param {number} [from] @param {number} [to] */
    foldsFor(state, from = 0, to = state.doc.length) {
      if (showAll) return [];
      return [...foldsIn(state.doc, from, to, caretContext(state))];
    },
  };
}
