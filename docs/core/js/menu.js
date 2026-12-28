// The action menu at the selection: it quotes the marked text, puts the
// action the selection calls for first, and works by pointer, Ctrl+.,
// arrow keys and each action's letter key. Its items come from the action
// registry (js/actions.js). An action whose attributes ask for nothing wraps
// at once; the others hand over to the annotation dialog.

import { asks, tags, wrapChanges } from "./actions.js";
import { passageRange, scan } from "./lib/xmlscan.js";
import { unreadable } from "./state.js";
import { drawnQuote } from "./textview.js";
import { MARK_LINES } from "./editor.js";
import { explanation, WORDS } from "./explain.js";
import { PARTS } from "./parts.js";
import { isMac, keyLabel } from "./shortcuts.js";
import { $, icon, placeAt } from "./ui.js";
import { t } from "./labels.js";

/**
 * @typedef {{ from: number, to: number } | { why: string }} Shown the part of
 *   a document the text view shows, or why it shows none
 * @typedef {{
 *   only?: string[] | null, blocks?: string[], lineBreak?: string,
 *   root?: { name: string, shown: (s: import("./lib/xmlscan.js").Scan) => Shown } | null,
 * }} PassageRules
 *   `only` names the elements an edition admits in a passage, null for every
 *   complete element; `blocks` the elements that stand on lines of their own
 *   in the text view, the cells and the page and column breaks among them,
 *   which no passage holds; `lineBreak` the line-break element, which alone
 *   needs no check of the schema; `root` the element of the text view and
 *   the part it shows, within which a passage that holds markup lies
 */

/**
 * The passage an action wraps for a selection (TC-EDT-03), with why it cannot:
 * "empty" where it holds no character data, "markup" when a boundary lies in
 * markup or a character reference, "mismatch" when an end tag inside does not
 * close the element opened before it, "restricted" when the edition does not
 * admit the markup inside, "block" when the passage holds the tag of a block,
 * "cut" when it cuts an element within its text, "outside" when it holds
 * markup outside the part the text view shows, a German reason when the text
 * cannot be read up to its end or up to the end of that part, else "".
 * `element` names the block, the cut element or the root, and `markup` says
 * whether the passage holds markup other than the line-break element, which
 * the schema then checks where it stands, also in an edition that restricts
 * passages. The scanner decides, so a comment or an attribute value holding
 * ">" never lets an annotation be written into it.
 * @param {string | import("./lib/xmlscan.js").Scan} source the document with line breaks as \n, or its scan
 * @param {number} from @param {number} to @param {PassageRules} [rules]
 * @returns {{ from: number, to: number, problem: string, element: string, markup: boolean }}
 */
export function passageAt(source, from, to, { only = null, blocks = [], lineBreak = "", root = null } = {}) {
  const s = typeof source === "string" ? scan(source) : source;
  const { text } = s;
  const refused = (/** @type {string} */ problem, element = "") => ({ from, to, problem, element, markup: false });
  if (!text.slice(from, to).trim()) return refused("empty");
  if (s.error && to >= s.error.at) return refused(unreadable(text, s.error.at));
  const p = passageRange(s, from, to);
  if (p.reason) return refused(p.kind === "mismatch" ? "mismatch" : "markup");
  // Tags alone, as "</w> <w>" or a line break, leave nothing to wrap.
  if (!p.text) return refused("empty");
  if (only && p.tokens.some((t) => !["start", "end", "empty"].includes(t.kind) || !only.includes(t.name))) return refused("restricted");
  const block = p.tokens.find((t) => t.kind !== "comment" && t.kind !== "pi" && t.kind !== "cdata" && blocks.includes(t.name));
  if (block) return refused("block", block.name);
  if (p.cut) return refused("cut", p.cut);
  if (p.tokens.length && root) {
    const shown = root.shown(s);
    // A document the view cannot bound because it cannot be read further says so, not that the passage lies outside.
    if (!("from" in shown)) return s.error ? refused(unreadable(text, s.error.at)) : refused("outside", root.name);
    if (p.from < shown.from || p.to > shown.to) return refused("outside", root.name);
  }
  // A line break alone needs no check where it stands; every other markup does, so `only` restricts and never loosens.
  const markup = p.tokens.some((t) => !(t.kind === "empty" && t.name === lineBreak));
  return { from: p.from, to: p.to, problem: "", element: "", markup };
}

