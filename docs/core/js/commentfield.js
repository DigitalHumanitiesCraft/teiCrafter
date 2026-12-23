// The field for comments beside the text (TC-EDT-25): the comments at the
// caret, the form for a new one or a change, the open notes, and a list of all
// of them in the order of the text with a search, also over the other
// documents of a folder. The text stays usable while a comment is written, so
// the form keeps its place through every edit of the text. The check worker
// reads the list (js/comments.js), and only the blocks of it that come into
// view are drawn.

import { typeLabel } from "./apparatus.js";
import { createCommentReader } from "./docsync.js";
import { differ, facets, fieldKey, matching, noteAnchor, noteTexts, signed, wordRange, wordsIn } from "./comments.js";
import { explanation } from "./explain.js";
import { content } from "./worknotes.js";
import { list as joined, t } from "./labels.js";
import { $, ask, setStatus } from "./ui.js";
import { Decoration, EditorView, invertedEffects, StateEffect, StateField } from "../vendor/codemirror/codemirror.js";

/**
 * @typedef {import("./comments.js").Item & { search?: string, path?: string, before?: string, unread?: boolean }} Item
 *   `unread` says that the place of a note is not known yet, `path` names another document of the folder, `before` the words a comment was written for where they differ from those it stands at now
 * @typedef {import("./comments.js").OpenNote} OpenNote
 * @typedef {{ mode: "new" | "edit", words: string, range: { from: number, to: number } | null, note: OpenNote | null, key: string, index: number, type: string, texts: string[], by: string }} Pending
 *   a comment being written, with the range it stands for in the text as it is now
 */

/** How many rows are drawn together. */
const BLOCK = 40;
/** The height a row has before it is drawn, in pixels. */
const ROW = 84;
/** How long the text rests before the list is read again, in milliseconds. */
const REST = 600;
/** How long the caret rests before the comments around it are shown. */
const CARET_REST = 120;

/** Says that a note became a comment, or no longer is one, in the undo step that writes the comment, with the version of the note it was made from. @type {import("../vendor/codemirror/codemirror.js").StateEffectType<{ id: string, done: boolean, seen: string }>} */
const finish = StateEffect.define();
/** What the text says about notes that became comments. @type {StateField<import("./worknotes.js").Finished>} */
const finished = StateField.define({
  create: () => new Map(),
  update(value, tr) {
    for (const e of tr.effects) if (e.is(finish)) value = new Map(value).set(e.value.id, { done: e.value.done, seen: e.value.seen });
    return value;
  },
});

/** The notes a text says became comments, as data for a draft of the program around the editor. @param {import("../vendor/codemirror/codemirror.js").EditorState} state */
export const finishedOf = (state) => [...(state.field(finished, false) ?? [])].map(([id, says]) => ({ id, ...says }));
/** Says it again, in the edit that puts the draft into the editor. @param {ReturnType<typeof finishedOf>} notes */
export const finishedAgain = (notes) => notes.map((n) => finish.of(n));

