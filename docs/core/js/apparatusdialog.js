// The dialog of a stand-off apparatus (TC-EDT-19): for the caret or the
// selection it lists every entry whose range covers it, with its type and
// texts, and creates, edits and deletes entries. The edits of the document
// and of the companion that holds the entries enter the editor as one
// transaction, so one undo takes them back together. Its findings go to the
// status area with those of the other checks.

import { covering, deleteEdits, findings, newEntryEdits, readApparatus, textEdit, typeLabel } from "./apparatus.js";
import { companionEdit, companionsOf } from "./companions.js";
import { APP_EDIT } from "./editor.js";
import { POINTING, rootOf } from "./includes.js";
import { t } from "./labels.js";
import { $, setStatus } from "./ui.js";

/** The identifiers a text declares, as the display reads them; a reader that only feeds a finding stays tolerant. @param {string} text */
const declaredIds = (text) => new Set([...text.matchAll(/\bxml:id\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/g)].map((m) => (m[1] ?? m[2]).trim()));

/**
 * @param {{
 *   slot: import("./apparatus.js").Slot,
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   shown: (s: import("./lib/xmlscan.js").Scan) => { from: number, to: number } | { why: string },
 *   name: () => string,
 *   report: (state: "ok" | "error" | "", message: string) => void,
 *   reading: boolean,
 * }} options `shown` bounds the part of the document the text view shows,
 *   `name` gives the file name of the document, and the reading version
 *   shows the entries and changes none
 */
