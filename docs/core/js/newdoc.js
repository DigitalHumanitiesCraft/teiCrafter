// The form of a new document: title, file name and the fields the edition
// declares, for an empty document or for one made from a plain text file.
// Nothing replaces the open document before "Anlegen", and nothing is
// written to disk before the first save (js/files.js). The template and the
// rules for plain text are data of the edition (js/template.js).

import { EMPTY_BODY, TITLE, bodyFromText, fieldProblem, fileNameProblem, fillTemplate, proposedFileName, templateProblems } from "./template.js";
import { $ } from "./ui.js";

/** The field of the file name, which every new document has beside its title. */
const FILE = { name: "file", label: "Dateiname", hint: "Endet auf .xml. Speichern fragt nach dem Ort und schlägt diesen Namen vor." };

/**
 * @param {{
 *   slot: import("./template.js").NewDocument,
 *   lineBreak: string,
 *   pageBreak: string,
 *   mayDiscard: () => Promise<boolean>,
 *   create: (text: string, fileName: string, notice: string, caret: number | null) => void,
 *   report: (state: "ok" | "error" | "", message: string) => void,
 * }} options `lineBreak` and `pageBreak` are the elements of the text view
 *   of the edition, `mayDiscard` asks about unsaved work of the open
 *   document, and `create` shows the new document with the caret at the
 *   given offset, or where opening puts it when null
 */
export function createNewDocument({ slot, lineBreak, pageBreak, mayDiscard, create, report }) {
  const dialog = /** @type {HTMLDialogElement} */ ($("new-dialog"));
  const form = /** @type {HTMLFormElement} */ ($("new-form"));
  /** The template as read, kept for the session once it passed its check. @type {Promise<string> | null} */
  let template = null;
  /** What the open form makes, for the submit handler. @type {{ body: string[], caret: boolean, notice: (name: string) => string } | null} */
  let pending = null;

  /** Reads the template of the edition and refuses one that its fields do not fit. */
  function readTemplate() {
    template ??= fetch(slot.template, { cache: "no-cache" })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${slot.template} nicht geladen (Status ${r.status})`))))
      .then((text) => {
        const problems = templateProblems(text, slot);
        if (problems.length) throw new Error(`Die Vorlage ${slot.template} passt nicht zu ihren Feldern: ${problems.join(" ")}`);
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
    const label = document.createElement("label");
    const box = Object.assign(document.createElement("input"), { type: "text", name: field.name, value, autocomplete: "off", spellcheck: false });
    box.id = `new-field-${field.name}`;
    const hint = Object.assign(document.createElement("span"), { className: "field-hint", id: `${box.id}-hint`, textContent: [field.hint, field.placeholder && `Leer bleibt „${field.placeholder}“ stehen, als offene Stelle.`].filter(Boolean).join(" ") });
    if (hint.textContent) box.setAttribute("aria-describedby", hint.id);
    label.append(field.label, box, hint);
    return label;
  }

  /**
   * Opens the form. For a plain text the question about unsaved work was
   * asked before the file was chosen; for an empty document it is asked here.
   * @param {{ text: string, name: string } | null} source a decoded text file, or null for an empty document
   */
  async function start(source) {
    let made;
    if (source) {
      try {
        made = bodyFromText(source.text, { lineBreak, pageBreak, ...slot.text });
      } catch (err) {
        report("error", `${source.name} nicht übernommen: ${err instanceof Error ? err.message : err}`);
        return;
      }
    } else if (!(await mayDiscard())) return;
    try {
      await readTemplate();
    } catch (err) {
      report("error", `Kein neues Dokument: ${err instanceof Error ? err.message : err}`);
      return;
    }
    const title = source ? source.name.replace(/\.txt$/i, "") : "";
    const counted = made && [made.pages && count(made.pages, "Seite", "Seiten"), count(made.paragraphs, "Absatz", "Absätze"), count(made.lines, "Zeile", "Zeilen")].filter(Boolean).join(", ");
    $("new-source").hidden = !source;
    $("new-source").textContent = source ? `Aus ${source.name}: ${counted}. Jede Zeile wird unverändert übernommen, die Textdatei selbst nicht verändert.` : "";
    pending = {
      body: made ? made.body : EMPTY_BODY,
      caret: !made,
      notice: (name) =>
        source
          ? `Neues Dokument ${name} aus ${source.name}: ${counted}. Es ist noch nicht gespeichert, die Textdatei bleibt unverändert, und Speichern fragt nach dem Ort.`
          : `Neues Dokument ${name} angelegt. Es ist noch nicht gespeichert, und Speichern fragt nach dem Ort.`,
    };
    const fileName = /** @type {HTMLInputElement} */ (input(FILE, proposedFileName(title || "dokument")).querySelector("input"));
    const fields = [input(TITLE, title), fileName.parentElement, ...slot.fields.map((f) => input(f, ""))];
    $("new-fields").replaceChildren(.../** @type {HTMLElement[]} */ (fields));
    $("new-error").textContent = "";
    // The file name follows the title until the person changes it.
    let named = false;
    fileName.addEventListener("input", () => (named = true), { once: true });
    $("new-field-title").addEventListener("input", (/** @type {Event} */ e) => {
      if (!named) fileName.value = proposedFileName(/** @type {HTMLInputElement} */ (e.target).value || "dokument");
    });
    dialog.showModal();
    $("new-field-title").focus();
  }

  /** @param {number} n @param {string} one @param {string} many */
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  /** The first problem of the form, with the input it is about, or null. */
  function problemOf() {
    const value = (/** @type {string} */ name) => /** @type {HTMLInputElement} */ ($(`new-field-${name}`)).value;
    const title = value("title").trim() ? fieldProblem(TITLE, value("title")) : "Der Titel fehlt.";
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
    const values = Object.fromEntries([TITLE, ...slot.fields].map((f) => {
      const value = /** @type {HTMLInputElement} */ ($(`new-field-${f.name}`)).value.trim();
      return [f.name, value || (/** @type {any} */ (f).placeholder ?? "")];
    }));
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
  $("new-cancel").addEventListener("click", () => {
    pending = null;
    dialog.close();
  });

  return { start };
}
