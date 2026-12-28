// The form of a new document: title, file name and the fields the edition
// declares, for an empty document or for one made from a plain text file.
// Nothing replaces the open document before "Anlegen", and nothing is
// written to disk before the first save (js/files.js). The template and the
// rules for plain text are data of the edition (js/template.js).

import { EMPTY_BODY, TITLE, bodyFromText, fieldProblem, fileNameProblem, fillTemplate, proposedFileName, templateProblems } from "./template.js";
import { $ } from "./ui.js";
import { t } from "./labels.js";

/** The field of the file name, which every new document has beside its title. */
const FILE = {
  name: "file",
  get label() {
    return t("newdoc.file");
  },
  get hint() {
    return t("newdoc.fileHint");
  },
};

/**
 * @param {{
 *   slot: import("./template.js").NewDocument,
 *   lineBreak: string,
 *   pageBreak: string,
 *   mayDiscard: () => Promise<boolean>,
 *   askedAgain: () => () => Promise<boolean>,
 *   create: (text: string, fileName: string, notice: string, caret: number | null) => void,
 *   openText: (file: File) => void,
 *   report: (state: "ok" | "error" | "", message: string) => void,
 * }} options `lineBreak` and `pageBreak` are the elements of the text view
 *   of the edition, `mayDiscard` asks about unsaved work of the open
 *   document, `askedAgain` gives a question that comes again where the
 *   person worked on since it was called, `openText` opens a chosen text
 *   file, which comes back to `start`, and `create` shows the new document
 *   with the caret at the given offset, or where opening puts it when null
 */
