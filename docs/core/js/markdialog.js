// The annotation dialog: one dialog for every action whose attributes ask for
// a value, and for changing the values of a mark. Its title is the label of
// the action, below it stands the marked text as drawn, then one editor per
// attribute of the registry entry in its order (js/valueeditors.js), and at
// the end Annotate or Change, and Cancel. Values are checked against the
// schema before anything is written, and nothing half-written appears.
// For an element the registry does not describe, the dialog first offers the
// elements of the schema to search, and its attributes on request; such an
// element is written only once the schema allows it at that place.

import { missing, otherEntry, withAttributes, wrapChanges } from "./actions.js";
import { TEXT as PLACEMENT } from "./placement.js";
import { drawnQuote } from "./textview.js";
import { $, arrowNavigation, renderResults, setStatus } from "./ui.js";
import { editorFor, fieldId, inferredDate } from "./valueeditors.js";
import { t } from "./labels.js";

/** Why a wrap around markup is not written where the schema cannot be asked. */
const noPlaceCheck = () => t("menu.notMarked", { reason: t("menu.noPlaceCheck") });

/** The texts of the dialog for an element outside the registry, read when shown. */
const OTHER = {
  get title() {
    return t("other.title");
  },
  heading: (/** @type {string} */ element) => t("other.heading", { element }),
  here: (/** @type {string} */ parent) => t("other.here", { parent }),
  found: (/** @type {number} */ n, /** @type {number} */ shown) => (!n ? t("other.none") : n > shown ? t("other.foundFirst", { count: n, shown }) : t("other.found", { count: n })),
  get choose() {
    return t("other.choose");
  },
  get attribute() {
    return t("other.attribute");
  },
  get checking() {
    return t("other.checking");
  },
};
/** A text as the dialog shows it: of a long one, as a whole stanza or table row, its beginning and its end. @param {string} text */
const shortened = (text) => (text.length > 240 ? `${text.slice(0, 150)} … ${text.slice(-60)}` : text);
/** How many elements a search shows at most. */
const SHOWN = 40;

const DATE_NAMES = ["when", "from", "to", "notBefore", "notAfter"];

/**
 * @typedef {import("./actions.js").LoadedAction} LoadedAction
 * @typedef {{
 *   label: string, value: string, change: boolean, source: { from: number, to: number, text: string },
 *   outcome: (value: string) => import("./pairs.js").PairOutcome, preview: (value: string) => string,
 *   note: (outcome: import("./pairs.js").PairOutcome) => string, done: (outcome: import("./pairs.js").PairOutcome) => void,
 * }} Second the second reading of a pair: its label and the value to start
 *   from, whether the pair stands already, the source its positions belong
 *   to, what a value writes, how it is previewed, what it does to the word
 *   and what is said once it is written
 * @typedef {import("./valueeditors.js").ValueEditor} ValueEditor
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   sources: import("./valueeditors.js").Sources,
 *   check: (action: LoadedAction, name: string, value: string) => string,
 *   tagsOf: (action: LoadedAction, attrs: Record<string, string>, quiet?: boolean) => { open: string, close: string } | null,
 *   onStale: (message: string) => void,
 *   reader?: () => ReturnType<typeof import("./schema.js").schemaReader> | null,
 *   order?: import("./actions.js").AttributeOrder,
 *   wrap?: (from: number, to: number, t: { open: string, close: string }, kept?: [number, number]) => { from: number, to: number, insert: string }[],
 *   guard?: (action: LoadedAction, changes: { from: number, to: number, insert: string }[], effects: any[] | undefined, force: boolean) => Promise<{ state: "ok" | "refused" | "unchecked" | "stale", message: string }>,
 *   parentAt?: (pos: number) => string,
 * }} options `check` gives the reason the schema refuses a value, or "";
 * `tagsOf` the tags of the action with these values, or null with the reason
 * reported unless asked `quiet` for a preview; `onStale` reports that the
 * marked text changed while the dialog was open; `reader` the schema, from
 * which an element outside the registry is chosen; `order` is the order of
 * the attributes the preview shows, `wrap` gives the changes that write the
 * tags in the form of the edition; `guard` writes the
 * changes of such an element once the schema allows them, or with `force`
 * without asking it, and says what happened; `parentAt` names the element
 * that encloses a position
 * @returns {((sel: { from: number, to: number, text: string, effects?: any[] }, action: LoadedAction, change?: { current: Record<string, string>, apply: ((changes: Record<string, string | null>) => void) | null }) => void}
 * opens the dialog for a selection with the values of `change.current`
 * filled in; with `change.apply` it sets the values of an existing mark
 * instead of wrapping the selection
 * ) & { other: (sel: { from: number, to: number, text: string }, change?: { element: string, current: Record<string, string>, apply: (changes: Record<string, string | null>) => void }) => void }}
 * `other` opens it for an element of the schema outside the registry: to
 * choose one for a selection, or for the attributes of such a mark
 */
