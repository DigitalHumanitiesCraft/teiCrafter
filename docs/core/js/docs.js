// The documents of the repository by collection, from a prebuilt index
// (tools/build-document-index.mjs). The list carries title, pages, open spots
// and working state per document, so it stays usable with many documents
// without reading every file. Collections, their labels and descriptions come
// from the edition. A document loaded from the list is saved by
// download or to a chosen file; opening it from the local clone with the open
// button, or from a folder the edition lets the list open, saves it in place.

import { fold } from "./register.js";
import { $, arrowNavigation, icon } from "./ui.js";
import { t } from "./labels.js";

/**
 * @typedef {{ path: string, objectId: string, title: string, pages: number, open: number | null | "checking", status: string, shelfmark?: string }} DocEntry
 * as the index records it. What an entry shows may differ: `open` is, for the
 * open document, null when its open spots were not checked and "checking"
 * while their check runs.
 */

/** Whether two document snapshots (strings or CodeMirror Text references) hold the same text. @param {any} a @param {any} b */
const sameDoc = (a, b) => a === b || (!!a && !!b && typeof a !== "string" && typeof b !== "string" && a.eq?.(b) === true);

/**
 * The state of an entry as icon, full name and the words shown beside it. A
 * draft without open spots is the common case and stays quiet.
 * @param {DocEntry & { ready?: boolean }} d
 */
function stateOf(d) {
  if (d.status === "approved") return { key: "approved", icon: "ok", name: t("state.approved"), words: t("state.approved") };
  if (d.ready) return { key: "ready", icon: "validate", name: t("state.ready"), words: t("docs.ready") };
  // Not checked is not free of open spots, so the entry does not go quiet.
  if (d.open === null) return { key: "unchecked", icon: "unchecked", name: t("work.unchecked"), words: t("check.notChecked") };
  // A check that runs has no count yet, neither the one of the index nor zero.
  if (d.open === "checking") return { key: "checking", icon: "task", name: t("work.checking"), words: t("docs.checking") };
  if (d.open) return { key: "open", icon: "task", name: t("work.count", { count: d.open }), words: t("docs.openWord") };
  return { key: "draft", icon: "", name: t("state.draft"), words: "" };
}

/**
 * @param {{
 *   index: string | null,
 *   collections: { key: string, label: string, description: string }[],
 *   current: () => { path: string, open: number | null | "checking", status: string | null, ready: boolean },
 *   choose: (path: string) => void,
 *   titleParts: (title: string) => { title: string, shelfmark: string },
 *   canCreate?: boolean,
 *   folder?: boolean,
 * }} options `current` describes the open document, with `open` null when
 * its open spots were not checked and "checking" while their check runs, and
 * `status` null while no check has read it. `choose` opens another document,
 * by the path of the index or, for a document of an opened folder, by a path
 * that begins with "folder:".
 * `titleParts` takes a shelfmark out of a title. `canCreate` says that the
 * dialog offers a new document, and `folder` that it offers to open a folder,
 * so it opens also without collections.
 */
