// The presentations of the text pane: the XML source and the text view, the
// same document with the markup hidden (js/textview.js), and on a phone the
// reading version, which shows the text or the facsimile. One textView
// instance per layout is cached for the open document, updated incrementally
// via follow() on XML edits and pre-scanned alongside worker checks.

import { pageAtOffset } from "./tei.js";
import { hasLineBreaksIn, textView } from "./textview.js";
import { $, sameDoc } from "./ui.js";
import { EditorView } from "../vendor/codemirror/codemirror.js";
import { t } from "./labels.js";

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
 *   status?: { setRefusal?: (msg: string) => void, clearRefusal?: () => void },
 *   closeCard: () => void,
 *   onMode: () => void,
 * }} options `config` is the text view of the edition with the test for a
 *   missing value, `hooks` what the text view tells the editor, and `onMode`
 *   offers the actions of the view now shown
 */
export function createViews({ editor, checks, viewer, reading, prefs, config, hooks, report, status, closeCard, onMode }) {
  const viewHooks = {
    ...hooks,
    onNote: hooks.onNote ?? ((/** @type {string} */ msg) => report("", msg)),
    ...(status && !hooks.onRefuseGone ? { onRefuseGone: () => status.clearRefusal?.() } : {}),
  };
  /** The presentation of the text pane, and the text view while it is shown. */
  let mode = /** @type {"xml" | "text"} */ ("xml");
  let layout = /** @type {"lines" | "flow"} */ ("lines");
  /** @type {ReturnType<typeof textView> | null} */
  let tv = null;
  /** One cached textView instance per layout for the open document. @type {Map<"lines" | "flow", ReturnType<typeof textView>>} */
  const instances = new Map();
  /** Monotonic counter so a newer view switch cancels an in-flight async switch. */
  let viewChoice = 0;

  /** Returns the cached textView instance for `lay`, creating it once per open document. @param {"lines" | "flow"} lay */
  function instanceFor(lay) {
    let view = instances.get(lay);
    if (!view) {
      view = textView(config, viewHooks, lay);
      instances.set(lay, view);
    }
    return view;
  }

  /** Whether a check result object belongs to the editor's current document without allocating a full string. @param {any} parsed */
  const matchesDoc = (parsed) => !!parsed && (parsed.doc ? sameDoc(parsed.doc, editor.doc) : parsed.text === editor.text);

  /** The layout a document opens in: the remembered choice for its kind, else lines where it marks line breaks. @param {any} doc */
  function layoutFor(doc) {
    const kind = hasLineBreaksIn(doc, config) ? "lb" : "plain";
    const stored = prefs.get(`layout:${kind}`);
    return stored === "lines" || stored === "flow" ? stored : kind === "lb" ? "lines" : "flow";
  }

  /** Clears cached text views when a new document is opened. */
  function open() {
    viewChoice++;
    for (const v of instances.values()) v.dispose?.();
    instances.clear();
    if (mode === "text") tv = null;
  }

  /**
   * Incrementally advances cached text view(s) when edits happen outside the
   * active text view (such as while editing in XML view or for the inactive layout).
   * @param {any} changes @param {any} beforeDoc @param {any} doc
   */
  function follow(changes, beforeDoc, doc) {
    for (const view of instances.values()) {
      if (mode === "text" && view === tv) continue;
      view.follow(changes, beforeDoc, doc);
    }
  }

  /**
   * Switches between XML and text on the same state; text, selection and undo
   * history stay. Only a document known to be well-formed enters the text view.
   * Mounts the view, adjusts caret placement and reveals it in a single dispatch.
   * @param {"xml" | "text"} next @param {{ remember?: boolean, layout?: "lines" | "flow" }} [options]
   */
  function setView(next, { remember: keep = true, layout: chosen } = {}) {
    if (next === "text" && checks.wellFormedNow() !== true) {
      report("error", textRefusal());
      return false;
    }
    viewChoice++;
    closeCard();
    mode = next;
    const { from, to } = editor.selection();
    if (next === "text") {
      layout = chosen ?? layoutFor(editor.doc);
      tv = instanceFor(layout);
      tv.prepare(editor.doc, editor.state);
      // A caret inside hidden markup moves to the visible text after it, in the same dispatch as mounting.
      const head = tv.visiblePos(editor.state, from);
      const selection = head !== from ? { anchor: head } : to !== from ? { anchor: to, head: from } : undefined;
      editor.present(tv.extension, selection ? { pos: head, selection } : head);
    } else {
      tv = null;
      editor.present(null, from);
    }
    $("workspace").dataset.view = next;
    if (keep && !reading) prefs.set("view", next);
    $("view-xml").setAttribute("aria-pressed", String(next === "xml"));
    $("view-text").setAttribute("aria-pressed", String(next === "text"));
    $("layout-switch").hidden = next !== "text";
    $("layout-lines").setAttribute("aria-pressed", String(layout === "lines"));
    $("layout-flow").setAttribute("aria-pressed", String(layout === "flow"));
    $("wrap-toggle").hidden = next === "text";
    if ($("file-switch").childElementCount) $("file-button").hidden = next === "text";
    // The folded identifiers belong to the XML view.
    if (editor.folds) $("ids-toggle").hidden = next === "text";
    onMode();
    return true;
  }

  /**
   * Switches to the text view while overlapping its scan (`prepare`) with the
   * well-formedness check running in the worker.
   * @param {"lines" | "flow"} [chosen]
   */
  async function toText(chosen) {
    const choice = ++viewChoice;
    const lay = chosen ?? layoutFor(editor.doc);
    const checking = checks.verdict();
    instanceFor(lay).prepare(editor.doc, editor.state);
    await checking;
    if (choice !== viewChoice) return false;
    return setView("text", { layout: lay });
  }

  function textRefusal() {
    const need = t("views.need");
    const { parsed, xmlError } = checks;
    if (checks.wellFormedNow() === null) return `${need} ${matchesDoc(parsed) && parsed.state === "unchecked" ? t("views.uncheckedWhy", { reason: parsed.why }) : t("views.unchecked")}`;
    return `${need} ${xmlError?.message === t("conflict.name") ? t("views.conflict") : xmlError?.line ? t("views.errorAt", { line: xmlError.line }) : t("views.error")}`;
  }

  /** Keeps the text button's availability in step with well-formedness. */
  function updateViewSwitch() {
    const blocked = checks.wellFormedNow() !== true;
    if (reading) $("reading-note").textContent = readingNote();
    $("view-text").setAttribute("aria-disabled", String(blocked));
    $("view-text").dataset.tip = `${t("views.textTip")}\n${blocked ? textRefusal() : t("views.textTipMark")}`;
    // A document that turns malformed in the text view (undo, a jump from the
    // problem list), or whose check ended without a result, is shown as XML,
    // where the error can be fixed and nothing is hidden.
    if (blocked && mode === "text") {
      setView("xml", { remember: false });
      report("error", t("views.switched", { reason: textRefusal() }));
    }
  }

  /** What the reading version says where it shows no text, in place of the XML it never shows. */
  function readingNote() {
    const { parsed } = checks;
    if (checks.wellFormedNow() === false) return t("reading.notWellFormed");
    if (checks.wellFormedNow() === null && matchesDoc(parsed) && parsed.state === "unchecked") return t("reading.unchecked");
    return t("reading.loading");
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
    const pageInText = top === null ? -1 : editor.pageAt ? editor.pageAt(top) : pageAtOffset(editor.slice(0, top), top);
    if (which === "facs" && pageInText >= 0) viewer.show(pageInText);
    workspace.dataset.show = which;
    $("show-text").setAttribute("aria-pressed", String(which === "text"));
    $("show-facs").setAttribute("aria-pressed", String(which === "facs"));
    if (which !== "text" || pageInText < 0 || viewer.index < 0 || viewer.index === pageInText) return;
    const starts = editor.pageStarts ? editor.pageStarts() : [];
    const at = starts[viewer.index];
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
  $("view-text").addEventListener("click", () => toText());
  for (const [id, value] of /** @type {const} */ ([["layout-lines", "lines"], ["layout-flow", "flow"]])) {
    $(id).addEventListener("click", () => {
      prefs.set(`layout:${hasLineBreaksIn(editor.doc, config) ? "lb" : "plain"}`, value);
      return toText(value);
    });
  }

  return {
    setView,
    showInReading,
    updateViewSwitch,
    readingNote,
    open,
    follow,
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
