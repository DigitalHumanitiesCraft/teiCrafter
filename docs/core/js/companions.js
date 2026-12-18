// The companion documents of the open document in its editor state: their
// texts in a state field beside the document, changed by effects that the
// undo history of the document records with their inverse, so an edit of a
// companion is undone and redone in the one history of the document. A
// companion is shown and edited in an XML view of its own, whose edits enter
// the state of the document; the view keeps no history. Each companion keeps
// the line endings of its file as the document does (js/editor.js). Typing
// in a companion joins one undo step as typing in the document does.

import {
  ChangeSet,
  defaultKeymap,
  drawSelection,
  EditorState,
  EditorView,
  invertedEffects,
  keymap,
  lineNumbers,
  redo,
  searchKeymap,
  StateEffect,
  StateField,
  Text,
  Transaction,
  undo,
  xml,
} from "../vendor/codemirror/codemirror.js";
import { APP_EDIT, lineEndings, sameLineBreaks, sourceLook } from "./editor.js";
import { $ } from "./ui.js";
import { t } from "./labels.js";

/**
 * @typedef {{ key: string, name: string, role: string, separator: string, doc: Text }} Companion
 *   a loaded companion: the key its edits name, which stays when the file is
 *   saved under another name, its file name, as the include of the document
 *   names it, the role the edition gives its root element, the line
 *   separator of its file and its current text
 * @typedef {{ key: string, changes: ChangeSet, group?: { inverse: { key: string, changes: ChangeSet } | null } }} CompanionEdit
 *   an edit of one companion; `group` receives the inverse the undo history
 *   keeps for it, which later typing joins
 */

/** Replaces the loaded companions, outside the undo history. @type {import("../vendor/codemirror/codemirror.js").StateEffectType<readonly Companion[]>} */
const setCompanions = StateEffect.define();
/** Edits one companion, the changes counted in its text before them. @type {import("../vendor/codemirror/codemirror.js").StateEffectType<CompanionEdit>} */
const editCompanion = StateEffect.define();
/** Gives companions new file names by their keys, outside the undo history. @type {import("../vendor/codemirror/codemirror.js").StateEffectType<Map<string, string>>} */
const renameCompanions = StateEffect.define();

/** @type {StateField<readonly Companion[]>} */
const field = StateField.define({
  create: () => [],
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setCompanions)) value = e.value;
      else if (e.is(editCompanion)) value = value.map((c) => (c.key === e.value.key ? { ...c, doc: e.value.changes.apply(c.doc) } : c));
      else if (e.is(renameCompanions)) value = value.map((c) => ({ ...c, name: e.value.get(c.key) ?? c.name }));
    }
    return value;
  },
});

/**
 * Counts the steps of the undo history that are no joined typing in a
 * companion: an edit of the document, of a companion, an undo or a redo. A
 * keystroke joins the step before it only while this count stays.
 * @type {StateField<number>}
 */
const steps = StateField.define({
  create: () => 0,
  update(value, tr) {
    const recorded = tr.annotation(Transaction.addToHistory) !== false;
    return (recorded && (tr.docChanged || tr.effects.some((e) => e.is(editCompanion)))) || tr.isUserEvent("undo") || tr.isUserEvent("redo") ? value + 1 : value;
  },
});

// Undo takes an edit of a companion back, and redo brings it again, in the
// order the edits of one transaction were made. The inverse of an edit that
// opens a group of typing is handed to that group, which composes the
// inverse of each later keystroke into it.
const undoable = invertedEffects.of((tr) => {
  if (!tr.effects.some((e) => e.is(editCompanion))) return [];
  const docs = new Map(tr.startState.field(field).map((c) => [c.key, c.doc]));
  /** @type {StateEffect<any>[]} */
  const inverse = [];
  for (const e of tr.effects) {
    if (!e.is(editCompanion)) continue;
    const doc = docs.get(e.value.key);
    if (!doc) continue;
    const value = { key: e.value.key, changes: e.value.changes.invert(doc) };
    if (e.value.group) e.value.group.inverse = value;
    inverse.unshift(editCompanion.of(value));
    docs.set(e.value.key, e.value.changes.apply(doc));
  }
  return inverse;
});

/** The loaded companions of a state, in the order the document names them. @param {EditorState} state @returns {readonly Companion[]} */
export const companionsOf = (state) => state.field(field, false) ?? [];

/** A companion's text as its file holds it. @param {Companion} c */
export const companionText = (c) => c.doc.sliceString(0, c.doc.length, c.separator);

/**
 * A companion as the state holds it, split at the majority line ending of
 * its text, so every other line ending stays a character of its line.
 * @param {{ name: string, role: string, text: string }} file
 * @returns {Companion}
 */
