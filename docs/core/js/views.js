// The presentations of the text pane: the XML source and the text view, the
// same document with the markup hidden (js/textview.js), and on a phone the
// reading version, which shows the text or the facsimile.

import { pageAtOffset } from "./tei.js";
import { hasLineBreaks, textView } from "./textview.js";
import { $ } from "./ui.js";
import { EditorView } from "../vendor/codemirror/codemirror.js";

/**
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   checks: ReturnType<typeof import("./checks.js").createChecks>,
 *   viewer: ReturnType<typeof import("./viewer.js").createViewer>,
 *   reading: boolean,
 *   prefs: { get: (key: string) => string | null, set: (key: string, value: string) => void },
 *   config: any,
 *   hooks: any,
 *   report: (state: "ok" | "error" | "", message: string) => void,
 *   closeCard: () => void,
 *   onMode: () => void,
 * }} options `config` is the text view of the edition with the test for a
 *   missing value, `hooks` what the text view tells the editor, and `onMode`
 *   offers the actions of the view now shown
 */
export function createViews({ editor, checks, viewer, reading, prefs, config, hooks, report, closeCard, onMode }) {
  /** The presentation of the text pane, and the text view while it is shown. */
  let mode = /** @type {"xml" | "text"} */ ("xml");
  let layout = /** @type {"lines" | "flow"} */ ("lines");
  /** @type {ReturnType<typeof textView> | null} */
  let tv = null;

  /** The layout a document opens in: the remembered choice for its kind, else lines where it marks line breaks. */
  function layoutFor(/** @type {string} */ text) {
    const kind = hasLineBreaks(text, config) ? "lb" : "plain";
    const stored = prefs.get(`layout:${kind}`);
    return stored === "lines" || stored === "flow" ? stored : kind === "lb" ? "lines" : "flow";
  }

  /**
   * Switches between XML and text on the same state; text, selection and undo
   * history stay. Only a document known to be well-formed enters the text view.
   * @param {"xml" | "text"} next @param {{ remember?: boolean, layout?: "lines" | "flow" }} [options]
   */
  function setView(next, { remember: keep = true, layout: chosen } = {}) {
    if (next === "text" && checks.wellFormedNow() !== true) {
      report("error", textRefusal());
      return false;
    }
    closeCard();
    mode = next;
    if (next === "text") {
      layout = chosen ?? layoutFor(editor.text);
      tv = textView(config, hooks, layout);
      editor.present(tv.extension);
      // A caret inside hidden markup moves to the visible text after it.
      const { from, to } = editor.selection();
      const head = tv.visiblePos(editor.state, from);
      if (head !== from) editor.dispatch({ selection: { anchor: head } });
      else if (to !== from) editor.dispatch({ selection: { anchor: to, head: from } });
    } else {
      tv = null;
      editor.present(null);
    }
    editor.reveal();
    $("workspace").dataset.view = next;
    if (keep && !reading) prefs.set("view", next);
    $("view-xml").setAttribute("aria-pressed", String(next === "xml"));
    $("view-text").setAttribute("aria-pressed", String(next === "text"));
    $("layout-switch").hidden = next !== "text";
    $("layout-lines").setAttribute("aria-pressed", String(layout === "lines"));
    $("layout-flow").setAttribute("aria-pressed", String(layout === "flow"));
    $("wrap-toggle").hidden = next === "text";
    onMode();
    return true;
  }

  function textRefusal() {
    const need = "Die Textansicht braucht ein wohlgeformtes Dokument.";
    const { parsed, xmlError } = checks;
    if (checks.wellFormedNow() === null) return `${need} Die Wohlgeformtheit wurde nicht geprüft${parsed?.text === editor.text && parsed.state === "unchecked" ? `: ${parsed.why}` : "."}`;
    return `${need} ${xmlError?.message === "Git-Konflikt" ? "Erst den Git-Konflikt auflösen" : `Erst den Fehler${xmlError?.line ? ` in Zeile ${xmlError.line}` : ""} beheben`}, dann umschalten.`;
  }

  /** Keeps the text button's availability in step with well-formedness. */
  function updateViewSwitch() {
    const blocked = checks.wellFormedNow() !== true;
    if (reading) $("reading-note").textContent = readingNote();
    $("view-text").setAttribute("aria-disabled", String(blocked));
    $("view-text").dataset.tip = `Lesetext mit Auszeichnungen\n${blocked ? textRefusal() : "Zum Annotieren Text markieren"}`;
    // A document that turns malformed in the text view (undo, a jump from the
    // problem list), or whose check ended without a result, is shown as XML,
    // where the error can be fixed and nothing is hidden.
    if (blocked && mode === "text") {
      setView("xml", { remember: false });
      report("error", `Zur XML-Ansicht gewechselt: ${textRefusal()}`);
    }
  }

  /** What the reading version says where it shows no text, in place of the XML it never shows. */
  function readingNote() {
    const { parsed } = checks;
    if (checks.wellFormedNow() === false) return "Dieses Dokument ist nicht wohlgeformt und lässt sich daher nicht als Text zeigen. Das Faksimile kannst du trotzdem ansehen.";
    if (checks.wellFormedNow() === null && parsed?.text === editor.text && parsed.state === "unchecked") return "Dieses Dokument ließ sich nicht prüfen und wird daher nicht als Text gezeigt. Das Faksimile kannst du trotzdem ansehen.";
    return "Der Text wird geladen …";
  }

  /**
   * The reading version shows the text or the facsimile at the full height and
   * keeps the page in view where it can: the facsimile turns to the page at the
   * top of the text, and the text scrolls to the page the facsimile was turned to.
   * @param {"text" | "facs"} which
   */
  function showInReading(which) {
    const workspace = $("workspace");
    if (workspace.dataset.show === which) return;
    const top = mode === "text" ? editor.topPos() : null;
    const pageInText = top === null ? -1 : pageAtOffset(editor.slice(0, top), top);
    if (which === "facs" && pageInText >= 0) viewer.show(pageInText);
    workspace.dataset.show = which;
    $("show-text").setAttribute("aria-pressed", String(which === "text"));
    $("show-facs").setAttribute("aria-pressed", String(which === "facs"));
    if (which !== "text" || pageInText < 0 || viewer.index < 0 || viewer.index === pageInText) return;
    // The page divider of that page, counted as pageAtOffset counts.
    const breaks = [...editor.docText().matchAll(/<pb[\s/>]/g)];
    const at = breaks[viewer.index]?.index;
    if (at !== undefined) editor.dispatch({ effects: EditorView.scrollIntoView(at, { y: "start" }) });
  }
  if (reading) {
    $("reading-switch").hidden = false;
    // Choosing from the list is the only way to a document here.
    $("start-docs").classList.add("primary");
    $("workspace").dataset.show = "text";
    $("show-text").addEventListener("click", () => showInReading("text"));
    $("show-facs").addEventListener("click", () => showInReading("facs"));
  }

  $("view-xml").addEventListener("click", () => setView("xml"));
  $("view-text").addEventListener("click", async () => {
    // The switch needs the outcome for exactly this text, so a check that runs is waited for.
    await checks.check();
    setView("text");
  });
  for (const [id, value] of /** @type {const} */ ([["layout-lines", "lines"], ["layout-flow", "flow"]])) {
    $(id).addEventListener("click", async () => {
      prefs.set(`layout:${hasLineBreaks(editor.text, config) ? "lb" : "plain"}`, value);
      await checks.check();
      setView("text", { layout: value });
    });
  }

  return {
    setView,
    updateViewSwitch,
    readingNote,
    /** The presentation shown, "xml" or "text". */
    get mode() {
      return mode;
    },
    /** The text view while it is shown, else null. */
    get tv() {
      return tv;
    },
  };
}
