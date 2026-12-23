// The view of the counted passages (slot numbering): the text of one outer
// passage in rows of one inner passage each, its breaks as small signs. A
// click or Enter on a word lets the next passage begin there with the number
// expected, and the number of a row opens a card that changes, moves or
// removes it. What an edit writes comes from js/numbering.js; every edit is
// one step of the undo history of the document. The rows take the place of
// the editor in the text pane, whose caret follows the word chosen, so the
// facsimile follows as well.

import { redo, undo } from "../vendor/codemirror/codemirror.js";
import { companionText, companionsOf } from "./companions.js";
import { explanation } from "./explain.js";
import { list, t } from "./labels.js";
import { countBreak, countingOf } from "./manuscript.js";
import { applied, endPassage, expectedAt, gapsIn, moveBoundary, nameOf, numberingRules, numbersOf, onlyBoundaries, passageAt, readNumbering, removeBoundary, renumber, rowsOf, sectionsOf, setBoundary, shownText, spanOf, textPlace } from "./numbering.js";
import { $, placeAt } from "./ui.js";

/** How many words of a row are shown at first and with each request for more. A text nobody has divided yet is one row. */
const WORDS = 400;

/** @param {string} tag @param {Record<string, any>} [properties] @param {(Node | string)[]} [children] */
function el(tag, properties = {}, children = []) {
  const { dataset, attributes, ...rest } = properties;
  const made = Object.assign(document.createElement(tag), rest);
  Object.assign(made.dataset, dataset);
  for (const [name, value] of Object.entries(attributes ?? {})) made.setAttribute(name, value);
  made.append(...children);
  return /** @type {any} */ (made);
}
const button = (/** @type {string} */ textContent, /** @type {() => void} */ onclick, /** @type {Record<string, any>} */ more = {}) => el("button", { type: "button", textContent, onclick, ...more });

/**
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   slot: any,
 *   textView: any,
 *   words: any,
 *   mode: () => "xml" | "text",
 *   showDocument: () => void,
 *   report: (state: "ok" | "error" | "", message: string) => void,
 * }} options `mode` gives the presentation the editor has below the rows, `showDocument` leaves a companion file
 */
