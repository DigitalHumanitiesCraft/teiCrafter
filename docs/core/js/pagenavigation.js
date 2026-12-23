// The place in the document, a page and a column of it: a field in the bar of
// the facsimile that goes to a page by its label, buttons for the columns of
// the page shown, and the place in the hash of the address, so that a reload
// comes back to it. Only the caret and the image move; nothing is written.
// The functions above the controller need no DOM, so the unit tests run them
// as the page does.

import { t } from "./labels.js";
import { decodeValue } from "./lib/escape.js";
import { openTagAt, QUIET_DELIMITERS, readAttribute, readTag, scan, startsTagName } from "./lib/xmlscan.js";
import { $, setStatus } from "./ui.js";
import { firstText } from "./zones.js";

/**
 * @typedef {{ page: string, column: string }} Place the label of a page and the letter of a column, "" for none
 * @typedef {{ letter: string, from: number, target: number, text: boolean }} Column where a column begins, where the caret goes for it, as offsets of its page, and whether text stands there
 */

/** Enough of a page for the start tag of its page break. */
const TAG = 4096;

/**
 * The indices of the pages a typed label names. The exact label comes first,
 * then the label without regard to letter case and white space, then with
 * the words the edition or the core puts around it, whose dots may be left out.
 * @param {string[]} labels @param {string} typed @param {string} template the label of a page divider, with {n} or {page} for the label
 */
export function pagesLabelled(labels, typed, template) {
  const words = (/** @type {string} */ label) => template.replace(/\{(\w+)\}/g, (_, place) => (place === "column" ? "" : label));
  const plain = (/** @type {string} */ s) => s.normalize("NFC").toLowerCase().replace(/\s+/g, "");
  const loose = (/** @type {string} */ s) => plain(s).replace(/\./g, "");
  const wanted = typed.trim();
  if (!wanted) return [];
  for (const same of [
    (/** @type {string} */ label) => label === wanted,
    (/** @type {string} */ label) => plain(label) === plain(wanted),
    (/** @type {string} */ label) => loose(words(label)) === loose(wanted) || loose(label) === loose(words(wanted)),
  ]) {
    const found = labels.flatMap((label, i) => (same(label) ? [i] : []));
    if (found.length) return found;
  }
  return [];
}

/**
 * The columns of a page, one per column break, lettered as the text view
 * letters them. The first one begins at the page break where no text stands
 * before it, so that the caret at the top of the page is in it.
 * @param {string} page the text of the page from its page break to the next @param {string} columnBreak
 * @returns {Column[]}
 */
export function columnsIn(page, columnBreak) {
  const { tokens } = scan(page);
  const breaks = tokens.flatMap((tag, i) => ((tag.kind === "start" || tag.kind === "empty") && tag.name === columnBreak ? [i] : []));
  return breaks.map((i, k) => {
    const first = firstText(page, tokens, i, columnBreak);
    return {
      letter: k < 26 ? String.fromCharCode(97 + k) : String(k + 1),
      from: k === 0 && firstText(page, tokens, -1, columnBreak) === null ? 0 : tokens[i].from,
      target: first ?? tokens[i].to,
      text: first !== null,
    };
  });
}

/**
 * The columns of a page after an edit, null where they must be read again:
 * where the edit writes or removes markup, changes a break or a tag outside
 * its values, or touches what lies between a break and its first text.
 * @param {Column[]} columns @param {number} at where the page began before the edit
 * @param {any} changes a CodeMirror ChangeSet
 * @param {{ length: number, sliceString(from: number, to: number): string }} before
 * @param {{ length: number, sliceString(from: number, to: number): string }} after
 * @param {string[]} breaks the names of the page break and the column break
 * @returns {Column[] | null}
 */
export function columnsAfter(columns, at, changes, before, after, breaks) {
  let same = true;
  const beside = "<![CDATA[".length;
  const marks = (/** @type {typeof before} */ doc, /** @type {number} */ from, /** @type {number} */ to) => {
    const changed = doc.sliceString(from, to);
    if (/[<>]/.test(changed) || QUIET_DELIMITERS.test(doc.sliceString(Math.max(0, from - beside), Math.min(doc.length, to + beside)))) return true;
    const head = openTagAt(doc, from);
    // In a tag only the text of a value is followed, since any other change may make or mend a tag that cannot be read.
    return !!head && (/["']/.test(changed) || !/["']/.test(head.replace(/"[^"]*"|'[^']*'/g, "")) || breaks.some((name) => startsTagName(head, name)));
  };
  changes.iterChangedRanges((/** @type {number} */ fromA, /** @type {number} */ toA, /** @type {number} */ fromB, /** @type {number} */ toB) => {
    if (!same) return;
    same = !marks(before, fromA, toA) && !marks(after, fromB, toB) && !columns.some((c, k) => {
      // The first column also depends on the text before its break, and one without text on all that follows it.
      const start = k === 0 ? at : at + c.from;
      const end = c.text ? at + c.target : k + 1 < columns.length ? at + columns[k + 1].from : Infinity;
      return toA > start && fromA <= end;
    });
  });
  if (!same) return null;
  const now = changes.mapPos(at, 1);
  return columns.map((c) => ({ ...c, from: changes.mapPos(at + c.from, 1) - now, target: changes.mapPos(at + c.target, 1) - now }));
}

