// The line below the text about the word at the caret, with one attribute of it
// to change (words.field): reads the word through windowed scanner lookup,
// shows the word and the decoded value, and applies a point change on Enter in
// one undo step (preserving quotes and layout, removing the attribute when
// cleared).
// Where the edition gives a table of letters (words.normalised), a word that
// was changed or written since opening shows a proposed value in the line,
// which a click or its key takes over in one undo step (js/wordproposal.js).

import { decodeValue, escapeAttribute, forbiddenCharacter } from "./lib/escape.js";
import { orderedChange } from "./actions.js";
import { explanation } from "./explain.js";
import { attributeChange, readAttribute, scan } from "./lib/xmlscan.js";
import { t } from "./labels.js";
import { isMac, keyLabel } from "./shortcuts.js";
import { $ } from "./ui.js";
import { createChangedWords, proposedValue, proposing } from "./wordproposal.js";
import { elementText, emptyWordAt, unitAround, unitAt, unitsAround, unitsIn, wordModel } from "./words.js";

/** How long the caret rests before the mark and the comment around it are looked up, in milliseconds. */
const AT_REST = 120;

/** The key that takes over the proposed value. */
export const PROPOSAL_KEY = "Alt-Enter";

/**
 * @typedef {{ element: string, attribute: string, label: string, punctuation?: string }} WordFieldConfig
 * @typedef {{ from: number, startTo: number, to: number, tag: string, word: string, value: string, present: boolean }} ActiveWord
 * @typedef {{ change: import("./lib/xmlscan.js").Change | null, removed: boolean, reason: string }} PlannedEdit
 */

/**
 * Reads the active word at [from, to] from a whole document string and returns
 * the decoded value of `attribute` on its start tag, or null where no single
 * readable word stands there.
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
 * Windowed O(1) lookup of the active word at [from, to] in `doc`, reading only
 * a local slice around the caret or selection instead of the whole document.
 * @param {import("./words.js").TextLike} doc @param {number} from @param {number} to
 * @param {{ element: string, attribute: string, punctuation?: string, blocks?: string[], root?: string }} config
 * @returns {ActiveWord | null}
 */
export function readWordAttributeIn(doc, from, to, config) {
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  const { element, attribute, punctuation, blocks = [], root = "body" } = config;
  const wordsConfig = punctuation ? { element, punctuation } : { element };
  const view = { lineBreak: "", blocks, root };
  const empty = emptyWordAt(doc, lo, hi, wordsConfig);
  if (empty) {
    const tag = doc.sliceString(empty.from, empty.to);
    const { attribute: found, reason } = readAttribute(tag, 0, attribute);
    if (reason) return null;
    return {
      from: empty.from,
      startTo: empty.to,
      to: empty.to,
      tag,
      word: "",
      value: found ? decodeValue(tag.slice(found.valueFrom, found.valueTo)) : "",
      present: !!found,
    };
  }
  /** @type {import("./words.js").Unit | null} */
  let unit = null;
  if (lo < hi) {
    const hits = unitsAround(doc, lo, hi, wordsConfig, view).filter((u) => u.word);
    if (hits.length !== 1) return null;
    unit = hits[0];
  } else {
    const found = unitAround(doc, lo, wordsConfig, view, { includeTags: true });
    unit = found?.word ? found : null;
  }
  if (!unit) return null;
  const tag = doc.sliceString(unit.from, unit.startTo);
  const { attribute: found, reason } = readAttribute(tag, 0, attribute);
  if (reason) return null;
  const slice = doc.sliceString(unit.from, unit.to);
  const tokens = scan(slice).tokens;
  const word = tokens.length >= 2 ? elementText(slice, tokens, 0, tokens.length - 1, wordsConfig).text : "";
  return {
    from: unit.from,
    startTo: unit.startTo,
    to: unit.to,
    tag,
    word,
    value: found ? decodeValue(tag.slice(found.valueFrom, found.valueTo)) : "",
    present: !!found,
  };
}

/**
 * Plans the minimal point change that sets `attribute` on the tag at `tagFrom`
 * to `nextValue` (trimmed), or removes it when cleared. Preserves existing
 * quotes and leaves unchanged decoded values untouched so references stay
 * byte-identical.
 * @param {string} text @param {number} tagFrom @param {string} attribute @param {string} nextValue
 * @param {import("./actions.js").AttributeOrder} [order] where a new attribute goes
 * @returns {PlannedEdit}
 */
