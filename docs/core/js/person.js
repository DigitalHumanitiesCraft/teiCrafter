// Authority dialog for persons and organisations: a marked name becomes a
// reference to the edition's register first and to the GND second. Typing
// searches the register at once; the authority search of the edition is asked
// on request, since it is a network service and the register covers the
// edition's names. Without one, a GND identifier is taken as typed.

import { wrapChanges } from "./actions.js";
import { isGndId } from "./gnd.js";
import { cleanQuery, searchRegister } from "./register.js";
import { $, arrowNavigation, renderResults, setStatus } from "./ui.js";

/**
 * @typedef {any} Authority the slot person or organisation of the edition (core/edition.schema.json)
 * @typedef {(query: string, type: string) => Promise<{ id: string, name: string, dates: string, info: string, geonames: string }[]>} Search
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   person: Authority,
 *   search: Search | null,
 *   tagsOf: (ref: string, authority: Authority, quiet?: boolean) => { open: string, close: string } | null,
 *   onStale: (message: string) => void,
 * }} options `person` is the authority the dialog opens with unless told
 * otherwise, `search` the authority search of the edition or null,
 * `tagsOf` gives the tags of the authority's action or null when it cannot write them,
 * reporting why unless asked `quiet` for a preview, `onStale`
 * reports that the marked text changed while the dialog was open.
 * @returns {(sel: { from: number, to: number, text: string, effects?: any[] }, apply?: (ref: string) => void, authority?: Authority, currentRef?: string) => void}
 * opens the dialog for a selection; with `apply` it changes an existing
 * reference instead of wrapping the selection
 */
