// The annotation dialog: one dialog for every action whose attributes ask for
// a value, and for changing the values of a mark. Its title is the label of
// the action, below it stands the marked text as drawn, then one editor per
// attribute of the registry entry in its order (js/valueeditors.js), and at
// the end Annotate or Change, and Cancel. Values are checked against the
// schema before anything is written, and nothing half-written appears.

import { missing, wrapChanges } from "./actions.js";
import { drawnQuote } from "./textview.js";
import { $, setStatus } from "./ui.js";
import { editorFor, fieldId, inferredDate } from "./valueeditors.js";

const DATE_NAMES = ["when", "from", "to", "notBefore", "notAfter"];

/**
 * @typedef {import("./actions.js").LoadedAction} LoadedAction
 * @typedef {import("./valueeditors.js").ValueEditor} ValueEditor
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   sources: import("./valueeditors.js").Sources,
 *   check: (action: LoadedAction, name: string, value: string) => string,
 *   tagsOf: (action: LoadedAction, attrs: Record<string, string>, quiet?: boolean) => { open: string, close: string } | null,
 *   onStale: (message: string) => void,
 * }} options `check` gives the reason the schema refuses a value, or "";
 * `tagsOf` the tags of the action with these values, or null with the reason
 * reported unless asked `quiet` for a preview; `onStale` reports that the
 * marked text changed while the dialog was open
 * @returns {(sel: { from: number, to: number, text: string, effects?: any[] }, action: LoadedAction, change?: { current: Record<string, string>, apply: ((changes: Record<string, string | null>) => void) | null }) => void}
 * opens the dialog for a selection with the values of `change.current`
 * filled in; with `change.apply` it sets the values of an existing mark
 * instead of wrapping the selection
 */
