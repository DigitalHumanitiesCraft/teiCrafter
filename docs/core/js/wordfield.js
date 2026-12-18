// Toolbar editor for one attribute of the active word (words.field): reads the
// word around the caret or selection through the scanner and word model, shows
// its decoded attribute value in the toolbar field, applies a point change on
// Enter in one undo step (preserving quotes and layout, removing the attribute
// when cleared), and reverts on Escape.

import { decodeValue, escapeAttribute, forbiddenCharacter } from "./lib/escape.js";
import { attributeChange, readAttribute, scan } from "./lib/xmlscan.js";
import { t } from "./labels.js";
import { $ } from "./ui.js";
import { elementText, unitAt, unitsIn, wordModel } from "./words.js";

/**
 * @typedef {{ element: string, attribute: string, label: string, punctuation?: string }} WordFieldConfig
 * @typedef {{ from: number, startTo: number, to: number, tag: string, word: string, value: string, present: boolean }} ActiveWord
 * @typedef {{ change: import("./lib/xmlscan.js").Change | null, removed: boolean, reason: string }} PlannedEdit
 */

/**
 * Reads the active word at [from, to] and the decoded value of `attribute` on
 * its start tag, or null where no single readable word stands there. A
 * collapsed caret matches the word holding it, right before its start tag (as
 * the text view places the caret before a word) or inside its tags; a
 * non-empty selection matches when it touches exactly one word or selects a
 * single empty word element.
 * @param {string} text @param {number} from @param {number} to
 * @param {{ element: string, attribute: string, punctuation?: string }} config
 * @returns {ActiveWord | null}
 */
export function readWordAttribute(text, from, to, config) {
  const s = scan(text);
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  if (s.error && hi >= s.error.at) return null;
  const { element, attribute, punctuation } = config;
  const wordsConfig = punctuation ? { element, punctuation } : { element };
  const empty = s.tokens.find((tok) => tok.kind === "empty" && tok.name === element && lo >= tok.from && hi <= tok.to);
  if (empty) {
    const { attribute: found, reason } = readAttribute(text, empty.from, attribute);
    if (reason) return null;
    return {
      from: empty.from,
      startTo: empty.to,
      to: empty.to,
      tag: text.slice(empty.from, empty.to),
      word: "",
      value: found ? decodeValue(text.slice(found.valueFrom, found.valueTo)) : "",
      present: !!found,
    };
  }
  const model = wordModel(text, s.tokens, wordsConfig, { lineBreak: "", blocks: [] });
  /** @type {import("./words.js").Unit | null} */
  let unit = null;
  if (lo < hi) {
    const hits = unitsIn(model, lo, hi).filter((u) => u.word);
    if (hits.length !== 1) return null;
    unit = hits[0];
  } else {
    const inside = unitAt(model, lo);
    if (inside) unit = inside.word ? inside : null;
    else unit = model.units.find((u) => u.word && u.from <= lo && lo < u.to) ?? null;
  }
  if (!unit) return null;
  const { attribute: found, reason } = readAttribute(text, unit.from, attribute);
  if (reason) return null;
  return {
    from: unit.from,
    startTo: unit.startTo,
    to: unit.to,
    tag: text.slice(unit.from, unit.startTo),
    word: elementText(text, s.tokens, unit.start, unit.end, wordsConfig).text,
    value: found ? decodeValue(text.slice(found.valueFrom, found.valueTo)) : "",
    present: !!found,
  };
}

/**
 * Plans the minimal point change that sets `attribute` on the tag at `tagFrom`
 * to `nextValue` (trimmed), or removes it when cleared. Preserves existing
 * quotes and leaves unchanged decoded values untouched so references stay
 * byte-identical.
 * @param {string} text @param {number} tagFrom @param {string} attribute @param {string} nextValue
 * @returns {PlannedEdit}
 */
