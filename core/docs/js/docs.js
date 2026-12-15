// The documents of the repository by collection, from a prebuilt index
// (tools/build-document-index.mjs). The list carries title, pages, open spots
// and working state per document, so it stays usable with many documents
// without reading every file. Collections, their labels and descriptions come
// from the source configuration. A document loaded from the list is saved by
// download or to a chosen file; opening it from the local clone with the open
// button saves it in place.

import { concepts } from "./concepts.js";
import { fold } from "./register.js";
import { $, arrowNavigation } from "./ui.js";

/**
 * @typedef {{ path: string, objectId: string, title: string, pages: number, open: number | null | "checking", status: string, shelfmark?: string }} DocEntry
 * as the index records it. What an entry shows may differ: `open` is, for the
 * open document, null when its open spots were not checked and "checking"
 * while their check runs.
 */

/**
 * The state of an entry as icon, accessible name and tooltip. The common case,
 * a draft without open spots, stays quiet; accepted, ready and open stand out.
 * @param {DocEntry & { ready?: boolean }} d
 */
function stateOf(d) {
  if (d.status === "approved") return { key: "approved", icon: "#i-ok", name: "Abgenommen", tip: concepts.acceptance };
  if (d.ready) return { key: "ready", icon: "#i-validate", name: "Bereit zur Abnahme", tip: concepts.workingState };
  // Not checked is not free of open spots, so the entry does not go quiet.
  if (d.open === null) return { key: "unchecked", icon: "#i-unchecked", name: "Offene Stellen nicht geprüft", tip: concepts.openSpot };
  // A check that runs has no count yet, neither the one of the index nor zero.
  if (d.open === "checking") return { key: "checking", icon: "#i-task", name: "Offene Stellen werden geprüft", tip: concepts.openSpot };
  if (d.open) return { key: "open", icon: "#i-task", name: d.open === 1 ? "1 offene Stelle" : `${d.open} offene Stellen`, tip: concepts.openSpot };
  return { key: "draft", icon: "#i-draft", name: "In Bearbeitung", tip: concepts.workingState };
}

/**
 * @param {{
 *   index: string,
 *   collections: { key: string, label: string, description: string }[],
 *   current: () => { path: string, open: number | null | "checking", status: string | null, ready: boolean },
 *   answered: (path: string) => { open?: number | null, status?: string } | null,
 *   choose: (path: string) => void,
 * }} options `current` describes the open document, with `open` null when
 * its open spots were not checked and "checking" while their check runs, and
 * `status` null while no check has read it. `answered` gives what the checks
 * of this session answered for the text a file holds, as opened or last
 * saved, an answer for a text that was discarded never. `choose` opens
 * another document.
 */
