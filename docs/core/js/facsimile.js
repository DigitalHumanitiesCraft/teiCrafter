// The facsimile beside the text: the viewer, its page controls, and the IIIF
// manifest it loads, named by the edition from the header of the document or
// entered by hand.

import { resolveIiif } from "./iiif.js";
import { $, setStatus } from "./ui.js";
import { createViewer } from "./viewer.js";

/**
 * @param {{ opened: () => number, manifestFor: (idnos: Record<string, string>) => string }} options
 *   `opened` counts the opened documents, and `manifestFor` gives the manifest
 *   the edition names for the identifiers of a header
 */
export function createFacsimile({ opened, manifestFor }) {
  const iiifStatus = $("iiif-status");
  const iiifInput = /** @type {HTMLInputElement} */ ($("iiif-url"));
  /** @type {string[]} */
  let pageLabels = [];
  /** The document whose facsimile was looked up, so the lookup happens once per document. */
  let facsimileOf = 0;

  const viewer = createViewer($("viewer"), (index, count) => {
    const label = pageLabels[index] ?? String(index + 1);
    // The short form stands in for the sentence in a narrow pane (css/app.css).
    const short = Object.assign(document.createElement("span"), { className: "page-short", textContent: `${label}/${count}` });
    short.setAttribute("aria-hidden", "true");
    $("page-label").replaceChildren(Object.assign(document.createElement("span"), { className: "page-long", textContent: `Seite ${label} von ${count}` }), short);
    $("page-prev").disabled = index === 0;
    $("page-next").disabled = index === count - 1;
  });
  viewer.onError((message) => {
    setStatus(iiifStatus, "error", message);
    toggleSource(true);
  });

  /**
   * Loads the facsimile the header facts of the open document name, once per
   * document and only while nobody has entered a manifest by hand: with the
   * first answer of the check that has the facts, also when the opening check
   * ended without them.
   * @param {import("./checks.js").HeaderFacts} facts
   */
  function showFacsimile(facts) {
    if (facsimileOf === opened() || iiifInput.value) return;
    facsimileOf = opened();
    const manifest = manifestFor(facts.idnos);
    if (manifest) {
      iiifInput.value = manifest;
      loadImages(manifest);
    } else toggleSource(true);
  }

  function clearFacsimile() {
    pageLabels = [];
    viewer.clear();
    $("view-tools").hidden = true;
    $("page-label").replaceChildren();
    $("page-prev").disabled = true;
    $("page-next").disabled = true;
  }

  /** @param {string} url */
  async function loadImages(url) {
    // A result for a document opened meanwhile is dropped.
    const openedAt = opened();
    setStatus(iiifStatus, "", "Lade …");
    try {
      const resolved = await resolveIiif(url);
      if (openedAt !== opened()) return;
      if (!resolved.pages.length) throw new Error("Das Manifest enthält keine Bilder.");
      pageLabels = resolved.pages.map((p) => p.label);
      viewer.load(resolved.pages);
      $("view-tools").hidden = false;
      setStatus(iiifStatus, "", "");
      toggleSource(false);
    } catch (err) {
      if (openedAt !== opened()) return;
      clearFacsimile();
      setStatus(iiifStatus, "error", err instanceof Error ? err.message : String(err));
      toggleSource(true);
    }
  }

  /**
   * The image source field opens below the facsimile; the icon button in the
   * facsimile toolbar opens and closes it. Its name is an attribute, since
   * text content would replace the icon.
   * @param {boolean} [open]
   */
  function toggleSource(open) {
    const form = $("iiif-form");
    const toggle = $("source-toggle");
    const show = open ?? form.hidden;
    form.hidden = !show;
    toggle.setAttribute("aria-expanded", String(show));
    const name = show ? "Adressfeld schließen" : "Anderes Faksimile laden";
    toggle.setAttribute("aria-label", name);
    toggle.dataset.tip = show ? name : `${name}\nAdresse eines IIIF-Manifests oder Bildes`;
    if (show && open === undefined) iiifInput.focus();
  }

  $("source-toggle").addEventListener("click", () => toggleSource());
  iiifInput.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    toggleSource(false);
    $("source-toggle").focus();
  });
  $("iiif-form").addEventListener("submit", (/** @type {SubmitEvent} */ e) => {
    e.preventDefault();
    loadImages(iiifInput.value.trim());
  });
  $("page-prev").addEventListener("click", () => viewer.show(viewer.index - 1));
  $("page-next").addEventListener("click", () => viewer.show(viewer.index + 1));
  $("img-in").addEventListener("click", () => viewer.zoom(1.4));
  $("img-out").addEventListener("click", () => viewer.zoom(1 / 1.4));
  $("img-fit").addEventListener("click", () => viewer.fit());
  $("rotate").addEventListener("click", () => viewer.rotate(90));

  return {
    viewer,
    showFacsimile,
    /** Opens the field for a manifest where the opened document gave no facts to look one up by and nobody entered one. */
    noFacts() {
      if (!iiifInput.value) toggleSource(true);
    },
    /**
     * Takes the facsimile of the previous document away, which must not stand
     * beside a new one, also while the new one loads or when it fails.
     */
    clear() {
      clearFacsimile();
      iiifInput.value = "";
    },
  };
}
