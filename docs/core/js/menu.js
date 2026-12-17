// The action menu at the selection: it quotes the marked text, puts the
// action the selection calls for first, and works by pointer, Ctrl+.,
// arrow keys and each action's letter key. Its items come from the action
// registry (js/actions.js). An action whose attributes ask for nothing wraps
// at once; the others hand over to the annotation dialog.

import { asks, tags, wrapChanges } from "./actions.js";
import { scan, textProblem } from "./lib/xmlscan.js";
import { unreadable } from "./state.js";
import { drawnQuote } from "./textview.js";
import { explanation, WORDS } from "./explain.js";
import { PARTS } from "./parts.js";
import { $, icon, placeAt } from "./ui.js";
import { t } from "./labels.js";

/**
 * Why a selection cannot be annotated: "empty" for white space only, "markup"
 * when it meets markup or cuts a character reference, a German reason when
 * the text cannot be read up to its end, else "". The scanner decides, so a
 * comment or an attribute value holding ">" never lets an annotation be
 * written into it.
 * @param {string} text the document with line breaks as \n
 * @param {number} from @param {number} to
 * @param {string} lineBreak the empty line-break element a selection may span
 */
export function selectionProblem(text, from, to, lineBreak) {
  if (!text.slice(from, to).trim()) return "empty";
  const s = scan(text);
  if (s.error && to > s.error.at) return unreadable(text, s.error.at);
  if (textProblem(s, from, to, lineBreak) || insideReference(text, from) || insideReference(text, to)) return "markup";
  return "";
}