/**
 * Whether the part `kept` of a passage that a marker leaves can be wrapped:
 * the marker syntax around it holds no markup, and the part is a passage of
 * its own that holds character data.
 * @param {string} text the passage @param {[number, number]} kept
 */
export function keptProblem(text, [from, to]) {
  const inside = passageRange(text, from, to);
  return !!inside.reason || !!inside.cut || !inside.text || scan(text).tokens.some((t) => t.from < from || t.to > to);
}

/**
 * A scan of the document that is read again only when the document changed,
 * since a large document takes a moment to scan, and the part the text view
 * shows, read once per scan.
 * @param {(s: import("./lib/xmlscan.js").Scan) => Shown} [shown]
 */
export function scanCache(shown) {
  let last = { doc: /** @type {unknown} */ (null), scan: scan("") };
  /** @type {WeakMap<import("./lib/xmlscan.js").Scan, Shown>} */
  const parts = new WeakMap();
  return {
    /** @param {unknown} doc an immutable document value @param {() => string} read its text */
    scan(doc, read) {
      if (last.doc !== doc) last = { doc, scan: scan(read()) };
      return last.scan;
    },
    /** @param {import("./lib/xmlscan.js").Scan} s */
    shown(s) {
      let part = parts.get(s);
      if (!part && shown) parts.set(s, (part = shown(s)));
      return part ?? { why: "" };
    },
  };
}

/** Why a selection cannot be annotated, as passageAt says it. @param {string} text @param {number} from @param {number} to @param {PassageRules} [rules] */
export const selectionProblem = (text, from, to, rules) => passageAt(text, from, to, rules).problem;

/**
 * @typedef {{ ok: true, suggested: string | null, kept: Record<string, [number, number]> } | { ok: false, reason: string }} Matched
 *   The action the patterns suggest for a selection and, per action with a
 *   marker, the part of the selection that stays when the action wraps it;
 *   or a German sentence saying why the patterns have no result.
 */

/**
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   onDialog: (action: import("./actions.js").LoadedAction, sel: { from: number, to: number, text: string, markup: boolean, kept?: [number, number], unchecked?: string }) => void,
 *   onNext: () => void,
 *   report: (message: string) => void,
 *   markupNote: (problem: string, element: string) => string,
 *   passage?: PassageRules,
 *   checkPlace?: (element: string, changes: { from: number, to: number, insert: string }[]) => Promise<{ state: string, message: string }>,
 *   match: (text: string, actions: import("./actions.js").LoadedAction[]) => Promise<Matched>,
 *   spotAction?: () => string | null,
 *   onOther?: (sel: { from: number, to: number, text: string }) => void,
 *   parts?: { at: (from: number, to: number) => { fits: boolean, restore: boolean }, onPart: (action: import("./actions.js").LoadedAction) => void, onRestore: () => void },
 *   around?: { at: (from: number, to: number) => { id: string, label: string, element: string, key: string, value: string, tip?: string }[], onChoose: (id: string) => void },
 *   onShow?: () => void,
 *   wrap?: (action: import("./actions.js").LoadedAction, from: number, to: number, kept: [number, number]) => { from: number, to: number, insert: string }[],
 *   placeProblem?: (action: import("./actions.js").LoadedAction, from: number, to: number) => string,
 *   hint?: (from: number, to: number) => string,
 *   signsAround?: (action: import("./actions.js").LoadedAction, from: number, to: number) => { from: number, to: number }[],
 *   settle?: () => void,
 *   wholeSigns?: (from: number, to: number) => { from: number, to: number },
 * }} options `onDialog` opens the annotation dialog of an action, `onNext` selects
 * the next open spot, `report` names a refusal in a calm tone, `markupNote`
 * says in the words of the current view why a selection is no passage, given
 * the problem and the element passageAt names, `passage` holds the rules of
 * passageAt, so several words with their line breaks become one element,
 * `checkPlace` writes the wrap of a passage that holds markup once the schema
 * allows it where it stands and answers with the state and a message; without
 * it such a wrap is not written; after a check without an answer the dialog
 * receives the kept part of a marker and the reason, `match` asks
 * what the patterns of the actions say about a selection, which runs off the
 * main thread under a time limit and may end without a result, `spotAction`
 * names the action of the open spot the selection is, known at once,
 * `onOther` opens the choice of an element outside the registry, offered as
 * the last entry when given, `parts` says whether the selection is a whole
 * paragraph a part may replace or lies in a part, and writes or restores one;
 * the parts of the registry form a group of their own after the passages,
 * shown only while it applies; `around` names the elements around the
 * selection or the caret whose attributes the registry edits, each with the
 * value it has, and opens the attributes of one; an item with a `tip` is a
 * command of its own at that place; `onShow` is called whenever the menu appears;
 * `wrap` gives the changes that write an action in the form of the edition,
 * `placeProblem` says why an action does not stand at a passage, which leaves
 * it out of the menu, `hint` how the selection could be made narrower,
 * `signsAround` the open spots of an action around a range, innermost first,
 * `settle` takes back a selection that ends before the first text of the
 * next block, called before the menu reads the selection, and `wholeSigns`
 * widens a range that would cut a sign of the transcription, whose marks the
 * text view hides
 */
