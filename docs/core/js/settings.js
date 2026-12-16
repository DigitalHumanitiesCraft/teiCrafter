// The settings view „Aktionen“: the action registry as a list, each entry
// switched on or off, with its label and letter key, and refused entries with
// their reason. Changes apply to the menu at once. Saving writes the registry
// file in place when the repository folder was opened, with the guarantees of
// document saving (permission first, the disk compared before and after the
// stream opens, an aborted stream on failure), and downloads it otherwise.

import { serializeRegistry } from "./actions.js";
import { encodeXml, guardedWrite, mayWrite } from "./files.js";
import { $, ask, icon, setStatus } from "./ui.js";
import { t } from "./labels.js";

/**
 * A marker pattern as a person writes it, „~~…~~“ for a struck passage: the
 * first group, which is the kept content, becomes an ellipsis.
 * @param {string} pattern
 */
export function readable(pattern) {
  return pattern.replace(/\((?:\\.|\[(?:\\.|[^\]\\])*\]|[^()\\[])*\)/, "…").replace(/\\(.)/g, "$1");
}

/**
 * @param {{
 *   path: string,
 *   load: () => Promise<{ text: string, actions: import("./actions.js").LoadedAction[], comment?: string }>,
 *   onChange: (actions: import("./actions.js").LoadedAction[]) => void,
 *   schema: Promise<{ label: string, fallback?: boolean, skipped: string[] }>,
 * }} options `path` is the registry's path in the repository, `load` reads
 * and checks it, `onChange` hands the edited list to the menu, `schema` is
 * the schema the actions are checked against
 */