export function planWordAttributeEdit(text, tagFrom, attribute, nextValue) {
  const value = nextValue.trim();
  const bad = forbiddenCharacter(value);
  if (bad) return { change: null, removed: false, reason: t("wordfield.forbidden", { character: bad }) };
  const { attribute: existing, reason: readReason } = readAttribute(text, tagFrom, attribute);
  if (readReason) return { change: null, removed: false, reason: t("wordfield.unreadable", { reason: readReason }) };
  if (!value) {
    if (!existing) return { change: null, removed: false, reason: "" };
    const { change, reason } = attributeChange(text, tagFrom, attribute, null);
    return { change, removed: !!change, reason: reason ? t("wordfield.unreadable", { reason }) : "" };
  }
  if (existing && decodeValue(text.slice(existing.valueFrom, existing.valueTo)) === value) {
    return { change: null, removed: false, reason: "" };
  }
  const { change, reason } = attributeChange(text, tagFrom, attribute, (quote) => escapeAttribute(value, quote));
  return { change, removed: false, reason: reason ? t("wordfield.unreadable", { reason }) : "" };
}

/**
 * Toolbar controller for editing one attribute of the active word.
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   slot: { element: string, attribute?: string, label?: string, punctuation?: string, field?: { attribute: string, label: string } },
 *   opened: () => number,
 *   report: (state: "ok" | "error" | "", message: string) => void,
 *   reading?: boolean,
 * }} options
 */
export function createWordField({ editor, slot, opened, report, reading = false }) {
  const form = /** @type {HTMLFormElement} */ ($("word-field"));
  const input = /** @type {HTMLInputElement} */ ($("word-field-input"));
  const element = slot.element;
  const attribute = slot.attribute ?? slot.field?.attribute ?? "";
  const label = slot.label ?? slot.field?.label ?? attribute;
  const config = { element, attribute, ...(slot.punctuation ? { punctuation: slot.punctuation } : {}) };
  const caption = document.getElementById("word-field-label");
  if (caption) caption.textContent = label;
  input.placeholder = label;
  input.setAttribute("aria-label", t("wordfield.field", { label }));
  input.dataset.tip = reading ? t("wordfield.field", { label }) : t("wordfield.tip", { label, attribute });
  input.readOnly = reading;
  input.disabled = true;
  form.hidden = false;

  /** @type {ActiveWord | null} */
  let active = null;

  /** Whether a companion XML editor is shown in place of the main document. */
  const companionActive = () => {
    const el = document.getElementById("companion-editor");
    return !!el && !el.hidden;
  };

  /** Updates the field from the editor's current selection and document. */
  function sync() {
    if (!opened() || companionActive()) {
      active = null;
      input.value = "";
      input.disabled = true;
      return;
    }
    const { from, to } = editor.selection();
    const next = readWordAttribute(editor.docText(), from, to, config);
    if (!next) {
      active = null;
      input.value = "";
      input.disabled = true;
      return;
    }
    input.disabled = false;
    input.readOnly = reading;
    if (document.activeElement !== input || !active || active.from !== next.from || active.tag !== next.tag) {
      input.value = next.value;
    }
    active = next;
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (reading || !opened() || companionActive() || !active) return;
    if (editor.slice(active.from, active.startTo) !== active.tag) {
      sync();
      report("error", t("wordfield.changed"));
      return;
    }
    const plan = planWordAttributeEdit(editor.docText(), active.from, attribute, input.value);
    if (plan.reason) {
      report("error", t("wordfield.notChanged", { label, reason: plan.reason }));
      return;
    }
    if (!plan.change) {
      input.value = active.value;
      editor.focus();
      return;
    }
    editor.dispatch({ changes: plan.change });
    sync();
    report("", plan.removed ? t("wordfield.removed", { label, attribute }) : t("wordfield.updated", { label, value: active?.value ?? input.value.trim() }));
    editor.focus();
  });

  input.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    input.value = active?.value ?? "";
    editor.focus();
  });

  input.addEventListener("blur", () => {
    input.value = active?.value ?? "";
  });

  return { sync };
}