export function createActionMenu({ editor, onDialog, onNext, report, markupNote, passage = {}, checkPlace, match, spotAction = () => null, onOther, parts, around, onShow = () => {}, wrap = (action, from, to, kept) => wrapChanges(from, to, tags(action), kept), placeProblem = () => "", hint = () => "", signsAround = () => [], settle = () => {}, wholeSigns = (from, to) => ({ from, to }) }) {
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
  /** A row of the menu: its name, which the screen reader hears as the name of the group, and its entries. @param {string} label */
  const group = (label) => {
    const row = Object.assign(document.createElement("div"), { className: "actions-group", hidden: true });
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", label);
    const name = Object.assign(document.createElement("span"), { className: "actions-group-name", textContent: label });
    name.setAttribute("aria-hidden", "true");
    const entries = Object.assign(document.createElement("div"), { className: "actions-group-entries" });
    row.append(name, entries);
    return { row, entries };
  };
  // An entry keeps its place whatever is marked, so a person finds it again without reading;
  // what the selection calls for is filled in its place.
  const passageGroup = group(t("menu.passages"));
  const signGroup = group(t("menu.signs"));
  const partGroup = group(PARTS.group);
  /** The elements around the selection, built anew whenever the menu opens. @type {HTMLButtonElement[]} */
  let aroundItems = [];
  const aroundGroup = group(t("around.group"));
  /** Whether the selection is a whole paragraph, which more often asks for a part of the text than for a mark inside it. */
  let partsFirst = false;
  /** Every entry in the order of the arrow keys, which is the order drawn. */
  const entries = () => {
    const parts = [...partItems, restore];
    return [...(partsFirst ? parts : []), ...items, ...(partsFirst ? [] : parts), ...aroundItems, ...(other ? [other] : [])].filter((b) => !b.hidden);
  };
  /** The entry the keyboard starts on, or the menu itself where every entry is disabled. */
  const firstEnabled = () => items.find((b) => !b.hidden && !b.disabled) ?? entries().find((b) => !b.disabled) ?? menu;
  /** How the suggestion comes about, shown while an entry is suggested; Tab reaches it, the arrow keys pass it. */
  const why = explanation(WORDS.suggestion.topic, WORDS.suggestion.text);
  // Says in a word what the highlighted entry is, since colour alone would not.
  const suggestion = Object.assign(document.createElement("span"), { className: "actions-suggestion", textContent: t("menu.suggested") });
  why.prepend(suggestion);
  const draw = () => {
    // The registry says what an action is: one that resolves a sign of the transcription stands apart from the others.
    const signs = items.filter((b) => actions.find((a) => a.id === b.dataset.action)?.resolves);
    signGroup.entries.replaceChildren(...signs);
    passageGroup.entries.replaceChildren(...items.filter((b) => !signs.includes(b)));
    partGroup.entries.replaceChildren(...partItems, restore);
    aroundGroup.entries.replaceChildren(...aroundItems);
    aroundGroup.row.hidden = !aroundItems.length;
    const rows = [passageGroup.row, signGroup.row];
    const foot = Object.assign(document.createElement("div"), { className: "actions-foot" });
    foot.append(...(other ? [other] : []), why);
    box.replaceChildren(...(partsFirst ? [partGroup.row, ...rows] : [...rows, partGroup.row]), aroundGroup.row, foot);
    trim();
    marked();
  };
  /** Takes the rows without an entry out. */
  const trim = () => {
    for (const { row, entries } of [passageGroup, signGroup]) row.hidden = ![...entries.children].some((b) => !(/** @type {HTMLElement} */ (b).hidden));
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
    // A letter usually goes to the text; where it chooses an action instead, the menu says so.
    $("actions-keys").textContent = on ? t("menu.typesHere") : "";
    for (const b of items) {
      if (on) b.setAttribute("aria-keyshortcuts", /** @type {string} */ (b.dataset.key));
      else b.removeAttribute("aria-keyshortcuts");
    }
  };
  menu.addEventListener("focusin", showLetters);
  // The focus may move from one item to the next, so the check waits for where it lands.
  menu.addEventListener("focusout", () => setTimeout(showLetters));

  /** The entry in the next column on one side, the one nearest in height, or null at the edge. @param {HTMLElement[]} list @param {HTMLElement} from @param {1 | -1} side */
  function beside(list, from, side) {
    const at = from.getBoundingClientRect();
    const away = (/** @type {DOMRect} */ r) => (side > 0 ? r.left - at.right : at.left - r.right);
    const near = list.map((b) => ({ b, r: b.getBoundingClientRect() })).filter(({ r }) => away(r) >= 0);
    near.sort((x, y) => away(x.r) - away(y.r) || Math.abs(x.r.top - at.top) - Math.abs(y.r.top - at.top));
    return near[0]?.b ?? null;
  }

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
      // The label carries the line its mark has in the text, so the menu is also the key to the marks.
      b.append(Object.assign(document.createElement("span"), { className: "actions-label", textContent: a.label }));
      Object.assign(/** @type {HTMLElement} */ (b.lastChild).style, a.views.includes("text") && !a.replaces ? (MARK_LINES[a.element] ?? {}) : {});
      b.dataset.tip = `${a.label}\n${t("menu.keyTip", { key: a.key.toUpperCase() })}`;
      return b;
    };
    // Those that resolve a sign stand in the second column, so they follow in the order of the keys as well.
    const wrapping = list.filter((a) => !a.replaces && a.wraps !== false);
    items = [...wrapping.filter((a) => !a.resolves), ...wrapping.filter((a) => a.resolves)].map(button);
    partItems = parts ? list.filter((a) => a.replaces).map(button) : [];
    draw();
    $("actions-empty").hidden = actions.length > 0 || !!other;
    // The view may change while the menu is open: the new entries follow the
    // selection as the old ones did, and the focus stays.
    if (!menu.hidden) {
      const refused = refusal();
      leaveOut(refused);
      allow(refused);
      if (focused) (entries().find((b) => !b.disabled && b.dataset.action === focused.dataset.action && b.dataset.around === focused.dataset.around) ?? menu).focus();
    }
    showLetters();
  }

  /** Leaves the actions out that do not stand at the passage; a refused selection keeps them all, switched off. @param {string} refused */
  function leaveOut(refused) {
    const { from, to } = refused ? { from: 0, to: 0 } : chosen();
    for (const b of items) {
      const action = actions.find((a) => a.id === b.dataset.action);
      b.hidden = !refused && !!action && !!placeProblem(action, from, to);
    }
    trim();
  }
  /** The item of an action the menu shows now. @param {string | null} id */
  const shownItem = (id) => items.find((b) => b.dataset.action === id && !b.hidden);

  /** Switches the entries that mark a passage off where the selection is refused; a part and an element around the place need no passage. @param {string} refused */
  function allow(refused) {
    for (const b of entries()) b.disabled = !!refused && !aroundItems.includes(b) && !partItems.includes(b) && b !== restore;
  }

  /** Offers the elements around a selection. @param {number} from @param {number} to */
  function findAround(from, to) {
    aroundItems = (around?.at(from, to) ?? []).map((a) => {
      const b = Object.assign(document.createElement("button"), { type: "button", textContent: a.tip ? a.label : a.value ? t("around.item", { label: a.label, value: a.value }) : t("around.itemEmpty", { label: a.label }) });
      b.setAttribute("role", "menuitem");
      b.dataset.around = a.id;
      b.dataset.tip = a.tip ?? t("around.tip", { element: a.element }) + (a.key ? `\n${t("menu.keyTip", { key: a.key.toUpperCase() })}` : "");
      return b;
    });
    draw();
  }

  /**
   * Marks the suggested action in its place.
   * @param {string | null} id
   */
  function suggest(id) {
    const suggested = shownItem(id);
    for (const b of items) b.toggleAttribute("data-suggested", b === suggested);
    marked();
  }

  /** The scan of the document as it stands and the part the text view shows, read once per state of the text. */
  const cache = scanCache(passage.root?.shown);
  const rules = { ...passage, root: passage.root ? { name: passage.root.name, shown: cache.shown } : null };

  /** The passage of a range with its problem (passageAt). @param {number} from @param {number} to */
  const passageOf = (from, to) => passageAt(cache.scan(editor.state.doc, () => editor.docText()), from, to, rules);

  /** The passage of the current selection. White space at its edges, as a selection by words takes along, stays outside, unless there is nothing else. */
  function current() {
    const { from, to, text } = editor.selection();
    const held = text.replace(/^[ \t\r\n]+/, "");
    if (!held) return passageOf(from, to);
    const whole = wholeSigns(to - held.length, to - held.length + held.replace(/[ \t\r\n]+$/, "").length);
    return passageOf(whole.from, whole.to);
  }

  /** Whether the marker of an action does not match a text, so all of it stays. @param {Extract<Matched, { ok: true }>} answer @param {import("./actions.js").LoadedAction} action @param {string} text */
  const keepsAll = (answer, action, text) => {
    const [from, to] = answer.kept[action.id] ?? [0, text.length];
    return from === 0 && to === text.length;
  };

  /**
   * The sign of an action around exactly its content, as the letters before a
   * „[?]“, with the part of it that stays. The content counts as selected also
   * where the view draws it the same, since it hides the marks of a sign inside.
   * @param {import("./actions.js").LoadedAction} action @param {{ from: number, to: number }} sel
   * @returns {Promise<{ from: number, to: number, text: string, kept: [number, number] } | null>}
   */
  async function signOf(action, sel) {
    const { state } = editor;
    for (const { from, to } of signsAround(action, sel.from, sel.to)) {
      const text = editor.slice(from, to);
      const answer = await match(text, [action]);
      if (editor.state.doc !== state.doc) return null;
      if (!answer.ok || keepsAll(answer, action, text)) continue;
      const kept = answer.kept[action.id];
      const [start, end] = [from + kept[0], from + kept[1]];
      const drawn = drawnQuote(state, start, end);
      if ((start === sel.from && end === sel.to) || (drawn && drawn === drawnQuote(state, sel.from, sel.to))) return { from, to, text, kept };
    }
    return null;
  }

  /** The refusal for the current selection in the words of the view, "empty" or "". */
  function refusal() {
    const { problem, element } = current();
    if (["markup", "mismatch", "restricted", "cut", "block", "outside"].includes(problem)) return markupNote(problem, element);
    if (problem && problem !== "empty") return t("menu.cannotMark", { problem });
    return problem;
  }

  /** The range an action wraps: the selection, its boundaries moved over the tags of the elements it would cut. */
  function chosen() {
    const { from, to, markup } = current();
    return { from, to, text: editor.slice(from, to), markup };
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
  /** The opening whose action waits for a pattern or for the schema, 0 for none, so a second key on the same selection does not run another. */
  let running = 0;
  /** Whether Escape took the running action back. */
  let takenBack = false;
  /** The action chosen for a later selection meanwhile, carried out once the running one ends. @type {{ id: string, opening: number, text: string } | null} */
  let held = null;
  /** Whether the last report says that an action waits. */
  let saysHeld = false;
  /** @param {string} message */
  const say = (message) => {
    saysHeld = false;
    report(message);
  };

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
    settle();
    const { from: selFrom, to: selTo, text } = editor.selection();
    // A click while reading asks for nothing; from the keyboard the caret is enough.
    const requested = withFocus || !!text.trim();
    const place = parts && requested ? parts.at(selFrom, selTo) : { fits: false, restore: false };
    for (const b of partItems) b.hidden = !place.fits;
    restore.hidden = !place.restore;
    partGroup.row.hidden = !place.fits && !place.restore;
    partsFirst = place.fits && !!text.trim();
    if (requested) findAround(selFrom, selTo);
    else {
      aroundItems = [];
      draw();
    }
    // A whole paragraph may hold marks and breaks a passage may not, and a part
    // is restored and an element around it is changed from the caret; these stay
    // offered and only the passages follow the rule for marks. A refused
    // selection still says why, also where an element stands around it.
    const passages = refusal();
    const elsewhere = place.fits || (withFocus && place.restore);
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
    leaveOut(passages);
    const narrower = passages ? "" : hint(selFrom, selTo);
    if (!problem && !entries().length && actions.length && !(narrower && !withFocus)) {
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
    const { from, to, text: wrapped } = chosen();
    const matched = note || passages ? null : ask(wrapped);
    const mine = ++opening;
    enterWaits = false;
    // The marked text shows what is chosen; a screen reader hears it, in the text view as drawn, in the XML view as the source.
    const quoted = drawnQuote(editor.state, from, to) ?? wrapped;
    $("actions-quote").textContent = t("common.quoted", { text: quoted.length > 90 ? `${quoted.slice(0, 87)}…` : quoted });
    $("actions-quote").hidden = !quoted.trim();
    $("actions-note").textContent = note;
    $("actions-note").hidden = !note;
    $("actions-hint").textContent = narrower;
    $("actions-hint").hidden = !narrower;
    // An open spot names its action at once; else the patterns answer, usually within moments.
    const named = note || passages ? null : spotAction();
    const known = shownItem(named) ? named : null;
    suggest(known);
    menu.hidden = false;
    onShow();
    // While the patterns have not answered, Enter must not apply an action
    // they may not suggest, so the menu itself takes the focus and the answer
    // moves it; a note keeps it there; else the keyboard starts on the first
    // entry it can use.
    const focus = () => {
      if (withFocus) /** @type {HTMLElement} */ ((known && shownItem(known)) || (matched || note ? menu : firstEnabled())).focus();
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
      suggest(answer.suggested);
      if (!menu.matches(":hover") && !items.includes(/** @type {any} */ (document.activeElement))) {
        // The (i) of the suggestion can add a row, and a menu above the selection would then cover it.
        position();
      }
      if (!withFocus || document.activeElement !== menu) return;
      // Without a suggestion the focus stays on the menu, so an Enter pressed before the answer applies nothing.
      const target = shownItem(answer.suggested);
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

  /** Carries out an action, or holds it while the one before is still being checked. @param {string} id */
  async function run(id) {
    if (running) {
      if (running === opening) return;
      const before = held && held.opening !== opening ? held : null;
      held = { id, opening, text: editor.selection().text };
      report([before ? t("menu.heldDropped", { label: labelOf(before.id) }) : "", t("menu.held", { label: labelOf(id) })].filter(Boolean).join(" "));
      saysHeld = true;
      return;
    }
    running = opening;
    takenBack = false;
    try {
      await carryOut(id);
    } finally {
      running = 0;
    }
    const next = held;
    held = null;
    if (!next) return;
    if (saysHeld) say("");
    // Another selection made while the action waited is not the one it was chosen for.
    if (!menu.hidden && next.opening === opening && next.text === editor.selection().text && !document.querySelector("dialog[open]")) await run(next.id);
    else say(t("menu.heldDropped", { label: labelOf(next.id) }));
  }
  const labelOf = (/** @type {string} */ id) => actions.find((a) => a.id === id)?.label ?? id;

  /** @param {string} id */
  async function carryOut(id) {
    const mine = opening;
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
      if (problem && problem !== "empty") say(problem);
      return;
    }
    const selected = editor.selection();
    let sel = chosen();
    const elsewhere = placeProblem(action, sel.from, sel.to);
    if (elsewhere) {
      close();
      say(elsewhere);
      return;
    }
    /** @type {[number, number]} */
    let kept = [0, sel.text.length];
    const direct = !asks(action);
    if (direct && action.resolves) {
      // The marker of the action is a pattern, so its answer is waited for. It
      // is asked for this action alone unless the menu already has it, so the
      // pattern of another action cannot cost this one.
      const known = asked && asked.text === sel.text && asked.list === actions && asked.answer?.ok ? asked.answer : null;
      const answer = known ?? (await match(sel.text, [action]));
      const sign = answer.ok && keepsAll(answer, action, sel.text) ? await signOf(action, sel) : null;
      // Closed while the pattern ran, as by Escape: the person took the action back.
      if (takenBack || (mine === opening && menu.hidden)) return;
      const now = editor.selection();
      const still = chosen();
      // A menu opened meanwhile belongs to a later selection.
      if (mine === opening) close();
      // The passage may reach over tags beside the selection, which may have changed as well.
      if (now.from !== selected.from || now.to !== selected.to || now.text !== selected.text || still.from !== sel.from || still.to !== sel.to || still.text !== sel.text) {
        say(t("menu.changedWhileMatched"));
        return;
      }
      if (!answer.ok) {
        say(t("menu.notMarked", { reason: answer.reason }));
        return;
      }
      kept = answer.kept[action.id] ?? kept;
      const whole = sign && passageOf(sign.from, sign.to);
      if (sign && whole && !whole.problem && whole.from === sign.from && whole.to === sign.to && !placeProblem(action, sign.from, sign.to)) {
        sel = { from: sign.from, to: sign.to, text: sign.text, markup: whole.markup };
        kept = sign.kept;
      }
      if (keptProblem(sel.text, kept)) {
        say(t("menu.notMarked", { reason: t("menu.markerMarkup") }));
        return;
      }
    } else close(direct);
    // The tags replace only the marker syntax, so the kept text keeps every byte.
    if (!direct) onDialog(action, sel);
    else if (sel.markup) {
      // Markup inside the passage may not stand inside the new element, so the schema decides before it is written, and nothing is written without the check.
      if (!checkPlace) {
        say(t("menu.notMarked", { reason: t("menu.noPlaceCheck") }));
        return;
      }
      const placed = await checkPlace(action.element, wrap(action, sel.from, sel.to, kept));
      // Without an answer in time the person decides in the dialog, which offers writing without the check at once.
      if (placed.state === "unchecked") {
        say("");
        onDialog(action, { ...sel, kept, unchecked: placed.message });
      } else if (placed.message) say(placed.message);
    } else editor.apply(wrap(action, sel.from, sel.to, kept));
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
    onOther?.(chosen());
  }

  /** Hides the menu where the person turned to something else, and leaves the focus where it is. */
  function leave() {
    if (menu.hidden || menu.contains(document.activeElement)) return;
    menu.hidden = true;
    showLetters();
  }
  // A press beside the menu, and a dialog or field that takes the focus, end
  // the selection's turn; a menu left open would take the next click meant for the text.
  document.addEventListener("pointerdown", (e) => {
    if (menu.hidden || menu.contains(/** @type {Node} */ (e.target))) return;
    menu.hidden = true;
    showLetters();
  }, true);
  document.addEventListener("focusin", (e) => {
    if (!menu.contains(/** @type {Node} */ (e.target)) && !(/** @type {Element} */ (e.target).closest("#editor"))) leave();
  });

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
      if (held?.opening === opening) {
        held = null;
        if (saysHeld) say("");
      } else if (running === opening) takenBack = true;
      close();
    } else if (e.key === "Enter" && document.activeElement === menu && asked && !asked.answer && !$("actions-note").textContent) {
      e.preventDefault();
      enterWaits = true;
    } else if (byKey) {
      e.preventDefault();
      run(byKey.id);
    } else if (e.key === "ArrowDown" && list.length) {
      e.preventDefault();
      list[(i + 1) % list.length].focus();
    } else if (e.key === "ArrowUp" && list.length) {
      e.preventDefault();
      list[(i - 1 + list.length) % list.length].focus();
    } else if (["ArrowRight", "ArrowLeft"].includes(e.key) && list.length) {
      e.preventDefault();
      (i < 0 ? list[0] : beside(list, list[i], e.key === "ArrowRight" ? 1 : -1))?.focus();
    } else if (e.key === "F8") {
      e.preventDefault();
      e.stopPropagation();
      onNext();
    }
  });

  return {
    open,
    leave,
    setActions,
    /** Whether the menu is open, as on a passage chosen while an earlier mark is checked. */
    get shown() {
      return !menu.hidden;
    },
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