export function companionOf({ name, role, text }) {
  const { separator } = lineEndings(text);
  return { key: name, name, role, separator, doc: Text.of(text.split(separator)) };
}

/**
 * The transaction spec that gives companions new file names and lets the
 * includes of the document name them so, outside the undo history, since the
 * files under the old names are no longer those of the document.
 * @param {Map<string, string>} names the new name by the old @param {readonly Companion[]} companions
 * @param {{ from: number, to: number, insert: string }[]} changes the edits of the includes, in positions of the document
 */
export function renameSpec(names, companions, changes) {
  const byKey = new Map(companions.filter((c) => names.has(c.name)).map((c) => [c.key, /** @type {string} */ (names.get(c.name))]));
  return { changes, effects: renameCompanions.of(byKey), annotations: Transaction.addToHistory.of(false) };
}

/** The transaction spec that loads companions into a state, outside the undo history. @param {readonly Companion[]} companions */
export const loadCompanions = (companions) => ({ effects: setCompanions.of(companions), annotations: Transaction.addToHistory.of(false) });

/**
 * The effect that applies edits to a companion, at positions of its current
 * text in which a line break counts as one, as in `doc.toString()` and as
 * positions of the document count (js/editor.js docText), each counted in the
 * text before all of them.
 * @param {Companion} companion @param {{ from: number, to?: number, insert?: string }[]} edits
 * @throws {RangeError} for a position outside the text
 */
export function companionEdit(companion, edits) {
  const changes = ChangeSet.of(
    edits.map(({ from, to = from, insert = "" }) => ({ from, to, insert })),
    companion.doc.length,
    companion.separator,
  );
  return editCompanion.of({ key: companion.key, changes });
}

/**
 * The state field and its history, with a listener told after every update
 * that changed the companions, with the effects that changed them; a new
 * name draws the companions again as loading them does.
 * @param {(state: EditorState, changes: ({ kind: "load" } | { kind: "edit", key: string, changes: ChangeSet })[]) => void} onChange
 */
export function companionsExtension(onChange) {
  return [
    field,
    steps,
    undoable,
    EditorView.updateListener.of((u) => {
      if (u.startState.field(field) === u.state.field(field)) return;
      /** @type {({ kind: "load" } | { kind: "edit", key: string, changes: ChangeSet })[]} */
      const changes = [];
      for (const tr of u.transactions) {
        for (const e of tr.effects) {
          if (e.is(setCompanions) || e.is(renameCompanions)) changes.push({ kind: "load" });
          else if (e.is(editCompanion)) changes.push({ kind: "edit", key: e.value.key, changes: e.value.changes });
        }
      }
      onChange(u.state, changes);
    }),
  ];
}

/** How long after a keystroke the next one still joins its undo step, as in the history of the document. */
const JOIN_MS = 500;

/**
 * The switch between the document and its companions above the XML view, and
 * the view of a companion. Undo and redo in that view act on the history of
 * the document, so an edit in a companion is taken back where it was made.
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   main: HTMLElement,
 *   parent: HTMLElement,
 *   switcher: HTMLElement,
 *   name: () => string,
 *   save: () => void,
 *   readOnly: boolean,
 *   onShow?: (shown: string) => void,
 * }} options `main` holds the view of the document, `parent` takes the view of
 *   a companion, `name` gives the file name of the document, `save` saves
 */