/** Whether a position lies inside a character reference, where wrapping would break it. @param {string} text @param {number} pos */
function insideReference(text, pos) {
  return /&[#\w]*$/.test(text.slice(Math.max(0, pos - 4000), pos)) && /^[#\w]*;/.test(text.slice(pos, pos + 40));
}


/**
 * @typedef {{ ok: true, suggested: string | null, kept: Record<string, [number, number]> } | { ok: false, reason: string }} Matched
 *   The action the patterns suggest for a selection and, per action with a
 *   marker, the part of the selection that stays when the action wraps it;
 *   or a German sentence saying why the patterns have no result.
 */

/**
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   onDialog: (action: import("./actions.js").LoadedAction, sel: { from: number, to: number, text: string }) => void,
 *   onNext: () => void,
 *   report: (message: string) => void,
 *   markupNote: () => string,
 *   lineBreak?: string,
 *   match: (text: string, actions: import("./actions.js").LoadedAction[]) => Promise<Matched>,
 *   spotAction?: () => string | null,
 *   onOther?: (sel: { from: number, to: number, text: string }) => void,
 *   parts?: { at: (from: number, to: number) => { fits: boolean, restore: boolean }, onPart: (action: import("./actions.js").LoadedAction) => void, onRestore: () => void },
 *   around?: { at: (from: number, to: number) => { id: string, label: string, element: string, key: string, value: string }[], onChoose: (id: string) => void },
 *   onShow?: () => void,
 * }} options `onDialog` opens the annotation dialog of an action, `onNext` selects
 * the next open spot, `report` names a refusal in a calm tone, `markupNote`
 * says in the words of the current view why a selection with markup cannot
 * be annotated, `lineBreak` names the empty line-break element a selection
 * may span, so a name broken across lines becomes one element, `match` asks
 * what the patterns of the actions say about a selection, which runs off the
 * main thread under a time limit and may end without a result, `spotAction`
 * names the action of the open spot the selection is, known at once,
 * `onOther` opens the choice of an element outside the registry, offered as
 * the last entry when given, `parts` says whether the selection is a whole
 * paragraph a part may replace or lies in a part, and writes or restores one;
 * the parts of the registry form a group of their own after the passages,
 * shown only while it applies; `around` names the elements around the
 * selection or the caret whose attributes the registry edits, each with the
 * value it has, and opens the attributes of one; `onShow` is called whenever the menu appears
 */
export function createActionMenu({ editor, onDialog, onNext, report, markupNote, lineBreak, match, spotAction = () => null, onOther, parts, around, onShow = () => {} }) {
  const menu = $("actions");
  const box = $("actions-items");
  /** @type {import("./actions.js").LoadedAction[]} */
  let actions = [];
  /** @type {HTMLButtonElement[]} */
  let items = [];
  /** The last entry, an element of the schema outside the registry, where the editor offers one. */
  const other = onOther ? Object.assign(document.createElement("button"), { type: "button", textContent: t("menu.other") }) : null;
  if (other) {
    other.setAttribute("role", "menuitem");
    other.dataset.other = "";
    other.dataset.tip = t("menu.otherTip");
  }
  /** The parts of the registry, with the entry that turns a part back into its paragraph. @type {HTMLButtonElement[]} */
  let partItems = [];
  const restore = Object.assign(document.createElement("button"), { type: "button", textContent: PARTS.restore, hidden: true });
  restore.setAttribute("role", "menuitem");
  restore.dataset.restore = "";
  restore.dataset.tip = PARTS.restoreTip;
  const partGroup = Object.assign(document.createElement("span"), { className: "actions-group", hidden: true });
  partGroup.setAttribute("role", "group");
  partGroup.setAttribute("aria-label", PARTS.group);
  /** The elements around the selection, built anew whenever the menu opens. @type {HTMLButtonElement[]} */
  let aroundItems = [];
  const aroundGroup = Object.assign(document.createElement("span"), { className: "actions-group", hidden: true });
  aroundGroup.setAttribute("role", "group");
  aroundGroup.setAttribute("aria-label", t("around.group"));
  /** Every entry in the order of the arrow keys. */
  const entries = () => [...items, ...partItems, restore, ...aroundItems, ...(other ? [other] : [])].filter((b) => !b.hidden);
  /** The entry the keyboard starts on, or the menu itself where every entry is disabled. */
  const firstEnabled = () => entries().find((b) => !b.disabled) ?? menu;
  /** How the suggestion comes about, shown while an entry is suggested; Tab reaches it, the arrow keys pass it. */
  const why = explanation(WORDS.suggestion.topic, WORDS.suggestion.text);
  const draw = () => {
    partGroup.replaceChildren(...partItems, restore);
    aroundGroup.replaceChildren(...aroundItems);
    aroundGroup.hidden = !aroundItems.length;
    box.replaceChildren(...items, partGroup, aroundGroup, ...(other ? [other] : []), why);
    marked();
  };
  const marked = () => {
    why.hidden = !items.some((b) => b.hasAttribute("data-suggested"));
  };

  /**
   * Whether the letter of an action works now: a letter reaches the menu only
   * while the menu has the focus, as after Ctrl+. or F8. After a pointer
   * selection the focus stays in the editor, where a letter types as anywhere
   * else. This is the one place that decides it. The menu shows no letters
   * (decided 2026-10-30); the key of an action stands in its tooltip and is
   * announced as a shortcut only while it works.
   */
  const lettersWork = () => !menu.hidden && menu.contains(document.activeElement);
  const showLetters = () => {
    const on = lettersWork();
    for (const b of items) {
      if (on) b.setAttribute("aria-keyshortcuts", /** @type {string} */ (b.dataset.key));
      else b.removeAttribute("aria-keyshortcuts");
    }
  };
  menu.addEventListener("focusin", showLetters);
  // The focus may move from one item to the next, so the check waits for where it lands.
  menu.addEventListener("focusout", () => setTimeout(showLetters));

  /**
   * Shows the given actions as menu items, each with its letter.
   * @param {import("./actions.js").LoadedAction[]} list
   */
  function setActions(list) {
    actions = list;
    const focused = /** @type {HTMLElement | null} */ (menu.hidden || !menu.contains(document.activeElement) ? null : document.activeElement);
    const button = (/** @type {import("./actions.js").LoadedAction} */ a) => {
      const b = Object.assign(document.createElement("button"), { type: "button" });
      b.setAttribute("role", "menuitem");
      b.dataset.action = a.id;
      b.dataset.key = a.key;
      if (a.icon) b.append(icon(a.icon));
      b.append(a.label);
      b.dataset.tip = `${a.label}\n${t("menu.keyTip", { key: a.key.toUpperCase() })}`;
      return b;
    };
    items = list.filter((a) => !a.replaces && a.wraps !== false).map(button);
    partItems = parts ? list.filter((a) => a.replaces).map(button) : [];
    draw();
    $("actions-empty").hidden = actions.length > 0 || !!other;
    // The view may change while the menu is open: the new entries follow the
    // selection as the old ones did, and the focus stays.
    if (!menu.hidden) {
      allow(refusal());
      if (focused) (entries().find((b) => !b.disabled && b.dataset.action === focused.dataset.action && b.dataset.around === focused.dataset.around) ?? menu).focus();
    }
    showLetters();
  }

  /** Switches the entries that mark a passage off where the selection is refused; a part and an element around the place need no passage. @param {string} refused */
  function allow(refused) {
    for (const b of entries()) b.disabled = !!refused && !aroundItems.includes(b) && !partItems.includes(b) && b !== restore;
  }

  /** Offers the elements around a selection. @param {number} from @param {number} to */
  function findAround(from, to) {
    aroundItems = (around?.at(from, to) ?? []).map((a) => {
      const b = Object.assign(document.createElement("button"), { type: "button", textContent: a.value ? t("around.item", { label: a.label, value: a.value }) : t("around.itemEmpty", { label: a.label }) });
      b.setAttribute("role", "menuitem");
      b.dataset.around = a.id;
      b.dataset.tip = t("around.tip", { element: a.element }) + (a.key ? `\n${t("menu.keyTip", { key: a.key.toUpperCase() })}` : "");
      return b;
    });
    draw();
  }

  /**
   * Puts the suggested action first and marks it, the others in the order of
   * the registry after it, so the order in the document is the order shown and
   * the arrow keys follow it. Without a suggestion the registry order returns.
   * @param {string | null} id
   */
  function suggest(id) {
    const first = items.find((b) => b.dataset.action === id);
    const order = first ? [first, ...items.filter((b) => b !== first)] : [...items].sort((a, b) => actions.findIndex((x) => x.id === a.dataset.action) - actions.findIndex((x) => x.id === b.dataset.action));
    for (const b of items) b.toggleAttribute("data-suggested", b === first);
    if (order.some((b, i) => b !== items[i])) {
      items = order;
      draw();
    }
    marked();
  }

  /** The refusal for the current selection in the words of the view, "empty" or "". */
  function refusal() {
    const { from, to } = editor.selection();
    const problem = selectionProblem(editor.docText(), from, to, lineBreak ?? "");
    if (problem === "markup") return markupNote();
    if (problem && problem !== "empty") return t("menu.cannotMark", { problem });
    return problem;
  }

  /**
   * What the patterns say about the selection the menu last opened on, asked
   * once per selection and list of actions.
   * @type {{ text: string, list: import("./actions.js").LoadedAction[], answer: Matched | null, promise: Promise<Matched> } | null}
   */
  let asked = null;
  /** @param {string} text */
  function ask(text) {
    if (asked && asked.text === text && asked.list === actions) return asked;
    const mine = { text, list: actions, answer: /** @type {Matched | null} */ (null), promise: match(text, actions) };
    mine.promise.then((answer) => (mine.answer = answer));
    asked = mine;
    return mine;
  }
  /** Counts the openings, so an answer for an earlier one changes nothing. */
  let opening = 0;
  /** Whether Enter was pressed before the patterns answered; it then applies to the action the answer suggests, and to nothing without one. */
  let enterWaits = false;
  /** Whether an action waits for its pattern, so a second key does not run another. */
  let running = false;

  /** Places the menu at the start of the selection; false, with the menu hidden, where that start is out of view. */
  function position() {
    const at = editor.selectionCoords();
    if (!at) {
      menu.hidden = true;
      return false;
    }
    placeAt(menu, at, 320, 6);
    return true;
  }

  /**
   * @param {boolean} withFocus true when opened from the keyboard
   * @param {string} [note] for open work without an action: what the menu
   *   says instead of suggesting one, and the focus rests on the menu itself,
   *   so Enter applies nothing
   */
  function open(withFocus, note = "") {
    // A late pointer event must not reopen a menu the keyboard is working in,
    // which would drop its note and suggestion.
    if (!withFocus && !menu.hidden && menu.contains(document.activeElement)) return true;
    const { from: selFrom, to: selTo } = editor.selection();
    const place = parts && (partItems.length || restore) ? parts.at(selFrom, selTo) : { fits: false, restore: false };
    for (const b of partItems) b.hidden = !place.fits;
    restore.hidden = !place.restore;
    partGroup.hidden = !place.fits && !place.restore;
    const { text } = editor.selection();
    // A click while reading asks for nothing; from the keyboard the caret is enough.
    if (withFocus || text.trim()) findAround(selFrom, selTo);
    else {
      aroundItems = [];
      draw();
    }
    // A whole paragraph may hold marks and breaks a passage may not, and a part
    // is restored and an element around it is changed from the caret; these stay
    // offered and only the passages follow the rule for marks. A refused
    // selection still says why, also where an element stands around it.
    const passages = refusal();
    const elsewhere = place.fits || place.restore;
    const near = withFocus && aroundItems.length > 0;
    const problem = elsewhere || (near && passages === "empty") ? "" : passages;
    // A pointer selection across markup is ordinary while reading; the menu
    // stays closed without a message, which only an explicit request gets.
    if (problem === "empty" || (problem && !withFocus)) {
      if (!menu.contains(document.activeElement)) menu.hidden = true;
      // A selection over several cells is no slip while reading but an attempt to mark a passage, so its reason is said at once.
      if (problem === t("textview.cellSelection")) report(problem);
      return !!problem;
    }
    if (!problem && !entries().length && actions.length) {
      if (!withFocus) {
        menu.hidden = true;
        return false;
      }
      note ||= t("menu.nothingHere");
    }
    if (problem) report(problem);
    // A refused keyboard request still opens the menu, with its actions
    // disabled, so the action letter typed next lands there instead of
    // replacing the selected text.
    if (problem) note = problem;
    allow(passages);
    // The marked text is quoted in the menu, so the judgement is made on what is
    // actually selected even where the menu covers part of the line.
    const { from, to } = editor.selection();
    const matched = note || passages ? null : ask(text);
    const mine = ++opening;
    enterWaits = false;
    // The text view quotes what it draws, without markers; the XML view the source.
    const quoted = drawnQuote(editor.state, from, to) ?? text;
    $("actions-quote").textContent = t("common.quoted", { text: quoted.length > 90 ? `${quoted.slice(0, 87)}…` : quoted });
    $("actions-quote").hidden = !quoted.trim();
    $("actions-note").textContent = note;
    $("actions-note").hidden = !note;
    // An open spot names its action at once; else the patterns answer, usually within moments.
    const known = note || passages ? null : spotAction();
    suggest(known);
    menu.hidden = false;
    onShow();
    // While the patterns have not answered, Enter must not apply an action
    // they may not suggest, so the menu itself takes the focus and the answer
    // moves it; a note keeps it there; else the keyboard starts on the first
    // entry it can use.
    const focus = () => {
      if (withFocus) /** @type {HTMLElement} */ ((known && items[0]) || (matched || note ? menu : firstEnabled())).focus();
      showLetters();
    };
    if (position()) focus();
    else if (withFocus) {
      // A request from the keyboard for a selection whose start is scrolled
      // out, as on a narrow screen, brings that start into view, and the menu
      // follows once the editor has scrolled.
      editor.revealSelection();
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (mine !== opening) return;
          menu.hidden = false;
          onShow();
          if (position()) {
            focus();
            // An answer of the patterns that came while the menu was hidden is shown now.
            if (matched?.answer) show(matched.answer);
          } else report(t("menu.outOfView"));
        }),
      );
    }
    /** @param {Matched} answer */
    const show = (answer) => {
      if (mine !== opening || menu.hidden || editor.selection().text !== text) return;
      if (!answer.ok) {
        $("actions-note").textContent = t("menu.noSuggestion", { reason: answer.reason });
        $("actions-note").hidden = false;
        position();
        if (withFocus && document.activeElement === menu && !enterWaits) firstEnabled().focus();
        return;
      }
      // What the open spot named stays; a late answer moves nothing under the pointer or the focus.
      if (known) return;
      const settled = !menu.matches(":hover") && !items.includes(/** @type {any} */ (document.activeElement));
      if (settled) {
        suggest(answer.suggested);
        // The suggestion and its (i) can add a row, and a menu above the selection would then cover it.
        position();
      } else {
        for (const b of items) b.toggleAttribute("data-suggested", b.dataset.action === answer.suggested);
        marked();
      }
      if (!withFocus || document.activeElement !== menu) return;
      // Without a suggestion the focus stays on the menu, so an Enter pressed before the answer applies nothing.
      const target = items.find((b) => b.dataset.action === answer.suggested);
      const pressed = enterWaits;
      enterWaits = false;
      // An Enter pressed before an answer without a suggestion chose nothing, so the focus stays.
      if (!target) {
        if (!pressed) firstEnabled().focus();
        return;
      }
      target.focus();
      if (pressed) target.click();
    };
    // An answer already there is shown at once, as when the patterns ran here.
    if (matched?.answer) show(matched.answer);
    else matched?.promise.then(show);
    return true;
  }

  function close(refocus = true) {
    menu.hidden = true;
    showLetters();
    if (refocus) editor.focus();
  }

  /** @param {string} id */
  async function run(id) {
    if (running) return;
    const part = partItems.find((b) => b.dataset.action === id);
    if (around && actions.find((a) => a.id === id)?.wraps === false) {
      close(false);
      around.onChoose(id);
      return;
    }
    if (part && parts) {
      close(false);
      parts.onPart(/** @type {import("./actions.js").LoadedAction} */ (actions.find((a) => a.id === id)));
      return;
    }
    // The selection may have changed since the menu opened (typing, undo), so
    // the rule that kept markup out of an annotation is applied again here.
    const problem = refusal();
    const action = actions.find((a) => a.id === id);
    if (problem || !action) {
      close();
      if (problem && problem !== "empty") report(problem);
      return;
    }
    const sel = editor.selection();
    /** @type {[number, number]} */
    let kept = [0, sel.text.length];
    const direct = !asks(action);
    if (direct && action.resolves) {
      // The marker of the action is a pattern, so its answer is waited for. It
      // is asked for this action alone unless the menu already has it, so the
      // pattern of another action cannot cost this one.
      const known = asked && asked.text === sel.text && asked.list === actions && asked.answer?.ok ? asked.answer : null;
      running = true;
      const answer = known ?? (await match(sel.text, [action]));
      running = false;
      // Closed while the pattern ran, as by Escape: the person took the action back.
      if (menu.hidden) return;
      const now = editor.selection();
      close();
      if (now.from !== sel.from || now.to !== sel.to || now.text !== sel.text) {
        report(t("menu.changedWhileMatched"));
        return;
      }
      if (!answer.ok) {
        report(t("menu.notMarked", { reason: answer.reason }));
        return;
      }
      kept = answer.kept[action.id] ?? kept;
    } else close(direct);
    // The tags replace only the marker syntax, so the kept text keeps every byte.
    if (direct) editor.apply(wrapChanges(sel.from, sel.to, tags(action), kept));
    else onDialog(action, sel);
  }

  /** Hands the selection to the choice of an element outside the registry, under the rule that keeps markup out of an annotation. */
  function runOther() {
    const problem = refusal();
    close(false);
    if (problem) {
      editor.focus();
      if (problem !== "empty") report(problem);
      return;
    }
    onOther?.(editor.selection());
  }

  // Keep the editor selection when a menu item is pressed with the mouse.
  menu.addEventListener("mousedown", (/** @type {MouseEvent} */ e) => e.preventDefault());
  menu.addEventListener("click", (/** @type {MouseEvent} */ e) => {
    const b = /** @type {HTMLElement} */ (e.target).closest("button");
    if (b?.dataset.action) run(b.dataset.action);
    else if (b?.dataset.around && around) {
      close(false);
      around.onChoose(b.dataset.around);
    }
    else if (b && b === restore && parts) {
      close(false);
      parts.onRestore();
    }
    else if (b && b === other) runOther();
  });
  menu.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    // A disabled button takes no focus, so the arrow keys move over the enabled entries only.
    const list = entries().filter((b) => !b.disabled);
    const i = list.indexOf(/** @type {any} */ (document.activeElement));
    const byKey = !e.ctrlKey && !e.altKey && !e.metaKey && actions.find((a) => a.key === e.key.toLowerCase());
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "Enter" && document.activeElement === menu && asked && !asked.answer && !$("actions-note").textContent) {
      e.preventDefault();
      enterWaits = true;
    } else if (byKey) {
      e.preventDefault();
      run(byKey.id);
    } else if (["ArrowRight", "ArrowDown"].includes(e.key) && list.length) {
      e.preventDefault();
      list[(i + 1) % list.length].focus();
    } else if (["ArrowLeft", "ArrowUp"].includes(e.key) && list.length) {
      e.preventDefault();
      list[(i - 1 + list.length) % list.length].focus();
    } else if (e.key === "F8") {
      e.preventDefault();
      e.stopPropagation();
      onNext();
    }
  });

  return {
    open,
    setActions,
    /** Hides the menu once the selection is gone, unless the menu has the focus. */
    hideWithoutSelection() {
      if (!editor.selection().text && !menu.contains(document.activeElement)) menu.hidden = true;
    },
    /** Follows the selection while the editor scrolls. */
    follow() {
      if (!menu.hidden) position();
    },
  };
}