export function createSettings({ path, load, onChange, schema }) {
  const dialog = /** @type {HTMLDialogElement} */ ($("actions-dialog"));
  const status = $("actions-status");
  /** @type {import("./actions.js").LoadedAction[]} */
  let actions = [];
  let comment = /** @type {string | undefined} */ (undefined);
  /** The registry text as loaded or last saved; what the disk is compared with. */
  let savedText = "";
  let lineBreak = "\n";
  /** The repository folder, once chosen; the registry is written into it. */
  let folder = /** @type {any} */ (null);
  const canPickFolder = "showDirectoryPicker" in globalThis;
  const file = /** @type {string} */ (path.split("/").at(-1));

  // A fallback schema such as TEI All refuses almost nothing, so the dialog says that the check of the actions is weak.
  schema
    .then((s) => {
      if (!s.fallback) return;
      const why = s.skipped.length ? t("actions.schemaNotLoaded", { names: s.skipped.join(", ") }) : t("actions.noOwnSchema");
      $("actions-schema").textContent = `${why} ${t("actions.fallbackOnly", { schema: s.label })}`;
      $("actions-schema").hidden = false;
    })
    .catch(() => {});

  const current = () => serializeRegistry(comment, actions, lineBreak);

  /** Why the edited registry cannot be saved, or "". */
  function problem() {
    const keys = new Map();
    for (const a of actions) {
      if (!a.label.trim()) return t("actions.labelMissing", { id: a.id });
      if (!/^[a-z]$/.test(a.key)) return t("actions.keyInvalid", { label: a.label });
      if (keys.has(a.key)) return t("actions.keyTaken", { label: a.label, key: a.key, other: keys.get(a.key) ?? "" });
      keys.set(a.key, a.label);
    }
    return "";
  }

  /** Saving shows only where there is something to save, or a reason why it cannot be. */
  function updateState() {
    const reason = problem();
    const dirty = current() !== savedText;
    $("actions-save").hidden = !reason && !dirty;
    $("actions-folder").hidden = !canPickFolder || (!reason && !dirty);
    /** @type {HTMLButtonElement} */ ($("actions-save")).disabled = !!reason;
    $("actions-save-reason").textContent = reason || (dirty ? t("actions.unsaved") : "");
    $("actions-save-reason").dataset.state = reason ? "error" : "";
    // Without a chosen folder the button only downloads the file, and says so.
    $("actions-save").textContent = folder ? t("actions.saveIn", { path }) : t("actions.download", { file });
    $("actions-save").dataset.tip = folder ? t("actions.saveInTip", { path }) : t(canPickFolder ? "actions.downloadTipFolder" : "actions.downloadTip", { path });
  }

  function render() {
    const list = $("actions-list");
    list.replaceChildren();
    for (const a of actions) {
      const li = Object.assign(document.createElement("li"), { className: "action-row" });
      const on = Object.assign(document.createElement("input"), { type: "checkbox", checked: a.enabled && !a.refused, disabled: !!a.refused });
      on.setAttribute("aria-label", t("actions.offer", { label: a.label }));
      on.addEventListener("change", () => {
        a.enabled = on.checked;
        changed();
      });
      const label = Object.assign(document.createElement("input"), { type: "text", value: a.label, className: "action-label" });
      label.setAttribute("aria-label", t("actions.labelOf", { id: a.id }));
      label.addEventListener("input", () => {
        a.label = label.value;
        changed();
      });
      const key = Object.assign(document.createElement("input"), { type: "text", value: a.key, maxLength: 1, className: "action-key" });
      key.setAttribute("aria-label", t("actions.keyOf", { id: a.id }));
      key.addEventListener("input", () => {
        a.key = key.value.toLowerCase();
        changed();
      });
      const facts = [
        a.views.length === 1 ? t("actions.onlyIn", { view: t(`view.${a.views[0]}`) }) : "",
        a.resolves ? t("actions.for", { marker: readable(a.resolves.marker) }) : "",
      ].filter(Boolean);
      const what = Object.assign(document.createElement("span"), { className: "action-facts" });
      what.append(Object.assign(document.createElement("code"), { textContent: `<${a.element}>` }), ` ${facts.join(", ")}`);
      li.append(on, a.icon ? icon(a.icon) : document.createElement("span"), label, key, what);
      if (a.refused) li.append(Object.assign(document.createElement("p"), { className: "action-refused", textContent: t("actions.refused", { reason: a.refused }) }));
      list.append(li);
    }
    updateState();
  }

  function changed() {
    onChange(actions);
    updateState();
  }

  /** Writes into the registry file of the chosen folder, asking before overwriting a changed file. */
  async function writeInPlace(/** @type {string} */ text) {
    let dir = folder;
    const parts = path.split("/");
    for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p);
    const target = await dir.getFileHandle(/** @type {string} */ (parts.at(-1)));
    if (!(await mayWrite(target))) return t("actions.notAllowed");
    // The registry is small, so its content is the state compared.
    const written = await guardedWrite(target, encodeXml(text, false), {
      expected: savedText,
      stamp: async (/** @type {any} */ file) => (await file.getFile()).text(),
      confirm: async (/** @type {any} */ file) => {
        const choice = await ask({
          title: t("actions.changedTitle"),
          text: t("actions.changedText", { path }),
          choices: [
            { value: "", label: t("common.cancel") },
            { value: "overwrite", label: t("actions.overwrite"), primary: true },
          ],
        });
        return choice === "overwrite" ? file : null;
      },
    });
    return written ? "" : t("actions.notSaved");
  }

  async function save() {
    if (problem()) return;
    const text = current();
    if (!folder) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      a.download = file;
      a.click();
      // Revoked later, since some browsers still read the URL after the click.
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      setStatus(status, "ok", t("actions.downloaded", { path }));
      return;
    }
    try {
      const refusal = await writeInPlace(text);
      if (refusal) {
        setStatus(status, "error", refusal);
        return;
      }
      savedText = text;
      setStatus(status, "ok", t("actions.saved", { path }));
      updateState();
    } catch (err) {
      setStatus(status, "error", t("actions.saveFailed", { error: String(err) }));
    }
  }

  /** Whether the registry file lies at the configured path under a folder. */
  async function holdsRegistry(/** @type {any} */ dir) {
    const parts = path.split("/");
    try {
      for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p);
      await dir.getFileHandle(/** @type {string} */ (parts.at(-1)));
      return true;
    } catch {
      return false;
    }
  }

  $("actions-folder").addEventListener("click", async () => {
    try {
      const picked = await /** @type {any} */ (window).showDirectoryPicker({ mode: "readwrite" });
      // The path is relative to the application folder. A repository that
      // serves the application from docs/ (as for GitHub Pages) is accepted at its root.
      let app = picked;
      let shown = path;
      if (!(await holdsRegistry(picked))) {
        app = await picked.getDirectoryHandle("docs");
        shown = `docs/${path}`;
        if (!(await holdsRegistry(app))) throw new Error("missing");
      }
      folder = app;
      setStatus(status, "ok", t("actions.folderChosen", { name: picked.name, path: shown }));
      updateState();
    } catch (err) {
      if (/** @type {any} */ (err)?.name === "AbortError") return;
      setStatus(status, "error", t("actions.folderWrong", { path }));
    }
  });
  $("actions-save").addEventListener("click", save);
  $("actions-button").addEventListener("click", () => {
    render();
    setStatus(status, "", "");
    dialog.showModal();
  });

  return {
    /** Reads the registry; the actions go to the menu through onChange. */
    async init() {
      const loaded = await load();
      actions = loaded.actions;
      comment = loaded.comment;
      savedText = loaded.text;
      lineBreak = /\r\n/.test(loaded.text) ? "\r\n" : "\n";
      onChange(actions);
      return actions;
    },
  };
}
