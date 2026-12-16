// The pseudonymous editor (ADR-018): the code in the header and the dialog
// that asks for it. The code becomes part of an xml:id, so only a short
// NCName-safe code is accepted; the hint asks for no real name. An edition
// without an editor record asks for no code and records no work.

import { $ } from "./ui.js";

const PSEUDONYM = /^[A-Za-z][A-Za-z0-9_-]{0,15}$/;

/**
 * @param {{ recording: boolean, storageKey: string, prefs: { get: (key: string) => string | null, set: (key: string, value: string) => void } }} options
 *   `recording` whether the edition records the work of its editors
 */
export function createPseudonym({ recording, storageKey, prefs }) {
  let pseudonym = recording && PSEUDONYM.test(prefs.get("pseudonym") ?? "") ? /** @type {string} */ (prefs.get("pseudonym")) : "";
  /** Whether the person chose to work without a code; it holds for the session of this tab. */
  const DECLINED = `${storageKey}:pseudonym-declined`;
  let declined = (() => {
    if (!recording) return true;
    try {
      return sessionStorage.getItem(DECLINED) === "1";
    } catch {
      return false;
    }
  })();

  /** The header shows a code once there is one, or that the person works without one, quietly, as the way to change it. */
  function showPseudonym() {
    const label = pseudonym || (declined ? "Ohne Kürzel" : "");
    $("editor-button").hidden = !recording || !label;
    $("editor-label").textContent = label;
    $("editor-button").setAttribute("aria-label", pseudonym ? `Kürzel ${pseudonym}` : label);
    $("editor-button").dataset.tip = pseudonym
      ? "Kürzel ändern\nSteht in jeder Datei, die du speicherst"
      : "Kürzel setzen\nGespeicherte Dateien nennen bisher keine Bearbeitung";
  }
  showPseudonym();

  /**
   * Asks for the code in its dialog. For a save or an acceptance the dialog also
   * offers to go on without one, and its primary goes on with what the person
   * started. Resolves to "set", "without" or "" when it was cancelled.
   * @param {"save" | "accept" | "change"} purpose
   * @returns {Promise<string>}
   */
  function askPseudonym(purpose) {
    const dialog = /** @type {HTMLDialogElement} */ ($("editor-dialog"));
    if (dialog.open) return Promise.resolve("");
    const going = purpose === "save" ? "speichern" : purpose === "accept" ? "abnehmen" : "";
    $("editor-without").hidden = !going;
    $("editor-without").textContent = `Ohne Kürzel ${going}`;
    $("editor-set").textContent = going ? `Übernehmen und ${going}` : "Übernehmen";
    $("editor-code").value = pseudonym;
    $("editor-error").textContent = "";
    dialog.returnValue = "";
    dialog.showModal();
    return new Promise((resolve) => dialog.addEventListener("close", () => resolve(dialog.returnValue), { once: true }));
  }

  /**
   * Whether a save or an acceptance goes on: at once with a code or once the
   * person declined one, else after the question. A cancelled question changes nothing.
   * @param {"save" | "accept"} purpose
   */
  async function codeSettled(purpose) {
    if (pseudonym || declined) return true;
    return (await askPseudonym(purpose)) !== "";
  }

  $("editor-button").addEventListener("click", () => askPseudonym("change"));
  // Enter in the field takes the code; the first button of the form, which implicit submission would press, cancels.
  $("editor-code").addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    /** @type {HTMLFormElement} */ ($("editor-form")).requestSubmit($("editor-set"));
  });
  $("editor-form").addEventListener("submit", (/** @type {SubmitEvent} */ e) => {
    const choice = /** @type {HTMLButtonElement | null} */ (e.submitter)?.value;
    if (choice === "without") {
      declined = true;
      try {
        sessionStorage.setItem(DECLINED, "1");
      } catch {
        // Not kept; the choice holds while the page stays open.
      }
      showPseudonym();
      return;
    }
    if (choice !== "set") return;
    const code = $("editor-code").value.trim();
    if (!PSEUDONYM.test(code)) {
      e.preventDefault();
      $("editor-error").textContent = "Bitte ein Kürzel aus Buchstaben und Ziffern, höchstens 16 Zeichen, beginnend mit einem Buchstaben.";
      return;
    }
    pseudonym = code;
    prefs.set("pseudonym", code);
    showPseudonym();
  });

  return {
    /** The code of the person editing, "" while there is none. */
    get code() {
      return pseudonym;
    },
    codeSettled,
  };
}