export function planWordAttributeEdit(text, tagFrom, attribute, nextValue, order = "given") {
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
  const { change, reason } = orderedChange(text, tagFrom, attribute, (quote) => escapeAttribute(value, quote), order);
  return { change, removed: false, reason: reason ? t("wordfield.unreadable", { reason }) : "" };
}

/**
 * The line below the text: the word at the caret as written, its reading with
 * the way to change it, and the mark and the comment around the caret. The
 * field for the reading stands in the line only while it is changed.
 * @typedef {{ text: string, open: () => void }} Around what stands around the caret, and what choosing it opens
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   slot: { element: string, punctuation?: string, firstChild?: string[], field: { attribute: string, label: string }, normalised?: { attribute: string, letters?: Record<string, string>, except?: string[] } },
 *   opened: () => number,
 *   report: (state: "ok" | "error" | "", message: string) => void,
 *   written?: (message: string) => void,
 *   blocks?: string[],
 *   root?: string,
 *   order?: import("./actions.js").AttributeOrder,
 *   mark?: () => Promise<Around | null>,
 *   comment?: () => Around | null,
 * }} options `written` hears of a value written, `mark` and `comment` are asked once the caret rests
 */
export function createWordField({ editor, slot, opened, report, written = (message) => report("", message), blocks, root, order = "given", mark = async () => null, comment = () => null }) {
  const form = /** @type {HTMLFormElement} */ ($("word-field"));
  const input = /** @type {HTMLInputElement} */ ($("word-field-input"));
  const change = /** @type {HTMLButtonElement} */ ($("word-change"));
  const shownReading = $("word-reading");
  const { element, field: { attribute, label } } = slot;
  const config = {
    element,
    attribute,
    ...(slot.punctuation ? { punctuation: slot.punctuation } : {}),
    ...(blocks ? { blocks } : {}),
    ...(root ? { root } : {}),
  };
  $("word-field-label").textContent = label;
  input.dataset.tip = t("wordfield.tip", { label });
  change.dataset.tip = t("wordfield.change", { label });
  $("word-line").hidden = false;

  /** @type {ActiveWord | null} */
  let active = null;
  /** Why there is no word to change, "" where there is one. */
  let inactive = "";
  const editing = () => !form.hidden;

  const propose = proposing(slot);
  const changed = propose ? createChangedWords({ config: slot, attribute, view: { lineBreak: "", blocks: blocks ?? [], root } }) : null;
  /** The document the changed words belong to. */
  let followed = -1;
  /** The value proposed for the active word, or "". */
  let proposed = "";
  /** The button that names the proposed value and takes it over, with how it comes about. @type {HTMLElement | null} */
  let offer = null;
  if (propose) {
    offer = Object.assign(document.createElement("span"), { className: "word-proposal", hidden: true });
    const take = Object.assign(document.createElement("button"), { type: "button", id: "word-proposal" });
    take.dataset.tip = t("wordfield.proposalTip", { label });
    take.dataset.key = keyLabel(PROPOSAL_KEY, isMac());
    // The caret stays in the text where the pointer takes the proposal.
    take.addEventListener("mousedown", (e) => e.preventDefault());
    take.addEventListener("click", () => accept());
    offer.append(take, explanation(t("wordfield.proposalTopic"), t("wordfield.proposalHow", { label })));
    // Outside the form, so the proposal shows while the field is closed.
    change.after(offer);
  }

  /** Shows the proposed value of the active word, where it waits for one that differs from its own. */
  function showProposal() {
    if (!propose || !offer) return;
    const word = active && changed?.waits(active.from, active.word, active.value) ? active : null;
    const value = word ? proposedValue(editor.slice(word.from, word.to), slot, propose) : "";
    proposed = word && value.normalize("NFC") !== word.value.normalize("NFC") ? value : "";
    offer.hidden = !proposed;
    if (proposed) /** @type {HTMLElement} */ (offer.firstChild).textContent = t("wordfield.proposal", { value: proposed });
  }

  /** Writes a value into the active word in one undo step and returns to the text; a value that cannot stand there leaves the field open. @param {string} next */
  function write(next) {
    if (!active) return;
    const tag = editor.slice(active.from, active.startTo);
    if (tag !== active.tag) {
      close();
      sync();
      report("error", t("wordfield.changed"));
      return;
    }
    const plan = planWordAttributeEdit(tag, 0, attribute, next, order);
    if (plan.reason) {
      report("error", t("wordfield.notChanged", { label, reason: plan.reason }));
      return;
    }
    close();
    if (!plan.change) return;
    editor.dispatch({ changes: { from: active.from + plan.change.from, to: active.from + plan.change.to, insert: plan.change.insert } });
    sync();
    written(plan.removed ? t("wordfield.removed", { label }) : t("wordfield.updated", { label, value: active?.value ?? "" }));
  }

  /** Takes over the proposed value, or says that there is none. */
  function accept() {
    if (!proposed) report("", t("wordfield.noProposal", { label }));
    else write(proposed);
    return true;
  }

  /** Whether a companion XML editor is shown in place of the main document. */
  const companionActive = () => !$("companion-editor").hidden;

  /** TextLike view backed by editor.slice so no full-document copy is allocated. */
  const editorDoc = () => ({
    length: editor.state.doc.length,
    sliceString: (/** @type {number} */ a, /** @type {number} */ b) => editor.slice(a, b),
  });

  function draw() {
    $("word-now").textContent = active ? active.word : inactive;
    $("word-now").toggleAttribute("data-none", !active);
    shownReading.textContent = active ? t("wordfield.reading", { label, value: active.value || t("wordfield.empty") }) : "";
    shownReading.hidden = !active || editing();
    change.setAttribute("aria-disabled", String(!active));
    change.hidden = editing();
    for (const id of ["word-mark", "word-comment"]) $(id).hidden = editing() || !$(id).textContent;
  }

  /** Counts the moves of the caret, so what was asked for an earlier place is dropped. */
  let moves = 0;
  /** @type {Map<string, () => void>} */
  const opens = new Map();
  /** @param {string} id @param {Around | null} found */
  function place(id, found) {
    $(id).textContent = found?.text ?? "";
    if (found) opens.set(id, found.open);
    draw();
  }
  for (const id of ["word-mark", "word-comment"]) $(id).addEventListener("click", () => opens.get(id)?.());

  /** Reads what stands at the caret from the current selection and document. */
  function sync() {
    const before = active;
    const { from, to } = editor.selection();
    active = opened() && !companionActive() ? readWordAttributeIn(editorDoc(), from, to, config) : null;
    inactive = active ? "" : t(companionActive() ? "wordfield.companion" : "wordfield.noWord");
    if (editing() && (!active || active.from !== before?.from || active.tag !== before.tag)) form.hidden = true;
    showProposal();
    draw();
    const mine = ++moves;
    setTimeout(async () => {
      if (mine !== moves) return;
      const here = opened() && !companionActive();
      place("word-comment", here ? comment() : null);
      const found = here ? await mark() : null;
      if (mine === moves) place("word-mark", found);
    }, AT_REST);
  }

  /** Opens the field for the word at the caret, or says why there is none to change. */
  function edit() {
    if (!active) return report("", inactive);
    form.hidden = false;
    input.value = active.value;
    draw();
    input.focus();
    input.select();
  }

  /** @param {boolean} [refocus] */
  function close(refocus = true) {
    form.hidden = true;
    draw();
    if (refocus) editor.focus();
  }
  change.addEventListener("click", edit);

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    write(input.value);
  });

  // Two-step Escape: the first press takes back what was typed, the second returns to the text.
  input.addEventListener("keydown", (e) => {
    if (propose && e.key === "Enter" && e.altKey) {
      e.preventDefault();
      accept();
      return;
    }
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    if (input.value !== active?.value) input.value = active?.value ?? "";
    else close();
  });

  input.addEventListener("blur", () => {
    // A window that loses the focus keeps its active element, and the field stays as it is.
    if (!editing() || document.activeElement === input) return;
    const dropped = input.value.trim() !== active?.value;
    close(false);
    if (dropped) report("", t("wordfield.dropped", { label }));
  });

  return {
    sync,
    edit,
    accept,
    /** Notes the words a change of the document alters or writes; the caret brings the proposal. @param {any} changes a CodeMirror ChangeSet @param {any} before @param {any} after the document before and after it */
    note(changes, before, after) {
      if (!changed) return;
      if (followed !== opened()) {
        changed.clear();
        followed = opened();
      }
      changed.note(changes, before, after);
    },
  };
}
