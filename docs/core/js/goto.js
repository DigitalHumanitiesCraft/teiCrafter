// Going to a passage by its identifier: a field in the toolbar of the text
// pane takes a value of the attribute the edition names on the element it
// names, such as the xml:id of a verse, typed or chosen from the values the
// document holds, and puts the caret at the start of the text of that
// element. A function of the edition may turn a typed reference into such a
// value. Only the caret moves; nothing is written.

import { decodeValue } from "./lib/escape.js";
import { readAttribute, scan } from "./lib/xmlscan.js";
import { t } from "./labels.js";
import { unreadable } from "./state.js";
import { $ } from "./ui.js";

/**
 * Every element `element` that carries `attribute`, with the value as a
 * parser reads it, the offset of its start tag and the place of its first
 * character of text, which is the end of its start tag where it holds no
 * text. Read by the scanner, so a tag inside a comment or an attribute value
 * is no passage.
 * @param {string} text @param {string} element @param {string} attribute
 * @returns {{ passages: { value: string, at: number, target: number }[], reason: string }}
 */
export function passagesIn(text, element, attribute) {
  const s = scan(text);
  /** @type {{ value: string, at: number, target: number }[]} */
  const passages = [];
  /** The passages whose first character of text is still to be found, with the depth of their element. @type {{ passage: { target: number }, depth: number }[]} */
  let waiting = [];
  let depth = 0;
  let last = 0;
  for (const token of s.tokens) {
    // Character data between the previous token and this one.
    if (waiting.length && token.from > last) {
      const gap = text.slice(last, token.from);
      const first = gap.search(/\S/);
      if (first >= 0) {
        for (const w of waiting) w.passage.target = last + first;
        waiting = [];
      }
    }
    last = token.to;
    if (token.kind === "end") {
      waiting = waiting.filter((w) => w.depth < depth);
      depth--;
      continue;
    }
    if (token.kind !== "start" && token.kind !== "empty") continue;
    if (token.name === element) {
      const { attribute: found } = readAttribute(text, token.from, attribute);
      if (found) {
        const passage = { value: decodeValue(text.slice(found.valueFrom, found.valueTo)), at: token.from, target: token.to };
        passages.push(passage);
        if (token.kind === "start") waiting.push({ passage, depth: depth + 1 });
      }
    }
    if (token.kind === "start") depth++;
  }
  return { passages, reason: s.error ? unreadable(text, s.error.at) : "" };
}

/**
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   slot: { element: string, attribute: string, label: string, identifier?: (typed: string) => string | null },
 *   opened: () => number,
 *   report: (state: "ok" | "error" | "", message: string) => void,
 * }} options `slot` is the slot goTo of the edition, `opened` counts the opened documents
 */
export function createGoTo({ editor, slot, opened, report }) {
  const form = /** @type {HTMLFormElement} */ ($("goto"));
  const input = /** @type {HTMLInputElement} */ ($("goto-input"));
  const list = $("goto-list");
  const { element, attribute, label } = slot;
  input.placeholder = label;
  input.setAttribute("aria-label", t("goto.field", { label }));
  input.dataset.tip = t("goto.tip", { label, element, attribute });
  form.hidden = false;
  /** The text the offered values were read from. @type {string | null} */
  let listed = null;

  // The values are offered as the field takes the focus, read from the text as it is then.
  input.addEventListener("focus", () => {
    const text = editor.docText();
    if (text === listed) return;
    listed = text;
    const values = [...new Set(passagesIn(text, element, attribute).passages.map((p) => p.value))];
    list.replaceChildren(...values.map((value) => Object.assign(document.createElement("option"), { value })));
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const typed = input.value.trim();
    if (!typed || !opened()) return;
    // A reference the edition reads becomes the value it names; anything else is looked up as typed.
    let value = typed;
    try {
      value = slot.identifier?.(typed) || typed;
    } catch (err) {
      report("error", t("goto.identifierFailed", { label, typed, reason: err instanceof Error ? err.message : String(err) }));
      return;
    }
    const text = editor.docText();
    const { passages, reason } = passagesIn(text, element, attribute);
    const found = passages.filter((p) => p.value === value);
    if (!found.length) {
      report("error", reason ? t("goto.unreadable", { label, value, reason }) : t("goto.notFound", { label, value }));
      return;
    }
    const [first] = found;
    editor.select(first.target, first.target);
    const line = text.slice(0, first.at).split("\n").length;
    report("", found.length > 1 ? t("goto.shownFirst", { label, value, line, count: found.length }) : t("goto.shown", { label, value, line }));
  });
}
