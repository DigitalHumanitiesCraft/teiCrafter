// The register in the right column (js/columns.js). The panel
// lists the entries of a register with a search and a filter by kind, each
// with its identifier and the number of references the open document makes
// to it, and before them the references that name no entry, which the person
// resolves in the text. Choosing a row selects its next reference in the
// text. A register file of the computer is opened here, and the panel says
// which file it reads and whether new entries wait for the next save.

import { createAuthoritySearch, searchesOf } from "./authoritysearch.js";
import { canonicalKind, editLocalEntry, entryKey, fold, isFileRegister, knownEntries, missingFile, referenceForms, referencesIn, registerEntries, updateEntry } from "./register.js";
import { spellingOf } from "./linkhistory.js";
import { $ } from "./ui.js";
import { t } from "./labels.js";

/** How many entries the list shows at most; a search narrows a long register. */
const SHOWN = 200;

/**
 * @typedef {import("./valueeditors.js").Register} Register
 * @param {{
 *   registers: Record<string, Register>,
 *   actions: () => { element: string, fixed?: Record<string, string>, fields: { name: string, registers?: string[] }[] }[],
 *   docText: () => string,
 *   select: (from: number, to: number) => void,
 *   files: {
 *     open: (r: Register) => Promise<string | null>,
 *     edited: (name: string) => boolean,
 *     isOpen: (name: string) => boolean,
 *     text?: (name: string) => string | null,
 *     write?: (name: string, text: string) => void,
 *   } | null,
 *   authorities?: Record<string, import("./valueeditors.js").Authority>,
 *   spellings?: (register: string) => Map<string, Map<string, string>>,
 *   places?: ReturnType<typeof import("./registerplaces.js").createRegisterPlaces> | null,
 *   columns: ReturnType<typeof import("./columns.js").createColumns>,
 * }} options `actions` gives the action registry, whose rules say which
 *   attributes point into a register; `select` selects a range of the text
 *   and gives it the focus; `files` opens a register file of the computer
 *   and tells whether it is open and holds entries the next save writes, null
 *   in the reading version, which opens no file; `spellings` gives how the
 *   documents write each entry, by which the search finds it as well, and
 *   `places` shows where the documents of an opened folder link to an entry
 */
