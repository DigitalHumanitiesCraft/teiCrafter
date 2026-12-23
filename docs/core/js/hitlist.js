// A list of places in the documents of a folder, grouped by document, each
// with its page, column and line and the words around it, as the search
// (js/foldersearch.js) and the places of a register entry
// (js/registerplaces.js) show them. Choosing a place opens its document there.

import { t } from "./labels.js";

/**
 * @typedef {import("./foldertext.js").Hit & { beside?: string }} Place a place, `beside` naming the file beside the document it stands in
 * @typedef {{ path: string, title: string, count: number, hits: Place[], more?: (skip: number) => Promise<Place[]> }} Group
 *   the places of a document, of which `more` fetches those after the ones shown
 */

/**
 * @param {HTMLElement} root @param {{ open: (path: string, hit: Place) => void }} options
 */
export function createHitList(root, { open }) {
  /** Every place shown, by its document. @type {Map<string, Place[]>} */
  const shown = new Map();

  /** @param {string} path @param {Place} hit */
  function row(path, hit) {
    const b = Object.assign(document.createElement("button"), { type: "button", className: "hit" });
    const words = Object.assign(document.createElement("span"), { className: "hit-text" });
    words.append(hit.before ? `${hit.before} ` : "", Object.assign(document.createElement("mark"), { textContent: hit.word || t("hits.noText") }), hit.after);
    const place = hit.beside ? t("hits.beside", { name: hit.beside }) : hit.place || t("hits.fileLine", { line: hit.line });
    b.append(Object.assign(document.createElement("span"), { className: "hit-place", textContent: place }), words);
    if (hit.reading) b.append(Object.assign(document.createElement("span"), { className: "hit-reading", textContent: t("hits.readAs", { text: hit.reading }) }));
    b.addEventListener("click", () => {
      root.querySelector(".hit[aria-current]")?.removeAttribute("aria-current");
      b.setAttribute("aria-current", "true");
      open(path, hit);
    });
    const li = document.createElement("li");
    li.append(b);
    return li;
  }

  return {
    clear() {
      shown.clear();
      root.replaceChildren();
    },
    /** @param {Group} group */
    add({ path, title, count, hits, more }) {
      const section = Object.assign(document.createElement("section"), { className: "hit-group" });
      const heading = Object.assign(document.createElement("h3"), { className: "hit-heading" });
      heading.append(Object.assign(document.createElement("span"), { textContent: title }), " ", Object.assign(document.createElement("span"), { className: "hit-count", textContent: String(count) }));
      const list = document.createElement("ul");
      section.append(heading, list);
      const own = [...(shown.get(path) ?? [])];
      shown.set(path, own);
      let there = 0;
      const append = (/** @type {Place[]} */ next) => {
        own.push(...next);
        there += next.length;
        list.append(...next.map((hit) => row(path, hit)));
      };
      append(hits);
      if (more && count > there) {
        const b = Object.assign(document.createElement("button"), { type: "button", className: "link hit-more" });
        const label = () => (b.textContent = t("hits.more", { count: count - there }));
        label();
        b.addEventListener("click", async () => {
          b.disabled = true;
          const first = there;
          append(await more(there).catch(() => []));
          b.disabled = false;
          /** @type {HTMLElement | null | undefined} */ (list.children[first]?.querySelector("button"))?.focus();
          if (there >= count || there === first) b.remove();
          else label();
        });
        section.append(b);
      }
      root.append(section);
    },
    /** The open document was edited: its places move with the text. @param {string} path @param {any} changes a CodeMirror ChangeSet */
    moved(path, changes) {
      for (const hit of shown.get(path) ?? []) if (!hit.beside) [hit.from, hit.to] = [changes.mapPos(hit.from, 1), changes.mapPos(hit.to, -1)];
    },
  };
}