export function createCompanionView({ editor, main, parent, switcher, name, save, readOnly, onShow }) {
  /** The key of the companion shown, or "" for the document. */
  let shown = "";
  /**
   * The typing that later keystrokes join: the companion, what kind of
   * input, when the last keystroke came, where the cursor stood after it, the
   * count of steps then, and the inverse the history keeps for it.
   * @type {{ key: string, kind: string, at: number, head: number, steps: number, holder: { inverse: { key: string, changes: ChangeSet } | null } } | null}
   */
  let typing = null;
  /** Whether an update of the state comes from the view of the companion, which already holds it. */
  let local = false;
  const history = (/** @type {typeof undo} */ command) => () => command({ state: editor.state, dispatch: (tr) => editor.view.dispatch(tr) });

  /** @param {Companion} c */
  const stateOf = (c) =>
    EditorState.create({
      doc: c.doc,
      extensions: [
        EditorState.lineSeparator.of(c.separator),
        sameLineBreaks,
        lineNumbers(),
        drawSelection(),
        xml({ autoCloseTags: false }),
        sourceLook(),
        EditorView.lineWrapping,
        readOnly ? [EditorView.editable.of(false), EditorState.readOnly.of(true)] : [],
        keymap.of([
          { key: "Mod-s", run: () => (save(), true) },
          { key: "Mod-z", run: history(undo), preventDefault: true },
          { key: "Mod-y", run: history(redo), preventDefault: true },
          { key: "Mod-Shift-z", run: history(redo), preventDefault: true },
          ...defaultKeymap,
          ...searchKeymap,
        ]),
        EditorView.contentAttributes.of({ "aria-label": t("companions.source", { name: c.name }), spellcheck: "false" }),
      ],
    });

  const view = new EditorView({
    parent,
    state: EditorState.create({ doc: "" }),
    // An edit made here enters the state of the document as one effect, so the history of the document holds it.
    dispatchTransactions(trs, v) {
      for (const tr of trs) {
        v.update([tr]);
        if (!tr.docChanged || !shown) continue;
        const companion = companionsOf(editor.state).find((c) => c.key === shown);
        if (!companion) continue;
        const kind = tr.isUserEvent("input.type") ? "type" : tr.isUserEvent("delete") ? "delete" : "";
        const now = Date.now();
        // Joined as in the document: the same kind of input, soon after, at the place the last keystroke left the cursor.
        const joins =
          !!typing && typing.key === shown && typing.kind === kind && !!kind && now - typing.at < JOIN_MS && typing.head === tr.startState.selection.main.head && typing.steps === editor.state.field(steps) && !!typing.holder.inverse;
        local = true;
        try {
          if (joins && typing?.holder.inverse) {
            // The step the history keeps for the typing so far takes this keystroke back as well.
            const inverse = typing.holder.inverse;
            inverse.changes = tr.changes.invert(companion.doc).compose(inverse.changes);
            editor.view.dispatch({ effects: editCompanion.of({ key: shown, changes: tr.changes }), annotations: Transaction.addToHistory.of(false), userEvent: APP_EDIT });
            typing.at = now;
            typing.head = tr.state.selection.main.head;
          } else {
            /** @type {{ inverse: { key: string, changes: ChangeSet } | null }} */
            const holder = { inverse: null };
            editor.view.dispatch({ effects: editCompanion.of({ key: shown, changes: tr.changes, group: holder }), userEvent: APP_EDIT });
            typing = kind ? { key: shown, kind, at: now, head: tr.state.selection.main.head, steps: editor.state.field(steps), holder } : null;
          }
        } finally {
          local = false;
        }
      }
    },
  });

  /** Shows the document (""), or a companion by its file name. @param {string} which */
  function show(which) {
    const companion = which ? companionsOf(editor.state).find((c) => c.name === which) : undefined;
    shown = companion?.key ?? "";
    typing = null;
    if (companion) view.setState(stateOf(companion));
    main.hidden = !!shown;
    parent.hidden = !shown;
    for (const b of switcher.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.file === (companion?.name ?? "")));
    onShow?.(companion?.name ?? "");
  }

  /** Draws the switch for the companions now loaded, hidden where there are none. */
  function draw() {
    const companions = companionsOf(editor.state);
    switcher.hidden = !companions.length;
    const button = (/** @type {string} */ file, /** @type {string} */ label, /** @type {string} */ tip) => {
      const b = Object.assign(document.createElement("button"), { type: "button", textContent: label });
      b.dataset.file = file;
      b.dataset.tip = tip;
      b.addEventListener("click", () => {
        show(file);
        (file ? view : editor).focus();
      });
      return b;
    };
    switcher.replaceChildren(
      button("", name(), t("companions.documentTip")),
      ...companions.map((c) => button(c.name, c.name, t("companions.companionTip", { role: c.role }))),
    );
    show(companions.find((c) => c.key === shown)?.name ?? "");
  }

  return {
    /** What the companions extension tells after an update of the document's state. @param {EditorState} state @param {{ kind: string, name?: string, changes?: ChangeSet }[]} changes */
    changed(state, changes) {
      if (changes.some((c) => c.kind === "load")) {
        draw();
        return;
      }
      if (local || !shown) return;
      // Undo and redo, and an edit of the application, reach the companion shown.
      const companion = companionsOf(state).find((c) => c.key === shown);
      if (!companion) return show("");
      typing = null;
      for (const c of changes) {
        if (c.kind === "edit" && c.key === shown && c.changes) view.update([view.state.update({ changes: c.changes, filter: false })]);
      }
    },
    show,
    /** The file name of the companion shown, or "". */
    get shown() {
      return companionsOf(editor.state).find((c) => c.key === shown)?.name ?? "";
    },
  };
}

/** Where the switch and the view of a companion stand in the shell. */
export const companionElements = () => ({ main: $("editor"), parent: $("companion-editor"), switcher: $("file-switch") });