export function createNumberingView({ editor, slot, textView, words, mode, showDocument, report }) {
  const rules = numberingRules(slot, textView, words);
  const last = rules.levels.length - 1;
  const toggle = $("view-numbering");
  const panel = $("numbering");
  const pane = panel.closest(".pane-text");
  toggle.textContent = slot.label;
  toggle.dataset.tip = t("numbering.toggleTip", { labels: list(rules.levels.map((l) => l.label)) });
  toggle.hidden = false;

  let on = false;
  /** The document as it was read last. @type {{ doc: any, model: import("./numbering.js").Model } | null} */
  let read = null;
  /** The place of the word chosen last. */
  let current = 0;
  /** The number the person entered or skipped to, and what they chose to begin; both hold for one edit. @type {string | null} */
  let typed = null;
  let kind = "";
  let likely = false;
  /** Where the passage begins that the next click moves. @type {number | null} */
  let moving = null;
  let limit = WORDS;
  /** Whether a change of the editor comes from here. */
  let own = false;

  const sections = el("select", { attributes: { "aria-label": t("numbering.section") } });
  const kinds = el("select", { attributes: { "aria-label": t("numbering.kind") } }, [
    ...rules.levels.map((l, i) => el("option", { value: String(i), textContent: l.label })).reverse(),
    ...(rules.levels[last].holds === "words" ? [el("option", { value: "none", textContent: t("numbering.none") })] : []),
  ]);
  const number = el("input", { type: "text", inputMode: "text", autocomplete: "off", spellcheck: false, dataset: { tip: t("numbering.numberTip") }, attributes: { "aria-label": t("numbering.number") } });
  const lead = el("span", { id: "numbering-next-label" });
  const skip = button(t("numbering.skip"), () => {
    typed = String((numbersOf(number.value.trim())?.to ?? 0) + 1);
    showNext();
  }, { dataset: { tip: t("numbering.skipTip") } });
  const marks = button(t("numbering.likely"), () => {
    likely = !likely;
    marks.setAttribute("aria-pressed", String(likely));
    rows.toggleAttribute("data-likely", likely);
    if (likely) toLikely();
  }, { hidden: !rules.likelyAfter, className: "numbering-likely", attributes: { "aria-pressed": "false" }, dataset: { tip: t("numbering.likelyTip"), key: "N" } });
  const next = el("div", { className: "numbering-next", role: "group", attributes: { "aria-labelledby": "numbering-next-label" } }, [lead, kinds, number, skip]);
  const back = button(t("numbering.undo"), () => step(undo), { className: "numbering-undo", dataset: { key: t("keys.ctrl") + "+Z" } });
  const bar = el("div", { className: "numbering-line" }, [next, marks, ...(rules.likelyAfter ? [explanation(t("numbering.likely"), t("numbering.likelyExplain", { signs: [...rules.likelyAfter].join(" ") }))] : []), back]);
  const rows = el("ol", { className: "numbering-rows", attributes: { "aria-label": t("numbering.region") } });
  const card = el("div", { className: "mark-card numbering-card", popover: "auto", role: "dialog" });
  // Below the rows, where the text view names the word at the caret.
  panel.append(rows, bar, card);

  const model = () => {
    if (read?.doc !== editor.state.doc) read = { doc: editor.state.doc, model: readNumbering(editor.docText(), rules) };
    return read.model;
  };
  const others = () => companionsOf(editor.state).map(companionText);
  /** @type {() => HTMLButtonElement[]} */
  const wordButtons = () => [...rows.querySelectorAll(".numbering-word")];
  const chosen = () => /** @type {HTMLButtonElement | null} */ (rows.querySelector('.numbering-word[tabindex="0"]'));
  const placeOf = (/** @type {HTMLElement} */ word) => Number(word.dataset.at);

  // Drawing

  /** The section of the document around a place. @param {ReturnType<typeof sectionsOf>} all @param {number} pos */
  const sectionAt = (all, pos) => all.findLast((s) => s.from <= pos) ?? all[0];

  function draw() {
    const m = model();
    const all = sectionsOf(m);
    const section = sectionAt(all, current);
    bar.hidden = !section;
    if (!section) {
      rows.replaceChildren(el("li", { className: "numbering-note", textContent: m.error || t("numbering.empty") }));
      return;
    }
    sections.replaceChildren(...all.map((s, i) => el("option", { value: String(i), selected: s === section, textContent: s.node ? nameOf(m, s.node) : sectionText(m, s) })));
    let shown = rowsOf(m, section, limit);
    // The word chosen is always among those shown.
    const holding = shown.find((r) => r.from <= current && current < r.to);
    if (holding?.more && current > (holding.items.at(-1)?.from ?? 0)) {
      limit = rowsOf(m, { node: null, from: holding.from, to: current }, Infinity)[0].items.length + WORDS;
      shown = rowsOf(m, section, limit);
    }
    const places = placesIn(m);
    const gaps = section.node ? gapsIn(m, section.node) : { at: new Map(), rest: [] };
    const following = all[all.indexOf(section) + 1];
    rows.replaceChildren(
      ...(last > 0 || all.length > 1 ? [el("li", { className: "numbering-head" }, [sections, ...(section.node && last > 0 ? [numberButton(m, section.node, t("numbering.edit"))] : [])])] : []),
      ...shown.map((r) => row(m, r, places, r.passage ? gaps.at.get(r.passage) : undefined)),
      ...(gaps.rest.length ? [el("li", { className: "numbering-note", textContent: t("numbering.missing", { numbers: list(gaps.rest.map(String)) }) })] : []),
      ...(following ? [el("li", { className: "numbering-foot" }, [button(following.node ? nameOf(m, following.node) : t("numbering.loose"), () => go(following.from), { className: "link-button" })])] : []),
    );
    const words = wordButtons();
    const now = words.findLast((w) => placeOf(w) <= current) ?? words[0];
    if (now) {
      now.tabIndex = 0;
      current = placeOf(now);
    }
    showNext();
  }

  /** What a stretch outside every outer passage is called: its first words. @param {import("./numbering.js").Model} m @param {{ from: number, to: number }} s */
  const sectionText = (m, s) => `${t("numbering.loose")}: ${shownText(rowsOf(m, { node: null, from: s.from, to: s.to }, 4)[0]?.items ?? [])} …`;

  /** The labels of the page and column breaks, as the text view draws them, by their places. @param {import("./numbering.js").Model} m */
  function placesIn(m) {
    const count = { page: "", column: -1, count: 0, headers: /** @type {boolean[]} */ ([]) };
    const context = { config: textView, ...countingOf(textView, false) };
    /** @type {Map<number, string>} */
    const labels = new Map();
    for (const tok of m.tokens) {
      if (tok.name !== rules.pageBreak && tok.name !== rules.columnBreak) continue;
      const { place } = countBreak(count, tok, m.text, context, false);
      if (place) labels.set(tok.from, place);
    }
    return labels;
  }

  /** @param {import("./numbering.js").Model} m @param {import("./numbering.js").Row} r @param {Map<number, string>} places @param {{ missing: number[], late: string, beyond: number } | undefined} gap */
  function row(m, r, places, gap) {
    const notes = [];
    if (gap?.missing.length) notes.push(t("numbering.missing", { numbers: list(gap.missing.map(String)) }));
    if (gap?.late) notes.push(t("numbering.late", { number: gap.late }));
    if (gap?.beyond) notes.push(t("numbering.beyond", { count: gap.beyond }));
    const text = el("p", { className: "numbering-text" }, [...(notes.length ? [el("span", { className: "numbering-note", textContent: notes.join(". ") }), " "] : []), ...r.items.flatMap((item, i) => [...(i ? [" "] : []), drawn(item, places, r.passage && item === r.items.find((x) => x.kind === "word"))])]);
    if (r.more) text.append(" ", button(t("numbering.more"), () => ((limit += WORDS), draw(), chosen()?.focus()), { className: "link-button" }));
    return el("li", { className: "numbering-row" }, [r.passage ? numberButton(m, r.passage, r.passage.label || t("numbering.noLabel")) : el("span"), text]);
  }

  /** @param {import("./numbering.js").Model} m @param {import("./numbering.js").Node} n @param {string} label */
  const numberButton = (m, n, label) => {
    const at = spanOf(m, n).from;
    return button(label, () => openPassage(at), { className: "numbering-number", dataset: { passage: String(at) }, attributes: { "aria-label": t("numbering.row", { name: nameOf(m, n) }), "aria-haspopup": "dialog" } });
  };

  /** A break as a small sign with its name. @param {string} name @param {string} [place] */
  function sign(name, place) {
    if (name === rules.lineBreak) return el("span", { className: "numbering-break", role: "img", textContent: "↵", dataset: { tip: t("numbering.lineBreak") }, attributes: { "aria-label": t("numbering.lineBreak") } });
    return el("span", { className: "numbering-break", textContent: place || t(name === rules.pageBreak ? "numbering.pageBreak" : "numbering.columnBreak") });
  }

  /** @param {import("./numbering.js").Item} item @param {Map<number, string>} places @param {boolean | null} first whether a passage begins with the word */
  function drawn(item, places, first) {
    const pieces = item.pieces.map((p) => ("text" in p ? p.text : sign(p.sign)));
    if (item.kind === "break") return sign(item.name, places.get(item.from));
    if (item.kind === "aside") return el("span", { className: "numbering-aside" }, pieces);
    return el("button", { type: "button", className: "numbering-word", tabIndex: -1, dataset: { at: String(item.from), ...(item.likely ? { likely: "" } : {}), ...(first ? { first: "" } : {}) } }, pieces.length ? pieces : ["…"]);
  }

  /** What the next click or Enter sets, for the word chosen or pointed at. @param {number} [pos] */
  function showNext(pos = current) {
    const expected = expectedAt(model(), pos, kind && kind !== "none" ? Number(kind) : undefined);
    kinds.value = kind || String(expected?.level ?? last);
    number.hidden = skip.hidden = kind === "none";
    if (document.activeElement !== number || typed === null) number.value = typed ?? expected?.label ?? "";
    // The number expected at the place can already be that of another passage.
    lead.textContent = t(kind !== "none" && typed === null && expected?.taken ? "numbering.exists" : "numbering.next");
  }

  // Moving about

  /** Chooses a word: the caret of the document goes there, and the facsimile with it. @param {HTMLButtonElement} word */
  function choose(word) {
    const before = chosen();
    if (before && before !== word) before.tabIndex = -1;
    word.tabIndex = 0;
    current = placeOf(word);
    own = true;
    editor.dispatch({ selection: { anchor: textPlace(model(), current) } });
    own = false;
    showNext();
  }
  /** Shows a place of the document and gives its word the focus. @param {number} pos */
  function go(pos) {
    current = pos;
    limit = WORDS;
    draw();
    chosen()?.focus();
    chosen()?.scrollIntoView({ block: "center" });
  }
  /** The next word behind a sign. */
  function toLikely() {
    const found = wordButtons().find((w) => placeOf(w) > current && "likely" in w.dataset && !("first" in w.dataset));
    if (found) found.focus();
    else report("", t("numbering.noLikely"));
  }
  /** The word nearest above or below, by the lines as the window breaks them. @param {HTMLButtonElement} from @param {number} by */
  function vertical(from, by) {
    const words = wordButtons();
    const box = from.getBoundingClientRect();
    /** @type {HTMLButtonElement | undefined} */
    let best;
    let line = 0;
    for (let i = words.indexOf(from) + by; i >= 0 && i < words.length; i += by) {
      const b = words[i].getBoundingClientRect();
      if (Math.abs(b.top - box.top) < box.height / 2) continue;
      if (best && Math.abs(b.top - line) > box.height / 2) break;
      line = b.top;
      if (!best || Math.abs(b.left - box.left) < Math.abs(best.getBoundingClientRect().left - box.left)) best = words[i];
    }
    return best;
  }

  // Edits

  /** @param {typeof undo} command */
  function step(command) {
    card.hidePopover();
    // What was said about the step taken back no longer holds.
    if (command({ state: editor.state, dispatch: (tr) => editor.view.dispatch(tr) })) report("", "");
    chosen()?.focus();
  }

  /**
   * Writes what js/numbering.js answered, if nothing but boundaries changes by it.
   * @param {import("./numbering.js").Result} result @param {string} message what is said when it is done
   * @param {(reason: string) => void} refuse
   */
  function write(result, message, refuse) {
    if ("reason" in result) return refuse(result.reason);
    const after = readNumbering(applied(model().text, result.changes), rules);
    if (!onlyBoundaries(model(), after)) return refuse(t("numbering.unsafe"));
    typed = null;
    kind = "";
    moving = null;
    card.hidePopover();
    editor.dispatch({ changes: result.changes });
    chosen()?.focus();
    report("ok", message);
  }

  /** What the person chose for the word: set the next passage, end one, or move one here. @param {HTMLButtonElement} word */
  function use(word) {
    const m = model();
    const pos = placeOf(word);
    const text = word.textContent ?? "";
    const refuse = (/** @type {string} */ reason) => openCard(word, [reason]);
    if (moving !== null) return moveHere(passageAt(m, moving), pos, text, refuse);
    if (kind === "none") return write(endPassage(m, pos, { others: others() }), t("numbering.ended", { word: text }), refuse);
    const level = kind ? Number(kind) : undefined;
    const expected = expectedAt(m, pos, typed === null ? level : (level ?? Number(kinds.value)));
    if (!expected) return refuse(t("numbering.outside"));
    const label = typed ?? expected.label;
    const name = `${rules.levels[expected.level].label} ${label}`;
    const set = (/** @type {boolean} */ shift) => setBoundary(m, pos, { level: expected.level, label, shift, others: others() });
    const done = t("numbering.set", { name, word: text });
    const result = set(false);
    if (!("reason" in result) || !result.taken) return write(result, done, refuse);
    // The number is in use: its passage moves here, or it and those after it are counted on.
    const around = passageAt(m, pos);
    let holder = around;
    while (holder && holder.level >= expected.level) holder = holder.parent;
    const twin = holder?.children.find((n) => n.label === label);
    const move = twin && moveBoundary(m, twin, pos, { others: others() });
    openCard(word, [result.reason], [
      ...(twin && move && "changes" in move ? [button(t("numbering.moveHere", { name }), () => write(move, done, refuse))] : []),
      button(t("numbering.countOn"), () => write(set(true), done, refuse)),
    ]);
  }

  /** @param {import("./numbering.js").Node | null} n @param {number} pos @param {string} text @param {(reason: string) => void} refuse */
  function moveHere(n, pos, text, refuse) {
    if (n) write(moveBoundary(model(), n, pos, { others: others() }), t("numbering.set", { name: nameOf(model(), n), word: text }), refuse);
  }

  /** @param {number} at */
  function remove(at) {
    const n = passageAt(model(), at);
    const from = rows.querySelector(`[data-passage="${at}"]`) ?? chosen();
    if (n && from) write(removeBoundary(model(), n, { others: others() }), t("numbering.removed", { name: nameOf(model(), n) }), (reason) => openCard(/** @type {HTMLElement} */ (from), [reason]));
  }

  /** A card at a word or number: sentences, and what can be done. @param {HTMLElement} at @param {(string | Node)[]} content @param {HTMLButtonElement[]} [actions] */
  function openCard(at, content, actions = []) {
    card.hidePopover();
    card.replaceChildren(...content.map((c) => (typeof c === "string" ? el("p", { className: "mark-card-line", role: "alert", textContent: c }) : c)), ...(actions.length ? [el("div", { className: "toolbar" }, actions)] : []));
    card.setAttribute("aria-label", at.getAttribute("aria-label") ?? at.textContent ?? "");
    card.showPopover();
    placeAt(card, at.getBoundingClientRect(), 320, 4);
    opener = at;
    /** @type {HTMLElement | null} */ (card.querySelector("input, button"))?.focus();
  }
  /** What had the focus when the card opened. @type {HTMLElement | null} */
  let opener = null;
  card.addEventListener("toggle", (/** @type {any} */ e) => {
    if (e.newState === "closed" && opener?.isConnected && (document.activeElement === document.body || card.contains(document.activeElement))) opener.focus();
  });

  /** The card of a passage: its number, its place, its removal. @param {number} at */
  function openPassage(at) {
    const m = model();
    const n = passageAt(m, at);
    const from = /** @type {HTMLElement | null} */ (rows.querySelector(`[data-passage="${at}"]`));
    if (!n || !from) return;
    const name = nameOf(m, n);
    const input = el("input", { type: "text", value: n.label, autocomplete: "off", spellcheck: false, attributes: { "aria-label": t("numbering.number") } });
    const follow = el("input", { type: "checkbox" });
    const form = el("form", { className: "numbering-form" }, [
      el("div", { className: "toolbar" }, [el("span", { className: "mark-card-title", textContent: rules.levels[n.level].label }), input, el("button", { type: "submit", textContent: t("numbering.renumber") })]),
      el("label", { className: "check-row" }, [follow, t("numbering.follow")]),
    ]);
    form.addEventListener("submit", (/** @type {Event} */ e) => {
      e.preventDefault();
      const label = input.value.trim();
      if (label === n.label) return card.hidePopover();
      write(renumber(m, n, label, { follow: follow.checked, others: others() }), t("numbering.renumbered", { before: name, name: `${rules.levels[n.level].label} ${label}` }), (reason) => {
        form.querySelector("[role=alert]")?.remove();
        form.append(el("p", { className: "mark-card-line", role: "alert", textContent: reason }));
      });
    });
    openCard(from, [form], [
      button(t("numbering.move"), () => {
        card.hidePopover();
        moving = at;
        rows.toggleAttribute("data-moving", true);
        report("", t("numbering.moving", { name }));
        const first = wordButtons().find((w) => placeOf(w) >= at);
        first?.focus();
      }),
      button(t("numbering.remove"), () => remove(at), { dataset: { tip: t("numbering.removeTip") } }),
    ]);
    input.select();
  }

  function stopMoving() {
    moving = null;
    rows.removeAttribute("data-moving");
    report("", "");
  }

  // Input

  rows.addEventListener("click", (/** @type {MouseEvent} */ e) => {
    const word = /** @type {HTMLButtonElement | null} */ (/** @type {HTMLElement} */ (e.target).closest(".numbering-word"));
    if (!word) return;
    // Safari gives a clicked button no focus.
    if (document.activeElement !== word) word.focus();
    use(word);
  });
  rows.addEventListener("focusin", (/** @type {FocusEvent} */ e) => {
    const word = /** @type {HTMLElement} */ (e.target);
    if (word.matches(".numbering-word")) choose(/** @type {HTMLButtonElement} */ (word));
  });
  // The number that a click would set stands in the bar while the pointer is on the word.
  rows.addEventListener("pointerover", (/** @type {PointerEvent} */ e) => {
    const word = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest(".numbering-word"));
    if (e.pointerType === "mouse") showNext(word ? placeOf(word) : current);
  });
  rows.addEventListener("pointerleave", () => showNext());
  panel.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    const inField = /** @type {HTMLElement} */ (e.target).matches("input");
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !inField && ["z", "y"].includes(e.key.toLowerCase())) {
      e.preventDefault();
      step(e.key.toLowerCase() === "y" || e.shiftKey ? redo : undo);
      return;
    }
    if (e.key === "Escape" && moving !== null) return stopMoving();
    const word = /** @type {HTMLButtonElement} */ (e.target);
    if (!word.matches(".numbering-word") || e.ctrlKey || e.metaKey || e.altKey) return;
    const words = wordButtons();
    const i = words.indexOf(word);
    /** @type {Record<string, () => HTMLElement | undefined | null>} */
    const to = {
      ArrowRight: () => words[i + 1],
      ArrowLeft: () => words[i - 1],
      ArrowDown: () => vertical(word, 1),
      ArrowUp: () => vertical(word, -1),
      Home: () => word.closest("li")?.querySelector(".numbering-word"),
      End: () => [...(word.closest("li")?.querySelectorAll(".numbering-word") ?? [])].at(-1),
    };
    if (to[e.key]) {
      e.preventDefault();
      to[e.key]()?.focus();
    } else if (["Delete", "Backspace"].includes(e.key) && "first" in word.dataset) {
      e.preventDefault();
      const n = passageAt(model(), placeOf(word));
      if (n) remove(spanOf(model(), n).from);
    } else if (e.key.toLowerCase() === "n" && likely) toLikely();
  });
  sections.addEventListener("change", () => {
    const target = sectionsOf(model())[Number(sections.value)];
    current = target.from;
    limit = WORDS;
    draw();
    rows.scrollTop = 0;
    const word = chosen();
    if (word) choose(word);
    // Drawing the rows took the list out of the page for a moment, and the focus with it.
    sections.focus();
  });
  kinds.addEventListener("change", () => {
    kind = kinds.value;
    typed = null;
    showNext();
  });
  number.addEventListener("input", () => {
    typed = number.value.trim() || null;
    kind ||= kinds.value;
  });
  number.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    chosen()?.focus();
  });

  /** Shows the rows or the editor. @param {boolean} value */
  function show(value) {
    if (on === value) return;
    on = value;
    moving = null;
    rows.removeAttribute("data-moving");
    panel.hidden = !on;
    pane.toggleAttribute("data-numbering", on);
    toggle.setAttribute("aria-pressed", String(on));
    for (const which of /** @type {const} */ (["xml", "text"])) $(`view-${which}`).setAttribute("aria-pressed", String(!on && mode() === which));
    if (on) {
      typed = null;
      kind = "";
      go(editor.selection().from);
      report("", t("numbering.keys"));
    } else {
      rows.replaceChildren();
      read = null;
      report("", "");
      editor.reveal();
    }
  }
  toggle.addEventListener("click", () => {
    showDocument();
    show(true);
  });
  // Choosing another presentation leaves the rows, also where the editor below has it already.
  $("view-switch").addEventListener("click", (/** @type {MouseEvent} */ e) => {
    if (!toggle.contains(/** @type {Node} */ (e.target))) show(false);
  }, true);

  return {
    /** The document changed, by an edit here, undo or another part of the editor. @param {import("../vendor/codemirror/codemirror.js").ChangeSet} changes */
    changed(changes) {
      if (!on) return;
      current = changes.mapPos(current, 1);
      if (moving !== null) moving = null;
      rows.removeAttribute("data-moving");
      const focused = rows.contains(document.activeElement);
      const top = rows.scrollTop;
      draw();
      rows.scrollTop = top;
      if (focused) chosen()?.focus({ preventScroll: true });
    },
    /** The caret went to a place from outside, such as a page chosen in the facsimile. */
    caretMoved() {
      if (!on || own) return;
      const { from } = editor.selection();
      if (rows.contains(document.activeElement) && chosen() && Math.abs(from - current) === 0) return;
      current = from;
      draw();
      chosen()?.scrollIntoView({ block: "center" });
    },
    close: () => show(false),
    get shown() {
      return on;
    },
  };
}