export function createMarkDialog({ editor, sources, check, tagsOf, onStale, reader = () => null, order = "given", wrap = wrapChanges, guard, parentAt = () => "" }) {
  const dialog = /** @type {HTMLDialogElement} */ ($("mark-dialog"));
  const status = $("mark-status");
  /** @type {{ from: number, to: number, text: string, effects?: any[] }} */
  let pending = { from: 0, to: 0, text: "" };
  /** @type {LoadedAction | null} */
  let action = null;
  /** @type {((changes: Record<string, string | null>) => void) | null} */
  let change = null;
  /** The opening tag a change starts from, "" for a new mark. */
  let changedTag = "";
  /** @type {ValueEditor[]} */
  let editors = [];
  /** The second reading the dialog asks for, null for attributes. @type {Second | null} */
  let second = null;
  /** Whether the schema check gave no answer and the person may write without it. */
  let unchecked = false;
  /** Whether a guarded write is running, so a second submit waits for it. */
  let writing = false;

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

  /** The values as changes of a tag: an empty one takes its attribute away. @param {Record<string, string>} attrs @returns {Record<string, string | null>} */
  const asChanges = (attrs) => Object.fromEntries(Object.entries(attrs).map(([n, v]) => [n, v === "" ? null : v]));

  /** A part of the document named as the view draws it, without its markup. @param {number} from @param {number} to */
  const quote = (from, to) => drawnQuote(editor.state, from, to) || sources.searchText(editor.slice(from, to));

  /** Where the mark goes: the date part of the selection where the date editor trims it, else the selection. */
  function target() {
    const part = editors.map((e) => e.range?.()).find(Boolean);
    return part ? { from: pending.from + part.from, to: pending.from + part.to } : { from: pending.from, to: pending.to };
  }

  function update() {
    for (const m of dialog.querySelectorAll(".field-message, .field-hint[data-second]")) m.textContent = "";
    const r = read();
    if (r.error) {
      $("mark-preview").textContent = "";
      const at = r.at?.element.querySelector(".field-message");
      if (at) at.textContent = r.error;
      setStatus(status, "error", r.error);
      return;
    }
    if (status.dataset.state === "error") setStatus(status, "", "");
    if (second) {
      const { value } = r.attrs;
      $("mark-preview").textContent = shortened(second.preview(value));
      const hint = dialog.querySelector(".field-hint[data-second]");
      if (hint) hint.textContent = second.note(second.outcome(value));
      return;
    }
    // A change shows the whole tag as it will stand, with the attributes the dialog does not edit.
    const changed = changedTag && withAttributes(changedTag, asChanges(r.attrs), order).tag;
    const t = changed ? { open: changed, close: `</${action?.element}>` } : action ? tagsOf(action, written(r.attrs), true) : null;
    const { from, to } = target();
    $("mark-preview").textContent = t ? t.open + shortened(editor.slice(from, to)) + t.close : "";
  }

  /** A required reference that may be left for later, whose absence the button "without link" writes. */
  const linkLater = () => action?.fields.find((f) => f.kind === "reference" && f.required) ?? null;

  /**
   * Writes the mark or its change; returns false when it cannot, with the
   * reason shown, so the dialog stays open.
   * @param {boolean} withoutLink
   */
  function commit(withoutLink) {
    if (!action) {
      setStatus(status, "error", OTHER.choose);
      $("mark-element-query").focus();
      return false;
    }
    const r = read();
    if (r.error) {
      update();
      r.at?.focus();
      return false;
    }
    if (second) return writeSecond(second, r.attrs.value);
    const later = withoutLink ? linkLater() : null;
    if (later) r.attrs[later.name] = "";
    const gaps = missing(action, r.attrs).filter((g) => !(later && g.length === 1 && g[0] === later.name));
    if (gaps.length) {
      const e = editors.find((x) => x.names.includes(gaps[0][0]));
      const f = action.fields.find((x) => x.name === gaps[0][0]);
      setStatus(status, "error", e?.requiredNote?.(gaps[0]) ?? t("mark.required", { label: f?.label ?? gaps[0][0] }));
      e?.focus();
      return false;
    }
    if (change) {
      change(asChanges(r.attrs));
      return true;
    }
    // The document may have changed while the dialog was open; only apply if the marked text is still where it was.
    if (editor.slice(pending.from, pending.to) !== pending.text) {
      onStale(t("mark.stale"));
      return true;
    }
    const tags = tagsOf(action, written(r.attrs));
    if (!tags) return true;
    const { from, to } = target();
    // Two point changes, so the text of the selection keeps every byte; a marker the menu read keeps only its text.
    const whole = from === pending.from && to === pending.to;
    const changes = wrap(from, to, tags, whole ? pending.kept : undefined);
    // An element outside the registry, and one around a passage that holds markup, is written only where the schema allows it; the latter not at all without the check.
    if (pending.markup && !guard) {
      setStatus(status, "error", noPlaceCheck());
      return false;
    }
    if (("other" in action || pending.markup) && guard) {
      guarded(changes);
      return false;
    }
    editor.apply(changes, pending.effects);
    return true;
  }

  /** Writes the second reading of a pair, a new one around markup only once the schema allows it. @param {Second} pair @param {string} value */
  function writeSecond(pair, value) {
    const { from, to, text } = pair.source;
    if (editor.slice(from, to) !== text) {
      onStale(t("mark.stale"));
      return true;
    }
    const outcome = pair.outcome(value);
    // read() has shown the reason of a refusal.
    if ("refused" in outcome) return false;
    if (pending.markup && !guard) {
      setStatus(status, "error", noPlaceCheck());
      return false;
    }
    if (pending.markup) {
      guarded(outcome.changes, () => pair.done(outcome));
      return false;
    }
    // The same reading is no edit.
    if (outcome.changes.length) editor.apply(outcome.changes);
    pair.done(outcome);
    return true;
  }

  /** The line for the second reading of a pair, below it what the word reads with it. @param {Second} pair @returns {ValueEditor} */
  function secondEditor(pair) {
    const id = fieldId("second");
    const input = Object.assign(document.createElement("input"), { type: "text", id, autocomplete: "off", spellcheck: false, value: pair.value });
    const hint = Object.assign(document.createElement("p"), { className: "field-hint", id: `${id}-hint` });
    hint.dataset.second = "";
    const message = Object.assign(document.createElement("p"), { className: "field-message" });
    message.setAttribute("role", "status");
    input.setAttribute("aria-describedby", hint.id);
    const label = Object.assign(document.createElement("label"), { className: "field" });
    label.append(Object.assign(document.createElement("span"), { className: "field-label", textContent: pair.label }), input);
    const element = Object.assign(document.createElement("div"), { className: "field-box" });
    element.append(label, message, hint);
    input.addEventListener("input", update);
    return {
      names: ["value"],
      element,
      read() {
        const value = input.value.trim();
        const outcome = pair.outcome(value);
        return { attrs: { value }, error: "refused" in outcome ? outcome.refused : "" };
      },
      focus: () => input.select(),
    };
  }

  /**
   * Writes an element outside the registry once the schema allows it where it
   * would stand; the dialog stays open with the reason when it does not.
   * @param {{ from: number, to: number, insert: string }[]} changes @param {() => void} [done] called once they are written
   */
  async function guarded(changes, done = () => {}) {
    if (writing || !guard || !action) return;
    writing = true;
    setStatus(status, "", OTHER.checking);
    $("mark-apply").disabled = true;
    try {
      const r = await guard(action, changes, pending.effects, unchecked);
      if (!dialog.open) return;
      if (r.state === "ok" || r.state === "stale") {
        if (r.message) onStale(r.message);
        else done();
        dialog.close();
        return;
      }
      setStatus(status, "error", r.message);
      if (r.state === "unchecked") {
        unchecked = true;
        $("mark-apply").textContent = PLACEMENT.writeUnchecked;
      }
    } finally {
      writing = false;
      $("mark-apply").disabled = false;
    }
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
    $("mark-element-results").replaceChildren();
    editors = [];
    editor.focus();
  });

  /**
   * Sets the value of another attribute of the dialog as typed there, so its
   * editor reads and checks it: the kind of a chosen register entry.
   * @param {string} name @param {string} value
   */
  function setValue(name, value) {
    const input = /** @type {HTMLInputElement | HTMLSelectElement | null} */ (dialog.querySelector(`#${fieldId(name)}`));
    if (!input) return;
    input.value = value;
    input.dispatchEvent(new Event("input"));
    input.dispatchEvent(new Event("change"));
  }

  /**
   * Fills the dialog for an action and opens it, unless it is open already.
   * @param {{ from: number, to: number, text: string, effects?: any[], markup?: boolean, kept?: [number, number], unchecked?: string }} sel @param {LoadedAction} chosen
   * @param {{ current: Record<string, string>, tag: string, apply: ((changes: Record<string, string | null>) => void) | null }} [changing]
   * @param {Second} [pair] the second reading asked for in place of attributes
   */
  function show(sel, chosen, changing, pair) {
    pending = sel;
    action = chosen;
    second = pair ?? null;
    unchecked = false;
    change = changing?.apply ?? null;
    changedTag = changing?.tag ?? "";
    const current = changing?.current ?? null;
    $("mark-choose").hidden = true;
    $("mark-attribute-row").hidden = true;
    $("mark-title").textContent = chosen.label;
    $("mark-text").textContent = shortened(drawnQuote(editor.state, sel.from, sel.to) || sources.searchText(sel.text));
    $("mark-apply").textContent = change || pair?.change ? t("mark.change") : t("mark.apply");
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
      quote,
      setValue,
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
    if (pair) editors.push(secondEditor(pair));
    $("mark-fields").replaceChildren(...editors.map((e) => e.element));
    // A date inferred rather than read is proposed as uncertain where the entry records certainty.
    const cert = /** @type {HTMLInputElement | HTMLSelectElement | null} */ (dialog.querySelector(`#${fieldId("cert")}`));
    if (!current && cert && editors.some((e) => e.names.includes("when") && inferredDate(e))) cert.value = "low";
    update();
    // After a check of the schema without an answer in time, the dialog says why and offers writing without it at once.
    if (sel.unchecked) {
      unchecked = true;
      setStatus(status, "error", sel.unchecked);
      $("mark-apply").textContent = PLACEMENT.writeUnchecked;
    }
    if (!dialog.open) dialog.showModal();
    const asking = editors.find((e) => chosen.fields.some((f) => f.ask && e.names.includes(f.name))) ?? editors[0];
    asking?.focus();
  }

  /**
   * The editors of an element outside the registry: the attributes it has,
   * and a choice of the others the schema allows, each added on request.
   * @param {string} element @param {{ current: Record<string, string>, tag: string, apply: ((changes: Record<string, string | null>) => void) | null }} [changing]
   */
  function showOther(element, changing) {
    const schema = reader();
    if (!schema) return;
    const names = Object.keys(changing?.current ?? {});
    show(pending, otherEntry(schema, element, names), changing);
    $("mark-title").textContent = changing ? OTHER.heading(element) : OTHER.title;
    $("mark-choose").hidden = !!changing;
    const select = /** @type {HTMLSelectElement} */ ($("mark-attribute"));
    const rest = (schema.attributeNames(element) ?? []).filter((n) => !names.includes(n)).sort();
    select.replaceChildren(Object.assign(document.createElement("option"), { value: "", textContent: OTHER.attribute }));
    for (const n of rest) select.append(Object.assign(document.createElement("option"), { value: n, textContent: n, title: schema.field(element, n)?.description ?? "" }));
    $("mark-attribute-row").hidden = !rest.length;
  }

  // An attribute chosen from the schema gets its editor below the others.
  $("mark-attribute").addEventListener("change", () => {
    const select = /** @type {HTMLSelectElement} */ ($("mark-attribute"));
    const name = select.value;
    const schema = reader();
    if (!name || !action || !("other" in action) || !schema) return;
    const field = otherEntry(schema, action.element, [name]).fields[0];
    action.fields.push(field);
    action.attributes = [...(action.attributes ?? []), { name }];
    const e = editorFor([field], { sel: pending, current: null, sources, changed: update, chosen: () => $("mark-apply").focus(), quote, setValue });
    editors.push(e);
    $("mark-fields").append(e.element);
    select.selectedOptions[0].remove();
    select.value = "";
    $("mark-attribute-row").hidden = select.options.length < 2;
    e.focus();
    update();
  });

  /** The elements of the schema that match the search, those allowed in the enclosing element first. */
  function searchElements() {
    const schema = reader();
    if (!schema) return;
    const parent = parentAt(pending.from);
    const here = new Set(parent ? schema.childrenOf(parent) : []);
    const q = /** @type {HTMLInputElement} */ ($("mark-element-query")).value.trim().toLowerCase();
    const all = schema.elementNames().map((name) => ({ name, description: describe(schema, name) }));
    const rank = (/** @type {{ name: string, description: string }} */ e) =>
      (here.has(e.name) ? 0 : 4) + (!q || e.name.toLowerCase() === q ? 0 : e.name.toLowerCase().startsWith(q) ? 1 : e.name.toLowerCase().includes(q) ? 2 : 3);
    const hits = all.filter((e) => !q || e.name.toLowerCase().includes(q) || e.description.toLowerCase().includes(q)).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
    $("mark-element-status").textContent = OTHER.found(hits.length, SHOWN);
    renderResults(
      $("mark-element-results"),
      $("mark-choose"),
      hits.slice(0, SHOWN).map((e) => ({ id: e.name, title: `<${e.name}>`, meta: [here.has(e.name) ? OTHER.here(parent) : "", e.description].filter(Boolean).join(" | ") })),
      (name) => {
        showOther(name);
        // The list stays, so another choice is one press away; the chosen one is marked.
        $("mark-choose").hidden = false;
        $("mark-title").textContent = OTHER.heading(name);
        $("mark-apply").focus();
      },
    );
  }
  /** @type {Map<string, string>} */
  const descriptions = new Map();
  /** @param {NonNullable<ReturnType<typeof reader>>} schema @param {string} name */
  function describe(schema, name) {
    if (!descriptions.has(name)) descriptions.set(name, schema.elementDescription(name));
    return /** @type {string} */ (descriptions.get(name));
  }
  let searchTimer = 0;
  $("mark-element-query").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = window.setTimeout(searchElements, 120);
  });
  arrowNavigation($("mark-element-results"), ".result", $("mark-element-query"));

  /** @type {any} */
  const open = show;
  open.other = (/** @type {{ from: number, to: number, text: string }} */ sel, /** @type {{ element: string, current: Record<string, string>, apply: (changes: Record<string, string | null>) => void } | undefined} */ changing) => {
    pending = sel;
    if (changing) {
      showOther(changing.element, changing);
      return;
    }
    action = null;
    change = null;
    second = null;
    unchecked = false;
    editors = [];
    $("mark-title").textContent = OTHER.title;
    $("mark-text").textContent = shortened(drawnQuote(editor.state, sel.from, sel.to) || sources.searchText(sel.text));
    $("mark-fields").replaceChildren();
    $("mark-preview").textContent = "";
    $("mark-apply").textContent = t("mark.apply");
    $("mark-unlinked").hidden = true;
    $("mark-attribute-row").hidden = true;
    $("mark-choose").hidden = false;
    /** @type {HTMLInputElement} */ ($("mark-element-query")).value = "";
    setStatus(status, "", "");
    searchElements();
    dialog.showModal();
    $("mark-element-query").focus();
  };
  return open;
}