export function createApparatusDialog({ slot, editor, shown, name, report, reading }) {
  const dialog = /** @type {HTMLDialogElement} */ ($("apparatus-dialog"));
  const form = /** @type {HTMLFormElement} */ ($("apparatus-form"));
  const button = $("apparatus-button");
  const list = $("apparatus-list");
  const fields = $("apparatus-fields");
  const status = $("apparatus-status");
  const apply = $("apparatus-apply");
  $("apparatus-label").textContent = slot.label;
  button.hidden = false;
  apply.hidden = reading;
  // The reasons of the editor name what is missing, as the other dialogs do, so the browser does not stop the form first.
  form.noValidate = true;
  $("apparatus-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    form.onsubmit = null;
    list.replaceChildren();
    fields.replaceChildren();
    editor.focus();
  });

  /** The root of each companion by its text, so a large facsimile is not scanned again on every finding. @type {WeakMap<object, string>} */
  const roots = new WeakMap();
  /** @param {import("./companions.js").Companion} c */
  const rootOfCompanion = (c) => {
    let root = roots.get(c.doc);
    if (root === undefined) roots.set(c.doc, (root = rootOf(c.doc.toString())));
    return root;
  };

  /** The document, the file of the entries and the companion that holds them, as `state` holds them. @param {import("../vendor/codemirror/codemirror.js").EditorState} [state] */
  function source(state = editor.state) {
    const doc = state.doc.toString();
    if (!slot.in) return { state, doc, entries: doc, missing: "", companion: null, nl: "\n", file: name() };
    const found = companionsOf(state).filter((c) => rootOfCompanion(c) === slot.in);
    if (found.length !== 1) return { state, doc, entries: null, missing: t(found.length ? "apparatus.severalFiles" : "apparatus.noFile", { root: slot.in }), companion: null, nl: "\n", file: "" };
    const [companion] = found;
    return { state, doc, entries: companion.doc.toString(), missing: "", companion, nl: companion.separator, file: companion.name };
  }

  /** Whether two states hold the same document and companions; the list of companions is a new value after any edit of one. @param {import("../vendor/codemirror/codemirror.js").EditorState} a @param {import("../vendor/codemirror/codemirror.js").EditorState} b */
  const sameFiles = (a, b) => {
    const x = companionsOf(a);
    const y = companionsOf(b);
    return a.doc === b.doc && x.length === y.length && x.every((c, i) => c.doc === y[i].doc);
  };

  /** @type {{ model: import("./apparatus.js").Model, src: ReturnType<typeof source>, findings: { message: string, line: number, column: number }[] | null } | null} */
  let memo = null;
  /** The apparatus as `state` holds it, read again only when the document or a companion changed. @param {import("../vendor/codemirror/codemirror.js").EditorState} [state] */
  function current(state = editor.state) {
    if (memo && sameFiles(memo.src.state, state)) return memo;
    const src = source(state);
    const next = { model: readApparatus(slot, src.doc, src.entries, src.missing), src, findings: null };
    if (state === editor.state) memo = next;
    return next;
  }

  /**
   * Applies edits of the document and of the companion of the entries as one
   * transaction, refused when either changed since they were planned.
   * @param {ReturnType<typeof source>} src @param {{ text: { from: number, to: number, insert: string }[], entries: { from: number, to: number, insert: string }[], caret?: number }} edits
   */
  function write(src, edits) {
    if (!sameFiles(src.state, editor.state)) throw new Error(t("apparatus.changed"));
    const effects = src.companion && edits.entries.length ? [companionEdit(src.companion, edits.entries)] : [];
    const changes = editor.state.changes(edits.text);
    editor.dispatch({ changes, effects, userEvent: APP_EDIT, ...(edits.caret === undefined ? {} : { selection: { anchor: changes.mapPos(edits.caret, 1) } }) });
  }

  /** A labelled field of the form. @param {string} label @param {HTMLElement} control */
  const field = (label, control) => {
    const wrap = Object.assign(document.createElement("label"), { className: "field" });
    wrap.append(Object.assign(document.createElement("span"), { className: "field-label", textContent: label }), control);
    return wrap;
  };
  const textarea = (/** @type {import("./apparatus.js").TextField} */ f) => {
    const area = Object.assign(document.createElement("textarea"), { rows: 3, required: !!f.required });
    if (f.attribute === "xml:lang" && f.value) area.lang = f.value;
    return area;
  };

  /** Builds the form of a new entry: the type from the list and one field per text. */
  function newEntryForm() {
    /** @type {HTMLSelectElement | null} */
    let select = null;
    const controls = [];
    if (slot.type) {
      select = document.createElement("select");
      select.required = true;
      select.add(new Option(t("apparatus.chooseType"), ""));
      for (const v of slot.type.values) if (v.offered) select.add(new Option(v.label, v.value));
      controls.push(field(t("apparatus.type"), select));
    }
    const areas = slot.texts.map((f) => textarea(f));
    controls.push(...slot.texts.map((f, i) => field(f.label, areas[i])));
    fields.replaceChildren(...controls);
    return { select, areas };
  }

  button.addEventListener("click", () => {
    const { model, src } = current();
    const { from, to, text } = editor.selection();
    const quote = text.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    $("apparatus-title").textContent = quote ? t("apparatus.title", { label: slot.label, quote: quote.length > 60 ? `${quote.slice(0, 59)}…` : quote }) : slot.label;
    list.replaceChildren();
    setStatus(status, model.problem ? "error" : "", model.problem || (reading ? t("apparatus.readOnly") : ""));
    const items = model.problem ? [] : covering(model, slot, from, to);
    let form0 = reading || model.problem ? null : newEntryForm();
    if (!form0) fields.replaceChildren();
    apply.textContent = t("apparatus.add");
    apply.disabled = !!model.problem;
    /** @type {{ field: import("./apparatus.js").Field, area: HTMLTextAreaElement } | null} */
    let editing = null;

    for (const item of items) {
      const article = document.createElement("article");
      const head = document.createElement("strong");
      head.textContent = item.entry.type ? typeLabel(slot, item.entry.type) : slot.type ? t("apparatus.withoutType") : "";
      if (head.textContent) article.append(head);
      item.texts.forEach((f, i) => {
        if (!f.shown) return;
        const p = document.createElement("p");
        const spec = slot.texts[i];
        if (spec?.attribute === "xml:lang" && spec.value) p.lang = spec.value;
        p.append(Object.assign(document.createElement("span"), { className: "apparatus-note", textContent: `${f.label}: ` }), f.shown);
        article.append(p);
      });
      if (item.entry.same) article.append(Object.assign(document.createElement("p"), { className: "apparatus-note", textContent: t("apparatus.sharedFrom", { attribute: slot.sameAs ?? "" }) }));
      if (item.sharedBy.length) article.append(Object.assign(document.createElement("p"), { className: "apparatus-note", textContent: t("apparatus.sharedBy", { count: item.sharedBy.length, attribute: slot.sameAs ?? "" }) }));
      if (!reading) {
        const actions = Object.assign(document.createElement("div"), { className: "apparatus-actions" });
        item.texts.forEach((f) => {
          if (!f.span) return;
          const edit = Object.assign(document.createElement("button"), { type: "button", className: "link-button", textContent: t("apparatus.edit", { label: f.label }) });
          edit.addEventListener("click", () => {
            if (form0 && (form0.select?.value || form0.areas.some((a) => a.value))) return setStatus(status, "error", t("apparatus.finishFirst"));
            const area = textarea({ label: f.label, required: f.required });
            area.value = f.value;
            fields.replaceChildren(field(f.label, area));
            form0 = null;
            editing = { field: f, area };
            for (const b of list.querySelectorAll("button")) /** @type {HTMLButtonElement} */ (b).disabled = true;
            apply.textContent = t("apparatus.applyText");
            setStatus(status, "", t("apparatus.editing", { label: f.label }));
            area.focus();
          });
          actions.append(edit);
        });
        const remove = Object.assign(document.createElement("button"), { type: "button", className: "link-button", textContent: t("apparatus.delete") });
        remove.addEventListener("click", () => {
          try {
            write(src, deleteEdits(model, slot, item.entry, [src.doc, ...companionsOf(src.state).map((c) => c.doc.toString())]));
            dialog.close();
            report("ok", t("apparatus.deleted"));
          } catch (err) {
            setStatus(status, "error", err instanceof Error ? err.message : String(err));
          }
        });
        actions.append(remove);
        article.append(actions);
      }
      list.append(article);
    }
    if (!items.length && !model.problem) list.append(Object.assign(document.createElement("p"), { textContent: t("apparatus.none") }));

    form.onsubmit = (event) => {
      event.preventDefault();
      try {
        if (editing) {
          write(src, { text: model.same ? textEdit(model, editing.field, editing.area.value, src.nl) : [], entries: model.same ? [] : textEdit(model, editing.field, editing.area.value, src.nl) });
          dialog.close();
          report("ok", t("apparatus.edited"));
          return;
        }
        if (!form0) return;
        const files = [src.doc, ...companionsOf(src.state).map((c) => c.doc.toString())];
        const edits = newEntryEdits(model, slot, {
          from,
          to,
          type: form0.select?.value ?? "",
          texts: form0.areas.map((a) => a.value),
          key: crypto.randomUUID(),
          taken: (id) => files.some((f) => f.includes(id)),
          shown,
          nl: src.nl,
        });
        write(src, edits);
        dialog.close();
        report("ok", t("apparatus.added"));
      } catch (err) {
        setStatus(status, "error", err instanceof Error ? err.message : String(err));
      }
    };
    dialog.showModal();
    // The heading takes the focus, so that Enter on opening deletes nothing.
    $("apparatus-title").focus();
  });

  return {
    /** Anchor xml:ids of apparatus entries covering `pos` in `state`, so folded XML attributes stay visible around the caret. */
    coveringAnchors(state, pos) {
      const { model } = current(state);
      if (model.problem) return [];
      return covering(model, slot, pos, pos).flatMap((item) => [item.entry.start, item.entry.end].filter(Boolean));
    },
    /** The findings of the apparatus for the status area, without a line to jump to. */
    findings() {
      const memoized = current();
      if (memoized.findings) return memoized.findings;
      const { model, src } = memoized;
      // A missing companion is said when the document opens, and an unreadable file by the checks of the files; what only the apparatus knows is said here.
      const own = [t("apparatus.notUnique", { container: slot.container }), t("apparatus.severalFiles", { root: slot.in ?? "" })];
      if (model.problem) return (memoized.findings = own.includes(model.problem) ? [{ message: `${slot.label}: ${model.problem}`, line: 0, column: 0 }] : []);
      // A pointer of a companion in an attribute the check of the files reads, and that names nothing in any file, is reported there.
      const declared = slot.in ? new Set([src.doc, ...companionsOf(src.state).map((c) => c.doc.toString())].flatMap((text) => [...declaredIds(text)])) : null;
      const local = (/** @type {string} */ name) => name.slice(name.indexOf(":") + 1);
      const elsewhere = declared ? (/** @type {string} */ id, /** @type {string} */ attribute) => !declared.has(id) && POINTING.has(local(attribute)) : undefined;
      return (memoized.findings = findings(model, slot, src.file, elsewhere).map((f) => ({ message: f.message, line: 0, column: 0 })));
    },
  };
}
