// The settings view „Aktionen“: the action registry as a list, each entry
// switched on or off, with its label and letter key, and refused entries with
// their reason. Changes apply to the menu at once. Saving writes the registry
// file in place when the repository folder was opened, with the guarantees of
// document saving (permission first, the disk compared before and after the
// stream opens, an aborted stream on failure), and downloads it otherwise.

import { serializeRegistry } from "./actions.js";
import { encodeXml, guardedWrite, mayWrite } from "./files.js";
import { $, ask, icon, setStatus } from "./ui.js";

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
      const why = s.skipped.length ? `Das Schema des Projekts wurde nicht geladen (${s.skipped.join(", ")}).` : "Die Edition hat kein eigenes Schema.";
      $("actions-schema").textContent = `${why} Geprüft wird nur gegen ${s.label}, das fast alles erlaubt, was TEI kennt.`;
      $("actions-schema").hidden = false;
    })
    .catch(() => {});

  const current = () => serializeRegistry(comment, actions, lineBreak);

  /** Why the edited registry cannot be saved, or "". */
  function problem() {
    const keys = new Map();
    for (const a of actions) {
      if (!a.label.trim()) return `${a.id}: Die Bezeichnung fehlt.`;
      if (!/^[a-z]$/.test(a.key)) return `${a.label}: Die Taste muss ein einzelner Kleinbuchstabe sein.`;
      if (keys.has(a.key)) return `${a.label}: Die Taste ${a.key} hat schon ${keys.get(a.key)}.`;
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
    $("actions-save-reason").textContent = reason || (dirty ? "Ungespeicherte Änderungen an den Aktionen." : "");
    $("actions-save-reason").dataset.state = reason ? "error" : "";
    // Without a chosen folder the button only downloads the file, and says so.
    $("actions-save").textContent = folder ? `In ${path} speichern` : `${file} herunterladen`;
    $("actions-save").dataset.tip = folder
      ? `Schreibt ${path} im gewählten Ordner`
      : `Lädt die Datei der Aktionen herunter\nSie ersetzt ${path} erst, wenn du sie dort ablegst${canPickFolder ? "; nach „Repository-Ordner wählen“ speichert der Editor direkt" : ""}`;
  }

  function render() {
    const list = $("actions-list");
    list.replaceChildren();
    for (const a of actions) {
      const li = Object.assign(document.createElement("li"), { className: "action-row" });
      const on = Object.assign(document.createElement("input"), { type: "checkbox", checked: a.enabled && !a.refused, disabled: !!a.refused });
      on.setAttribute("aria-label", `${a.label} anbieten`);
      on.addEventListener("change", () => {
        a.enabled = on.checked;
        changed();
      });
      const label = Object.assign(document.createElement("input"), { type: "text", value: a.label, className: "action-label" });
      label.setAttribute("aria-label", `Bezeichnung von ${a.id}`);
      label.addEventListener("input", () => {
        a.label = label.value;
        changed();
      });
      const key = Object.assign(document.createElement("input"), { type: "text", value: a.key, maxLength: 1, className: "action-key" });
      key.setAttribute("aria-label", `Taste von ${a.id}`);
      key.addEventListener("input", () => {
        a.key = key.value.toLowerCase();
        changed();
      });
      const facts = [
        a.views.length === 1 ? `nur in der Ansicht ${a.views[0] === "xml" ? "XML" : "Text"}` : "",
        a.resolves ? `für ${readable(a.resolves.marker)}` : "",
      ].filter(Boolean);
      const what = Object.assign(document.createElement("span"), { className: "action-facts" });
      what.append(Object.assign(document.createElement("code"), { textContent: `<${a.element}>` }), ` ${facts.join(", ")}`);
      li.append(on, a.icon ? icon(a.icon) : document.createElement("span"), label, key, what);
      if (a.refused) li.append(Object.assign(document.createElement("p"), { className: "action-refused", textContent: `Nicht geladen: ${a.refused}` }));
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
    if (!(await mayWrite(target))) return "Nicht gespeichert: Der Browser hat das Schreiben nicht erlaubt.";
    // The registry is small, so its content is the state compared.
    const written = await guardedWrite(target, encodeXml(text, false), {
      expected: savedText,
      stamp: async (/** @type {any} */ t) => (await t.getFile()).text(),
      confirm: async (/** @type {any} */ t) => {
        const choice = await ask({
          title: "Aktionen auf der Festplatte geändert",
          text: `${path} wurde seit dem Laden geändert, etwa durch einen Git-Pull. Überschreiben ersetzt diese Fassung durch die Aktionen im Editor.`,
          choices: [
            { value: "", label: "Abbrechen" },
            { value: "overwrite", label: "Überschreiben", primary: true },
          ],
        });
        return choice === "overwrite" ? t : null;
      },
    });
    return written ? "" : "Nicht gespeichert. Die Aktionen im Editor bleiben erhalten.";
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
      setStatus(status, "ok", `Als Download übergeben. Die Datei ersetzt ${path} im Repository.`);
      return;
    }
    try {
      const refusal = await writeInPlace(text);
      if (refusal) {
        setStatus(status, "error", refusal);
        return;
      }
      savedText = text;
      setStatus(status, "ok", `Gespeichert in ${path}.`);
      updateState();
    } catch (err) {
      setStatus(status, "error", `Speichern fehlgeschlagen: ${err}`);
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
      setStatus(status, "ok", `Repository-Ordner ${picked.name} gewählt; Speichern schreibt ${shown}.`);
      updateState();
    } catch (err) {
      if (/** @type {any} */ (err)?.name === "AbortError") return;
      setStatus(status, "error", `Dieser Ordner enthält kein ${path}. Bitte den Ordner des Repositorys wählen.`);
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
