// Open work: what the detectors find, worked through with F8 and the work
// button, one open spot after the other, each with its action.

import { offered } from "./actions.js";
import { walkOrder } from "./proposals.js";
import { drawnQuote } from "./textview.js";
import { $ } from "./ui.js";
import { t } from "./labels.js";

/**
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   checks: ReturnType<typeof import("./checks.js").createChecks>,
 *   registry: { actions: import("./actions.js").LoadedAction[], openWork: import("./state.js").Detector[] },
 *   views: ReturnType<typeof import("./views.js").createViews>,
 *   menu: ReturnType<typeof import("./menu.js").createActionMenu>,
 *   around: (from: number, to: number) => boolean,
 *   card: () => ReturnType<typeof import("./markcard.js").createMarkCard>,
 *   review: () => ReturnType<typeof import("./review.js").createReview>,
 *   apparatus?: () => { openWanted: (place: { from: number, to: number }) => void } | null,
 *   reading: boolean,
 *   report: (state: "ok" | "error" | "", message: string) => void,
 *   mark?: () => number,
 * }} options `around` says whether the menu offers the element whose
 *   content is the given range, card and review are created after this module and asked for
 *   when a spot is gone to, and `mark` changes with each report of the status area
 */
export function createNextSpot({ editor, checks, registry, views, menu, around, card, review, apparatus = () => null, reading, report, mark = () => 0 }) {
  /** The entry without a wanted text gone to last, with the selection it left, which the text view may have moved past the next one. @type {{ at: number, from: number, to: number } | null} */
  let entry = null;
  /** The spot gone to last, until the caret leaves it, so F8 at its start goes on instead of taking it again. @type {import("./spots.js").Spot | null} */
  let last = null;
  /** Whether F8 turned to the XML view for a text of the template, so that the next spot in the text brings the text view back. */
  let turned = false;
  /** The mark of the note on a text of the template, which stands only for that spot. @type {number | null} */
  let noted = null;
  $("view-switch").addEventListener("click", () => (turned = false));

  /** Whether a spot begins where the caret is drawn, also with hidden marks between them, as behind the ~~ of a deletion. @param {import("./spots.js").Spot} s @param {number} at */
  const beginsAt = (s, at) => s.from === at || (s.from < at && at < s.to && drawnQuote(editor.state, s.from, at) === "");

  /** Returns to the text view F8 left, where that view shows the spot. @param {import("./spots.js").Spot} spot */
  function backToText(spot) {
    if (!turned || views.mode === "text" || checks.wellFormedNow() !== true) return;
    views.setView("text", { remember: false });
    const root = views.tv?.info(editor.state)?.root;
    if (root && spot.from >= root.from && spot.to <= root.to) turned = false;
    else views.setView("xml", { remember: false });
  }

  /** What the menu says for a kind of open work without a usable action. @param {import("./state.js").Detector | undefined} kind */
  function openRuleNote(kind) {
    const action = registry.actions.find((a) => a.resolves?.kind === kind?.key);
    if (action?.refused) return t("next.notLoaded", { kind: kind?.label ?? "", action: action.label, reason: action.refused });
    if (action && !action.enabled) return t("next.switchedOff", { kind: kind?.label ?? "", action: action.label });
    if (action && !action.views.includes(views.mode)) return t("next.notInView", { kind: kind?.label ?? "", action: action.label });
    return t("next.ruleOpen", { kind: kind?.label ?? "" });
  }

  /**
   * Selects the open spot at the caret, unless F8 came from it, or else the
   * next one after it, wrapping around, and offers its action; a kind without
   * one is named in the menu instead.
   */
  function nextOpenSpot() {
    // The spots of exactly this text are needed to go to one; a check that runs is waited for.
    if (checks.spotState() !== "ok") {
      const text = editor.docText();
      checks.check().then(() => {
        if (checks.spotState() === "ok") goToNextSpot();
        else if (checks.spotState() === "unchecked") report("error", t("work.uncheckedWhy", { reason: checks.spotWhy }));
        // The text changed while its spots were checked; the next F8 asks for the text then.
        else if (editor.docText() !== text) report("", t("next.stillChecking"));
      });
      return true;
    }
    return goToNextSpot();
  }

  function goToNextSpot() {
    const spots = checks.currentSpots();
    if (noted !== null && noted === mark()) report("", "");
    noted = null;
    if (!spots.length) {
      report("ok", t("next.none"));
      return true;
    }
    const here = editor.selection();
    const stays = entry && entry.from === here.from && entry.to === here.to;
    const from = stays ? /** @type {{ at: number }} */ (entry).at : here.from;
    if (entry && !stays) last = null;
    entry = null;
    // A spot that ends right before the end tags in front of the caret lies
    // inside the mark just written, as the deletion in „H~~amb~~[?]“ after the
    // action of the uncertain reading wrapped it, and comes next; else the
    // caret behind the end tag would pass it.
    const text = editor.docText();
    // Coming from a spot, the walk goes on behind it, since otherwise two spots with an end tag between them would lead to each other.
    const innermost = () => spots.filter((s) => s.key !== "apparatus" && s.to < from && /^(?:<\/[^<>]+>)+$/.test(text.slice(s.to, from))).at(-1);
    const pending = review().pending();
    // Parts at the end of a text are taken from the back, so the order of the walk differs from that of the text there.
    const order = walkOrder(spots, pending);
    const came = last ? order.findIndex((s) => s.key === last?.key && s.id === last.id && s.from === last.from && s.to === last.to) : -1;
    const next = (came >= 0 ? order[came + 1] : (innermost() ?? order.find((s) => s.from > from || beginsAt(s, from)))) ?? order[0];
    // The card of a proposal belongs to its passage and does not stay beside the menu of another spot.
    if (next.key !== "proposal") review().close();
    if (next.key !== "placeholder") backToText(next);
    editor.select(next.from, next.to);
    last = next;
    const kind = registry.openWork.find((d) => d.key === next.key);
    if (next.key === "proposal") {
      const p = pending.find((x) => x.id === next.id);
      if (p) review().open(p, true);
      return true;
    }
    if (next.key === "apparatus") {
      const now = editor.selection();
      entry = { at: next.from, from: now.from, to: now.to };
      apparatus()?.openWanted(next);
      return true;
    }
    if (next.key === "placeholder") {
      // A text of the template stands mostly in the header, which only the XML view shows; it is replaced by typing.
      if (views.mode === "text") turned = views.setView("xml", { remember: false });
      editor.select(next.from, next.to);
      last = next;
      report("", t("next.replace", { kind: kind?.label ?? "" }));
      noted = mark();
      return true;
    }
    if (next.key === "unlinked") {
      // A missing value is given through the card of the mark, which the text
      // view opens; the XML view names the way there. An element without a
      // card, as a table row, stands in the menu with its attributes.
      const mark = views.tv?.markAt(editor.state, next.from) ?? null;
      if (mark && views.mode === "text") card().openWithFocus(mark);
      else if (around(next.from, next.to)) menu.open(true);
      else menu.open(true, t("next.cardInTextView", { kind: kind?.label ?? "" }));
      return true;
    }
    const usable = kind?.action && offered(registry.actions, views.mode).some((a) => a.id === kind.action);
    menu.open(true, usable ? "" : openRuleNote(kind));
    return true;
  }

  $("work-button").addEventListener("click", nextOpenSpot);
  document.addEventListener("keydown", (e) => {
    if (e.key === "F8" && !reading && !e.defaultPrevented && !document.querySelector("dialog[open]") && !("empty" in document.body.dataset)) {
      e.preventDefault();
      nextOpenSpot();
    }
  });

  return {
    nextOpenSpot,
    /** Forgets the spot gone to last once the caret stands elsewhere. @param {number} at */
    caretMoved(at) {
      if (last && !entry && (at < last.from || at > last.to)) last = null;
    },
    /** Takes note of a proposal the person was led to without F8, so F8 goes on from it. @param {import("./proposals.js").Proposal} p */
    arrived(p) {
      last = { key: "proposal", id: p.id, from: p.from, to: p.to };
    },
    /** Lets the spot and the entry gone to last follow an edit, such as the text written for it. @param {any} changes */
    changed(changes) {
      if (last) last = { ...last, from: changes.mapPos(last.from, 1), to: changes.mapPos(last.to, -1) };
      if (entry) entry = { at: changes.mapPos(entry.at, 1), from: changes.mapPos(entry.from, 1), to: changes.mapPos(entry.to, 1) };
    },
  };
}