export function createDocumentList({ index, collections: configured, current, choose, titleParts, canCreate = false, folder = false }) {
  const dialog = /** @type {HTMLDialogElement} */ ($("docs-dialog"));
  const query = /** @type {HTMLInputElement} */ ($("docs-query"));
  /** The collections of the served index. @type {{ key: string, label: string, description: string, documents: (DocEntry & { ready?: boolean })[] }[]} */
  let served = [];
  /** The collections of a folder the person opened, which stand before them. @type {typeof served} */
  let opened = [];
  /** @type {typeof served} */
  let collections = [];
  let collectionFilter = "";
  let answeredIndex = false;
  /**
   * What the checks of this session answered for the text each file holds, as
   * opened or last saved, by path, which the list shows once the document is
   * left; an answer for a text that was discarded never.
   * @type {Map<string, { text: string | { eq?: (other: any) => boolean }, open?: number | null, status?: string }>}
   */
  const answers = new Map();

  /**
   * What an entry shows. The open document shows the state of the editor. Any
   * other entry speaks of its file: what the checks answered for the text the
   * file holds, else the index. The index entries stay as read, so nothing a
   * discarded text was found to have outlives it, whenever the list is drawn.
   * @param {DocEntry} d @param {ReturnType<typeof current>} now
   * @returns {DocEntry & { ready?: boolean }}
   */
  function display(d, now) {
    const a = answers.get(d.path);
    // A text without revisionDesc/@status is a draft, as the index records it.
    const status = a?.status === undefined ? d.status : a.status || "draft";
    if (d.path !== now.path) return { ...d, open: a?.open === undefined ? d.open : a.open, status };
    return { ...d, open: now.open, status: now.status === null ? status : now.status || "draft", ready: now.ready };
  }

  /** @param {DocEntry & { ready?: boolean }} d @param {string} currentPath */
  function renderEntry(d, currentPath) {
    const b = Object.assign(document.createElement("button"), { type: "button", className: "result doc-item" });
    if (d.path === currentPath) b.setAttribute("aria-current", "true");
    b.dataset.object = d.objectId;
    const { title, shelfmark } = titleParts(d.title);
    // A document without page breaks, as a poem from print, names no count of pages.
    const meta = [d.shelfmark || shelfmark || d.objectId, d.pages ? t("docs.pages", { count: d.pages }) : ""].filter(Boolean).join(", ");
    const state = stateOf(d);
    const tag = Object.assign(document.createElement("span"), { className: "doc-state-icon" });
    tag.dataset.state = state.key;
    if (state.icon) tag.append(icon(state.icon, state.name));
    const words = Object.assign(document.createElement("span"), { ariaHidden: "true" });
    if (state.key === "open") words.append(Object.assign(document.createElement("b"), { className: "doc-open-count", textContent: String(d.open) }));
    words.append(state.words);
    tag.append(words);
    b.append(Object.assign(document.createElement("strong"), { textContent: title }), Object.assign(document.createElement("span"), { className: "doc-meta-line", textContent: meta }), tag);
    b.addEventListener("click", () => {
      dialog.close();
      if (d.path !== currentPath) choose(d.path);
    });
    const li = document.createElement("li");
    li.append(b);
    return li;
  }

  /**
   * The count line of a collection: documents, and how many of them are
   * accepted or have open spots, where there are any. A
   * document whose check runs counts in neither total until it has answered.
   * @param {DocEntry[]} docs
   */
  const countLine = (docs) => {
    const known = docs.filter((d) => d.open !== "checking");
    return [
      t("docs.count", { count: docs.length }),
      ...[
        { n: known.filter((d) => d.status === "approved").length, what: "docs.countApproved" },
        { n: known.filter((d) => typeof d.open === "number" && d.open > 0).length, what: "docs.countOpen" },
      ].flatMap(({ n, what }) => (n ? [t(what, { count: n })] : [])),
    ].join(", ");
  };

  function renderDocs() {
    const now = current();
    const words = fold(query.value).split(/\s+/).filter(Boolean);
    const state = $("docs-state").value;
    const currentPath = now.path;
    const list = $("docs-list");
    list.replaceChildren();
    let shown = 0;
    let total = 0;
    for (const c of collections) {
      total += c.documents.length;
      if (collectionFilter && c.key !== collectionFilter) continue;
      const all = c.documents.map((d) => display(d, now));
      const docs = all.filter((d) => {
        const hay = fold(`${d.title} ${d.objectId} ${d.shelfmark ?? ""} ${c.label}`);
        if (!words.every((w) => hay.includes(w))) return false;
        // A document whose check runs may belong to any state, so no filter hides it meanwhile.
        if (!state || d.open === "checking") return true;
        if (state === "open") return typeof d.open === "number" && d.open > 0;
        return d.status === state;
      });
      if (!docs.length) continue;
      shown += docs.length;
      const heading = Object.assign(document.createElement("h3"), { className: "results-heading" });
      const name = Object.assign(document.createElement("span"), { textContent: c.label });
      heading.append(name, Object.assign(document.createElement("span"), { className: "docs-progress", textContent: countLine(all) }));
      const ul = Object.assign(document.createElement("ul"), { className: "results" });
      ul.append(...docs.map((d) => renderEntry(d, currentPath)));
      const section = document.createElement("section");
      section.append(heading, ul);
      list.append(section);
    }
    $("docs-count").textContent = shown === total ? t("docs.count", { count: total }) : t("docs.shownOf", { shown, count: total });
    // The count is only announced, so a search without a hit also says so where the list stands.
    if (total && !shown) list.append(Object.assign(document.createElement("p"), { className: "docs-none", textContent: t("docs.none") }));
  }

  function renderCollectionChips() {
    const box = $("docs-collections");
    box.replaceChildren();
    for (const c of [{ key: "", label: t("docs.all"), description: "" }, ...collections]) {
      const b = Object.assign(document.createElement("button"), { type: "button", className: "chip", textContent: c.label });
      b.setAttribute("aria-pressed", String(c.key === collectionFilter));
      if (c.description) b.dataset.tip = c.description;
      b.addEventListener("click", () => {
        collectionFilter = c.key;
        renderCollectionChips();
        renderDocs();
        // The pressed chip was replaced; focus goes to its successor.
        /** @type {HTMLElement | null} */ (box.querySelector("[aria-pressed='true']"))?.focus();
      });
      box.append(b);
    }
  }

  // The title of the document is the way to another one, from the collections
  // or from the disk. Without collections only the disk is left.
  $("docs-button").addEventListener("click", () => {
    if (answeredIndex && !collections.length && !canCreate && !folder) {
      $("tei-open").click();
      return;
    }
    renderCollectionChips();
    renderDocs();
    dialog.showModal();
    if (!collections.length) {
      $("tei-open").focus();
      return;
    }
    // The last search stays and is selected, so typing replaces it.
    query.focus();
    query.select();
  });
  $("tei-open").addEventListener("click", () => dialog.close());
  query.addEventListener("input", renderDocs);
  // Escape closes the list at once; a search field would first clear itself,
  // and the search is kept for the next opening.
  query.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    dialog.close();
  });
  $("docs-state").addEventListener("change", renderDocs);
  arrowNavigation(dialog, ".doc-item", query);

  // Without a document index of the edition the list stays empty, and a file is opened from the computer.
  (index ? fetch(index, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : { collections: [] })) : Promise.resolve({ collections: [] }))
    .then((data) => {
      // The configuration names and explains the collections; the index fills them.
      served = (data.collections ?? []).map((/** @type {any} */ c) => {
        const known = configured.find((k) => k.key === c.key);
        return { key: c.key, label: known?.label ?? c.label, description: known?.description ?? "", documents: c.documents ?? [] };
      });
    })
    .catch(() => {})
    .finally(() => {
      answeredIndex = true;
      showCollections();
    });

  /** A path of the index or of an opened folder, below the site or the folder, as one file is named in both. @param {string} path */
  const fileOf = (path) => path.replace(/^folder:\d+\//, "").replace(/^(\.\/)+/, "");

  /**
   * Shows the collections of the folder and of the index, and without any
   * only the ways to a file. A document of the index that the folder holds
   * stands once, as the entry of the folder, which saves in place.
   */
  function showCollections() {
    const inFolder = new Set(opened.flatMap((c) => c.documents.map((d) => fileOf(d.path))));
    const rest = served.map((c) => ({ ...c, documents: c.documents.filter((d) => !inFolder.has(fileOf(d.path))) })).filter((c) => c.documents.length);
    collections = [...opened, ...rest];
    if (collectionFilter && !collections.some((c) => c.key === collectionFilter)) collectionFilter = "";
    $("start-docs").hidden = !collections.length && !folder;
    $("docs-arrow").toggleAttribute("hidden", !collections.length && !folder);
    if (!collections.length) $("docs-button").dataset.tip = canCreate ? t("docs.openOrCreate") : t("start.open");
    // Without collections the dialog holds only the ways to a file, without search and filters.
    dialog.toggleAttribute("data-files-only", !collections.length);
    if (dialog.open) {
      renderCollectionChips();
      renderDocs();
    }
  }

  return {
    /**
     * Shows the documents of an opened folder before those of the index, in
     * place of an earlier folder, with the sentence on what could not be read.
     * @param {{ key: string, label: string, description: string, documents: DocEntry[] }[]} found @param {string} note
     */
    showFolder(found, note) {
      // The keys of the folder are kept apart from those of the index, so a filter chooses one of them.
      opened = found.map((c) => ({ ...c, key: `folder:${c.key}` }));
      $("docs-folder-status").textContent = note;
      showCollections();
    },
    /**
     * Records what the checks answered for the text the file of a document of
     * the list holds; an answer for another text of that file takes the place
     * of the earlier one.
     * @param {string} path @param {string | { eq?: (other: any) => boolean }} text @param {{ open?: number | null, status?: string }} found
     */
    remember(path, text, found) {
      let answer = answers.get(path);
      if (!answer || !sameDoc(answer.text, text)) answers.set(path, (answer = { text }));
      Object.assign(answer, found);
    },
    /** Drops the answer for a file, whose entry then shows the index. @param {string} path */
    forget(path) {
      answers.delete(path);
    },
  };
}
