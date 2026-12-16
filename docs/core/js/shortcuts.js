// The overview of the keyboard shortcuts, opened from the footer. Its rows
// come from where the keys are bound: the commands the composition root hands
// to the editor, the keymaps of CodeMirror the editor installs, and the
// actions of the registry that are switched on. Only the keys the menu reads
// itself (arrows, Enter, Escape) and the mouse wheel of js/editor.js are named
// here, since no table binds them. The interface texts of the overview stand
// in this file and in its dialog in shell.html.

import { historyKeymap, searchKeymap } from "../vendor/codemirror/codemirror.js";
import { redoAgain } from "./editor.js";
import { $ } from "./ui.js";

/** Whether the system names its command key ⌘, as macOS and iPadOS do. */
export function isMac() {
  const nav = /** @type {any} */ (navigator);
  // CodeMirror reads navigator.platform to bind Mod to the command key, so the overview reads it too.
  return /Mac|iPhone|iPad/.test(nav.platform || nav.userAgentData?.platform || "");
}

const MODIFIERS = {
  Mod: ["Strg", "⌘"],
  Ctrl: ["Strg", "⌃"],
  Shift: ["Umschalt", "⇧"],
  Alt: ["Alt", "⌥"],
};

/**
 * A key as CodeMirror writes it ("Mod-s", "Mod-Shift-z", "F8") in the form
 * the system shows: „Strg+S“, on macOS „⌘S“.
 * @param {string} binding @param {boolean} mac
 */
export function keyLabel(binding, mac) {
  const parts = binding.split(/-(?!$)/);
  const key = /** @type {string} */ (parts.pop());
  const names = parts.map((m) => /** @type {Record<string, string[]>} */ (MODIFIERS)[m]?.[mac ? 1 : 0] ?? m);
  const shown = key.length === 1 ? key.toUpperCase() : key;
  return mac ? [...names, shown].join("") : [...names, shown].join("+");
}

/**
 * The binding of a CodeMirror command as this system uses it, or "" when the
 * keymap does not bind the key: an entry may name another key for macOS.
 * @param {readonly any[]} keymap @param {string} key @param {boolean} mac
 */
function bound(keymap, key, mac) {
  const entry = keymap.find((k) => k.key === key);
  return entry ? (mac && entry.mac) || entry.key : "";
}

/**
 * @param {{
 *   commands: { key: string, run: () => boolean, label: string }[],
 *   actions: () => import("./actions.js").LoadedAction[],
 * }} options `commands` are the keys the editor binds for the application,
 * each with its label, `actions` gives the registry as it stands
 */
export function createShortcuts({ commands, actions }) {
  const dialog = /** @type {HTMLDialogElement} */ ($("keys-dialog"));

  /**
   * The groups of the overview, each with a heading and rows of keys and
   * what they do: the keys of the editor, then those of the action menu.
   * @returns {{ heading: string, rows: [string[], string][] }[]}
   */
  function groups() {
    const mac = isMac();
    /** @type {[string[], string][]} */
    const editing = commands.map((c) => [[keyLabel(c.key, mac)], c.label]);
    const find = bound(searchKeymap, "Mod-f", mac);
    if (find) editing.push([[keyLabel(find, mac)], "Suchen und Ersetzen"]);
    const undo = bound(historyKeymap, "Mod-z", mac);
    const redo = [...new Set([bound(historyKeymap, "Mod-y", mac), redoAgain.key].filter(Boolean))];
    if (undo) editing.push([[keyLabel(undo, mac)], "Rückgängig"]);
    editing.push([redo.map((k) => keyLabel(k, mac)), "Wiederholen"]);
    // The wheel zooms with the Control key on every system (js/editor.js reads ctrlKey).
    editing.push([[mac ? `${MODIFIERS.Ctrl[1]} Mausrad` : `${MODIFIERS.Ctrl[0]}+Mausrad`], "Schriftgröße"]);
    editing.push([["Esc"], "Schließt Menü, Karte oder Dialog"]);
    /** @type {[string[], string][]} */
    const menu = actions()
      .filter((a) => a.enabled && !a.refused)
      .map((a) => [[a.key.toUpperCase()], a.views.length === 1 ? `${a.label}, nur in der Ansicht ${a.views[0] === "xml" ? "XML" : "Text"}` : a.label]);
    if (menu.length) menu.push([["←", "→", "Enter"], "Aktion wählen und ausführen"]);
    return [
      { heading: "Im Editor", rows: editing },
      { heading: "Im Aktionsmenü, solange es den Fokus hat", rows: menu },
    ].filter((g) => g.rows.length);
  }

  function render() {
    const out = $("keys-list");
    out.replaceChildren();
    for (const { heading, rows } of groups()) {
      const list = Object.assign(document.createElement("dl"), { className: "keys-list" });
      for (const [keys, what] of rows) {
        const term = document.createElement("dt");
        keys.forEach((k, i) => {
          if (i) term.append(" ");
          term.append(Object.assign(document.createElement("kbd"), { textContent: k }));
        });
        list.append(term, Object.assign(document.createElement("dd"), { textContent: what }));
      }
      out.append(Object.assign(document.createElement("h3"), { textContent: heading }), list);
    }
  }

  $("keys-button").addEventListener("click", () => {
    render();
    dialog.showModal();
  });
  return { groups };
}
