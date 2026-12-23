// The search over every document of the opened folder, in the right column
// (js/columns.js). The documents are asked one after the other
// (js/folderreader.js), so the first places stand before the last document is
// read, and a new query ends the one before it between two documents.

import { createHitList } from "./hitlist.js";
import { list, t } from "./labels.js";
import { $ } from "./ui.js";

/** How many places of a document are shown at first, and how many more at a time. */
const FIRST = 50;
const MORE = 200;
/** How long the typing rests before the search starts, in milliseconds. */
const PAUSE = 250;

/**
 * @param {{
 *   reader: ReturnType<typeof import("./folderreader.js").createFolderReader>,
 *   columns: ReturnType<typeof import("./columns.js").createColumns>,
 *   letters: boolean,
 *   openPlace: (path: string, hit: import("./hitlist.js").Place) => Promise<"shown" | "kept" | "moved">,
 *   report: (state: "ok" | "error" | "", message: string) => void,
 * }} options `letters` says whether the edition names a plain form of its
 *   special letters, `openPlace` opens a document at a place and says whether
 *   it stands there
 */
export function createFolderSearch({ reader, columns, letters, openPlace, report }) {
  const query = /** @type {HTMLInputElement} */ ($("search-query"));
  const exact = /** @type {HTMLInputElement} */ ($("search-exact"));
  const status = $("search-status");
  const results = $("search-results");
  let timer = 0;
  /** Counts the searches, so a later one ends an earlier one. */
  let running = 0;

  const hits = createHitList(results, {
    async open(path, hit) {
      if ((await openPlace(path, hit)) !== "moved") return;
      report("error", t("search.moved"));
      run();
    },
  });

  async function run() {
    clearTimeout(timer);
    const mine = ++running;
    const text = query.value.trim();
    const { documents, unread } = reader.documents();
    $("search-folder").hidden = documents.length > 0 || $("docs-folder").hidden;
    hits.clear();
    results.removeAttribute("aria-busy");
    if (!documents.length || [...text].length < 2) {
      status.textContent = documents.length ? t(letters ? "search.hintLetters" : "search.hint") : t("search.noFolder");
      return;
    }
    const asked = { query: text, exact: exact.checked };
    const failed = [...unread];
    let count = 0;
    let found = 0;
    results.setAttribute("aria-busy", "true");
    for (const [i, { path, title }] of documents.entries()) {
      status.textContent = t("search.running", { done: i + 1, all: documents.length });
      try {
        const answer = await reader.search(path, { ...asked, skip: 0, limit: FIRST });
        if (mine !== running) return;
        if (!answer.count) continue;
        count += answer.count;
        found++;
        hits.add({ path, title, count: answer.count, hits: answer.hits, more: async (skip) => (await reader.search(path, { ...asked, skip, limit: MORE })).hits });
      } catch (err) {
        if (mine !== running) return;
        failed.push(`${title} (${err instanceof Error ? err.message : String(err)})`);
      }
    }
    results.removeAttribute("aria-busy");
    status.textContent = [count ? t("search.found", { count, documents: t("search.documents", { count: found }) }) : t("search.nothing", { text }), failed.length ? t("folder.unread", { names: list(failed) }) : ""].filter(Boolean).join(" ");
  }

  query.addEventListener("input", () => {
    clearTimeout(timer);
    // What was asked before no longer interests anyone, so its next document is not read.
    running++;
    timer = window.setTimeout(run, PAUSE);
  });
  exact.addEventListener("change", run);
  $("search-form").addEventListener("submit", (/** @type {Event} */ e) => {
    e.preventDefault();
    run();
  });
  $("search-folder").addEventListener("click", () => $("docs-folder").click());
  columns.offer("search", () => {
    if (!results.childElementCount) run();
  });

  return {
    /** Shows the search with the field ready, filled with a text where one is given. @param {string} text */
    show(text) {
      if (!$("facs-show").hidden) $("facs-show").click();
      columns.show("search");
      if (text) query.value = text;
      if (text) run();
      query.focus();
      query.select();
    },
    /** Another folder was opened. */
    refresh: run,
    /** @param {string} path @param {any} changes */
    changed: (path, changes) => hits.moved(path, changes),
  };
}