export function createDocumentList({ index, collections: configured, current, answered, choose }) {
  const dialog = /** @type {HTMLDialogElement} */ ($("docs-dialog"));
  const query = /** @type {HTMLInputElement} */ ($("docs-query"));
  /** @type {{ key: string, label: string, description: string, documents: (DocEntry & { ready?: boolean })[] }[]} */
  let collections = [];
  let collectionFilter = "";

  /**
   * What an entry shows. The open document shows the state of the editor. Any
   * other entry speaks of its file: what the checks answered for the text the
   * file holds, else the index. The index entries stay as read, so nothing a
   * discarded text was found to have outlives it, whenever the list is drawn.
   * @param {DocEntry} d @param {ReturnType<typeof current>} now
   * @returns {DocEntry & { ready?: boolean }}
   */
  function display(d, now) {
    const a = answered(d.path);
    // A text without revisionDesc/@status is a draft, as the index records it.
    const status = a?.status === undefined ? d.status : a.status || "draft";
    if (d.path !== now.path) return { ...d, open: a?.open === undefined ? d.open : a.open, status };
    return { ...d, open: now.open, status: now.status === null ? status : now.status || "draft", ready: now.ready };
  }

  /** @param {string} icon @param {string} name */
  function icon(icon, name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "icon");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", name);
    const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", icon);
    svg.append(use);
    return svg;
  }

  /** @param {DocEntry & { ready?: boolean }} d @param {string} currentPath */
  function renderEntry(d, currentPath) {
    const b = Object.assign(document.createElement("button"), { type: "button", className: "result doc-item" });
    if (d.path === currentPath) b.setAttribute("aria-current", "true");
    const meta = [d.objectId, d.pages === 1 ? "1 Seite" : `${d.pages} Seiten`].join(" | ");
    const state = stateOf(d);
    const tag = Object.assign(document.createElement("span"), { className: "doc-state-icon" });
    tag.dataset.state = state.key;
    tag.title = `${state.name}. ${state.tip}`;
    tag.append(icon(state.icon, state.name));
    if (state.key === "open") tag.append(Object.assign(document.createElement("span"), { className: "doc-open-count", textContent: String(d.open) }));
    b.append(Object.assign(document.createElement("strong"), { textContent: d.title }), Object.assign(document.createElement("span"), { className: "doc-meta-line", textContent: meta }), tag);
    b.addEventListener("click", () => {
      dialog.close();
      if (d.path !== currentPath) choose(d.path);
    });
    const li = document.createElement("li");
    li.append(b);
    return li;
  }

  /**
   * The count line of a collection: documents, accepted, with open spots. A
   * document whose check runs counts in neither total until it has answered.
   * @param {DocEntry[]} docs
   */
  const countLine = (docs) => {
    const known = docs.filter((d) => d.open !== "checking");
    return [
      docs.length === 1 ? "1 Dokument" : `${docs.length} Dokumente`,
      `${known.filter((d) => d.status === "approved").length} abgenommen`,
      `${known.filter((d) => typeof d.open === "number" && d.open > 0).length} mit offenen Stellen`,
    ].join(" | ");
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
        const hay = fold(`${d.title} ${d.objectId} ${d.shelfmark ?? ""}`);
        if (!words.every((w) => hay.includes(w))) return false;
        // A document whose check runs may belong to any state, so no filter hides it meanwhile.
        if (!state || d.open === "checking") return true;
        if (state === "open") return typeof d.open === "number" && d.open > 0;
        return d.status === state;
      });
      if (!docs.length) continue;
      shown += docs.length;
      const heading = Object.assign(document.createElement("h3"), { className: "results-heading" });
      const name = Object.assign(document.createElement("span"), { textContent: c.label, title: c.description });
      heading.append(name, Object.assign(document.createElement("span"), { className: "docs-progress", textContent: countLine(all) }));
      const ul = Object.assign(document.createElement("ul"), { className: "results" });
      ul.append(...docs.map((d) => renderEntry(d, currentPath)));
      const section = document.createElement("section");
      section.append(heading, ul);
      list.append(section);
    }
    $("docs-count").textContent = shown === total ? `${total} Dokumente` : `${shown} von ${total} Dokumenten`;
  }

  function renderCollectionChips() {
    const box = $("docs-collections");
    box.replaceChildren();
    for (const c of [{ key: "", label: "Alle", description: "Alle Collections" }, ...collections]) {
      const b = Object.assign(document.createElement("button"), { type: "button", className: "chip", textContent: c.label });
      b.setAttribute("aria-pressed", String(c.key === collectionFilter));
      if (c.key) b.title = c.description;
      b.addEventListener("click", () => {
        collectionFilter = c.key;
        renderCollectionChips();
        renderDocs();
        // The pressed chip was replaced; focus goes to its successor.
        /** @type {HTMLElement | null} */ (box.querySelector("[aria-pressed='true']"))?.focus();
      });
      box.append(b);
    }
    // Setting up a collection happens in the repository, so this chip explains how.
    const add = Object.assign(document.createElement("button"), { type: "button", className: "chip chip-add", id: "docs-add" });
    add.dataset.tip = concepts.collection;
    add.setAttribute("aria-expanded", String(!$("docs-setup").hidden));
    add.setAttribute("aria-controls", "docs-setup");
    add.append(Object.assign(document.createElement("span"), { textContent: "+", ariaHidden: "true" }), " Weitere Collections einrichten");
    add.addEventListener("click", () => {
      $("docs-setup").hidden = !$("docs-setup").hidden;
      add.setAttribute("aria-expanded", String(!$("docs-setup").hidden));
    });
    box.append(add);
  }

  $("docs-button").addEventListener("click", () => {
    renderCollectionChips();
    renderDocs();
    dialog.showModal();
    // The last search stays and is selected, so typing replaces it.
    query.focus();
    query.select();
  });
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

  fetch(index)
    .then((r) => (r.ok ? r.json() : { collections: [] }))
    .then((data) => {
      // The configuration names and explains the collections; the index fills them.
      collections = (data.collections ?? []).map((/** @type {any} */ c) => {
        const known = configured.find((k) => k.key === c.key);
        return { key: c.key, label: known?.label ?? c.label, description: known?.description ?? "", documents: c.documents ?? [] };
      });
      $("docs-button").hidden = !collections.length;
    })
    .catch(() => ($("docs-button").hidden = true));
}