export function createMarkDialog({ editor, sources, check, tagsOf, onStale }) {
  const dialog = /** @type {HTMLDialogElement} */ ($("mark-dialog"));
  const status = $("mark-status");
  /** @type {{ from: number, to: number, text: string, effects?: any[] }} */
  let pending = { from: 0, to: 0, text: "" };
  /** @type {LoadedAction | null} */
  let action = null;
  /** @type {((changes: Record<string, string | null>) => void) | null} */
  let change = null;
  /** @type {ValueEditor[]} */
  let editors = [];

  /** The values of all editors, or the first reason one cannot be written, with the editor it stands at. */
  function read() {
    /** @type {Record<string, string>} */
    const attrs = {};
    for (const e of editors) {
      const r = e.read();
      Object.assign(attrs, r.attrs);
      if (r.error) return { attrs, error: r.error, at: e };
      for (const [n, v] of Object.entries(r.attrs)) {
        const reason = v && action ? check(action, n, v) : "";
        if (reason) return { attrs, error: reason, at: e };
      }
    }
    return { attrs, error: "", at: null };
  }

  /** The values that are written: the empty ones are left out. @param {Record<string, string>} attrs */
  const written = (attrs) => Object.fromEntries(Object.entries(attrs).filter(([, v]) => v !== ""));

  /** Where the mark goes: the date part of the selection where the date editor trims it, else the selection. */
  function target() {
    const part = editors.map((e) => e.range?.()).find(Boolean);
    return part ? { from: pending.from + part.from, to: pending.from + part.to } : { from: pending.from, to: pending.to };
  }

  function update() {
    for (const m of dialog.querySelectorAll(".field-message")) m.textContent = "";
    const r = read();
    if (r.error) {
      $("mark-preview").textContent = "";
      const at = r.at?.element.querySelector(".field-message");
      if (at) at.textContent = r.error;
      setStatus(status, "error", r.error);
      return;
    }
    if (status.dataset.state === "error") setStatus(status, "", "");
    const t = action ? tagsOf(action, written(r.attrs), true) : null;
    const { from, to } = target();
    $("mark-preview").textContent = t ? t.open + editor.slice(from, to) + t.close : "";
  }

  /** A required reference that may be left for later, whose absence the button "without link" writes. */
  const linkLater = () => action?.fields.find((f) => f.kind === "reference" && f.required) ?? null;

  /**
   * Writes the mark or its change; returns false when it cannot, with the
   * reason shown, so the dialog stays open.
   * @param {boolean} withoutLink
   */
  function commit(withoutLink) {
    if (!action) return false;
    const r = read();
    if (r.error) {
      update();
      r.at?.focus();
      return false;
    }
    const later = withoutLink ? linkLater() : null;
    if (later) r.attrs[later.name] = "";
    const gaps = missing(action, r.attrs).filter((g) => !(later && g.length === 1 && g[0] === later.name));
    if (gaps.length) {
      const e = editors.find((x) => x.names.includes(gaps[0][0]));
      const f = action.fields.find((x) => x.name === gaps[0][0]);
      setStatus(status, "error", e?.requiredNote?.(gaps[0]) ?? `Bitte „${f?.label ?? gaps[0][0]}“ angeben.`);
      e?.focus();
      return false;
    }
    if (change) {
      /** @type {Record<string, string | null>} */
      const changes = Object.fromEntries(Object.entries(r.attrs).map(([n, v]) => [n, v === "" ? null : v]));
      change(changes);
      return true;
    }
    // The document may have changed while the dialog was open; only apply if the marked text is still where it was.
    if (editor.slice(pending.from, pending.to) !== pending.text) {
      onStale("Der markierte Text hat sich verändert; bitte erneut markieren.");
      return true;
    }
    const t = tagsOf(action, written(r.attrs));
    if (!t) return true;
    const { from, to } = target();
    // Two point changes, so the text of the selection keeps every byte.
    editor.apply(wrapChanges(from, to, t), pending.effects);
    return true;
  }

  $("mark-cancel").addEventListener("click", () => dialog.close());
  $("mark-unlinked").addEventListener("click", () => {
    if (commit(true)) dialog.close();
  });
  $("mark-form").addEventListener("submit", (/** @type {SubmitEvent} */ e) => {
    if (!commit(false)) e.preventDefault();
  });
  dialog.addEventListener("close", () => {
    // The editors and their searches end with the dialog, so a late answer has nowhere to land.
    $("mark-fields").replaceChildren();
    editors = [];
    editor.focus();
  });

  return (sel, chosen, changing) => {
    pending = sel;
    action = chosen;
    change = changing?.apply ?? null;
    const current = changing?.current ?? null;
    $("mark-title").textContent = chosen.label;
    $("mark-text").textContent = drawnQuote(editor.state, sel.from, sel.to) || sources.searchText(sel.text);
    $("mark-apply").textContent = change ? "Ändern" : "Annotieren";
    $("mark-unlinked").hidden = !linkLater();
    setStatus(status, "", "");
    /** @type {import("./valueeditors.js").Context} */
    const ctx = {
      sel,
      current,
      sources,
      changed: update,
      // A chosen hit is applied by the next Enter.
      chosen: () => $("mark-apply").focus(),
    };
    // The date attributes of the entry form one editor, which stands where the first of them stands.
    const dates = chosen.fields.filter((f) => f.kind === "date" && DATE_NAMES.includes(f.name));
    editors = [];
    for (const f of chosen.fields) {
      if (dates.includes(f)) {
        if (f === dates[0]) editors.push(editorFor(dates.length > 1 ? dates : [f], ctx));
        continue;
      }
      editors.push(editorFor([f], ctx));
    }
    $("mark-fields").replaceChildren(...editors.map((e) => e.element));
    // A date inferred rather than read is proposed as uncertain where the entry records certainty.
    const cert = /** @type {HTMLInputElement | HTMLSelectElement | null} */ (dialog.querySelector(`#${fieldId("cert")}`));
    if (!current && cert && editors.some((e) => e.names.includes("when") && inferredDate(e))) cert.value = "low";
    update();
    dialog.showModal();
    const asking = editors.find((e) => chosen.fields.some((f) => f.ask && e.names.includes(f.name))) ?? editors[0];
    asking?.focus();
  };
}