/** The hash of a place, "" for none. @param {Place} place */
export function hashOfPlace({ page, column }) {
  if (!page) return "";
  return `#${new URLSearchParams(column ? { page, column } : { page })}`;
}

/** The place a hash names, empty for an empty hash, null for a hash of another meaning. @param {string} hash @returns {Place | null} */
export function placeOfHash(hash) {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const keys = [...params.keys()];
  if (keys.some((key) => key !== "page" && key !== "column") || (keys.length && !params.get("page"))) return null;
  return { page: params.get("page") ?? "", column: params.get("column") ?? "" };
}

/**
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   viewer: ReturnType<typeof import("./viewer.js").createViewer>,
 *   slot: { label?: string }, pageTemplate?: string, pageBreak?: string, columnBreak?: string,
 *   labels: () => string[], turn: (index: number) => void, path: () => string,
 * }} options `labels` gives the labels of the pages in the viewer, `turn`
 *   goes to a page in image and text, and `path` is the address of the open
 *   document, "" for a file of the computer
 */
export function createPageNavigation({ editor, viewer, slot, pageTemplate, pageBreak = "", columnBreak = "", labels, turn, path }) {
  const input = /** @type {HTMLInputElement} */ ($("page-input"));
  const columnGroup = $("page-columns");
  const status = $("iiif-status");
  const name = slot.label ?? t("pageNavigation.page");
  input.setAttribute("aria-label", t("pageNavigation.field", { label: name }));
  input.dataset.tip = t("pageNavigation.fieldTip", { label: name });
  $("page-form").hidden = false;
  $("view-tools").dataset.pageField = "";

  /** The page shown, or the one of the caret while no image is loaded. */
  const pageShown = () => (viewer.index >= 0 ? viewer.index : editor.pageAt(editor.state.selection.main.head));

  /** The label the document gives its page break at `at`, its number where it gives none, as the page images are labelled. @param {number} at @param {number} index */
  function labelAt(at, index) {
    const tag = editor.slice(at, Math.min(editor.state.doc.length, at + TAG));
    const { attribute } = readAttribute(tag, 0, "n");
    return (attribute && decodeValue(tag.slice(attribute.valueFrom, attribute.valueTo)).trim()) || String(index + 1);
  }
  const textLabels = () => editor.pageStarts().map(labelAt);

  /** The columns read last, for one page of one text, so that a caret move reads nothing again. */
  let read = { doc: /** @type {object | null} */ (null), index: -1, at: 0, columns: /** @type {Column[]} */ ([]) };
  /** The columns of a page of the document. @param {number} index */
  function columnsOf(index) {
    const doc = editor.state.doc;
    if (read.doc === doc && read.index === index) return read.columns;
    const starts = editor.pageStarts();
    const columns = columnBreak && starts[index] !== undefined ? columnsIn(editor.slice(starts[index], starts[index + 1] ?? doc.length), columnBreak) : [];
    read = { doc, index, at: starts[index] ?? 0, columns };
    return columns;
  }
  /**
   * Takes the columns read last along through an edit, so that typing does not read the page again.
   * @param {any} changes a CodeMirror ChangeSet @param {any} before @param {any} after
   */
  function changed(changes, before, after) {
    if (read.doc !== before || !read.columns.length) return;
    const columns = columnsAfter(read.columns, read.at, changes, before, after, [pageBreak, columnBreak].filter(Boolean));
    read = columns ? { doc: after, index: read.index, at: changes.mapPos(read.at, 1), columns } : { ...read, doc: null };
  }

  /** The offset a place names in the document, null where it has no such page. @param {Place | null} place */
  function offsetOf(place) {
    if (!place?.page) return null;
    const index = textLabels().indexOf(place.page);
    if (index < 0) return null;
    const at = editor.pageStarts()[index];
    const column = columnsOf(index).find((c) => c.letter === place.column);
    if (column) return at + column.target;
    return at + (readTag(editor.slice(at, Math.min(editor.state.doc.length, at + TAG)), 0).tag?.to ?? 0);
  }

  /** Whether the address names the open document, so that a reload opens it again. */
  const addressed = () => !!path() && new URLSearchParams(location.search).get("doc") === path();

  /** Writes the place into the hash, or takes an earlier one out where the address names another document. @param {Place} place */
  function keep(place) {
    if (!placeOfHash(location.hash)) return;
    const next = addressed() ? hashOfPlace(place) : "";
    if (next === location.hash) return;
    try {
      history.replaceState(history.state, "", `${location.pathname}${location.search}${next}`);
    } catch {
      // The browser limits how often the address changes; the next move writes it.
    }
  }

  /** The status line as it was before a message of this field, null while none stands. @type {{ state: string, text: string, message: string } | null} */
  let replaced = null;
  /** @param {"" | "error"} state @param {string} message */
  function say(state, message) {
    unsay();
    replaced = { state: status.dataset.state ?? "", text: status.textContent ?? "", message };
    setStatus(status, state, message);
  }
  /** Gives the status line back, unless something else has been said since. */
  function unsay() {
    input.removeAttribute("aria-invalid");
    if (replaced && status.textContent === replaced.message) setStatus(status, /** @type {"" | "error"} */ (replaced.state), replaced.text);
    replaced = null;
  }

  const shownLabel = () => labels()[viewer.index] ?? "";
  /** Whether the person is typing a label, which a page that turns meanwhile does not replace. */
  let typing = false;
  function restore() {
    typing = false;
    input.value = shownLabel();
    unsay();
  }

  $("page-form").addEventListener("submit", (/** @type {SubmitEvent} */ e) => {
    e.preventDefault();
    const typed = input.value.trim();
    if (!typed) return restore();
    const template = pageTemplate ?? t("facsimile.page", { label: "{n}" });
    const own = pagesLabelled(labels(), typed, template);
    const found = own.length ? own : pagesLabelled(textLabels(), typed, template);
    if (!found.length) {
      say("error", t("pageNavigation.unknown", { typed }));
      input.setAttribute("aria-invalid", "true");
      return;
    }
    restore();
    turn(found[0]);
    input.select();
    if (found.length > 1) say("", t("pageNavigation.several", { label: shownLabel(), count: found.length }));
  });
  input.addEventListener("input", () => {
    typing = true;
    unsay();
  });
  input.addEventListener("focus", () => input.select());
  // A label that was not entered would name a page that does not show.
  input.addEventListener("blur", restore);
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    restore();
    input.select();
  });

  /** Shows the columns of the page, the one of the caret pressed. @param {Column[]} columns @param {Column | undefined} current */
  function showColumns(columns, current) {
    columnGroup.hidden = columns.length < 2;
    if (columns.length !== columnGroup.children.length) {
      columnGroup.replaceChildren(
        ...columns.map(({ letter }, i) => {
          const button = Object.assign(document.createElement("button"), { type: "button", textContent: letter });
          button.setAttribute("aria-label", t("textview.column", { column: letter }));
          button.addEventListener("click", () => {
            const index = pageShown();
            const start = editor.pageStarts()[index];
            const column = columnsOf(index)[i];
            if (start !== undefined && column) editor.select(start + column.target, start + column.target);
          });
          return button;
        }),
      );
    }
    columns.forEach((c, i) => columnGroup.children[i].setAttribute("aria-pressed", String(c === current)));
  }

  /** Brings field, columns and address to the page shown and the caret. */
  function sync() {
    const index = pageShown();
    const at = editor.pageStarts()[index];
    const caret = editor.state.selection.main.head;
    const columns = columnsOf(index);
    const current = at !== undefined && editor.pageAt(caret) === index ? columns.findLast((c) => at + c.from <= caret) : undefined;
    if (!typing) input.value = shownLabel();
    showColumns(columns, current);
    keep({ page: at === undefined ? "" : labelAt(at, index), column: current?.letter ?? "" });
  }

  // An address of the same document entered by hand or followed from a link changes the hash alone.
  window.addEventListener("hashchange", () => {
    const at = addressed() ? offsetOf(placeOfHash(location.hash)) : null;
    if (at !== null) editor.select(at, at);
  });

  return {
    sync,
    changed,
    /** Where the caret of a document just opened goes by the address, null for its start. */
    opening: () => (addressed() ? offsetOf(placeOfHash(location.hash)) : null),
  };
}