export function createPersonDialog({ editor, person, search, tagsOf, onStale }) {
  /** The tags around the pending selection as two point changes, so its text keeps every byte. @param {string} ref */
  const annotate = (ref) => {
    const t = tagsOf(ref, authority);
    if (t) editor.apply(wrapChanges(pending.from, pending.to, t), pending.effects);
  };
  const dialog = /** @type {HTMLDialogElement} */ ($("person-dialog"));
  const refInput = /** @type {HTMLInputElement} */ ($("person-gnd"));
  const query = /** @type {HTMLInputElement} */ ($("person-query"));
  const status = $("person-status");
  /** The selection the dialog writes around, with the effects its transaction carries, such as the proposal it decides. @type {{ from: number, to: number, text: string, effects?: any[] }} */
  let pending = { from: 0, to: 0, text: "" };
  /** @type {((ref: string) => void) | null} */
  let change = null;
  let authority = person;
  let registerTimer = 0;
  /** Counts dialog openings and closings, so a late answer for another name is dropped. */
  let session = 0;

  /** The reference the typed or chosen identifier stands for, or "". */
  function chosenRef() {
    const id = refInput.value.trim();
    if (authority.isRegisterId(id)) return authority.registerRef(id);
    if (isGndId(id)) return authority.gndRef(id);
    return "";
  }

  function updatePreview() {
    const ref = chosenRef();
    // A valid choice answers an earlier "please choose" message.
    if (ref && status.dataset.state === "error") setStatus(status, "", "");
    const t = ref ? tagsOf(ref, authority, true) : null;
    $("person-preview").textContent = t ? t.open + pending.text + t.close : "";
  }

  /** Both result lists share one choice. @param {HTMLElement} list @param {{ id: string, title: string, meta: string }[]} items */
  const showResults = (/** @type {HTMLElement} */ list, /** @type {{ id: string, title: string, meta: string }[]} */ items) =>
    renderResults(list, dialog, items, (id) => {
      refInput.value = id;
      updatePreview();
      // The next Enter applies the choice.
      $("person-apply").focus();
    });

  async function runRegisterSearch() {
    const asked = session;
    try {
      const hits = await searchRegister(authority.register, query.value, authority.ignore);
      if (asked !== session) return;
      $("register-heading").textContent = `${authority.registerLabel}${hits.length ? "" : ": keine Treffer"}`;
      showResults(
        $("register-results"),
        hits.map((p) => ({ id: authority.choiceOf(p), title: p.name, meta: [p.dates, p.gnd && `GND ${p.gnd}`, p.id].filter(Boolean).join(" | ") })),
      );
    } catch (err) {
      setStatus(status, "error", err instanceof Error ? err.message : String(err));
    }
  }

  async function runGndSearch() {
    const cleaned = cleanQuery(query.value, authority.ignore);
    if (!cleaned || !search) return;
    $("gnd-heading").hidden = false;
    // Hits of an earlier query must not be chosen while this one runs.
    $("person-results").replaceChildren();
    setStatus(status, "", "Suche in der GND …");
    const asked = session;
    try {
      const hits = await search(cleaned, authority.gndType);
      if (asked !== session) return;
      setStatus(status, "", hits.length ? "" : "Keine GND-Treffer. Suchbegriff ändern oder Kennung direkt eingeben.");
      showResults(
        $("person-results"),
        hits.map((p) => ({ id: p.id, title: p.name, meta: [p.dates, p.info, `GND ${p.id}`].filter(Boolean).join(" | ") })),
      );
    } catch (err) {
      setStatus(status, "error", err instanceof Error ? err.message : String(err));
    }
  }

  query.addEventListener("input", () => {
    clearTimeout(registerTimer);
    registerTimer = window.setTimeout(runRegisterSearch, 150);
  });
  query.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    runGndSearch();
  });
  // Both result lists are one list for the arrow keys.
  arrowNavigation(dialog, ".result", query);
  $("person-search").addEventListener("click", runGndSearch);
  $("person-search").hidden = !search;
  refInput.addEventListener("input", updatePreview);
  $("person-cancel").addEventListener("click", () => dialog.close());
  // A name that cannot be identified yet is marked without a reference and
  // counts as an open spot (knowledge/annotation.md).
  $("person-unlinked").addEventListener("click", () => {
    if (change) change("");
    else if (editor.slice(pending.from, pending.to) !== pending.text) onStale("Der markierte Text hat sich verändert; bitte erneut markieren.");
    else annotate("");
    dialog.close();
  });
  $("person-form").addEventListener("submit", (/** @type {SubmitEvent} */ e) => {
    const ref = chosenRef();
    if (!ref) {
      e.preventDefault();
      setStatus(status, "error", `Bitte einen Treffer wählen oder eine Kennung eingeben, etwa ${authority.idExample} oder eine GND-ID.`);
      return;
    }
    if (change) {
      change(ref);
      return;
    }
    // The document may have changed while the dialog was open; only apply if the
    // marked text is still where it was.
    if (editor.slice(pending.from, pending.to) !== pending.text) {
      onStale("Der markierte Text hat sich verändert; bitte erneut markieren.");
      return;
    }
    annotate(ref);
  });
  dialog.addEventListener("close", () => {
    session++;
    editor.focus();
  });

  /** The identifier a reference stands for, to prefill a change. @param {Authority} a @param {string} ref */
  const idOf = (a, ref) => a.registerIdOf(ref) || a.gndOf(ref);

  return (sel, apply, chosen = person, currentRef = "") => {
    session++;
    pending = sel;
    change = apply ?? null;
    authority = chosen;
    $("person-kind").textContent = chosen.title;
    $("person-manual").textContent = `Kennung (${chosen.registerLabel} oder GND)`;
    /** @type {HTMLInputElement} */ (refInput).placeholder = `z. B. ${chosen.idExample} oder eine GND-ID`;
    $("person-apply").textContent = apply ? "Ändern" : "Annotieren";
    $("person-text").textContent = chosen.nameOf(sel.text);
    // Marker syntax and forms of address are no part of a name.
    const name = chosen.nameOf(sel.text);
    query.value = cleanQuery(name, chosen.ignore) || name;
    refInput.value = currentRef ? idOf(chosen, currentRef) : "";
    $("person-results").replaceChildren();
    $("register-results").replaceChildren();
    $("register-heading").textContent = "";
    $("gnd-heading").hidden = true;
    setStatus(status, "", "");
    updatePreview();
    dialog.showModal();
    runRegisterSearch();
  };
}