export function createNewDocument({ slot, lineBreak, pageBreak, mayDiscard, askedAgain, create, openText, report }) {
  const dialog = /** @type {HTMLDialogElement} */ ($("new-dialog"));
  const form = /** @type {HTMLFormElement} */ ($("new-form"));
  /** The template as read, kept for the session once it passed its check. @type {Promise<string> | null} */
  let template = null;
  /** What the open form makes, for the submit handler. @type {{ body: string[], caret: boolean, notice: (name: string) => string } | null} */
  let pending = null;

  /** Reads the template of the edition and refuses one that its fields do not fit. */
  function readTemplate() {
    template ??= fetch(slot.template, { cache: "no-cache" })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(t("newdoc.templateNotLoaded", { path: slot.template, status: r.status })))))
      .then((text) => {
        const problems = templateProblems(text, slot);
        if (problems.length) throw new Error(t("newdoc.templateMismatch", { path: slot.template, problems: problems.join(" ") }));
        return text;
      });
    // A failed read is tried again the next time, since the file may have been fixed meanwhile.
    template.catch(() => (template = null));
    return template;
  }

  /**
   * One labelled input of the form.
   * @param {{ name: string, label: string, hint?: string, placeholder?: string }} field @param {string} value
   */
  function input(field, value) {
    const box = Object.assign(document.createElement("input"), { type: "text", name: field.name, value, autocomplete: "off", spellcheck: false });
    box.id = `new-field-${field.name}`;
    // The hint stands outside the label, so it describes the field once instead of joining its name.
    const label = Object.assign(document.createElement("label"), { htmlFor: box.id, textContent: field.label });
    const hint = Object.assign(document.createElement("span"), { className: "field-hint", id: `${box.id}-hint`, textContent: [field.hint, field.placeholder && t("newdoc.placeholderStays", { placeholder: field.placeholder })].filter(Boolean).join(" ") });
    if (hint.textContent) box.setAttribute("aria-describedby", hint.id);
    const row = Object.assign(document.createElement("div"), { className: "new-field" });
    row.append(label, box, hint);
    return row;
  }

  /**
   * Opens the form. For a plain text the question about unsaved work was
   * asked before the file was chosen; for an empty document it is asked here.
   * @param {{ text: string, name: string } | null} source a decoded text file, or null for an empty document
   */
  async function start(source) {
    let made;
    // The question about unsaved work stands last before the form, so nothing typed while the template loads goes unseen.
    const ready = source ? askedAgain() : mayDiscard;
    if (source) {
      try {
        made = bodyFromText(source.text, { lineBreak, pageBreak, ...slot.text });
      } catch (err) {
        report("error", t("newdoc.sourceRefused", { name: source.name, error: err instanceof Error ? err.message : String(err) }));
        return;
      }
    }
    try {
      await readTemplate();
    } catch (err) {
      report("error", t("newdoc.failed", { error: err instanceof Error ? err.message : String(err) }));
      return;
    }
    if (!(await ready())) return;
    const title = source ? source.name.replace(/\.txt$/i, "") : "";
    const counted = made && [made.pages && t("newdoc.pages", { count: made.pages }), t("newdoc.paragraphs", { count: made.paragraphs }), t("newdoc.lines", { count: made.lines })].filter(Boolean).join(", ");
    $("new-source").hidden = !source;
    $("new-source").textContent = source ? t("newdoc.from", { name: source.name, counted }) : "";
    pending = {
      body: made ? made.body : EMPTY_BODY,
      caret: !made,
      notice: (name) =>
        source
          ? t("newdoc.madeFrom", { name, source: source.name, counted })
          : t("newdoc.made", { name }),
    };
    const fileName = /** @type {HTMLInputElement} */ (input(FILE, proposedFileName(title)).querySelector("input"));
    const fields = [input(TITLE, title), fileName.parentElement, ...slot.fields.map((f) => input(f, ""))];
    $("new-fields").replaceChildren(.../** @type {HTMLElement[]} */ (fields));
    $("new-error").textContent = "";
    // The file name follows the title until the person changes it.
    let named = false;
    fileName.addEventListener("input", () => (named = true), { once: true });
    $("new-field-title").addEventListener("input", (/** @type {Event} */ e) => {
      if (!named) fileName.value = proposedFileName(/** @type {HTMLInputElement} */ (e.target).value);
    });
    dialog.showModal();
    $("new-field-title").focus();
  }

  /** The first problem of the form, with the input it is about, or null. */
  function problemOf() {
    const value = (/** @type {string} */ name) => /** @type {HTMLInputElement} */ ($(`new-field-${name}`)).value;
    const title = value("title").trim() ? fieldProblem(TITLE, value("title")) : t("field.missing", { label: TITLE.label });
    if (title) return { name: "title", message: title };
    const file = fileNameProblem(value("file"));
    if (file) return { name: "file", message: file };
    for (const f of slot.fields) {
      const message = fieldProblem(f, value(f.name));
      if (message) return { name: f.name, message };
    }
    return null;
  }

  form.addEventListener("submit", (/** @type {SubmitEvent} */ e) => {
    e.preventDefault();
    if (!pending) return;
    const problem = problemOf();
    if (problem) {
      $("new-error").textContent = problem.message;
      $(`new-field-${problem.name}`).focus();
      return;
    }
    const values = {
      ...slot.texts,
      ...Object.fromEntries([TITLE, ...slot.fields].map((f) => {
        const value = /** @type {HTMLInputElement} */ ($(`new-field-${f.name}`)).value.trim();
        return [f.name, value || (/** @type {any} */ (f).placeholder ?? "")];
      })),
    };
    const name = /** @type {HTMLInputElement} */ ($("new-field-file")).value.trim();
    const { body, caret, notice } = pending;
    pending = null;
    dialog.close();
    // Read before: the form opens only once the template was read.
    readTemplate().then((text) => {
      const filled = fillTemplate(text, values, body);
      create(filled.text, name, notice(name), caret ? filled.bodyAt + "<p>".length : null);
    });
  });
  const file = /** @type {HTMLInputElement} */ ($("new-text-file"));
  $("new-text").addEventListener("click", () => file.click());
  file.addEventListener("change", () => {
    const chosen = file.files?.[0];
    // Cleared, so choosing the same file again fires change again.
    file.value = "";
    if (!chosen) return;
    if (!/\.txt$/i.test(chosen.name)) {
      $("new-error").textContent = t("newdoc.onlyText", { name: chosen.name });
      return;
    }
    pending = null;
    dialog.close();
    openText(chosen);
  });
  $("new-cancel").addEventListener("click", () => {
    pending = null;
    dialog.close();
  });

  return { start };
}