export function createRegisterPanel({ registers, actions, docText, select, files, authorities = {}, spellings = () => new Map(), places = null, columns }) {
  // A register of the document is the document itself, so only a register file stands in the panel.
  const shown = Object.entries(registers).filter(([, r]) => r.panel && isFileRegister(r));
  /** Whether the panel exists: an edition that shows no register keeps the facsimile alone. */
  const active = shown.length > 0;
  const which = /** @type {HTMLSelectElement} */ ($("register-which"));
  const kind = /** @type {HTMLSelectElement} */ ($("register-kind"));
  const search = /** @type {HTMLInputElement} */ ($("register-search"));
  const list = $("register-list");
  const status = $("register-status");
  const openButton = $("register-open");
  /** Where each key was last led to, so choosing a row again leads to its next reference. @type {Map<string, number>} */
  const visited = new Map();
  /** The entry key currently open for inline name editing, or "". */
  let editingKey = "";
  let timer = 0;
  /** Counts the renderings, so a late answer of a register file is dropped. */
  let rendering = 0;

  if (!active) return { changed() {}, respelled() {}, refresh() {} };

  which.replaceChildren(...shown.map(([key, r]) => Object.assign(document.createElement("option"), { value: key, textContent: r.label })));
  which.hidden = shown.length < 2;
  const current = () => /** @type {[string, Register]} */ (shown.find(([key]) => key === which.value) ?? shown[0]);

  /** Fills the filter by kind with the kinds of the register shown. */
  function fillKinds() {
    const r = current()[1];
    kind.replaceChildren(
      Object.assign(document.createElement("option"), { value: "", textContent: t("registerPanel.allKinds") }),
      ...(r.kinds?.values ?? []).map((v) => Object.assign(document.createElement("option"), { value: v.value, textContent: v.label })),
    );
    kind.hidden = !r.kinds;
  }
  which.addEventListener("change", () => {
    editingKey = "";
    fillKinds();
    render();
  });
  kind.addEventListener("change", () => {
    editingKey = "";
    render();
  });
  search.addEventListener("input", () => {
    editingKey = "";
    clearTimeout(timer);
    timer = window.setTimeout(render, 150);
  });

  openButton.addEventListener("click", async () => {
    try {
      if (files && (await files.open(current()[1])) !== null) {
        editingKey = "";
        render();
      }
    } catch (err) {
      status.textContent = err instanceof Error ? err.message : String(err);
    }
  });

  /** Returns focus to the edit control of `key`, or to the search field when the entry is filtered out. @param {string} key */
  function focusEdit(key) {
    const target = [...list.querySelectorAll(".register-edit")].find((el) => /** @type {HTMLElement} */ (el).dataset.key === key);
    (/** @type {HTMLElement | undefined} */ (target) ?? search).focus();
  }

  /**
   * Applies the changed name and identifiers of an entry to the open local register file for the next guarded save.
   * @param {Register} r @param {import("./register.js").RegisterPerson} entry @param {string} nextName @param {Record<string, string>} others
   */
  function saveEntry(r, entry, nextName, others) {
    if (!r.local || !files?.write) throw new Error(t("data.notOpen", { name: r.local ?? "" }));
    if (files.text) {
      const currentText = files.text(r.local);
      if (currentText === null) throw new Error(t("data.notOpen", { name: r.local }));
      const updated = updateEntry(currentText, r, entry.kind, entry.id, nextName, others);
      if (updated.text !== currentText) files.write(r.local, updated.text);
      return updated;
    }
    return editLocalEntry(r, entry.kind, entry.id, nextName, files.write, others);
  }

  /** The identifiers of authorities an entry has, each after the label of its authority. @param {Register} r @param {import("./register.js").RegisterPerson} entry */
  const identifiers = (r, entry) => (r.authorities ?? []).filter((x) => entry[x.field]).map((x) => `${authorities[x.authority]?.label ?? x.field} ${entry[x.field]}`);

  /**
   * Inline editor for the name/label of one entry of an open local register,
   * and for its identifiers of the authorities the register names.
   * Enter applies the change to the in-memory register file; Escape cancels.
   * @param {string} key @param {Register} r @param {import("./register.js").RegisterPerson} entry @param {string} meta
   */
  function editRow(key, r, entry, meta) {
    const li = Object.assign(document.createElement("li"), { className: "register-row register-editing" });
    const form = Object.assign(document.createElement("div"), { className: "register-edit-form" });
    form.setAttribute("role", "group");
    form.setAttribute("aria-label", t("registerPanel.editName", { name: entry.name }));
    const label = Object.assign(document.createElement("label"), { className: "register-edit-field" });
    const caption = Object.assign(document.createElement("span"), { className: "visually-hidden", textContent: t("registerPanel.nameLabel") });
    const rawName = entry.rawName ?? String(entry[r.fields?.name ?? "name"] ?? "");
    const input = Object.assign(document.createElement("input"), { type: "text", className: "register-edit-input", autocomplete: "off", value: rawName });
    label.append(caption, input);
    /** The fields of the identifiers. @type {Map<string, HTMLInputElement>} */
    const others = new Map();
    const identifierRows = (r.authorities ?? []).map((x) => {
      const field = Object.assign(document.createElement("input"), { type: "text", autocomplete: "off", value: String(entry[x.field] ?? "") });
      field.dataset.field = x.field;
      others.set(x.field, field);
      const row = Object.assign(document.createElement("label"), { className: "register-edit-field" });
      row.append(Object.assign(document.createElement("span"), { className: "field-label", textContent: r.newEntry?.find((n) => n.field === x.field)?.label ?? authorities[x.authority]?.label ?? x.field }), field);
      return row;
    });
    const searches = searchesOf(r, authorities);
    const authoritySearch = searches.length
      ? [
          createAuthoritySearch({
            searches,
            fold,
            name: () => input.value.trim(),
            kind: () => canonicalKind(r, entry.kind) ?? "",
            choose: (field, id) => {
              const target = others.get(field);
              if (target) target.value = id;
            },
            holder: (field, id) => knownEntries(r)?.find((e) => e[field] === id && !(e.id === entry.id && e.kind === entry.kind))?.name ?? "",
          }),
        ]
      : [];
    const metaEl = Object.assign(document.createElement("span"), { className: "register-meta", textContent: meta });
    const message = Object.assign(document.createElement("p"), { className: "field-message register-edit-message" });
    message.setAttribute("role", "status");
    const apply = Object.assign(document.createElement("button"), { type: "button", className: "register-edit-save", textContent: t("registerPanel.saveName") });
    const cancel = Object.assign(document.createElement("button"), { type: "button", className: "register-edit-cancel", textContent: t("common.cancel") });
    const actionsBar = Object.assign(document.createElement("div"), { className: "toolbar register-edit-actions" });
    actionsBar.append(apply, cancel);
    form.append(label, metaEl, ...identifierRows, ...authoritySearch, message, actionsBar);
    li.append(form);

    const close = async () => {
      editingKey = "";
      await render();
      focusEdit(key);
    };
    const commit = async () => {
      message.textContent = "";
      const nextName = input.value.trim();
      const values = Object.fromEntries([...others].map(([field, x]) => [field, x.value.trim()]));
      if (nextName === rawName && [...others.keys()].every((field) => values[field] === String(entry[field] ?? ""))) {
        await close();
        return;
      }
      try {
        saveEntry(r, entry, nextName, values);
        await close();
      } catch (err) {
        message.textContent = err instanceof Error ? err.message : String(err);
        input.focus();
      }
    };
    apply.addEventListener("click", commit);
    cancel.addEventListener("click", close);
    form.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
        e.preventDefault();
        commit();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    });
    return li;
  }

  /**
   * One row of the list: a button that leads to the next reference, with the
   * name, the kind and the identifier, and the number of references, plus an
   * unobtrusive edit control when the entry comes from an open local register.
   * @param {string} key @param {string} title @param {string} meta @param {{ from: number, to: number }[]} refs
   * @param {{ r: Register, entry: import("./register.js").RegisterPerson }} [editTarget]
   * @param {number} [everywhere] the links in all documents of the opened folder, whose places a second button shows
   */
  function row(key, title, meta, refs, editTarget, everywhere) {
    if (editTarget && editingKey === key) return editRow(key, editTarget.r, editTarget.entry, meta);
    const b = Object.assign(document.createElement("button"), { type: "button", className: "register-entry" });
    b.dataset.key = key;
    b.disabled = !refs.length;
    const count = Object.assign(document.createElement("span"), { className: "register-count", textContent: refs.length ? t("registerPanel.references", { count: refs.length }) : t("registerPanel.noReference") });
    b.append(Object.assign(document.createElement("strong"), { textContent: title }), Object.assign(document.createElement("span"), { className: "register-meta", textContent: meta }), count);
    b.addEventListener("click", () => {
      // Each choice leads to the reference after the one led to before, and from the last back to the first.
      const next = ((visited.get(key) ?? -1) + 1) % refs.length;
      visited.set(key, next);
      select(refs[next].from, refs[next].to);
    });
    const li = document.createElement("li");
    li.append(b);
    if (everywhere !== undefined) {
      const all = Object.assign(document.createElement("button"), { type: "button", className: "link register-places-button", textContent: t("places.inFolder", { count: everywhere }) });
      all.dataset.key = key;
      all.setAttribute("aria-label", t("places.show", { count: everywhere, name: title }));
      all.addEventListener("click", () => {
        const [entryKind, id] = key.split("\n");
        const [register, r] = current();
        places?.show(register, { kind: r.kinds ? entryKind : undefined, id }, async () => {
          await render();
          const back = [...list.querySelectorAll(".register-places-button")].find((el) => /** @type {HTMLElement} */ (el).dataset.key === key);
          (/** @type {HTMLElement | undefined} */ (back) ?? search).focus();
        });
      });
      li.className = "register-row";
      li.append(all);
    }
    if (editTarget) {
      li.className = "register-row";
      const editButton = Object.assign(document.createElement("button"), { type: "button", className: "link register-edit", textContent: t("registerPanel.edit") });
      editButton.dataset.key = key;
      editButton.setAttribute("aria-label", t("registerPanel.editName", { name: title }));
      editButton.dataset.tip = t("registerPanel.editTip");
      editButton.addEventListener("click", () => {
        clearTimeout(timer);
        editingKey = key;
        render();
      });
      li.append(editButton);
    }
    return li;
  }

  /** Reads the register and the document anew and lists what the search and the filter leave. */
  async function render() {
    clearTimeout(timer);
    if ($("register-panel").hidden) return;
    const mine = ++rendering;
    const [key, r] = current();
    const local = !!r.local && !!files?.isOpen(r.local);
    openButton.hidden = !r.local || !files;
    openButton.textContent = t(local ? "registerPanel.openAgain" : "registerPanel.open", { file: r.local ?? "" });
    /** @type {import("./register.js").RegisterPerson[]} */
    let entries;
    const missingLocal = missingFile(r);
    let problem = missingLocal ? t("register.fileMissing", { file: missingLocal }) : "";
    try {
      entries = await registerEntries(r);
    } catch (err) {
      // A register file that is not there yet or cannot be read leaves the references of the document to be listed.
      entries = [];
      problem = err instanceof Error ? err.message : String(err);
    }
    if (mine !== rendering) return;
    const found = referencesIn(docText(), r, referenceForms(actions(), key, registers));
    const kindLabel = (/** @type {string | undefined} */ k) => {
      const canon = canonicalKind(r, k);
      return r.kinds?.values.find((v) => v.value === canon)?.label ?? k ?? "";
    };
    const words = fold(search.value).split(/[^a-z0-9-]+/).filter(Boolean);
    const sought = spellingOf(search.value);
    const written = sought ? spellings(key) : new Map();
    /** The spelling of the text that holds what is searched, for an entry its name does not find. @param {string} k */
    const writtenAs = (k) => [.../** @type {Map<string, string>} */ (written.get(k) ?? new Map())].find(([s]) => s.includes(sought))?.[1] ?? "";
    const named = (/** @type {string} */ text) => words.every((w) => text.includes(w));
    const fits = (/** @type {string} */ text, /** @type {string | undefined} */ k, /** @type {string} */ entry) => (!kind.value || canonicalKind(r, k) === kind.value) && (named(text) || !!writtenAs(entry));
    const known = new Set(entries.map((e) => entryKey(canonicalKind(r, e.kind), e.id)));
    // The references that name no entry come first, since they are what the person has to resolve.
    const missing = [...found.entries()]
      .filter(([k]) => !known.has(k))
      .map(([k, refs]) => {
        const [refKind, id] = k.split("\n");
        return { k, id, kind: refKind, refs };
      })
      .filter((m) => fits(fold(m.id), r.kinds ? m.kind : undefined, m.k))
      .sort((a, b) => a.id.localeCompare(b.id));
    const listed = entries.filter((e) => fits(e.search, e.kind, entryKey(e.kind, e.id))).sort((a, b) => a.name.localeCompare(b.name));
    const editable = local && typeof files?.write === "function";
    const everywhere = places?.available() ? places.counts(key) : null;
    const inFolder = (/** @type {string} */ k) => everywhere?.get(k) ?? (everywhere ? 0 : undefined);
    const rows = [];
    if (missing.length) {
      rows.push(Object.assign(document.createElement("li"), { className: "register-heading", textContent: t("registerPanel.missing", { count: missing.length }) }));
      for (const m of missing) rows.push(row(m.k, m.id, [r.kinds ? kindLabel(m.kind) : "", t("registerPanel.noEntry")].filter(Boolean).join(", "), m.refs, undefined, inFolder(m.k)));
      if (listed.length) rows.push(Object.assign(document.createElement("li"), { className: "register-heading", textContent: t("registerPanel.entries", { count: listed.length }) }));
    }
    for (const e of listed.slice(0, SHOWN)) {
      const k = entryKey(e.kind, e.id);
      rows.push(row(k, e.name, [r.kinds ? kindLabel(e.kind) : "", e.id, ...identifiers(r, e), named(e.search) ? "" : t("registerPanel.written", { text: writtenAs(k) })].filter(Boolean).join(", "), found.get(k) ?? [], editable ? { r, entry: e } : undefined, inFolder(k)));
    }
    list.replaceChildren(...rows);
    if (editingKey) {
      const input = /** @type {HTMLInputElement | null} */ (list.querySelector(".register-edit-input"));
      if (input) {
        input.focus();
        input.select();
      } else editingKey = "";
    }
    const source = local ? t(files?.edited(/** @type {string} */ (r.local)) ? "registerPanel.fromLocalUnsaved" : "registerPanel.fromLocal", { file: r.local ?? "" }) : r.file && !problem ? t("registerPanel.fromSite", { file: r.file }) : "";
    const none = !missingLocal && !listed.length && !missing.length ? t(entries.length || found.size ? "registerPanel.noMatch" : "registerPanel.empty") : "";
    const more = listed.length > SHOWN ? t("registerPanel.more", { shown: SHOWN, count: listed.length }) : "";
    // Written only when it changes, so a pause in typing does not announce the same line again.
    const said = [problem, source, none, more].filter(Boolean).join(" ");
    if (status.textContent !== said) status.textContent = said;
  }

  fillKinds();
  columns.offer("register", render);
  $("show-facs").textContent = t("view.facsimileAndRegister");

  return {
    /** The document changed: the counts follow after a pause. */
    changed() {
      if ($("register-panel").hidden || editingKey) return;
      clearTimeout(timer);
      timer = window.setTimeout(render, 300);
    },
    /** The links were read anew, whose spellings a search may find entries by and whose number stands beside each entry. */
    respelled() {
      if (search.value.trim() || places?.available()) this.changed();
    },
    /** The register or the document was replaced: read both anew, and lead from the first reference again. */
    refresh() {
      editingKey = "";
      visited.clear();
      render();
    },
  };
}
