// Open work: what the detectors find, worked through with F8 and the work
// button, one open spot after the other, each with its action.

import { offered } from "./actions.js";
import { $ } from "./ui.js";

/**
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   checks: ReturnType<typeof import("./checks.js").createChecks>,
 *   registry: { actions: import("./actions.js").LoadedAction[], openWork: import("./state.js").Detector[] },
 *   views: ReturnType<typeof import("./views.js").createViews>,
 *   menu: ReturnType<typeof import("./menu.js").createActionMenu>,
 *   card: () => ReturnType<typeof import("./markcard.js").createMarkCard>,
 *   review: () => ReturnType<typeof import("./review.js").createReview>,
 *   reading: boolean,
 *   report: (state: "ok" | "error" | "", message: string) => void,
 * }} options card and review are created after this module and asked for
 *   when a spot is gone to
 */
export function createNextSpot({ editor, checks, registry, views, menu, card, review, reading, report }) {
  /** What the menu says for a kind of open work without a usable action. @param {import("./state.js").Detector | undefined} kind */
  function openRuleNote(kind) {
    const action = registry.actions.find((a) => a.resolves?.kind === kind?.key);
    if (action?.refused) return `${kind?.label}: Die Aktion ${action.label} ist nicht geladen. ${action.refused} F8 springt weiter.`;
    if (action && !action.enabled) return `${kind?.label}: Die Aktion ${action.label} ist unter „Aktionen“ ausgeschaltet. F8 springt weiter.`;
    if (action && !action.views.includes(views.mode)) return `${kind?.label}: Die Aktion ${action.label} steht in dieser Ansicht nicht zur Verfügung. F8 springt weiter.`;
    return `${kind?.label}: Die Kodierungsregel ist noch offen, daher gibt es hier noch keine Aktion. F8 springt weiter.`;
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
        else if (checks.spotState() === "unchecked") report("error", `Offene Stellen nicht geprüft: ${checks.spotWhy} Die Muster stehen unter „Aktionen“.`);
        // The text changed while its spots were checked; the next F8 asks for the text then.
        else if (editor.docText() !== text) report("", "Die offenen Stellen werden noch geprüft, weil sich der Text geändert hat. F8 springt danach weiter.");
      });
      return true;
    }
    return goToNextSpot();
  }

  function goToNextSpot() {
    const spots = checks.currentSpots();
    if (!spots.length) {
      report("ok", "Keine offenen Stellen mehr.");
      return true;
    }
    const { from } = editor.selection();
    // A spot that ends right before the end tags in front of the caret lies
    // inside the mark just written, as the deletion in „H~~amb~~[?]“ after the
    // action of the uncertain reading wrapped it, and comes next; else the
    // caret behind the end tag would pass it.
    const text = editor.docText();
    const inner = spots.filter((s) => s.to < from && /^(?:<\/[^<>]+>)+$/.test(text.slice(s.to, from))).at(-1);
    const next = inner ?? spots.find((s) => s.from > from) ?? spots[0];
    editor.select(next.from, next.to);
    const kind = registry.openWork.find((d) => d.key === next.key);
    if (next.key === "proposal") {
      const p = review().pending().find((x) => x.from === next.from);
      if (p) review().open(p, true);
      return true;
    }
    if (next.key === "placeholder") {
      // A text of the template stands mostly in the header, which only the XML view shows; it is replaced by typing.
      if (views.mode === "text") views.setView("xml", { remember: false });
      editor.select(next.from, next.to);
      report("", `${kind?.label}: Bitte durch die eigene Angabe ersetzen. F8 springt weiter.`);
      return true;
    }
    if (next.key === "unlinked") {
      // A missing value is given through the card of the mark, which the text
      // view opens; the XML view names the way there.
      const mark = views.tv?.markAt(editor.state, next.from) ?? null;
      if (mark && views.mode === "text") card().openWithFocus(mark);
      else menu.open(true, `${kind?.label}: In der Textansicht öffnet F8 hier die Karte, über die sich die fehlende Angabe ergänzen lässt.`);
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

  return { nextOpenSpot };
}
