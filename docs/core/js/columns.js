// What the right column shows: the facsimile, or another content that a module
// offers for the edition, such as the register. The buttons and the parts name
// their content in data-column and data-column-part; the choice is remembered
// per browser.

import { $ } from "./ui.js";

/** @param {{ get: (key: string) => string | null, set: (key: string, value: string) => void }} prefs */
export function createColumns(prefs) {
  const bar = $("column-switch");
  const pane = $("image-pane");
  const buttons = /** @type {HTMLElement[]} */ ([...bar.querySelectorAll("[data-column]")]);
  /** What to do when a content comes into view. @type {Map<string, () => void>} */
  const shows = new Map([["facsimile", () => {}]]);

  /** @param {string} name */
  function show(name) {
    for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.column === name));
    // The stylesheet hides the parts of the facsimile, so the facsimile keeps deciding which of them it shows.
    pane.dataset.column = name;
    for (const part of pane.querySelectorAll("[data-column-part]")) part.hidden = part.dataset.columnPart !== name;
    prefs.set("column", name);
    shows.get(name)?.();
  }
  for (const b of buttons) b.addEventListener("click", () => show(/** @type {string} */ (b.dataset.column)));

  return {
    show,
    /** Offers a content beside the facsimile, and shows it where it was shown last. @param {string} name @param {() => void} onShow */
    offer(name, onShow) {
      shows.set(name, onShow);
      bar.hidden = false;
      for (const b of buttons) if (b.dataset.column === name) b.hidden = false;
      if (prefs.get("column") === name) show(name);
    },
  };
}
