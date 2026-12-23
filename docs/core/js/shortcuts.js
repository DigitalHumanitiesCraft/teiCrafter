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
import { t } from "./labels.js";

/** Whether the system names its command key ⌘, as macOS and iPadOS do. */
export function isMac() {
  const nav = /** @type {any} */ (navigator);
  // CodeMirror reads navigator.platform to bind Mod to the command key, so the overview reads it too.
  return /Mac|iPhone|iPad/.test(nav.platform || nav.userAgentData?.platform || "");
}

/** The names of the modifier keys, elsewhere and on macOS, in the language of the interface. */
const modifiers = () => ({
  Mod: [t("keys.ctrl"), "⌘"],
  Ctrl: [t("keys.ctrl"), "⌃"],
  Shift: [t("keys.shift"), "⇧"],
  Alt: [t("keys.alt"), "⌥"],
});

/**
 * A key as CodeMirror writes it ("Mod-s", "Mod-Shift-z", "F8") in the form
 * the system shows: „Ctrl+S“ (in German „Strg+S“), on macOS „⌘S“.
 * @param {string} binding @param {boolean} mac
 */
export function keyLabel(binding, mac) {
  const parts = binding.split(/-(?!$)/);
  const key = /** @type {string} */ (parts.pop());
  const names = parts.map((m) => /** @type {Record<string, string[]>} */ (modifiers())[m]?.[mac ? 1 : 0] ?? m);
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
 *   letters?: () => string[],
 * }} options `commands` are the keys the editor binds for the application,
 * each with its label, `actions` gives the registry as it stands, `letters`
 * the keys that select letters of a word while an action stands inside one
 */
export function createShortcuts({ commands, actions, letters = () => [] }) {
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
    const inWord = letters();
    if (inWord.length) editing.push([inWord.map((k) => keyLabel(k, mac).replace("ArrowLeft", "←").replace("ArrowRight", "→")), t("keys.letters", { alt: modifiers().Alt[mac ? 1 : 0] })]);
    const find = bound(searchKeymap, "Mod-f", mac);
    if (find) editing.push([[keyLabel(find, mac)], t("keys.find")]);
    const undo = bound(historyKeymap, "Mod-z", mac);
    const redo = [...new Set([bound(historyKeymap, "Mod-y", mac), redoAgain.key].filter(Boolean))];
    if (undo) editing.push([[keyLabel(undo, mac)], t("keys.undo")]);
    editing.push([redo.map((k) => keyLabel(k, mac)), t("keys.redo")]);
    // The wheel zooms with the Control key on every system (js/editor.js reads ctrlKey).
    editing.push([[mac ? `${modifiers().Ctrl[1]} ${t("keys.wheelName")}` : `${modifiers().Ctrl[0]}+${t("keys.wheelName")}`], t("keys.fontSize")]);
    editing.push([["Esc"], t("keys.escapeDoes")]);
    // Tab indents in the editor, so the way out is Escape first (js/editor.js, js/textview.js).
    editing.push([["Esc", "Tab"], t("keys.leave")]);
    /** @type {[string[], string][]} */
    const menu = actions()
      .filter((a) => a.enabled && !a.refused)
      .map((a) => [[a.key.toUpperCase()], a.views.length === 1 ? `${a.label}, ${t("actions.onlyIn", { view: t(`view.${a.views[0]}`) })}` : a.label]);
    if (menu.length) menu.push([["←", "→", "Enter"], t("keys.chooseAction")]);
    return [
      { heading: t("keys.inEditor"), rows: editing },
      { heading: t("keys.inMenu"), rows: menu },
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
