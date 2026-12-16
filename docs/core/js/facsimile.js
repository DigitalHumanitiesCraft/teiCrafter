// The facsimile beside the text: the viewer, its page controls, and where its
// images come from. An address entered by hand comes first, then the IIIF
// manifest the edition names for the header of the document, then the images
// the document names in its own facsimile (js/pageimages.js).

import { resolveIiif } from "./iiif.js";
import { createTeiFacsimile } from "./pageimages.js";
import { $, setStatus } from "./ui.js";
import { createViewer } from "./viewer.js";

/**
 * @param {{ opened: () => number, manifestFor: (idnos: Record<string, string>) => string, source: () => { text: string, base: string | null } }} options
 *   `opened` counts the opened documents, `manifestFor` gives the manifest
 *   the edition names for the identifiers of a header, and `source` gives
 *   the text of the open document with its absolute address, null for a file
 *   of the computer
 */
export function createFacsimile({ opened, manifestFor, source }) {
  const iiifStatus = $("iiif-status");
  const iiifInput = /** @type {HTMLInputElement} */ ($("iiif-url"));
  /** @type {string[]} */
  let pageLabels = [];
  /** The document whose facsimile was looked up, so the lookup happens once per document. */
  let facsimileOf = 0;

  const viewer = createViewer($("viewer"), (index, count) => {
    const position = String(index + 1);
    const label = pageLabels[index] ?? position;
    // A label of the document (pb/@n, a canvas label) that is not the position names both, since "Seite 3 von 2" counts two ways at once.
    const long = label === position ? `Seite ${label} von ${count}` : `Seite ${label} (${position} von ${count})`;
    // The short form stands in for the sentence in a narrow pane (css/app.css).
    const short = Object.assign(document.createElement("span"), { className: "page-short", textContent: `${position}/${count}` });
    short.setAttribute("aria-hidden", "true");
    $("page-label").replaceChildren(Object.assign(document.createElement("span"), { className: "page-long", textContent: long }), short);
    $("page-prev").disabled = index === 0;
    $("page-next").disabled = index === count - 1;
    teiFacsimile.onPage(index, count);
  });
  const teiFacsimile = createTeiFacsimile({
    viewer,
    element: $("viewer"),
    status: (state, message) => setStatus(iiifStatus, state, message),
    folderButton: /** @type {HTMLButtonElement} */ ($("image-folder-open")),
    folderInput: /** @type {HTMLInputElement} */ ($("image-folder")),
    onLoaded: (labels) => {
      pageLabels = labels;
      $("view-tools").hidden = false;
      toggleSource(false);
    },
  });
  viewer.onError((message) => {
    // An image the document names that does not load is said for its page; the text stays usable.
    setStatus(iiifStatus, teiFacsimile.active ? "" : "error", teiFacsimile.failed() || message);
    if (!teiFacsimile.active) toggleSource(true);
  });

  /**
   * Loads the facsimile the header facts of the open document name, once per
   * document and only while nobody has entered a manifest by hand: with the
   * first answer of the check that has the facts, also when the opening check
   * ended without them. After that the images the document names are built
   * again where an edit changed them.
   * @param {import("./checks.js").HeaderFacts} facts
   */
  function showFacsimile(facts) {
    if (facsimileOf === opened() || iiifInput.value) {
      teiFacsimile.refresh(source().text);
      return;
    }
    facsimileOf = opened();
    setStatus(iiifStatus, "", "");
    const manifest = manifestFor(facts.idnos);
    if (manifest) {
      iiifInput.value = manifest;
      loadImages(manifest);
    } else {
      const { text, base } = source();
      if (!teiFacsimile.show(text, base)) toggleSource(true);
    }
  }

  function clearFacsimile() {
    teiFacsimile.clear();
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
      teiFacsimile.clear();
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
    /**
     * Opens the field for a manifest where the opened document gave no facts
     * to look one up by and nobody entered one, and says when the facsimile
     * will come, which helps while the transcription is repaired.
     */
    noFacts() {
      if (iiifInput.value) return;
      toggleSource(true);
      setStatus(iiifStatus, "", "Das Faksimile erscheint, sobald die Prüfung das Dokument als wohlgeformt bestätigt.");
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
