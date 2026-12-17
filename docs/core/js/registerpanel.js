// The register in the right column, which a switch in the bar of that column
// changes between facsimile and register, remembered per browser. The panel
// lists the entries of a register with a search and a filter by kind, each
// with its identifier and the number of references the open document makes
// to it, and before them the references that name no entry, which the person
// resolves in the text. Choosing a row selects its next reference in the
// text. A register file of the computer is opened here, and the panel says
// which file it reads and whether new entries wait for the next save.

import { entryKey, fold, isFileRegister, referenceForms, referencesIn, registerEntries } from "./register.js";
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
 *   files: { open: (r: Register) => Promise<string | null>, edited: (name: string) => boolean, isOpen: (name: string) => boolean } | null,
 *   prefs: { get: (key: string) => string | null, set: (key: string, value: string) => void },
 * }} options `actions` gives the action registry, whose rules say which
 *   attributes point into a register; `select` selects a range of the text
 *   and gives it the focus; `files` opens a register file of the computer
 *   and tells whether it is open and holds entries the next save writes, null
 *   in the reading version, which opens no file
 */
export function createRegisterPanel({ registers, actions, docText, select, files, prefs }) {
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
  let timer = 0;
  /** Counts the renderings, so a late answer of a register file is dropped. */
  let rendering = 0;

  if (!active) return { changed() {}, refresh() {} };

  $("column-switch").hidden = false;
  which.replaceChildren(...shown.map(([key, r]) => Object.assign(document.createElement("option"), { value: key, textContent: r.label })));
  which.hidden = shown.length < 2;
  const current = () => /** @type {[string, Register]} */ (shown.find(([key]) => key === which.value) ?? shown[0]);

  /** Shows the facsimile or the register in the right column and remembers it. @param {"facsimile" | "register"} side */
  function showSide(side) {
    const register = side === "register";
    $("column-facs").setAttribute("aria-pressed", String(!register));
    $("column-register").setAttribute("aria-pressed", String(register));
    // The stylesheet hides the parts of the facsimile while the register is shown, so the facsimile keeps deciding which of them it shows.
    $("image-pane").toggleAttribute("data-register", register);
    $("register-panel").hidden = !register;
    prefs.set("column", side);
    if (register) render();
  }
  $("column-facs").addEventListener("click", () => showSide("facsimile"));
  $("column-register").addEventListener("click", () => showSide("register"));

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
    fillKinds();
    render();
  });
  kind.addEventListener("change", render);
  search.addEventListener("input", () => {
    clearTimeout(timer);
    timer = window.setTimeout(render, 150);
  });

  openButton.addEventListener("click", async () => {
    try {
      if (files && (await files.open(current()[1])) !== null) render();
    } catch (err) {
      status.textContent = err instanceof Error ? err.message : String(err);
    }
  });

  /**
   * One row of the list: a button that leads to the next reference, with the
   * name, the kind and the identifier, and the number of references.
   * @param {string} key @param {string} title @param {string} meta @param {{ from: number, to: number }[]} refs
   */
  function row(key, title, meta, refs) {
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
    return li;
  }

  /** Reads the register and the document anew and lists what the search and the filter leave. */
  async function render() {
    if ($("register-panel").hidden) return;
    const mine = ++rendering;
    const [key, r] = current();
    const local = !!r.local && !!files?.isOpen(r.local);
    openButton.hidden = !r.local || !files;
    openButton.textContent = t(local ? "registerPanel.openAgain" : "registerPanel.open", { file: r.local ?? "" });
    /** @type {import("./register.js").RegisterPerson[]} */
    let entries;
    let problem = "";
    try {
      entries = await registerEntries(r);
    } catch (err) {
      // A register file that is not there yet or cannot be read leaves the references of the document to be listed.
      entries = [];
      problem = err instanceof Error ? err.message : String(err);
    }
    if (mine !== rendering) return;
    const found = referencesIn(docText(), r, referenceForms(actions(), key));
    const kindLabel = (/** @type {string | undefined} */ k) => r.kinds?.values.find((v) => v.value === k)?.label ?? k ?? "";
    const words = fold(search.value).split(/[^a-z0-9-]+/).filter(Boolean);
    const fits = (/** @type {string} */ text, /** @type {string | undefined} */ k) => (!kind.value || k === kind.value) && words.every((w) => text.includes(w));
    const known = new Set(entries.map((e) => entryKey(e.kind, e.id)));
    // The references that name no entry come first, since they are what the person has to resolve.
    const missing = [...found.entries()]
      .filter(([k]) => !known.has(k))
      .map(([k, refs]) => {
        const [refKind, id] = k.split("\n");
        return { k, id, kind: refKind, refs };
      })
      .filter((m) => fits(fold(m.id), r.kinds ? m.kind : undefined))
      .sort((a, b) => a.id.localeCompare(b.id));
    const listed = entries.filter((e) => fits(e.search, e.kind)).sort((a, b) => a.name.localeCompare(b.name));
    const rows = [];
    if (missing.length) {
      rows.push(Object.assign(document.createElement("li"), { className: "register-heading", textContent: t("registerPanel.missing", { count: missing.length }) }));
      for (const m of missing) rows.push(row(m.k, m.id, [r.kinds ? kindLabel(m.kind) : "", t("registerPanel.noEntry")].filter(Boolean).join(", "), m.refs));
      if (listed.length) rows.push(Object.assign(document.createElement("li"), { className: "register-heading", textContent: t("registerPanel.entries", { count: listed.length }) }));
    }
    for (const e of listed.slice(0, SHOWN)) rows.push(row(entryKey(e.kind, e.id), e.name, [r.kinds ? kindLabel(e.kind) : "", e.id].filter(Boolean).join(", "), found.get(entryKey(e.kind, e.id)) ?? []));
    list.replaceChildren(...rows);
    const source = local ? t(files?.edited(/** @type {string} */ (r.local)) ? "registerPanel.fromLocalUnsaved" : "registerPanel.fromLocal", { file: r.local ?? "" }) : r.file && !problem ? t("registerPanel.fromSite", { file: r.file }) : "";
    const none = !listed.length && !missing.length ? t(entries.length || found.size ? "registerPanel.noMatch" : "registerPanel.empty") : "";
    const more = listed.length > SHOWN ? t("registerPanel.more", { shown: SHOWN, count: listed.length }) : "";
    // Written only when it changes, so a pause in typing does not announce the same line again.
    const said = [problem, source, none, more].filter(Boolean).join(" ");
    if (status.textContent !== said) status.textContent = said;
  }

  fillKinds();
  showSide(prefs.get("column") === "register" ? "register" : "facsimile");

  return {
    /** The document changed: the counts follow after a pause. */
    changed() {
      if ($("register-panel").hidden) return;
      clearTimeout(timer);
      timer = window.setTimeout(render, 300);
    },
    /** The register or the document was replaced: read both anew, and lead from the first reference again. */
    refresh() {
      visited.clear();
      render();
    },
  };
}
