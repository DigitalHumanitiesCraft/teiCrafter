// Place dialog: a marked place becomes a placeName, linked to the GND and,
// where the GND record names one, to GeoNames, and left as „noch nicht
// verknüpft“ otherwise. The authority search of the edition is asked only on
// request and only where the action configures a lookup and the edition has
// a search.

import { wrapChanges } from "./actions.js";
import { isGndId } from "./gnd.js";
import { $, arrowNavigation, renderResults, setStatus } from "./ui.js";

/**
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   place: any,
 *   search: import("./person.js").Search | null,
 *   nameOf: (text: string) => string,
 *   tagsOf: (action: import("./actions.js").Action, ref: string, quiet?: boolean) => { open: string, close: string } | null,
 *   onStale: (message: string) => void,
 * }} options `place` is the slot place of the edition, `search` its authority search or null, `nameOf` turns the selection into a search query, `tagsOf`
 * gives the tags of the place action or null when it cannot write them,
 * reporting why unless asked `quiet` for a preview
 * @returns {(sel: { from: number, to: number, text: string, effects?: any[] }, action: import("./actions.js").Action, apply?: (ref: string) => void, currentRef?: string) => void}
 * opens the dialog for a selection with the place action; with `apply` it
 * changes the reference of an existing placeName
 */
export function createPlaceDialog({ editor, place, search, nameOf, tagsOf, onStale }) {
  const dialog = /** @type {HTMLDialogElement} */ ($("place-dialog"));
  const query = /** @type {HTMLInputElement} */ ($("place-query"));
  const idInput = /** @type {HTMLInputElement} */ ($("place-id"));
  const status = $("place-status");
  /** The selection the dialog writes around, with the effects its transaction carries, such as the proposal it decides. @type {{ from: number, to: number, text: string, effects?: any[] }} */
  let pending = { from: 0, to: 0, text: "" };
  /** @type {import("./actions.js").Action | null} */
  let action = null;
  /** @type {((ref: string) => void) | null} */
  let change = null;
  /** Counts dialog openings and closings, so a late answer for another place is dropped. */
  let session = 0;

  /**
   * The reference for the typed or chosen identifiers, a GND id and a GeoNames
   * id written as "gn:ID" or a GeoNames URL; "" for none, null for an invalid one.
   */
  function chosenRef() {
    let gnd = "";
    let geonames = "";
    for (const token of idInput.value.trim().split(/\s+/).filter(Boolean)) {
      const gn = /^gn:(\d+)$/i.exec(token)?.[1] ?? /geonames\.org\/(\d+)/.exec(token)?.[1];
      if (gn && !geonames) geonames = gn;
      else if (isGndId(token) && !gnd) gnd = token;
      else return null;
    }
    return place.ref(gnd, geonames);
  }

  const tagsFor = (/** @type {string} */ ref, quiet = false) => (action ? tagsOf(action, ref, quiet) : null);

  function updatePreview() {
    const ref = chosenRef();
    if (ref === null) {
      $("place-preview").textContent = "";
      setStatus(status, "error", "Erwartet wird eine GND-Kennung, auf Wunsch mit GeoNames als gn:Kennung. Das Feld leer lassen markiert den Ort ohne Verknüpfung.");
      return;
    }
    if (status.dataset.state === "error") setStatus(status, "", "");
    const t = tagsFor(ref, true);
    $("place-preview").textContent = t ? t.open + pending.text + t.close : "";
    $("place-unlinked").hidden = !!ref;
  }

  async function runSearch() {
    const type = action?.lookup?.gnd;
    if (!type || !search || !query.value.trim()) return;
    setStatus(status, "", "Suche in der GND …");
    const asked = session;
    try {
      const hits = await search(query.value.trim(), type);
      if (asked !== session) return;
      setStatus(status, "", hits.length ? "" : "Keine GND-Treffer. Suchbegriff ändern, eine Kennung eingeben oder ohne Verknüpfung markieren.");
      const list = $("place-results");
      renderResults(
        list,
        list,
        hits.map((h) => ({
          id: [h.id, h.geonames && `gn:${h.geonames}`].filter(Boolean).join(" "),
          title: h.name,
          meta: [h.info, `GND ${h.id}`, h.geonames && `GeoNames ${h.geonames}`].filter(Boolean).join(" | "),
        })),
        (id) => {
          idInput.value = id;
          updatePreview();
          $("place-apply").focus();
        },
      );
    } catch (err) {
      setStatus(status, "error", err instanceof Error ? err.message : String(err));
    }
  }

  query.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    runSearch();
  });
  $("place-search").addEventListener("click", runSearch);
  arrowNavigation(dialog, ".result", query);
  idInput.addEventListener("input", updatePreview);
  $("place-cancel").addEventListener("click", () => dialog.close());
  $("place-form").addEventListener("submit", (/** @type {SubmitEvent} */ e) => {
    const ref = chosenRef();
    if (ref === null) {
      e.preventDefault();
      updatePreview();
      return;
    }
    if (change) {
      change(ref);
      return;
    }
    if (editor.slice(pending.from, pending.to) !== pending.text) {
      onStale("Der markierte Text hat sich verändert; bitte erneut markieren.");
      return;
    }
    // Two point changes, so the text of the selection keeps every byte.
    const t = tagsFor(ref);
    if (t) editor.apply(wrapChanges(pending.from, pending.to, t), pending.effects);
  });
  dialog.addEventListener("close", () => {
    session++;
    editor.focus();
  });

  return (sel, placeAction, apply, currentRef = "") => {
    session++;
    pending = sel;
    action = placeAction;
    change = apply ?? null;
    $("place-text").textContent = nameOf(sel.text);
    $("place-apply").textContent = apply ? "Ändern" : "Markieren";
    const lookup = !!placeAction.lookup?.gnd && !!search;
    $("place-lookup").hidden = !lookup;
    query.value = nameOf(sel.text);
    // A change starts from the links the place already has.
    const gn = place.geonamesOf(currentRef);
    idInput.value = [place.gndOf(currentRef), gn && `gn:${gn}`].filter(Boolean).join(" ");
    $("place-results").replaceChildren();
    setStatus(status, "", "");
    updatePreview();
    dialog.showModal();
    (lookup ? query : idInput).focus();
  };
}