/** Marks the passage the form writes about, since the selection does not show once the form has the focus. @type {import("../vendor/codemirror/codemirror.js").StateEffectType<{ from: number, to: number } | null>} */
const markPassage = StateEffect.define();
/** @type {StateField<import("../vendor/codemirror/codemirror.js").DecorationSet>} */
const passage = StateField.define({
  create: () => Decoration.none,
  update(value, tr) {
    value = value.map(tr.changes);
    for (const e of tr.effects) if (e.is(markPassage)) value = e.value && e.value.from < e.value.to ? Decoration.set([Decoration.mark({ class: "cm-comment-place" }).range(e.value.from, e.value.to)]) : Decoration.none;
    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** The extension that keeps the notes in step with undo and redo. @param {(done: import("./worknotes.js").Finished) => void} onChange */
export const commentsExtension = (onChange) => [
  finished,
  passage,
  invertedEffects.of((tr) => tr.effects.flatMap((e) => (e.is(finish) ? [finish.of({ ...e.value, done: !e.value.done })] : []))),
  EditorView.updateListener.of((u) => {
    if (u.startState.field(finished, false) !== u.state.field(finished) && u.transactions.some((tr) => tr.effects.some((e) => e.is(finish)))) onChange(u.state.field(finished));
  }),
];

/** @param {string} tag @param {Record<string, any>} [properties] @param {(Node | string | null)[]} [children] */
function el(tag, properties = {}, children = []) {
  const { dataset, attributes, ...rest } = properties;
  const made = Object.assign(document.createElement(tag), rest);
  Object.assign(made.dataset, dataset);
  for (const [name, value] of Object.entries(attributes ?? {})) made.setAttribute(name, value);
  made.append(.../** @type {(Node | string)[]} */ (children.filter((c) => c !== null)));
  return /** @type {any} */ (made);
}
const button = (/** @type {string} */ textContent, /** @type {() => void} */ onclick, /** @type {Record<string, any>} */ more = {}) => el("button", { type: "button", textContent, onclick, ...more });
const short = (/** @type {string} */ text, length = 60) => (text.length > length ? `${text.slice(0, length - 1)}…` : text);

/**
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   files: ReturnType<typeof import("./apparatusfiles.js").createApparatusFiles>,
 *   slot: any,
 *   words: import("./comments.js").WordForm | null,
 *   view: any,
 *   ask: (message: any, key?: string) => Promise<any>,
 *   columns: ReturnType<typeof import("./columns.js").createColumns>,
 *   prefs: { get: (key: string) => string | null, set: (key: string, value: string) => void },
 *   code: () => string,
 *   report: (state: "ok" | "error" | "", message: string) => void,
 *   reading: boolean,
 *   select: (from: number, to: number) => void,
 *   folder: () => { path: string, title: string }[],
 *   readFrom: (path: string) => Promise<{ text: string, entries: string | null, notes: OpenNote[], stamp: string } | null>,
 *   openFrom: (path: string) => Promise<boolean>,
 *   onTyped?: () => void,
 * }} options `ask` sends the check worker a message, a waiting one of the
 *   same key giving way, and gives null without an answer; `code` is the code of the person where the editor knows one; `select`
 *   goes to a passage; `folder` lists the other documents of the opened folder,
 *   `readFrom` reads one of them and `openFrom` opens it;
 *   `onTyped` is called when the form was typed in or closed
 */
export function createCommentField({ editor, files, slot, words, view, ask: askWorker, columns, prefs, code, report, reading, select, folder, readFrom, openFrom, onTyped = () => {} }) {
  const panel = $("comment-panel");
  const opener = $("apparatus-button");
  const tab = /** @type {HTMLElement} */ (document.querySelector('#column-switch [data-column="comments"]'));
  $("apparatus-label").textContent = slot.label;
  tab.textContent = slot.label;
  opener.hidden = false;

  /** The comments and notes, with their positions in the text `moved` leads on from. @type {Item[]} */
  let items = [];
  /** The edits since those positions were read. @type {any} */
  let moved = null;
  let problem = "";
  /** Reads the comments in the check worker, by the edits since the last time. */
  const reader = createCommentReader({ ask: askWorker, where: (state) => files.where(state), request: () => ({ slot, notes: work?.notes() ?? [], words, view }) });
  let timer = 0;
  let caretTimer = 0;
  let read = false;
  /** The words of each comment when the document was opened, or when the comment was written. @type {Map<string, string>} */
  let baseline = new Map();
  /** The work file of the document, null for one that was not opened from a folder. @type {ReturnType<typeof import("./worknotes.js").createWorkNotes> | null} */
  let work = null;
  /** The other documents of the folder as read, by their path. @type {Map<string, { title: string, stamp: string, items: Item[] }>} */
  let others = new Map();
  let othersRun = 0;
  /** What to go to once the document that holds it is open and read. @type {{ key: string, tries: number } | null} */
  let wanted = null;
  /** The page of the text in view, as the facsimile follows it: that of the caret, or of the top of the text once the caret is scrolled away. */
  let page = -1;
  /** Text before the first page break counts to the first page. @param {number} pos */
  const pageAt = (pos) => Math.max(0, editor.pageAt(pos));
  let shown = false;

  // The parts of the field

  const here = el("section", { className: "comment-here", attributes: { "aria-label": t("comments.here") } });
  const form = /** @type {HTMLFormElement} */ (el("form", { className: "comment-form", hidden: true, noValidate: true, attributes: { "aria-labelledby": "comment-form-title" } }));
  const tabs = el("div", { className: "segmented comment-tabs", role: "group", attributes: { "aria-label": t("comments.shown") } });
  const search = el("input", { type: "search", id: "comment-search", autocomplete: "off", placeholder: t("comments.search"), attributes: { "aria-label": t("comments.search") } });
  const type = el("select", { id: "comment-type", attributes: { "aria-label": t("comments.kind") } });
  const person = el("select", { id: "comment-person", attributes: { "aria-label": t("comments.person") } });
  const scopeChoice = el("select", { id: "comment-scope", hidden: true, attributes: { "aria-label": t("comments.scope") } }, [el("option", { value: "", textContent: t("comments.thisDocument") }), el("option", { value: "folder", textContent: t("comments.wholeFolder") })]);
  const old = el("input", { type: "checkbox", id: "comment-done" });
  const oldRow = el("label", { className: "comment-done", hidden: true }, [old, t("comments.showDone")]);
  const count = el("p", { id: "comment-count", className: "comment-count", role: "status" });
  const trouble = el("p", { id: "comment-trouble", className: "status", role: "alert", dataset: { state: "error" }, hidden: true });
  const list = el("div", { id: "comment-list", className: "comment-list", role: "list", tabIndex: -1, attributes: { "aria-label": slot.label } });
  panel.append(form, here, el("div", { className: "comment-tools" }, [tabs, search, type, person, scopeChoice, oldRow]), count, trouble, list);

  let which = "all";
  const TABS = ["all", ...(reading ? [] : ["notes", "review"])];
  /** @type {Record<string, HTMLButtonElement>} */
  const tabButtons = Object.fromEntries(TABS.map((name) => [name, button("", () => { which = name; draw(); }, { dataset: { shows: name } })]));
  tabs.append(...Object.values(tabButtons));
  tabs.hidden = reading;

  // The items

  /** Leads the positions of the items on through the edits since they were read. */
  function settle() {
    if (!moved) return;
    for (const x of items) {
      if (x.from < 0) continue;
      const from = moved.mapPos(x.from, 1);
      const to = moved.mapPos(x.to, -1);
      Object.assign(x, from <= to ? { from, to } : { from: to, to });
    }
    moved = null;
  }

  const inOrder = (/** @type {Item[]} */ all) => [...all.filter((x) => x.from >= 0).sort((a, b) => a.from - b.from || b.to - a.to), ...all.filter((x) => x.from < 0)];
  const isOpen = (/** @type {Item} */ x) => x.kind === "entry" || x.note?.state !== "settled";
  const isNote = (/** @type {Item} */ x) => x.kind === "note";

  /** Finds the comments whose words changed since they were written or confirmed, and keeps their former words in the work file. */
  function compare() {
    const seen = new Map(work?.seen().map((x) => [x.id, x.words]) ?? []);
    /** @type {import("./worknotes.js").Seen[]} */
    const fresh = [];
    for (const x of items) {
      if (isNote(x)) continue;
      delete x.before;
      if (x.follows) continue;
      if (!baseline.has(x.key)) baseline.set(x.key, x.words);
      const before = seen.get(x.key) ?? /** @type {string} */ (baseline.get(x.key));
      if (!differ(before, x.words)) continue;
      x.before = before;
      if (!seen.has(x.key)) fresh.push({ id: x.key, words: before });
    }
    if (fresh.length && work && !work.refusal) void work.see(fresh);
  }

  /** Puts the notes as they are now among the items; a note whose place is not known yet is placed by the next reading. @param {{ id: string, from: number, to: number } | null} [placed] */
  function takeNotes(placed = null) {
    settle();
    const known = new Map(items.filter(isNote).map((x) => [x.key, x]));
    let unplaced = false;
    const notes = (work?.notes() ?? []).map((note, index) => {
      const was = known.get(note.id);
      const stays = was && was.note?.from === note.from && was.note?.to === note.to;
      const at = placed?.id === note.id ? { from: placed.from, to: placed.to, place: was?.place ?? "" } : stays ? { from: was.from, to: was.to, place: was.place } : { from: -1, to: -1, place: "", unread: true };
      if (!stays) unplaced = true;
      const words = stays && !placed ? was.words : (note.words ?? "");
      return /** @type {Item} */ ({ kind: "note", key: note.id, index, type: note.type ?? "", texts: noteTexts(note, slot.texts), person: note.by ?? "", ...at, words, ...(stays && !note.near && note.words && differ(note.words, words) ? { before: note.words } : {}), shared: false, follows: false, note });
    });
    items = inOrder([...items.filter((x) => !isNote(x)), ...notes]);
    if (unplaced && read) schedule(0);
  }

  /** Reads the document in the worker, at first as it was opened. */
  async function readNow() {
    clearTimeout(timer);
    const done = await reader.read(editor.state);
    if (!done) return;
    const { answer } = done;
    if (!answer) {
      problem = t("comments.notRead");
      draw();
      return;
    }
    items = answer.items;
    moved = done.changes;
    problem = answer.problem;
    read = true;
    settle();
    compare();
    takeNotes();
    if (done.behind) schedule(0);
    draw();
    showHere();
    if (wanted) {
      const { key } = wanted;
      const found = items.find((x) => x.key === key);
      if (found) {
        wanted = null;
        go(found);
      } else if (!--wanted.tries) {
        wanted = null;
        report("", t("comments.gone"));
      }
    }
  }

  const schedule = (/** @type {number} */ wait) => {
    clearTimeout(timer);
    timer = window.setTimeout(readNow, wait);
  };

  // The list

  /** The items of the documents shown, those of other documents with their path. */
  function pool() {
    settle();
    if (scopeChoice.value !== "folder") return [{ title: "", items }];
    return [{ title: t("comments.thisDocument"), items }, ...[...others.values()].map(({ title, items: found }) => ({ title, items: found }))];
  }

  const matches = {
    all: isOpen,
    notes: (/** @type {Item} */ x) => isNote(x) && (old.checked || isOpen(x)),
    review: (/** @type {Item} */ x) => !isNote(x) && x.before !== undefined,
  };

  /** Fills a filter and keeps its choice where it still exists. @param {HTMLSelectElement} select @param {[string, string][]} options */
  function fill(select, options) {
    // An empty list reads as "", which is a choice of its own.
    const value = select.options.length ? select.value : options[0][0];
    const next = JSON.stringify(options);
    if (select.dataset.options !== next) {
      select.replaceChildren(...options.map(([v, label]) => el("option", { value: v, textContent: label })));
      select.dataset.options = next;
      select.value = options.some(([v]) => v === value) ? value : options[0][0];
    }
    select.hidden = options.length < 3;
    if (select.hidden) select.value = options[0][0];
  }

  /** @type {IntersectionObserver | null} */
  let watcher = null;
  /** What the list shows, so that an unchanged one is not drawn again. */
  let drawn = "";
  /** The view and filters the list was drawn for. */
  let filtering = "";
  /** @type {Item[]} */
  let rows = [];

  function draw() {
    const refusal = work?.problem ?? "";
    trouble.hidden = !refusal && !problem;
    trouble.replaceChildren([problem, refusal].filter(Boolean).join(" "), ...(work?.unsaved && refusal ? [" ", button(t("comments.retry"), retry, { className: "link-button" })] : []));
    const groups = pool();
    const all = groups.flatMap((g) => g.items);
    const numbers = { all: all.filter(matches.all).length, notes: all.filter((x) => isNote(x) && isOpen(x)).length, review: all.filter(matches.review).length };
    const names = { all: t("comments.all"), notes: t("comments.notes"), review: t("comments.review") };
    for (const name of TABS) {
      const key = /** @type {keyof typeof numbers} */ (name);
      tabButtons[name].textContent = `${names[key]} ${t("comments.number", { number: numbers[key] })}`;
      tabButtons[name].setAttribute("aria-pressed", String(which === name));
    }
    if (!shown) return;
    const kind = /** @type {keyof typeof matches} */ (which);
    const inTab = all.filter(matches[kind]);
    const { types, persons } = facets(inTab);
    fill(type, [["*", t("comments.allTypes")], ...types.map((v) => /** @type {[string, string]} */ ([v, v ? typeLabel(slot, v) : t("comments.withoutType")])).sort((a, b) => a[1].localeCompare(b[1]))]);
    fill(person, [["", t("comments.allPersons")], ...persons.map((p) => /** @type {[string, string]} */ ([p, p]))]);
    oldRow.hidden = which !== "notes" || !all.some((x) => isNote(x) && !isOpen(x));
    scopeChoice.hidden = !folder().length;
    const filter = { query: search.value, type: type.value === "*" ? null : type.value, person: person.value };
    const filtered = !!(filter.query.trim() || filter.type !== null || filter.person);
    const found = groups.map((g) => ({ title: g.title, items: matching(g.items.filter(matches[kind]), filter) }));
    rows = found.flatMap((g) => g.items);
    count.textContent = [
      filtered ? t("comments.found", { count: rows.length, total: inTab.length }) : "",
      which === "notes" ? t("comments.countNotes", { count: numbers.notes }) : which === "review" ? t("comments.countReview", { count: numbers.review }) : !read && !problem ? t("comments.reading") : "",
      which === "notes" && !work ? t("comments.noFolder") : "",
      scopeChoice.value === "folder" && othersLeft ? t("comments.readingFolder", { count: othersLeft }) : "",
    ].filter(Boolean).join(" ");
    const now = JSON.stringify([which, found.map((g) => [g.title, g.items.map((x) => [x.key, x.path, x.type, x.texts, x.place, x.words, x.before, x.note?.state, x.from < 0])])]);
    if (now !== drawn) {
      drawn = now;
      drawRows(found);
    }
    // Another choice starts at its first hit, and the whole list again at the page in view.
    const chosen = JSON.stringify([which, filter, scopeChoice.value]);
    if (chosen !== filtering) {
      filtering = chosen;
      list.scrollTop = 0;
      if (!filtered) leadToPage();
    }
    markPage();
  }

  /** Draws the rows in blocks; a block gets its rows once it comes near the part in view. @param {{ title: string, items: Item[] }[]} groups */
  function drawRows(groups) {
    const top = list.scrollTop;
    const held = list.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement).closest("[data-key]")?.dataset.key : undefined;
    watcher?.disconnect();
    watcher = new IntersectionObserver((seen) => seen.forEach((e) => e.isIntersecting && fillBlock(/** @type {HTMLElement} */ (e.target))), { root: list, rootMargin: "600px" });
    const parts = [];
    let at = 0;
    for (const g of groups) {
      if (g.title && g.items.length) parts.push(el("h3", { className: "comment-document", textContent: g.title }));
      for (let i = 0; i < g.items.length; i += BLOCK) {
        const size = Math.min(BLOCK, g.items.length - i);
        const block = el("div", { className: "comment-block", role: "none", dataset: { from: String(at), to: String(at + size) } });
        block.style.minBlockSize = `${size * ROW}px`;
        at += size;
        parts.push(block);
      }
    }
    list.replaceChildren(...parts);
    if (!at) list.append(el("p", { className: "comment-empty", textContent: read || problem ? t("comments.nothing") : "" }));
    for (const block of list.querySelectorAll(".comment-block")) watcher.observe(block);
    list.scrollTop = top;
    if (held) focusRow(held);
  }

  /** @param {HTMLElement} block */
  function fillBlock(block) {
    if (block.firstChild) return;
    watcher?.unobserve(block);
    block.replaceChildren(...rows.slice(Number(block.dataset.from), Number(block.dataset.to)).map(row));
    block.style.minBlockSize = "";
    settle();
    markBlock(block);
  }

  /** The row of an item, drawn if it was not. @param {number} index */
  function rowAt(index) {
    const block = /** @type {HTMLElement | undefined} */ ([...list.querySelectorAll(".comment-block")].find((b) => Number(/** @type {HTMLElement} */ (b).dataset.to) > index));
    if (!block || index < 0) return null;
    fillBlock(block);
    return /** @type {HTMLElement} */ (block.children[index - Number(block.dataset.from)]);
  }
  /** @param {string} key */
  const focusRow = (key) => rowAt(rows.findIndex((x) => x.key === key))?.querySelector("button")?.focus({ preventScroll: true });

  const kindOf = (/** @type {Item} */ x) => {
    const kind = x.type ? typeLabel(slot, x.type) : isNote(x) ? "" : t(slot.type ? "comments.withoutType" : "comments.comment");
    return isNote(x) ? [t(isOpen(x) ? "comments.openNote" : "comments.doneNote"), kind].filter(Boolean).join(", ") : kind;
  };
  /** Whose a note is, since when, and for whom. @param {Item} x */
  const noteLine = (x) => {
    const day = x.note?.at ? new Date(x.note.at) : null;
    return [x.person, day && !Number.isNaN(day.getTime()) ? new Intl.DateTimeFormat(document.documentElement.lang || "en", { dateStyle: "medium" }).format(day) : "", x.note?.for ? t("comments.for", { person: x.note.for }) : ""].filter(Boolean).join(", ");
  };
  const placeOf = (/** @type {Item} */ x) => (x.unread ? "" : x.from < 0 ? t("comments.noPlace") : x.place);

  /** The labels of the texts the edition wants and a comment does not have yet. @param {Item} x @returns {string[]} */
  const lacking = (x) => (reading || isNote(x) || x.follows ? [] : slot.texts.flatMap((/** @type {any} */ f, /** @type {number} */ i) => (f.wanted && !x.texts[i] ? [f.label] : [])));
  /** Those of them that can be written here, which a comment that shows the texts of another leaves to that one. @param {Item} x */
  const writable = (x) => {
    const labels = lacking(x);
    if (!labels.length || x.path) return [];
    try {
      const { fields } = files.entry(x.key, x.index);
      return labels.filter((label) => fields[slot.texts.findIndex((/** @type {any} */ f) => f.label === label)].editable);
    } catch {
      return [];
    }
  };
  /** @param {Item} x */
  const missingLines = (x) => lacking(x).map((label) => el("span", { className: "comment-missing", textContent: `${label}: ${t("apparatus.wanted")}` }));

  /** @param {Item} x */
  function row(x) {
    const text = x.texts.find(Boolean) ?? "";
    const main = button("", () => goTo(x), { className: "comment-row-main" });
    main.append(
      el("span", { className: "comment-row-head" }, [el("strong", { textContent: kindOf(x) }), el("span", { className: "comment-place", textContent: placeOf(x) })]),
      ...(x.words ? [el("q", { className: "comment-words", textContent: short(x.words) })] : []),
      ...(isNote(x) ? [el("span", { className: "comment-note-line", textContent: noteLine(x) })] : []),
      ...(text ? [el("span", { className: "comment-text", textContent: short(text, 400) })] : isNote(x) ? [el("span", { className: "comment-text comment-note-line", textContent: t("comments.mark") })] : []),
      ...missingLines(x),
      ...(x.before === undefined ? [] : [el("span", { className: "comment-before", textContent: t("comments.before", { words: short(x.before) || t("comments.noWords") }) })]),
    );
    const actions = [
      ...(x.before !== undefined && !isNote(x) && !x.path ? [button(t("comments.fits"), () => confirm(x), { className: "link-button" })] : []),
      ...(isNote(x) && !isOpen(x) && !x.path && !work?.refusal ? [button(t("comments.reopen"), () => void put({ .../** @type {OpenNote} */ (x.note), state: "open" }, x.note), { className: "link-button" })] : []),
      // A note without a place cannot be reached through the text.
      ...(isNote(x) && isOpen(x) && !x.path && x.from < 0 && !reading ? noteActions(x) : []),
    ];
    return el("div", { className: "comment-row", role: "listitem", dataset: { key: x.key, ...(isNote(x) ? { note: "" } : {}) } }, [main, actions.length ? el("div", { className: "comment-actions" }, actions) : null]);
  }

  /** @param {HTMLElement} block */
  function markBlock(block) {
    [...block.children].forEach((r, i) => {
      const x = rows[Number(block.dataset.from) + i];
      const on = !!x && !x.path && x.from >= 0 && pageAt(x.from) === page;
      r.toggleAttribute("data-page", on);
      if (on) r.firstElementChild?.setAttribute("aria-description", t("comments.onPage"));
      else r.firstElementChild?.removeAttribute("aria-description");
    });
  }

  /** Marks the rows of the page in view, and leads the list to the first of them when the page changes. @param {number} [next] */
  function markPage(next = page < 0 ? pageAt(editor.selection().from) : page) {
    const turned = next !== page;
    page = next;
    for (const block of list.querySelectorAll(".comment-block")) markBlock(/** @type {HTMLElement} */ (block));
    if (turned && !list.contains(document.activeElement)) leadToPage();
  }

  function leadToPage() {
    const first = rows.findIndex((x) => !x.path && x.from >= 0 && pageAt(x.from) >= page);
    if (first < 0) return;
    const target = rowAt(first);
    if (!target) return;
    list.scrollTop += target.getBoundingClientRect().top - list.getBoundingClientRect().top;
  }

  // The passage at the caret

  /** The items that cover the selection or the caret, from the outside in. */
  function atCaret() {
    settle();
    const { from, to } = editor.selection();
    return items.filter((x) => isOpen(x) && x.from >= 0 && (from === to ? x.from <= from && from <= x.to : x.from < to && x.to > from));
  }

  /** @param {Item} x @returns {HTMLButtonElement[]} */
  const noteActions = (x) =>
    work?.refusal
      ? []
      : [
          button(t("comments.continue"), () => openForm({ mode: "new", range: x.from < 0 || x.note?.near ? null : { from: x.from, to: x.to }, words: x.words, note: x.note })),
          button(t("comments.settle"), () => void put({ .../** @type {OpenNote} */ (x.note), state: "settled" }, x.note).then(() => report("ok", t("comments.settled")))),
        ];

  /** @param {Item} x */
  function card(x) {
    const actions = reading
      ? []
      : isNote(x)
        ? noteActions(x)
        : [
            ...writable(x).map((label) => button(t("apparatus.write", { label }), () => openEdit(x, label))),
            ...(x.shared ? [] : [button(t("card.change"), () => openEdit(x))]),
            button(t("comments.delete"), () => removeEntry(x)),
            ...(x.before === undefined ? [] : [button(t("comments.fits"), () => confirm(x))]),
          ];
    return el("article", { className: "comment-card", dataset: { key: x.key, ...(isNote(x) ? { note: "" } : {}) } }, [
      el("p", { className: "comment-row-head" }, [el("strong", { textContent: kindOf(x) }), el("span", { className: "comment-place", textContent: isNote(x) ? noteLine(x) : placeOf(x) })]),
      ...x.texts.flatMap((text, i) => (text ? [el("p", { className: "comment-full", lang: slot.texts[i]?.attribute === "xml:lang" ? slot.texts[i].value : "" }, [x.texts.length > 1 ? el("span", { className: "comment-note-line", textContent: `${slot.texts[i].label}: ` }) : null, text])] : [])),
      ...missingLines(x),
      x.shared ? el("p", { className: "comment-note-line", textContent: t("comments.shared") }) : null,
      x.before === undefined ? null : el("p", { className: "comment-before", textContent: t("comments.before", { words: x.before || t("comments.noWords") }) }),
      actions.length ? el("div", { className: "comment-actions" }, actions) : null,
    ]);
  }

  let hereDrawn = "";
  function showHere() {
    if (!shown || !form.hidden) return;
    const found = atCaret();
    const now = JSON.stringify([found.map((x) => [x.key, x.type, x.texts, x.place, x.before, x.note?.state]), work?.refusal]);
    if (now === hereDrawn) return;
    hereDrawn = now;
    here.replaceChildren(
      el("div", { className: "comment-here-head" }, [
        el("h3", { textContent: found.length ? t("comments.here") : t("comments.none") }),
        reading ? null : button(t("comments.new"), start, { id: "comment-new", className: found.length ? "" : "primary" }),
      ]),
      ...found.map(card),
    );
  }

  // Going to a passage

  /** @param {Item} x */
  function go(x) {
    settle();
    if (x.unread) return void (wanted = { key: x.key, tries: 4 });
    if (x.from < 0) return report("", t(isNote(x) ? "comments.noteWithoutPlace" : "comments.entryWithoutPlace"));
    select(x.from, x.to);
    showHere();
  }
  /** @param {Item} x */
  async function goTo(x) {
    if (!x.path) return go(x);
    if (await openFrom(x.path)) wanted = { key: x.key, tries: 4 };
  }

  // The form

  /**
   * What the form writes: a new comment on a range that follows the edits of
   * the text, null where a place has yet to be chosen, or the change of a
   * comment.
   * @typedef {{
   *   mode: "new" | "edit", range?: { from: number, to: number } | null, words: string, note?: OpenNote | null,
   *   key?: string, index?: number, was?: string[], type?: string, first?: string,
   *   select?: HTMLSelectElement | null, areas?: HTMLTextAreaElement[], person?: HTMLInputElement | null,
   *   unwritten?: string,
   * }} Task
   */
  /** @type {Task | null} */
  let task = null;
  const status = el("p", { id: "comment-form-status", className: "status", role: "status" });
  const title = el("h3", { id: "comment-form-title", tabIndex: -1 });
  const where = el("p", { className: "comment-form-place" });

  /** The content of the form, to tell whether the person wrote anything. */
  const written = () => JSON.stringify([task?.select?.value ?? "", ...(task?.areas ?? []).map((a) => a.value)]);
  const dirty = () => !!task && written() !== task.first;

  /** The name or sigle the person gave last. The code of the editor record stands in only where the edition does not write it into the comments. */
  const writer = () => prefs.get("writer") ?? (slot.writer ? "" : code());

  /** Says in the form where the comment goes. */
  function showWhere() {
    if (!task) return;
    editor.dispatch({ effects: markPassage.of(task.range ?? null) });
    title.textContent = t(task.mode === "edit" ? "comments.titleEdit" : task.note ? "comments.titleNote" : "comments.titleNew", { words: short(task.words) });
    const lost = task.mode === "new" && !task.range;
    where.replaceChildren(
      ...(lost ? [t("comments.choosePlace"), " ", button(t("comments.takeSelection"), takeSelection)] : []),
    );
    where.hidden = !lost;
  }

  /** The words the person selected, as the range of a comment. @returns {{ range: { from: number, to: number }, words: string } | null} */
  function selected() {
    const { from, to } = editor.selection();
    const s = files.scan();
    const range = wordRange(s, slot.word ?? "", from, to);
    return range && { range, words: wordsIn(s, range.from, range.to, words) };
  }

  function takeSelection() {
    const chosen = selected();
    if (!task || !chosen) return setStatus(status, "error", t("comments.selectFirst"));
    Object.assign(task, chosen);
    setStatus(status, "", "");
    showWhere();
  }

  /** @param {Task} next @returns {boolean} whether it opened, which text already typed prevents */
  function openForm(next) {
    if (task && dirty()) {
      setStatus(status, "error", t("comments.finishFirst"));
      title.focus();
      return false;
    }
    reveal();
    task = next;
    const refusal = work ? work.refusal : t("comments.noFolder");
    const type = next.type ?? next.note?.type ?? "";
    /** @type {HTMLSelectElement | null} */
    let select = null;
    if (slot.type) {
      select = /** @type {HTMLSelectElement} */ (el("select", { id: "comment-form-type" }, [
        el("option", { value: "", textContent: t("comments.chooseKind") }),
        ...slot.type.values.filter((/** @type {any} */ v) => v.offered || v.value === type).map((/** @type {any} */ v) => el("option", { value: v.value, textContent: v.label })),
      ]));
      // A kind outside the list of the edition stays as it is until the person chooses another.
      if (type && ![...select.options].some((o) => o.value === type)) select.append(el("option", { value: type, textContent: type }));
      select.value = type;
    }
    const texts = next.was ?? (next.note ? noteTexts(next.note, slot.texts) : slot.texts.map(() => ""));
    const areas = slot.texts.map((/** @type {any} */ f, /** @type {number} */ i) => el("textarea", { rows: 4, value: texts[i], lang: f.attribute === "xml:lang" ? f.value : "", id: `comment-text-${i}` }));
    // Whoever finishes a note of somebody else sees that person proposed, since the text is theirs.
    const by = next.mode === "new" ? el("input", { id: "comment-writer", type: "text", autocomplete: "off", spellcheck: false, value: next.note?.by || writer() }) : null;
    const field = (/** @type {string} */ label, /** @type {HTMLElement} */ control, wide = true) => el("label", { className: wide ? "comment-field" : "comment-field comment-field-small" }, [el("span", { textContent: label }), control]);
    const canEnter = next.mode === "edit" || !files.problem;
    const enter = el("button", { id: "comment-enter", type: "submit", className: "primary", hidden: !canEnter, textContent: t(next.mode === "edit" ? "comments.applyChange" : "comments.enter"), });
    form.replaceChildren(
      title,
      where,
      el("div", { className: "comment-fields" }, [select && field(t("comments.kind"), select, false), by && field(slot.writer?.label ?? t("comments.writer"), by, false), ...areas.map((/** @type {any} */ a, /** @type {number} */ i) => field(slot.texts[i].label, a))]),
      el("div", { className: "comment-form-actions" }, [
        enter,
        next.mode === "new" && !refusal ? button(t("comments.leaveOpen"), leaveOpen, { id: "comment-keep", className: canEnter ? "" : "primary" }) : null,
        button(t("common.cancel"), () => void cancel(), { id: "comment-cancel" }),
      ]),
      status,
      ...(next.mode === "new" ? [el("p", { className: "comment-note-line", textContent: [canEnter ? "" : files.problem, refusal].filter(Boolean).join(" ") })] : []),
    );
    setStatus(status, "", "");
    Object.assign(next, { select, areas, person: by });
    next.first = written();
    form.hidden = false;
    here.hidden = true;
    showWhere();
    (select && !select.value ? select : (areas[0] ?? title)).focus({ preventScroll: true });
    form.scrollIntoView({ block: "nearest" });
    return true;
  }

  function closeForm() {
    task = null;
    onTyped();
    editor.dispatch({ effects: markPassage.of(null) });
    form.hidden = true;
    form.replaceChildren();
    here.hidden = false;
    hereDrawn = "";
    showHere();
    editor.focus();
  }

  async function cancel() {
    if (dirty()) {
      const answer = await ask({ title: t("comments.discardTitle"), text: t("comments.discardText"), choices: [{ value: "", label: t("comments.goOn") }, { value: "discard", label: t("comments.discard") }] });
      if (answer !== "discard") return;
    }
    closeForm();
  }

  /** Opens the form for the words selected. */
  function start() {
    if (reading) return reveal();
    if (task && dirty()) {
      reveal();
      setStatus(status, "error", t("comments.finishFirst"));
      title.focus();
      return;
    }
    const chosen = selected();
    if (!chosen) {
      reveal();
      return report("", t("comments.selectFirst"));
    }
    openForm({ mode: "new", ...chosen, note: null });
  }

  /** @param {Pick<Item, "key" | "index" | "from" | "to" | "words">} x @param {string} [label] the text to write, else the form begins at its start */
  function openEdit(x, label = "") {
    try {
      const { found, fields } = files.entry(x.key, x.index);
      const opened = openForm({ mode: "edit", words: x.words, range: x.from < 0 ? null : { from: x.from, to: x.to }, key: x.key, index: x.index, type: found.type, was: fields.map((f) => f.value) });
      if (!opened) return;
      // A text with markup is changed in the source, where the markup is seen.
      fields.forEach((f, i) => {
        const area = task?.areas?.[i];
        if (!area || f.editable) return;
        area.value = f.shown;
        area.readOnly = true;
        /** @type {string[]} */ (task?.was)[i] = f.value;
      });
      const locked = fields.some((f) => !f.editable);
      if (locked) setStatus(status, "", t("apparatus.notEditable"));
      if (task) task.first = written();
      if (label) task?.areas?.[slot.texts.findIndex((/** @type {any} */ f) => f.label === label)]?.focus();
    } catch (err) {
      report("error", err instanceof Error ? err.message : String(err));
    }
  }

  const fail = (/** @type {unknown} */ err) => setStatus(status, "error", err instanceof Error ? err.message : String(err));
  /** Remembers the name for the next comment, not where it was that of the note's writer. @param {string} name */
  const remember = (name) => {
    if (name && name !== task?.note?.by) prefs.set("writer", name);
  };

  form.addEventListener("input", () => onTyped());
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!task) return;
    const texts = (task.areas ?? []).map((a) => a.value);
    try {
      if (task.mode === "edit") {
        const kept = /** @type {string[]} */ (task.was);
        const changed = files.change(/** @type {string} */ (task.key), task.index ?? -1, { type: task.select && task.select.value !== task.type ? task.select.value : null, texts: texts.map((v, i) => (task?.areas?.[i].readOnly ? kept[i] : v)), was: kept });
        closeForm();
        if (changed) report("ok", t("apparatus.edited"));
        void readNow();
        return;
      }
      if (!task.range) throw new Error(t("comments.choosePlace"));
      const by = task.person?.value.trim() ?? "";
      const { range, note } = task;
      const kind = task.select?.value ?? "";
      const own = texts.map((v) => signed(v, by, slot.writer?.append));
      const stands = wordsIn(files.scan(), range.from, range.to, words);
      const key = files.add({ ...range, type: kind, texts: own }, note ? [finish.of({ id: note.id, done: true, seen: content(note) })] : []);
      remember(by);
      // The comment stands for the words as they are now, so a later change of them shows, whoever makes it.
      baseline.set(key, stands);
      if (work && !work.refusal) void work.see([{ id: key, words: stands }]);
      // The form followed the edit, so its range is that of the comment in the text as it is now.
      const at = task.range ?? range;
      settle();
      items = inOrder([...items, { kind: "entry", key, index: -1, type: kind, texts: own, person: by, ...at, words: stands, place: "", shared: false, follows: false, note: null }]);
      closeForm();
      draw();
      report("ok", t(note && work?.notes().find((n) => n.id === note.id)?.state === "settled" ? "comments.enteredNote" : "apparatus.added"));
      void readNow();
    } catch (err) {
      fail(err);
    }
  });
  form.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      form.requestSubmit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (dirty()) setStatus(status, "", t("comments.escape"));
      else closeForm();
    }
  });

  /** Changes a note and draws it at once. @param {OpenNote} note @param {OpenNote | null} from the version it was made from @param {{ from: number, to: number } | null} [at] */
  function put(note, from, at = null) {
    const stored = work ? work.put(note, from) : Promise.resolve();
    takeNotes(at && { id: note.id, ...at });
    draw();
    hereDrawn = "";
    showHere();
    return stored;
  }

  /** Keeps what the form holds as an open note in the work file. */
  async function leaveOpen() {
    if (!task) return;
    try {
      if (!work) throw new Error(t("comments.noFolder"));
      if (work.refusal) throw new Error(work.refusal);
      const by = task.person?.value.trim() ?? "";
      if (!by) {
        task.person?.focus();
        throw new Error(t("comments.writerMissing"));
      }
      const { range, note } = task;
      // A note that lost its place keeps the words and the identifiers it had until a new place is chosen.
      const place = range ? noteAnchor(files.scan(), words?.element ?? "", range.from, range.to) : note ? { from: note.from, to: note.to, near: !!note.near } : null;
      if (!place) throw new Error(t("comments.noIdentifier"));
      const texts = (task.areas ?? []).map((a) => a.value.trim());
      const further = Object.fromEntries(slot.texts.flatMap((/** @type {any} */ f, /** @type {number} */ i) => (i && texts[i] ? [[fieldKey(f, i), texts[i]]] : [])));
      const { near: _near, further: _further, type: _type, ...rest } = note ?? /** @type {any} */ ({});
      const kind = task.select?.value ?? "";
      // Changed elsewhere meanwhile, the note is kept beside this one, whose name is settled here so that a later try writes no third.
      const now = note && work.notes().find((n) => n.id === note.id);
      const apart = !!now && content(now) !== content(note);
      /** @type {OpenNote} */
      const next = {
        id: `n_${crypto.randomUUID()}`,
        ...rest,
        ...(apart ? { id: `n_${crypto.randomUUID()}` } : {}),
        from: place.from,
        to: place.to,
        text: texts[0] ?? "",
        ...(kind ? { type: kind } : {}),
        ...(Object.keys(further).length ? { further } : {}),
        words: range ? wordsIn(files.scan(), range.from, range.to, words) : task.words,
        ...(place.near ? { near: true } : {}),
        by,
        at: new Date().toISOString(),
        state: "open",
      };
      remember(by);
      const held = task;
      const typed = written();
      // Set before the write, so a second click or a later try writes the same note.
      held.note = next;
      await put(next, apart ? null : (note ?? null), range);
      if (task !== held) return;
      // Until the file holds the note the form stays, so a draft of the program around the editor has it.
      if (work?.unsaved) {
        held.unwritten = typed;
        throw new Error(work.problem);
      }
      // What was typed while the file was written is not in it yet.
      if (written() !== typed) return;
      closeForm();
      if (!work?.problem) report("ok", t("comments.kept"));
    } catch (err) {
      fail(err);
    }
  }

  /** Writes the notes again and closes the form of the one that could not be written. */
  async function retry() {
    const held = task;
    await work?.retry();
    if (work?.unsaved || !held?.unwritten || task !== held || written() !== held.unwritten) return;
    closeForm();
    report("ok", t("comments.kept"));
  }

  /** @param {Item} x */
  function removeEntry(x) {
    try {
      files.remove(x.key, x.index, { type: x.type, texts: x.texts });
      settle();
      items = items.filter((y) => y !== x);
      hereDrawn = "";
      draw();
      showHere();
      editor.focus();
      report("ok", t("apparatus.deleted"));
      void readNow();
    } catch (err) {
      report("error", err instanceof Error ? err.message : String(err));
    }
  }

  /** The person says that a comment still fits its changed words. @param {Item} x */
  function confirm(x) {
    baseline.set(x.key, x.words);
    if (work && !work.refusal) void work.see([{ id: x.key, words: x.words, ...(writer() ? { by: writer() } : {}), at: new Date().toISOString() }], true);
    compare();
    draw();
    hereDrawn = "";
    showHere();
    if (list.contains(document.activeElement) || document.activeElement === document.body) (rows[0] ? rowAt(0)?.querySelector("button") : tabButtons[which])?.focus();
  }

  // The other documents of the folder

  let othersLeft = 0;
  async function readOthers() {
    const run = ++othersRun;
    const all = folder();
    others = new Map([...others].filter(([path]) => all.some((d) => d.path === path)));
    othersLeft = all.length;
    draw();
    for (const { path, title } of all) {
      if (run !== othersRun) return;
      const found = await readFrom(path).catch(() => null);
      if (run !== othersRun) return;
      if (!found) others.delete(path);
      else if (others.get(path)?.stamp !== found.stamp) {
        const answer = await askWorker({ kind: "comments", request: { slot, text: found.text, entries: found.entries, notes: found.notes, words, view } }, `comments ${path}`);
        if (run !== othersRun) return;
        others.set(path, { title, stamp: found.stamp, items: (answer?.items ?? []).map((/** @type {Item} */ x) => ({ ...x, path })) });
      }
      othersLeft--;
      draw();
    }
  }
  scopeChoice.addEventListener("change", () => (scopeChoice.value === "folder" ? void readOthers() : draw()));

  // Showing the field

  /** Brings the field into view, also where the right column is hidden. */
  function reveal() {
    if ($("workspace").dataset.facs === "hidden") $("facs-show").click();
    columns.show("comments");
    if (matchMedia("(width < 50rem)").matches) panel.scrollIntoView({ block: "start" });
  }
  let searchTimer = 0;
  search.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = window.setTimeout(draw, 150);
  });
  for (const control of [type, person, old]) control.addEventListener("change", draw);
  list.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const at = rows.findIndex((x) => x.key === /** @type {HTMLElement} */ (e.target).closest("[data-key]")?.getAttribute("data-key"));
    if (at < 0) return;
    e.preventDefault();
    if (e.key === "ArrowUp" && at === 0) return search.focus();
    const next = rowAt(Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))?.querySelector("button");
    next?.focus();
    next?.scrollIntoView({ block: "nearest" });
  });
  search.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== "ArrowDown") return;
    e.preventDefault();
    rowAt(0)?.querySelector("button")?.focus();
  });
  // A pointer leaves the focus in the text, whose selection the comment is about.
  opener.addEventListener("mousedown", (/** @type {MouseEvent} */ e) => e.preventDefault());
  opener.addEventListener("click", start);
  columns.offer("comments", () => {
    shown = true;
    draw();
    showHere();
  });
  tabs.append(explanation(t("comments.notes"), [t("comments.explain"), slot.texts.some((/** @type {any} */ f) => f.wanted) ? t("comments.explainWanted", { texts: joined(slot.texts.filter((/** @type {any} */ f) => f.wanted).map((/** @type {any} */ f) => f.label), "disjunction") }) : ""].filter(Boolean).join(" ")));

  return {
    reveal,
    /** Opens the comment at an open place for the text it lacks. @param {{ from: number, to: number }} place */
    openWanted(place) {
      reveal();
      const found = reading ? null : files.wantedAt(place);
      if (!found) return showHere();
      const { fields } = files.entry(found.key, found.index);
      openEdit({ ...found, words: wordsIn(files.scan(), found.from, found.to, words) }, slot.texts.find((/** @type {any} */ f, /** @type {number} */ i) => f.wanted && !fields[i].shown)?.label);
    },
    start,
    /** A document opened: the list is read once its first check has answered. @param {Promise<unknown>} answered */
    opened(answered) {
      items = [];
      moved = null;
      problem = "";
      read = false;
      baseline = new Map();
      work = null;
      others = new Map();
      othersRun++;
      othersLeft = 0;
      scopeChoice.value = "";
      page = -1;
      if (task) closeForm();
      hereDrawn = "";
      clearTimeout(timer);
      const waits = reader.opened(editor.state);
      draw();
      showHere();
      // The words are read as the document was opened, also where the person has edited it by then.
      const go = () => {
        if (waits()) void readNow();
      };
      answered.then(go, go);
    },
    /** The work file beside the document, once it is known, or null once the document is another file. @param {typeof work} notes */
    attach(notes) {
      // A note no file holds yet is not given up with its work file.
      if (!notes && work?.unsaved) return;
      work = notes;
      // A draft set in at the opening says it before the notes are here.
      const says = editor.state.field(finished, false);
      if (says?.size) notes?.follow(says);
      hereDrawn = "";
      if (!notes) {
        takeNotes();
        draw();
        showHere();
      }
    },
    /** The notes or the state of a work file changed. @param {typeof work} notes */
    notesChanged(notes) {
      if (notes !== work) return;
      if (read) compare();
      takeNotes();
      draw();
      showHere();
      if (task && !form.querySelector("#comment-keep") && task.mode === "new" && work && !work.refusal && !dirty()) openForm({ ...task });
    },
    /** What the text says about notes that became comments. @param {import("./worknotes.js").Finished} done */
    follow(done) {
      work?.follow(done);
    },
    /** An edit of the document, or null for one of a companion alone. @param {any} changes */
    changed(changes) {
      reader.edit(changes);
      if (changes) {
        moved = moved ? moved.compose(changes) : changes;
        if (task?.range) {
          const from = changes.mapPos(task.range.from, 1);
          const to = changes.mapPos(task.range.to, -1);
          task.range = from < to ? { from, to } : null;
          // An effect cannot enter the transaction this answers.
          if (!task.range) queueMicrotask(showWhere);
        }
      }
      // The first reading still waits for the check of the opened text, unless it was tried and failed.
      if (read || problem) schedule(REST);
    },
    caretMoved() {
      clearTimeout(caretTimer);
      if (shown) caretTimer = window.setTimeout(() => {
        if (panel.hidden) return;
        settle();
        markPage(pageAt(editor.selection().from));
        showHere();
      }, CARET_REST);
    },
    /** The text was scrolled away from the caret to another page. @param {number} next */
    scrolled(next) {
      if (!shown || panel.hidden) return;
      settle();
      markPage(Math.max(0, next));
    },
    /** The document was saved in the file it was opened from. @param {any} state the state that was written */
    saved: (state) => work?.documentSaved(state.field(finished)),
    /** What would be lost with the document, in a sentence, or "". */
    draft: () => (dirty() ? t("comments.draft") : work?.unsaved ? t("comments.draftNotes") : ""),
    /** Whether a note is in no file yet. */
    get notesUnsaved() {
      return !!work?.unsaved;
    },
    /** The comment being written, as data; null where nothing was typed. @returns {Pending | null} */
    pending() {
      if (!task || !dirty()) return null;
      const { mode, words, range = null, note = null, key = "", index = -1 } = task;
      return { mode, words, range, note, key, index, type: task.select?.value ?? "", texts: (task.areas ?? []).map((a) => a.value), by: task.person?.value ?? "" };
    },
    /** Puts a comment written before into its form again, over the text it was written for; false where its entry is gone. @param {Pending} was */
    resume(was) {
      if (task && dirty()) return false;
      if (was.mode === "edit") openEdit({ key: was.key, index: was.index, from: was.range?.from ?? -1, to: was.range?.to ?? -1, words: was.words });
      else openForm({ mode: "new", range: was.range, words: was.words, note: was.note });
      if (!task || (was.mode === "edit" && task.key !== was.key)) return false;
      if (task.select) {
        if (was.type && ![...task.select.options].some((o) => o.value === was.type)) task.select.append(el("option", { value: was.type, textContent: was.type }));
        task.select.value = was.type;
      }
      task.areas?.forEach((a, i) => {
        if (!a.readOnly) a.value = was.texts[i] ?? "";
      });
      if (task.person) task.person.value = was.by;
      // What a draft gave back is in no file, also where it equals the note the form began with.
      task.first = "";
      return true;
    },
    /** Waits for a write of the work file that runs. */
    settled: () => work?.settled() ?? Promise.resolve(),
  };
}
