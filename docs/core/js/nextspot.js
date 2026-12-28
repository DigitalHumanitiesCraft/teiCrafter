// Open work: what the detectors find, worked through with F8 and the work
// button, one open spot after the other, each with its action.

import { offered } from "./actions.js";
import { walkFrom } from "./proposals.js";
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
 * }} options `around` says whether the menu offers the element whose
 *   content is the given range, card and review are created after this module and asked for
 *   when a spot is gone to
 */
export function createNextSpot({ editor, checks, registry, views, menu, around, card, review, apparatus = () => null, reading, report }) {
  /** The entry without a wanted text gone to last, with the selection it left, which the text view may have moved past the next one. @type {{ at: number, from: number, to: number } | null} */
  let entry = null;
  /** What the menu says for a kind of open work without a usable action. @param {import("./state.js").Detector | undefined} kind */
  function openRuleNote(kind) {
    const action = registry.actions.find((a) => a.resolves?.kind === kind?.key);
    if (action?.refused) return t("next.notLoaded", { kind: kind?.label ?? "", action: action.label, reason: action.refused });
    if (action && !action.enabled) return t("next.switchedOff", { kind: kind?.label ?? "", action: action.label });
    if (action && !action.views.includes(views.mode)) return t("next.notInView", { kind: kind?.label ?? "", action: action.label });
    return t("next.ruleOpen", { kind: kind?.label ?? "" });
  }

  /**
   * Selects the next open spot after the caret, wrapping around, and offers its
   * action; a kind without one is named in the menu instead.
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
    if (!spots.length) {
      report("ok", t("next.none"));
      return true;
    }
    const here = editor.selection();
    const from = entry && entry.from === here.from && entry.to === here.to ? entry.at : here.from;
    entry = null;
    // A spot that ends right before the end tags in front of the caret lies
    // inside the mark just written, as the deletion in „H~~amb~~[?]“ after the
    // action of the uncertain reading wrapped it, and comes next; else the
    // caret behind the end tag would pass it.
    const text = editor.docText();
    const inner = spots.filter((s) => s.key !== "apparatus" && s.to < from && /^(?:<\/[^<>]+>)+$/.test(text.slice(s.to, from))).at(-1);
    const next = inner ?? spots.find((s) => s.from > from) ?? spots[0];
    if (next.key === "proposal") {
      const pending = review().pending();
      const found = pending.find((x) => x.from === next.from);
      const p = found && walkFrom(pending, found);
      editor.select(p?.from ?? next.from, p?.to ?? next.to);
      if (p) review().open(p, true);
      return true;
    }
    editor.select(next.from, next.to);
    const kind = registry.openWork.find((d) => d.key === next.key);
    if (next.key === "apparatus") {
      const now = editor.selection();
      entry = { at: next.from, from: now.from, to: now.to };
      apparatus()?.openWanted(next);
      return true;
    }
    if (next.key === "placeholder") {
      // A text of the template stands mostly in the header, which only the XML view shows; it is replaced by typing.
      if (views.mode === "text") views.setView("xml", { remember: false });
      editor.select(next.from, next.to);
      report("", t("next.replace", { kind: kind?.label ?? "" }));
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
    /** Lets the entry gone to last follow an edit, such as the text written for it. @param {any} changes */
    changed(changes) {
      if (entry) entry = { at: changes.mapPos(entry.at, 1), from: changes.mapPos(entry.from, 1), to: changes.mapPos(entry.to, 1) };
    },
  };
}
