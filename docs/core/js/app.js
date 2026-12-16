// Composition root: loads the action registry, creates editor, viewer and
// dialogs, connects them, and keeps the checks, the working state and the
// view (XML or text) of the open document.

import { attributesOf, checkAgainstSchema, elementSuggestions, entryFor, loadActions, missing, offered, tags, withAttributes, wrapChanges } from "./actions.js";
import { showChanges } from "./changes.js";
import { parseDate } from "./dates.js";
import { conflictMarkers } from "./diff.js";
import { createDocumentList } from "./docs.js";
import { createEditor } from "./editor.js";
import { createFiles } from "./files.js";
import { resolveIiif } from "./iiif.js";
import { createMarkCard, describeMark } from "./markcard.js";
import { createMarkDialog } from "./markdialog.js";
import { createActionMenu } from "./menu.js";
import { declarationEdits, dropProposal, proposalField } from "./proposals.js";
import { fold } from "./register.js";
import { createReview } from "./review.js";
import { schemaReader } from "./schema.js";
import { createSettings } from "./settings.js";
import { createWorkerClient } from "./lib/worker-client.js";
import { openWorkFor } from "./openwork.js";
import { edition } from "./slots.js";
import { attachSplit } from "./split.js";
import { openSpotsField, openSpotsIn, setOpenSpots } from "./spots.js";
import { acceptanceEdits, scannedFacts, withdrawalEdits, workChangeEdits, workingState, writeProblem } from "./state.js";
import { documentFacts, labelReferenceProblems, pageAtOffset, parseXml, referenceProblems } from "./tei.js";
import { CELL_SELECTION, crossesCell, hasLineBreaks, markName, textView } from "./textview.js";
import { attachTooltips } from "./tooltip.js";
import { $, icon, setStatus } from "./ui.js";
import { identify, valuesProblem } from "./valueeditors.js";
import { chooseSchema, createValidator } from "./validate.js";
import { createViewer } from "./viewer.js";
import { createTeiFacsimile } from "./facsimile.js";
import { EditorState, EditorView } from "../vendor/codemirror/codemirror.js";

/**
 * The reading version: on a small touch screen the document is read, not
 * edited, since a phone keyboard and a finger cannot place markup with care.
 * A narrow window on a computer stays a full editor. Decided once at load, so
 * turning a tablet while editing never takes the editor away. CSS reads the
 * attribute on the root element.
 */
const reading = matchMedia("(pointer: coarse) and (hover: none) and (max-width: 37.5rem), (pointer: coarse) and (hover: none) and (max-height: 37.5rem)").matches;
if (reading) document.documentElement.dataset.reading = "";

// The links of the site that serves the editor, where the edition names them:
// one with an image first, as the mark of whoever runs the site, then the
// others. The slot schema admits only http and https addresses.
if (edition.footer.length) {
  $("footer-links").replaceChildren(
    ...edition.footer.map((/** @type {{ label: string, href: string, image?: string, icon?: string }} */ link) => {
      const a = Object.assign(document.createElement("a"), { href: link.href });
      if (link.image) {
        a.className = "footer-brand";
        a.append(Object.assign(document.createElement("img"), { src: link.image, alt: "", width: 24, height: 24 }));
      } else if (link.icon) a.append(icon(link.icon));
      a.append(link.label);
      return a;
    }),
  );
  $("footer-links").hidden = false;
}

const xmlStatus = $("xml-status");
/** Counts the reports the status area was given, so a save can tell whether its report is still the one shown. */
let statusShown = 0;
/**
 * Every write into the status area passes here, and each replaces what is
 * shown and moves the mark. Nothing is appended to a report once it is
 * written: what belongs to it, such as the note on Git conflict markers of a
 * saved text, is part of its message.
 * @param {() => void} write
 */
function writeStatus(write) {
  statusShown++;
  write();
}
/** Writes one report into the status area. @param {"ok" | "error" | ""} state @param {string} message */
const report = (state, message) => writeStatus(() => setStatus(xmlStatus, state, message));
const iiifStatus = $("iiif-status");
const iiifInput = /** @type {HTMLInputElement} */ ($("iiif-url"));
const checkButton = $("check-button");
const workButton = $("work-button");

/**
 * The label of the check button shows at least its first three characters and
 * the ellipsis, or none of it: a cut that leaves part of a glyph names
 * nothing. CSS cannot ask how much room a button leaves its label, so the
 * label is measured whenever the toolbar or the label changes. A label that
 * gives way stays in the tooltip and for assistive technology.
 */
function fitCheckLabels() {
  const buttons = [checkButton];
  for (const b of buttons) delete b.dataset.short;
  const ruler = document.body.appendChild(document.createElement("span"));
  ruler.style.cssText = "position: absolute; visibility: hidden; white-space: nowrap;";
  const cut = (/** @type {HTMLElement} */ b) => {
    const label = /** @type {HTMLElement} */ (b.querySelector(".label"));
    const style = getComputedStyle(label);
    // Hidden by the toolbar's own width already, or not shown at all.
    if (style.position === "absolute" || !label.checkVisibility()) return false;
    ruler.style.font = style.font;
    ruler.style.letterSpacing = style.letterSpacing;
    ruler.textContent = `${[...(label.textContent ?? "")].slice(0, 3).join("")}…`;
    // A single word stands whole or gives way: „Prüf…“ names no action.
    const word = !/\s/.test(label.textContent ?? "") && label.scrollWidth > label.clientWidth;
    return word || label.getBoundingClientRect().width < ruler.getBoundingClientRect().width - 0.5;
  };
  for (const b of buttons) {
    if (!buttons.some(cut)) break;
    b.dataset.short = "";
  }
  ruler.remove();
}
new ResizeObserver(fitCheckLabels).observe(/** @type {HTMLElement} */ (document.querySelector(".pane-text > .toolbar")));
new MutationObserver(fitCheckLabels).observe(/** @type {HTMLElement} */ (document.querySelector(".pane-text > .toolbar")), {
  subtree: true,
  characterData: true,
  childList: true,
  // A control that appears or goes takes or gives room while the toolbar keeps its width.
  attributeFilter: ["hidden"],
});

// An error that no caller handles still reaches the person, with its cause.
// The mark of unsaved work is kept up to date by every edit, so it tells
// whether the text in the editor is saved.
const unhandled = (/** @type {unknown} */ cause) =>
  report(
    "error",
    `Unerwarteter Fehler: ${cause instanceof Error ? cause.message : String(cause)}. ${$("save-state").textContent ? "Der Text im Editor ist noch nicht gespeichert." : "Der Text im Editor entspricht dem zuletzt gespeicherten oder geöffneten Stand."}`,
  );
// Only an event that carries an error is one; a browser also fires error events without one, such as for a resize loop.
window.addEventListener("error", (e) => {
  if (e.error) unhandled(e.error);
});
window.addEventListener("unhandledrejection", (e) => unhandled(e.reason));

// Per-browser conveniences; blocked storage only loses the preference.
const remembered = (/** @type {string} */ key) => {
  try {
    return localStorage.getItem(`${edition.storageKey}:${key}`);
  } catch {
    return null;
  }
};
const remember = (/** @type {string} */ key, /** @type {string} */ value) => {
  try {
    localStorage.setItem(`${edition.storageKey}:${key}`, value);
  } catch {
    // Not persisted; the choice holds for this session.
  }
};

// The checks off the main thread

/**
 * The time limits of the checks in the workers in milliseconds, read once
 * when this module loads. A browser case may shorten them by a script that
 * runs before the page loads, so a check that hangs is tested in a fraction
 * of the time; a script running later cannot change them, no interface sets
 * them, and they are never lengthened.
 */
const LIMITS = (() => {
  const set = /** @type {any} */ (globalThis).__teiCrafterCheckLimits ?? {};
  const limit = (/** @type {string} */ name, /** @type {number} */ standard) => (Number.isInteger(set[name]) && set[name] > 0 && set[name] < standard ? set[name] : standard);
  return { wellFormed: limit("wellFormed", 10000), patterns: limit("patterns", 2000), validation: limit("validation", 60000) };
})();

/** How long the button of a running check keeps the outcome of the earlier text before it says that a check runs. */
const BUSY_AFTER = 400;

// Two instances of the check worker: one reads the text with libxml2, one
// runs the patterns of the action registry, so a pattern caught in
// backtracking neither holds up the well-formedness check nor costs the parser.
const checkWorker = () => new Worker(new URL("./check-worker.js", import.meta.url), { type: "module" });
const parser = createWorkerClient(checkWorker);
const patterns = createWorkerClient(checkWorker);

/**
 * Why a check has no result, as a sentence with the check as its subject.
 * @param {string} what @param {import("./lib/worker-client.js").Unchecked} r
 */
function whyUnchecked(what, r) {
  if (r.cause === "timeout") return `${what} hat nicht innerhalb von ${(r.limit / 1000).toLocaleString("de-AT")} s geantwortet und wurde beendet.`;
  if (r.cause === "crash") return `${what} ist abgebrochen${r.detail ? `: ${r.detail}` : ""}.`;
  return `${what} ist fehlgeschlagen${r.detail ? `: ${r.detail}` : ""}.`;
}
/** The pattern check as the subject of that sentence: the pattern the worker was running when it was ended, where it named one. @param {import("./lib/worker-client.js").Unchecked} r */
const patternCheck = (r) => (r.cause === "timeout" && r.step ? `Das Muster von „${r.step}“` : "Die Prüfung der Muster");

// The action registry

/** @type {import("./actions.js").LoadedAction[]} */
let actions = [];
/** The registry as plain data, as the check worker receives it; a new object for every change of the registry. @type {any[]} */
let actionsData = [];
/** @type {import("./state.js").Detector[]} */
let openWork = openWorkFor([], edition.openWork);

// The schema: the strictest of the edition that loads (ADR-014).
// The worker compiles it right away, so the first validation finds it ready.
const validator = createValidator(LIMITS.validation);
const schemaReady = chooseSchema(edition.schemas);
schemaReady.then((schema) => validator.prepare(schema.url)).catch(() => {});
const schemaNames = edition.schemas.map((s) => s.label).join(", ");

/** What a valid result says about the schema it was checked against. @param {Awaited<typeof schemaReady>} schema */
function schemaNote(schema) {
  if (!schema.fallback) return `Gültig gegen ${schema.label}.`;
  const missing = schema.skipped.length ? ` Nicht geladen: ${schema.skipped.join(", ")}.` : " Ein Projektschema ist noch nicht hinterlegt.";
  return `Gültig gegen ${schema.label}, das Rückfallschema, das nur wenig einschränkt.${missing}`;
}

/** The schema as read for the attribute rules and value checks; null until it is read, and when no schema loads. @type {ReturnType<typeof schemaReader> | null} */
let reader = null;

/** Reads data/actions.json, completes its rules from the schema and refuses the actions the schema does not allow. */
async function loadRegistry() {
  // Revalidated, so that an updated registry is read at once (as in js/boot.js).
  const text = await fetch(edition.actions, { cache: "no-cache" }).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`Status ${r.status}`))));
  let json;
  try {
    json = JSON.parse(text);
  } catch (err) {
    throw new Error(`${edition.actions} ist kein gültiges JSON: ${err instanceof Error ? err.message : err}`);
  }
  const loaded = loadActions(json);
  try {
    reader = schemaReader((await schemaReady).text);
    checkAgainstSchema(loaded, reader);
  } catch (err) {
    for (const a of loaded) a.refused ||= `Kein Schema geladen (${schemaNames}) ${err instanceof Error ? `: ${err.message}` : ""}, daher bleibt die Aktion aus.`;
  }
  // A register or authority lookup the edition does not set up switches the action off, which would point nowhere.
  for (const a of loaded) {
    for (const x of a.attributes ?? []) {
      const key = (x.registers ?? []).find((k) => !edition.registers[k]) ?? Object.keys(x.authorities ?? {}).find((k) => !edition.authorities[k]);
      if (key) a.refused ||= `Die Edition richtet „${key}“ für @${x.name} nicht ein, daher bleibt die Aktion aus.`;
    }
  }
  return { text, actions: loaded, comment: json.$comment };
}

/**
 * The last answer of the pattern worker about the open spots, with the exact
 * text and registry it was asked for and the document that was open. The
 * spots themselves are in the editor state (js/spots.js), where they follow
 * the edits until the next answer.
 * @type {{ text: string | null, actions: any[] | null, ok: boolean, why: string, document: number }}
 */
let spotCheck = { text: null, actions: null, ok: false, why: "", document: -1 };
/**
 * The request for the open spots of a text, one per text, registry and
 * document, with the answer it ends in: null when a newer text took its place
 * before it was sent. The answer is kept, so a text that returns to the one
 * asked, as after typing and deleting a letter, takes it up then.
 * @typedef {{ text: string | null, actions: any[] | null, document: number, answer: Promise<import("./lib/worker-client.js").Answer<any> | null> }} SpotRequest
 * @type {SpotRequest}
 */
let askingSpots = { text: null, actions: null, document: -1, answer: Promise.resolve(null) };
/** Whether the status area names open spots that were not checked, so an answer that changes this shows the messages again. */
let spotMessageShown = false;

/**
 * What is known about the open spots of the text in the editor: "ok" when
 * the worker answered for exactly this text, "unchecked" when its check
 * ended without a result, else "running", since every text is checked after
 * the typing pause. The spots of an earlier text that followed the edits are
 * no count of this one.
 */
function spotState() {
  if (spotCheck.text === editor.docText() && spotCheck.actions === actionsData) return spotCheck.ok ? "ok" : "unchecked";
  return "running";
}

/**
 * Asks the pattern worker for the open spots of a text, unless exactly this
 * text is asked or answered in this document, and applies the answer when
 * the text in the editor is the one asked, also when it returns to it later.
 * @param {string} text the text as the editor addresses it, since the spots are positions in it
 * @returns {Promise<void>}
 */
function checkSpots(text) {
  if (askingSpots.text !== text || askingSpots.actions !== actionsData || askingSpots.document !== opened) {
    const sent = actionsData;
    /** @type {SpotRequest} */
    const request = {
      text,
      actions: sent,
      document: opened,
      answer: patterns.request({ kind: "spots", text, actions: sent, rules: edition.openWork }, { limit: LIMITS.patterns, key: "spots" }).then((r) => (!r.ok && r.cause === "superseded" ? null : r)),
    };
    // A request is superseded only by a newer one, which has taken its place here by then, so a text that returns is asked again.
    askingSpots = request;
    // The button keeps the outcome of the earlier text through a short check, as the one of well-formedness does.
    setTimeout(() => {
      if (askingSpots !== request || editor.docText() !== text || spotState() !== "running") return;
      updateOpenWork();
      updateDocState();
    }, BUSY_AFTER);
  }
  const request = askingSpots;
  return request.answer.then((r) => applySpots(request, r));
}

/**
 * Shows the answer of a request for the open spots, only while the editor
 * holds the text, registry and document it was asked for: the spots are
 * positions in that text and would land elsewhere in another.
 * @param {SpotRequest} request @param {import("./lib/worker-client.js").Answer<any> | null} r
 */
function applySpots(request, r) {
  if (!r || request.document !== opened || request.actions !== actionsData || editor.docText() !== request.text) return;
  spotCheck = { text: request.text, actions: request.actions, ok: r.ok, why: r.ok ? "" : whyUnchecked(patternCheck(r), r), document: request.document };
  if (r.ok) {
    const now = openSpotsIn(editor.state);
    /** @type {import("./spots.js").Spot[]} */
    const found = r.value;
    // The text view is built again only when the spots are others than the ones that followed the edits.
    if (found.length !== now.length || found.some((s, i) => s.from !== now[i].from || s.to !== now[i].to || s.key !== now[i].key)) editor.dispatch({ effects: setOpenSpots.of(found) });
  }
  updateOpenWork();
  if (parsed?.text !== editor.text) {
    updateDocState();
    return;
  }
  if (!r.ok || spotMessageShown) render();
  else updateDocState();
}

/** Open spots of the document, pending proposals among them, in document order. */
function currentSpots() {
  const spots = openSpotsIn(editor.state);
  const pending = editor.state.field(proposalField, false) ?? [];
  if (!pending.length) return spots;
  return [...spots, ...pending.map((p) => ({ from: p.from, to: p.to, key: "proposal" }))].sort((a, b) => a.from - b.from || b.to - a.to);
}

/** Hands an edited or loaded registry to menu, counter and tooltips. @param {import("./actions.js").LoadedAction[]} list */
function applyActions(list) {
  actions = list;
  actionsData = JSON.parse(JSON.stringify(list));
  openWork = openWorkFor(list, edition.openWork);
  const refused = list.filter((a) => a.refused).length;
  const on = list.filter((a) => a.enabled && !a.refused).length;
  $("actions-button").dataset.tip = `Annotationsaktionen einrichten\n${on} eingeschaltet${refused ? `, ${refused} nicht geladen` : ""}`;
  $("actions-button").toggleAttribute("data-refused", refused > 0);
  if (editorReady) {
    menu.setActions(offered(actions, mode));
    if (opened) check();
  }
}

let editorReady = false;
// From here the interface answers. js/boot.js starts this module once the
// edition has passed its check, which can be after the load event of the
// page, so whoever drives the page waits for this mark instead.
document.documentElement.dataset.started = "";

// An edition without an action registry offers no actions, and no control to set them up.
const settings = createSettings({ path: edition.actions ?? "", load: loadRegistry, onChange: applyActions });
if (!edition.actions) {
  applyActions([]);
  $("actions-button").hidden = true;
} else {
  try {
    await settings.init();
  } catch (err) {
    applyActions([]);
    report("error", `Aktionen nicht geladen: ${err instanceof Error ? err.message : err}`);
  }
}
// An edition without review roles loads no proposals.
if (!edition.review) $("proposals-button").hidden = true;
// The header names the editor of the edition until a document is open.
$("doc-title").textContent = edition.product;

/** @type {string[]} */
let pageLabels = [];
/**
 * What libxml2 in the check worker said about a text, with the exact text it
 * was asked for. "unchecked" is a check that ended without a result or a text
 * beyond what libxml2 reads, with the sentence that says why, and whether
 * asking again may help; such a text is neither well-formed nor malformed.
 * @typedef {{ title: string, idnos: Record<string, string>, pageCount: number, status: string }} HeaderFacts
 * @typedef {{ text: string, state: "ok", facts: HeaderFacts } | { text: string, state: "error", error: import("./tei.js").XmlError } | { text: string, state: "unchecked", why: string, again: boolean }} Parsed
 * @type {Parsed | null}
 */
let parsed = null;
/** The running or answered request for the well-formedness of a text, one per text. @type {{ text: string | null, promise: Promise<Parsed | null> }} */
let asking = { text: null, promise: Promise.resolve(null) };
/**
 * What the interface shows as the outcome of the last check, with the exact
 * text it holds for: well-formed, not well-formed (a Git conflict included),
 * or null for a check without a result. Any other text is not checked.
 * @type {{ text: string | null, wellFormed: boolean | null }}
 */
let checked = { text: null, wellFormed: null };
/** Whether the text in the editor is well-formed: true or false as checked for exactly this text, else null. */
const wellFormedNow = () => (checked.text === editor.text ? checked.wellFormed : null);
/** The error of the last check that found one, for the jump to it and the refusal of the text view. @type {import("./tei.js").XmlError | null} */
let xmlError = null;
/** @type {{ text: string | null, problems: ReturnType<typeof referenceProblems> }} */
let referenceCheck = { text: null, problems: [] };
/** @type {ReturnType<typeof referenceProblems>} */
let openingReferenceProblems = [];
/** What opening found about the file, such as mixed line endings, with the opened text it holds for. @type {{ text: string | null, message: string }} */
let openingNotice = { text: null, message: "" };
let checkTimer = 0;
/**
 * The text a save reported on; the outcome of a check of the same text does
 * not replace that report. The first change of the text ends the hold for
 * good, so undoing back to the saved text shows what holds for it.
 * @type {string | null}
 */
let heldFor = null;

/**
 * The last schema validation with the exact text it ran on.
 * @type {{ text: string, problems: { message: string, line: number, column: number }[] } | null}
 */
let validation = null;
/** How many validations run; while one does, the other checks leave its button alone. An acceptance validates on its own, also beside one the person started. */
let validating = 0;
/** Counts opened documents, so a validation finishing later is not applied to another one. */
let opened = 0;
/** The sentence a valid result shows, set once the schema is chosen. */
let validSummary = "Gültig.";
schemaReady.then((schema) => (validSummary = schemaNote(schema))).catch(() => {});
/** revisionDesc/@status of the last well-formed parse (ADR-011). */
let docStatus = "";
/** Whether a check has read the status of the open document, so `docStatus` is an answer and not the reset of opening. */
let statusRead = false;
/** The status of the last well-formed parse with the text it was read from. */
let statusOf = { text: /** @type {string | null} */ (null), status: "" };
/**
 * What the checks answered for the text each file holds, as opened or last
 * saved, by path, which the document list shows once the document is left.
 * @type {Map<string, { text: string, open?: number | null, status?: string }>}
 */
const fileAnswers = new Map();
/** The opened text and the status its file records as the scanner reads it, which the badge shows until the first check of that text answers. */
let openedState = { text: /** @type {string | null} */ (null), status: "" };
/** The document whose facsimile was looked up, so the lookup happens once per document. */
let facsimileOf = 0;
/** The text at acceptance, so a later edit shows as a change after acceptance. */
let acceptedText = /** @type {string | null} */ (null);
/** The presentation of the text pane, and the text view while it is shown. */
let mode = /** @type {"xml" | "text"} */ ("xml");
let layout = /** @type {"lines" | "flow"} */ ("lines");
/** @type {ReturnType<typeof textView> | null} */
let tv = null;
/** The text view of the edition, which draws a mark that lacks a value its registry entry requires. */
const textViewConfig = {
  ...edition.textView,
  missing: (/** @type {string} */ name, /** @type {string} */ attrs) => {
    const values = attributesOf(`<${name}${attrs}>`);
    const entry = entryOf(name, values);
    return !!entry && missing(entry, values).length > 0;
  },
};
let scrollFrame = 0;

const editor = createEditor($("editor"), {
  elements: elementSuggestions(actions, edition.elements),
  // The reading version offers no command of the editor and no edit: no keyboard opens and no caret writes.
  keys: reading
    ? []
    : [
        { key: "Mod-.", run: () => menu.open(true) },
        { key: "F8", run: () => nextOpenSpot() },
        { key: "Mod-s", run: () => (files.save(), true) },
      ],
  extensions: [proposalField, openSpotsField, reading ? [EditorView.editable.of(false), EditorState.readOnly.of(true)] : []],
  onChange() {
    heldFor = null;
    // A card describes positions of the text it opened on.
    card.close();
    review.sync();
    clearTimeout(checkTimer);
    checkTimer = window.setTimeout(check, 300);
    files.updateMark();
  },
  onCaret(offset) {
    const before = editor.slice(0, offset);
    viewer.show(pageAtOffset(before, before.length));
    menu.hideWithoutSelection();
  },
  onPointerSelect: () => reading || menu.open(false),
  onZoom(percent) {
    $("zoom-reset").textContent = `${percent} %`;
  },
  onScroll() {
    menu.follow();
    if (mode !== "text") return;
    // In the text view the facsimile also follows the page in view, unless
    // the caret is visible, whose page it already shows.
    cancelAnimationFrame(scrollFrame);
    scrollFrame = requestAnimationFrame(() => {
      const box = editor.view.scrollDOM.getBoundingClientRect();
      const caret = editor.coordsAt(editor.selection().from);
      if (caret && caret.top >= box.top && caret.bottom <= box.bottom) return;
      const top = editor.topPos();
      if (top !== null) viewer.show(pageAtOffset(editor.slice(0, top), top));
    });
  },
});

const viewer = createViewer($("viewer"), (index, count) => {
  const label = pageLabels[index] ?? String(index + 1);
  // The short form stands in for the sentence in a narrow pane (css/app.css).
  const short = Object.assign(document.createElement("span"), { className: "page-short", textContent: `${label}/${count}` });
  short.setAttribute("aria-hidden", "true");
  $("page-label").replaceChildren(Object.assign(document.createElement("span"), { className: "page-long", textContent: `Seite ${label} von ${count}` }), short);
  $("page-prev").disabled = index === 0;
  $("page-next").disabled = index === count - 1;
  teiFacsimile.onPage(index, count);
});
// The page images the document names in its own facsimile, after IIIF (showFacsimile).
const teiFacsimile = createTeiFacsimile({
  viewer,
  element: $("viewer"),
  status: (state, message) => setStatus(iiifStatus, state, message),
  folderButton: $("image-folder-open"),
  folderInput: $("image-folder"),
  onLoaded: (labels) => {
    pageLabels = labels;
    $("view-tools").hidden = false;
    toggleSource(false);
  },
});
viewer.onError((message) => {
  // An image the document names that does not load is said for its page; the text stays usable.
  setStatus(iiifStatus, teiFacsimile.active ? "" : "error", teiFacsimile.failed() || message);
  if (!teiFacsimile.active) toggleSource(true);
});

attachSplit({ workspace: $("workspace"), splitter: $("splitter"), hide: $("facs-hide"), show: $("facs-show"), storageKey: `${edition.storageKey}:split` });

const stale = (/** @type {string} */ message) => report("error", message);

// The pseudonymous editor (ADR-018). The code becomes part of an xml:id, so
// only a short NCName-safe code is accepted; the hint asks for no real name.
// An edition without an editor record asks for no code and records no work.
const PSEUDONYM = /^[A-Za-z][A-Za-z0-9_-]{0,15}$/;
const recording = !!edition.editorRecord;
let pseudonym = recording && PSEUDONYM.test(remembered("pseudonym") ?? "") ? /** @type {string} */ (remembered("pseudonym")) : "";
/** Whether the person chose to work without a code; it holds for the session of this tab. */
const DECLINED = `${edition.storageKey}:pseudonym-declined`;
let declined = (() => {
  if (!recording) return true;
  try {
    return sessionStorage.getItem(DECLINED) === "1";
  } catch {
    return false;
  }
})();

/** The header shows a code once there is one, or that the person works without one, quietly, as the way to change it. */
function showPseudonym() {
  const label = pseudonym || (declined ? "Ohne Kürzel" : "");
  $("editor-button").hidden = !recording || !label;
  $("editor-label").textContent = label;
  $("editor-button").setAttribute("aria-label", pseudonym ? `Kürzel ${pseudonym}` : label);
  $("editor-button").dataset.tip = pseudonym
    ? "Kürzel ändern\nSteht in jeder Datei, die du speicherst"
    : "Kürzel setzen\nGespeicherte Dateien nennen bisher keine Bearbeitung";
}
showPseudonym();

/**
 * Asks for the code in its dialog. For a save or an acceptance the dialog also
 * offers to go on without one, and its primary goes on with what the person
 * started. Resolves to "set", "without" or "" when it was cancelled.
 * @param {"save" | "accept" | "change"} purpose
 * @returns {Promise<string>}
 */
function askPseudonym(purpose) {
  const dialog = /** @type {HTMLDialogElement} */ ($("editor-dialog"));
  if (dialog.open) return Promise.resolve("");
  const going = purpose === "save" ? "speichern" : purpose === "accept" ? "abnehmen" : "";
  $("editor-without").hidden = !going;
  $("editor-without").textContent = `Ohne Kürzel ${going}`;
  $("editor-set").textContent = going ? `Übernehmen und ${going}` : "Übernehmen";
  $("editor-code").value = pseudonym;
  $("editor-error").textContent = "";
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise((resolve) => dialog.addEventListener("close", () => resolve(dialog.returnValue), { once: true }));
}

/**
 * Whether a save or an acceptance goes on: at once with a code or once the
 * person declined one, else after the question. A cancelled question changes nothing.
 * @param {"save" | "accept"} purpose
 */
async function codeSettled(purpose) {
  if (pseudonym || declined) return true;
  return (await askPseudonym(purpose)) !== "";
}

$("editor-button").addEventListener("click", () => askPseudonym("change"));
// Enter in the field takes the code; the first button of the form, which implicit submission would press, cancels.
$("editor-code").addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  /** @type {HTMLFormElement} */ ($("editor-form")).requestSubmit($("editor-set"));
});
$("editor-form").addEventListener("submit", (/** @type {SubmitEvent} */ e) => {
  const choice = /** @type {HTMLButtonElement | null} */ (e.submitter)?.value;
  if (choice === "without") {
    declined = true;
    try {
      sessionStorage.setItem(DECLINED, "1");
    } catch {
      // Not kept; the choice holds while the page stays open.
    }
    showPseudonym();
    return;
  }
  if (choice !== "set") return;
  const code = $("editor-code").value.trim();
  if (!PSEUDONYM.test(code)) {
    e.preventDefault();
    $("editor-error").textContent = "Bitte ein Kürzel aus Buchstaben und Ziffern, höchstens 16 Zeichen, beginnend mit einem Buchstaben.";
    return;
  }
  pseudonym = code;
  remember("pseudonym", code);
  showPseudonym();
});

/**
 * Edits that declare the pseudonymous editor and record today's work, none
 * without a code. Both or neither: a record pointing to an undeclared editor
 * is not written.
 * @returns {import("./state.js").Edits}
 */
function workRecordEdits(/** @type {string} */ text) {
  if (!pseudonym) return { edits: [], reason: "" };
  const { id, xml, note } = edition.editorRecord;
  const declared = declarationEdits(text, [{ id: id(pseudonym), xml: xml(pseudonym) }]);
  const work = workChangeEdits(text, { date: localDate(), who: id(pseudonym), note });
  const reason = declared.reason || work.reason;
  if (reason) return { edits: [], reason };
  return { edits: [...declared.edits, ...work.edits].sort((a, b) => a.from - b.from), reason: "" };
}

const XML_NS = "http://www.w3.org/XML/1998/namespace";
const TEI_NS = "http://www.tei-c.org/ns/1.0";

/**
 * What a reader that did not plan the programmatic edits finds in a text: the
 * parser of the browser where it accepts the text, else the scanner with
 * decoded values, so a check does not depend on the person's text being
 * well-formed.
 * @param {string} text
 * @returns {import("./state.js").Facts}
 */
function factsOf(text) {
  const { doc } = parseXml(text);
  if (!doc) return scannedFacts(text);
  /** @type {Map<string, number>} */
  const ids = new Map();
  for (const el of doc.getElementsByTagName("*")) {
    const id = el.getAttributeNS(XML_NS, "id");
    if (id !== null) ids.set(id, (ids.get(id) ?? 0) + 1);
  }
  const header = doc.getElementsByTagNameNS(TEI_NS, "teiHeader")[0];
  const desc = header ? [...header.children].find((el) => el.localName === "revisionDesc" && el.namespaceURI === TEI_NS) : null;
  return { wellFormed: true, ids, status: desc?.getAttribute("status") ?? "" };
}

/**
 * Plans programmatic edits on the current state, without applying them, and
 * checks the planned text.
 * @param {{ from: number, to: number, insert: string }[]} edits
 * @param {{ wasWellFormed: boolean, pointers?: string[], status?: string }} expected
 * @param {any[]} [effects] state effects the transaction carries
 * @returns {{ plan: ReturnType<typeof editor.plan>, problem: string }} the plan and why it must not be applied, or ""
 */
function checkedPlan(edits, expected, effects = []) {
  const plan = editor.plan([...edits].sort((a, b) => a.from - b.from), effects);
  return { plan, problem: writeProblem(factsOf(plan.text), expected) };
}

/**
 * Applies programmatic edits as one undo step only when the planned text
 * passes the check; otherwise nothing is applied.
 * @param {{ from: number, to: number, insert: string }[]} edits
 * @param {{ wasWellFormed: boolean, pointers?: string[], status?: string }} expected
 * @param {any[]} [effects] state effects the transaction carries, such as the proposal it decides
 * @returns {string} why nothing was applied, or ""
 */
function applyChecked(edits, expected, effects = []) {
  const { plan, problem } = checkedPlan(edits, expected, effects);
  if (!problem) plan.apply();
  return problem;
}

/**
 * Whether the last save could not write the withdrawal of an acceptance, so
 * the file keeps it; the working state shows this until a save writes the
 * withdrawal, an acceptance is given or another document is opened.
 */
let withdrawalRefused = false;

const files = createFiles({
  editor,
  fallbackName: "dokument.tei.xml",
  report,
  readOnly: reading,
  onOpened: documentOpened,
  // The first save that records work asks for the code; the click in the dialog carries on to the file picker.
  confirmSave: (edited) => (edited ? codeSettled("save") : Promise.resolve(true)),
  // A text that claims an acceptance and is not the text accepted is saved
  // as in progress, so the file never claims an acceptance of a text nobody
  // accepted. What could not be written is named, and the confirmation then
  // reads as an error. Every note says what was the case when the text was
  // saved, in the past tense, so it stays true when a later save of the same
  // text repeats it or the state of the saved text is added after it.
  planSave(edited) {
    const known = guardWellFormed();
    const wasWellFormed = known.wellFormed;
    const text = editor.docText();
    const notes = [];
    let complete = true;
    /** Whether a note names something the person need not act on, so the confirmation is no error. */
    let notice = false;
    /** The edits that passed their check so far, and the plan of the text with them. */
    let edits = /** @type {{ from: number, to: number, insert: string }[]} */ ([]);
    let plan = editor.plan([]);
    if (edited && editor.text !== acceptedText) {
      const withdrawal = withdrawalEdits(text);
      // Checked on its own first, so a failure of the record cannot keep a false acceptance, nor the reverse drop the record.
      const checked = withdrawal.edits.length ? checkedPlan(withdrawal.edits, { wasWellFormed, status: "draft" }) : null;
      const reason = checked ? checked.problem : docStatus === "approved" ? withdrawal.reason : "";
      // An acceptance this editor neither gave nor read on opening was typed or pasted, which the person is told.
      const why = acceptedText === null ? "der Text eine Abnahme angab, die in diesem Editor nicht gegeben worden war" : "der Text seit der Abnahme geändert worden war";
      if (checked && !checked.problem) {
        edits = withdrawal.edits;
        plan = checked.plan;
        withdrawalRefused = false;
        notes.push(`Die Abnahme wurde zurückgenommen, weil ${why}.`);
      } else if (reason) {
        complete = false;
        withdrawalRefused = true;
        notes.push(`Die Abnahme ließ sich nicht zurücknehmen, obwohl ${why}: ${reason}. Der Text wurde daher weiter als abgenommen gespeichert.`);
      }
    }
    // The editor's pseudonym and today's work go into the file it is saved to.
    const record = edited ? workRecordEdits(text) : { edits: [], reason: "" };
    // Only the parser counts every identifier of a text; the scanner stops at
    // the first construct it cannot read, so on a text the parser refuses the
    // record waits for a save of a well-formed text, and nothing is wrong.
    if (record.edits.length && !wasWellFormed) {
      notice = true;
      const why = !known.byBrowser
        ? "der Text beim Speichern nicht wohlgeformt war"
        : `der Text beim Speichern nicht als wohlgeformt bestätigt war: Der Parser des Browsers las ihn als nicht wohlgeformt, und die Prüfung der Wohlgeformtheit ${known.ended ? "war für ihn ohne Ergebnis geblieben" : "hatte für ihn noch kein Ergebnis"}`;
      notes.push(`Die Bearbeitung als ${pseudonym} wurde nicht vermerkt, weil ${why}. Der Eintrag wird mit dem nächsten Speichern eines wohlgeformten Textes geschrieben.`);
    } else if (record.edits.length) {
      const id = edition.editorRecord.id(pseudonym);
      const checked = checkedPlan([...edits, ...record.edits], { wasWellFormed, pointers: [id], status: edits.length ? "draft" : undefined });
      if (checked.problem) {
        complete = false;
        notes.push(`Die Bearbeitung als ${pseudonym} wurde nicht vermerkt, weil der Eintrag mit dem Verweis auf ${id} die Prüfung vor dem Schreiben nicht bestand: ${checked.problem}.`);
      } else {
        edits = [...edits, ...record.edits];
        plan = checked.plan;
        notes.push(`Die Bearbeitung als ${pseudonym} wurde vermerkt.`);
      }
    } else if (record.reason) {
      complete = false;
      notes.push(`Die Bearbeitung als ${pseudonym} wurde nicht vermerkt: ${record.reason}.`);
    }
    const references = referenceCheck.problems.length;
    if (references) notes.push(references === 1 ? "Beim Speichern war ein Referenzbefund offen." : `Beim Speichern waren ${references} Referenzbefunde offen.`);
    return {
      text: plan.text,
      note: notes.join(" "),
      complete,
      notice,
      // One undo step takes the edits of the save back; the accepted text stays remembered, so undoing to it restores the acceptance.
      commit() {
        if (!edits.length) return "";
        try {
          plan.apply();
        } catch {
          return "Die Einträge dieses Speicherns wurden in die Datei geschrieben, aber nicht in den Editor übernommen, weil sich der Text währenddessen geändert hatte. Der Text im Editor blieb daher als ungespeichert markiert.";
        }
        // The saved text is checked now; the confirmation waits for that check, so its outcome cannot replace the confirmation.
        check();
        return "";
      },
    };
  },
  // The confirmation names the state the file was saved in (ADR-008). The
  // open spots of the saved text are counted in the worker, so the
  // confirmation waits for that answer, at most for its time limit.
  async stateNote(saved) {
    // The state belongs to the saved text; a text edited while the file was written or the patterns ran is another one.
    if (editor.text !== saved) return "";
    await check();
    if (editor.text !== saved) return "";
    const facts = updateDocState();
    return `Stand: ${facts.label}${facts.detail ? `, ${facts.detail}` : ""}.`;
  },
  // A save writes the file the picker returns, so no entry of the list speaks of the saved text. Where that file
  // has the name of the entry's file it may be that file, so the answer for the text it held is dropped and the entry shows the index.
  onSaved(overwrote) {
    if (overwrote) fileAnswers.delete(overwrote);
    showMeta();
  },
  // A report about a text the editor no longer holds is never held, also not when an undo returns to that text.
  holdStatus: (text) => {
    heldFor = editor.text === text ? text : null;
    // Git conflict markers hold for the saved text as well, so the report of its save names them, as part of its message.
    const conflicts = heldFor === null ? [] : conflictMarkers(text);
    return conflicts.length ? conflictNote(conflicts[0].line) : "";
  },
  statusMark: () => statusShown,
});

/** The registry entry a mark or proposal belongs to, by its element and fixed values. @param {string} element @param {Record<string, string>} [attrs] */
const entryOf = (element, attrs = {}) => entryFor(actions, element, attrs);
/** The registry entry of a mark in the text view. @param {import("./textview.js").Mark} mark */
const entryOfMark = (mark) => entryOf(mark.name, attributesOf(`<${mark.name}${mark.attrs}>`));

/**
 * The tags an action writes around a selection, or null with the reason in
 * the status area, so nothing half-written appears: a value XML cannot hold.
 * A preview asks `quiet`, since it writes nothing and must not report as if
 * it had tried.
 * @param {import("./actions.js").LoadedAction} action @param {Record<string, string>} attrs @param {boolean} [quiet]
 */
function tagsOf(action, attrs, quiet = false) {
  try {
    return tags(action, attrs);
  } catch (err) {
    if (!quiet) report("error", `Nicht ausgezeichnet: ${err instanceof Error ? err.message : err}.`);
    return null;
  }
}

/** What the value editors read beyond their rule: the registers and lookups of the edition, the document and its date. */
const sources = {
  registers: edition.registers,
  authorities: edition.authorities,
  fold,
  searchText: edition.searchText,
  docText: () => editor.docText(),
  documentDate: () => edition.documentDate(editor.docText(), { parseDate }),
};

/** The reason the schema refuses a value of an action's attribute, or "". @param {import("./actions.js").LoadedAction} action @param {string} name @param {string} value */
const schemaCheck = (action, name, value) => reader?.field(action.element, name)?.check(value) ?? "";
/** Why values from outside the dialog cannot be written by an action, or "", by the rules of the dialog. @param {import("./actions.js").LoadedAction} action @param {Record<string, string>} attrs */
const valuesCheck = (action, attrs) => valuesProblem(action, attrs, sources, (name, value) => schemaCheck(action, name, value));

const openMarkDialog = createMarkDialog({
  editor,
  sources,
  check: schemaCheck,
  tagsOf,
  onStale: stale,
});

const menu = createActionMenu({
  editor,
  lineBreak: edition.textView.lineBreak,
  // The action that resolves the open spot the selection is, known without asking the patterns.
  spotAction() {
    if (spotState() !== "ok") return null;
    const { from, to } = editor.selection();
    const spot = openSpotsIn(editor.state).find((s) => s.from === from && s.to === to);
    const id = openWork.find((d) => d.key === spot?.key)?.action;
    return id && offered(actions, mode).some((a) => a.id === id) ? id : null;
  },
  onDialog: (action, sel) => openMarkDialog(sel, action),
  onNext: nextOpenSpot,
  // The marker and suggestion patterns of the registry run in the pattern worker under its time limit.
  async match(text, list) {
    const ids = new Set(list.map((a) => a.id));
    const r = await patterns.request({ kind: "match", text, actions: actionsData.filter((a) => ids.has(a.id)) }, { limit: LIMITS.patterns });
    return r.ok ? { ok: true, ...r.value } : { ok: false, reason: whyUnchecked(patternCheck(r), r) };
  },
  // A selection that cannot be annotated endangers nothing, so the tone is neutral.
  report: (message) => report("", message),
  markupNote: () =>
    mode === "text" && crossesCell(editor.docText(), editor.selection().from, editor.selection().to, textViewConfig)
      ? CELL_SELECTION
      : mode === "text"
      ? "Die Auswahl reicht über einen Absatz oder eine Auszeichnung hinaus. Bitte innerhalb eines Absatzes und außerhalb bestehender Auszeichnungen markieren."
      : "Die Markierung enthält Markup. Nur Text und Zeilenumbrüche markieren.",
});
menu.setActions(offered(actions, mode));
editorReady = true;

/**
 * The open spots a document of the list counts: those in its text, without
 * the pending proposals, which no file holds. Null when the check ended
 * without a result, "checking" while it runs.
 * @returns {number | null | "checking"}
 */
function spotsInText() {
  const state = spotState();
  return state === "unchecked" ? null : state === "running" ? "checking" : openSpotsIn(editor.state).length;
}

/** Records the answers of the checks that hold for the text the file of a document of the list holds; an answer for an edited text is none for the file. */
function rememberFileAnswer() {
  const path = files.path;
  if (!path) return;
  const text = files.savedText;
  let answer = fileAnswers.get(path);
  if (answer?.text !== text) fileAnswers.set(path, (answer = { text }));
  if (editor.text !== text) return;
  const open = spotsInText();
  if (open !== "checking") answer.open = open;
  if (statusOf.text === text) answer.status = statusOf.status;
}

createDocumentList({
  index: edition.documents,
  collections: edition.collections,
  titleParts: edition.titleParts,
  current: () => ({ path: files.path, open: spotsInText(), status: statusRead ? docStatus : null, ready: updateDocState().state === "ready" }),
  answered: (path) => {
    const answer = fileAnswers.get(path);
    return answer ? { open: answer.open, status: answer.status } : null;
  },
  async choose(path) {
    if (await files.mayDiscard()) files.load(path);
  },
});

/**
 * What the two checks of the text say. They answer apart, and one button shows
 * them: what stands in the way first, since a text that is not well-formed
 * cannot be validated.
 * @typedef {{ state: "ok" | "error" | "unchecked" | "stale" | "busy", label: string }} Facet
 * @type {{ wf: Facet, valid: Facet }}
 */
const facets = { wf: { state: "busy", label: "" }, valid: { state: "stale", label: "" } };

/** @param {"wf" | "valid"} check @param {Facet["state"]} state @param {string} label */
function setCheck(check, state, label) {
  facets[check] = { state, label };
  $(`${check}-label`).textContent = label;
  const { wf, valid } = facets;
  const shown = wf.state === "ok" ? valid : wf;
  const { words, tip } = checkWords(wf, valid);
  checkButton.dataset.state = shown.state;
  checkButton.toggleAttribute("data-was-checked", wf.state === "ok" && valid.state === "stale" && !!validation);
  // A running validation keeps its button, unless an edit meanwhile left an error to go to.
  checkButton.disabled = validating > 0 && wf.state === "ok";
  if ($("check-label").textContent !== words) $("check-label").textContent = words;
  checkButton.dataset.tip = tip;
  // Not checked has a mark of its own shape, so an icon alone does not show it as an error.
  const icon = shown.state === "ok" ? "#i-ok" : shown.state === "error" ? "#i-error" : shown.state === "unchecked" ? "#i-unchecked" : "#i-validate";
  checkButton.querySelector("use").setAttribute("href", icon);
}

/**
 * The label of the check button and its tooltip, which begins with the label
 * because a narrow toolbar may cut it.
 * @param {Facet} wf @param {Facet} valid
 */
function checkWords(wf, valid) {
  if (wf.state === "busy") return { words: wf.label, tip: `${wf.label}\nWohlgeformtheit` };
  if (wf.state === "unchecked") return { words: wf.label, tip: `${wf.label}\nErneut versuchen` };
  if (wf.state !== "ok") return { words: wf.label, tip: `${wf.label}\nZur Stelle springen` };
  if (valid.state === "ok") return { words: "Gültig", tip: "Gültig nach dem Schema\nErneut prüfen" };
  if (valid.state === "busy") return { words: valid.label, tip: `${valid.label}\nSchema` };
  if (valid.state === "stale") {
    return validation
      ? { words: "Neu prüfen", tip: "Neu prüfen gegen das Schema\nSeit der letzten Prüfung geändert" }
      : { words: "Prüfen", tip: "Prüfen gegen das Schema\nWohlgeformt, noch nicht geprüft" };
  }
  return { words: valid.label, tip: `${valid.label}\nErneut prüfen` };
}

/**
 * Shows the open spots beside the title: how many, and in the tooltip of which kinds.
 * @param {Facet["state"]} state @param {string} label @param {string} [count] @param {string} [kinds]
 */
function setOpenWork(state, label, count = "", kinds = "") {
  workButton.dataset.state = state;
  $("work-label").textContent = label;
  $("work-count").textContent = count;
  workButton.dataset.tip = `Nächste offene Stelle\n${kinds || label}`;
  workButton.querySelector("use").setAttribute("href", state === "ok" ? "#i-ok" : state === "unchecked" ? "#i-unchecked" : "#i-task");
}

// Checks

/** The file name is known even when the document cannot be parsed. It is the description of the title for assistive technology, and the tooltip of saving shows it. */
function showMeta() {
  $("doc-meta").textContent = [files.name, edition.name].filter(Boolean).join(" | ");
}

/** Whether the last validation ran on exactly the text in the editor. */
const validated = () => validation !== null && validation.text === editor.text;

/**
 * Asks the check worker about the well-formedness of a text, unless exactly
 * this text is asked or answered.
 * @param {string} text @param {string} [key] empty for a request no newer text may take the place of
 * @returns {Promise<Parsed | null>} null when a newer text took its place before it was sent
 */
function askParser(text, key = "text") {
  if (asking.text === text) return asking.promise;
  const promise = parser.request({ kind: "wellformed", text }, { limit: LIMITS.wellFormed, key }).then((r) => {
    // js/wellformed.js decides from the codes of libxml2 which answers are a limit of the check rather than a fault of the text.
    if (r.ok) return /** @type {Parsed} */ (r.value.state === "unchecked" ? { text, ...r.value, again: false } : { text, ...r.value });
    return r.cause === "superseded" ? null : /** @type {Parsed} */ ({ text, state: "unchecked", why: whyUnchecked("Die Prüfung", r), again: true });
  });
  asking = { text, promise };
  return promise;
}

/**
 * Checks the text in the editor after an edit, in the workers, and shows the
 * outcome when they have answered and the text is still the same. Until then
 * the interface shows the outcome of the earlier text, as during the typing
 * pause, and decides nothing on it.
 * @returns {Promise<void>} settled when the outcome for this text is shown, a
 *   newer text has taken its place, or the time limits have passed
 */
function check() {
  clearTimeout(checkTimer);
  const text = editor.text;
  const spots = checkSpots(editor.docText());
  return Promise.all([checkWellFormed(text, spots), spots]).then(() => {});
}

/** @param {string} text @param {Promise<void>} spots the request for the open spots of the same text */
async function checkWellFormed(text, spots) {
  // A text already read is shown again, as after an undo back to it.
  if (parsed?.text === text) {
    render();
    return;
  }
  const busy = setTimeout(() => {
    if (editor.text !== text || parsed?.text === text) return;
    setCheck("wf", "busy", "Prüfe …");
    updateDocState();
  }, BUSY_AFTER);
  const answer = await askParser(text);
  clearTimeout(busy);
  // Another request for this text, such as the one of opening, answered first; what it showed stays.
  if (!answer || editor.text !== text || parsed?.text === text) return;
  parsed = answer;
  // The open spots usually answer in the same moment; one picture of both is shown, unless the patterns take longer.
  await Promise.race([spots, new Promise((resolve) => setTimeout(resolve, BUSY_AFTER))]);
  if (editor.text === text && parsed === answer) render();
}

/**
 * Whether a step that cannot wait for the worker, the save and the acceptance
 * of a proposal, may take the text in the editor as well-formed: the verdict
 * shown where the worker gave one for exactly this text, else what the parser
 * of the browser reads. That reading guards this step alone. It is never
 * shown, never opens the text view and never makes a document acceptable,
 * since only libxml2 in the worker decides what is shown. The check of this
 * text starts now, without waiting for the typing pause. `ended` says that
 * the worker's check of this text ended without a result, rather than that it
 * has not answered yet.
 * @returns {{ wellFormed: boolean, byBrowser: boolean, ended: boolean }}
 */
function guardWellFormed() {
  check();
  const shown = wellFormedNow();
  if (shown !== null) return { wellFormed: shown, byBrowser: false, ended: false };
  return { wellFormed: !!parseXml(editor.text).doc, byBrowser: true, ended: parsed?.text === editor.text && parsed.state === "unchecked" };
}

/** The message for open spots that were not checked, if that is so for the text in the editor. */
function spotMessages() {
  spotMessageShown = spotState() === "unchecked";
  return spotMessageShown ? [{ message: `Offene Stellen nicht geprüft: ${spotCheck.why} Die Muster stehen unter „Aktionen“.`, line: 0, column: 0 }] : [];
}

/** The notice of opening, for as long as the text is the opened one. @param {string} text */
const noticeMessages = (text) => (openingNotice.text === text ? [{ message: openingNotice.message, line: 0, column: 0 }] : []);

/**
 * Shows what is known about the text in the editor, which `parsed` describes;
 * facts update only while well-formed. A validation result applies to the
 * exact text it ran on: an edit makes it stale, and undoing back to that text
 * brings it back.
 */
function render() {
  const text = editor.text;
  if (parsed?.text !== text) return;
  // What a save reported about this text stays until the text changes or the person asks a check again.
  const showStatus = (/** @type {Parameters<typeof showMessages>} */ ...args) => {
    if (heldFor !== text) showMessages(...args);
  };
  const known = parsed;
  if (referenceCheck.text !== text) referenceCheck = { text, problems: known.state === "ok" ? referenceProblems(text) : [] };
  // A running validation keeps its button.
  if (!validating) {
    if (validation && validated()) {
      const count = validation.problems.length;
      setCheck("valid", count ? "error" : "ok", count ? `${count} Schemafehler` : "TEI-konform");
    } else {
      setCheck("valid", "stale", validation ? "Neu validieren" : "Validieren");
    }
  }
  updateOpenWork();
  showMeta();
  const conflicts = conflictMarkers(text);
  if (conflicts.length) {
    checked = { text, wellFormed: false };
    showConflicts(conflicts);
    updateDocState();
    updateViewSwitch();
    return;
  }
  if (known.state === "unchecked") {
    // Not checked is neither well-formed nor malformed: no error is marked in the text.
    checked = { text, wellFormed: null };
    xmlError = null;
    setCheck("wf", "unchecked", "Nicht geprüft");
    const again = known.again ? " Die nächste Änderung oder ein Klick auf „Nicht geprüft“ prüft erneut." : "";
    showStatus([
      ...noticeMessages(text),
      { message: `Wohlgeformtheit nicht geprüft: ${known.why} Der Text gilt weder als wohlgeformt noch als fehlerhaft.${again}`, line: 0, column: 0 },
      ...spotMessages(),
    ]);
    editor.setProblems([]);
    updateDocState();
    updateViewSwitch();
    return;
  }
  if (known.state === "error") {
    const { error } = known;
    checked = { text, wellFormed: false };
    xmlError = error;
    setCheck("wf", "error", error.line ? `Fehler Zeile ${error.line}` : "Nicht wohlgeformt");
    const problem = { message: `Nicht wohlgeformt: ${error.message}`, line: error.line, column: error.column };
    showStatus([...noticeMessages(text), problem, ...spotMessages()]);
    editor.setProblems([problem]);
    updateDocState();
    updateViewSwitch();
    return;
  }
  checked = { text, wellFormed: true };
  xmlError = null;
  setCheck("wf", "ok", "Wohlgeformt");
  const schemaProblems = validated() ? validation?.problems ?? [] : [];
  const references = labelReferenceProblems(referenceCheck.problems, openingReferenceProblems);
  const problems = [...references.filter((problem) => !problem.inherited), ...schemaProblems, ...references.filter((problem) => problem.inherited)];
  showStatus([...noticeMessages(text), ...problems, ...spotMessages()], validated() && !schemaProblems.length ? validSummary : "");
  editor.setProblems(problems);
  $("doc-title").textContent = edition.titleParts(known.facts.title).title || files.name;
  docStatus = known.facts.status;
  statusRead = true;
  statusOf = { text, status: known.facts.status };
  showFacsimile(known.facts);
  teiFacsimile.refresh(text);
  updateDocState();
  updateViewSwitch();
}

/**
 * Lists messages below the editor; each one with a position jumps there.
 * @param {{ message: string, line: number, column: number }[]} items
 * @param {string} [summary]
 */
function showMessages(items, summary = "") {
  writeStatus(() => listMessages(items, summary));
}

/** @param {{ message: string, line: number, column: number }[]} items @param {string} summary */
function listMessages(items, summary) {
  xmlStatus.replaceChildren();
  xmlStatus.dataset.state = items.length ? "error" : summary ? "ok" : "";
  if (summary) xmlStatus.append(Object.assign(document.createElement("p"), { textContent: summary }));
  if (!items.length) return;
  const list = document.createElement("ul");
  for (const item of items.slice(0, 20)) {
    const li = document.createElement("li");
    if (item.line) {
      const b = Object.assign(document.createElement("button"), { type: "button", className: "link", textContent: `Zeile ${item.line}` });
      b.addEventListener("click", () => {
        // Line numbers belong to the source, so the jump shows it.
        if (mode === "text") setView("xml");
        editor.jumpTo(item.line, item.column);
      });
      li.append(b, ` ${item.message}`);
    } else {
      li.textContent = item.message;
    }
    list.append(li);
  }
  if (items.length > 20) list.append(Object.assign(document.createElement("li"), { textContent: `… und ${items.length - 20} weitere` }));
  xmlStatus.append(list);
}

const CONFLICT_PARTS = {
  start: "Beginn eines Git-Konflikts, darunter die eigene Fassung",
  middle: "Trennlinie, darunter die andere Fassung",
  end: "Ende des Git-Konflikts",
};

/**
 * Git conflict markers make the document malformed, but the parser would name
 * them as a cryptic syntax error, so they are explained as two versions instead.
 * @param {{ line: number, kind: "start" | "middle" | "end" }[]} conflicts
 */
function showConflicts(conflicts) {
  const first = conflicts[0].line;
  xmlError = { message: "Git-Konflikt", line: first, column: 1 };
  setCheck("wf", "error", `Git-Konflikt Zeile ${first}`);
  const problems = conflicts.map((c) => ({ message: CONFLICT_PARTS[c.kind], line: c.line, column: 1 }));
  // The report of a save of this text stays and already names the conflict.
  if (heldFor !== editor.text) showMessages(problems, conflictNote(first));
  editor.setProblems(problems);
}

/** @param {number} first the line of the first conflict marker */
const conflictNote = (first) =>
  `Git-Konflikt ab Zeile ${first}: Die Datei enthält hier zwei Fassungen derselben Stelle. Eine Fassung behalten oder beide zusammenführen, dann die Markierungszeilen löschen.`;

checkButton.addEventListener("click", async () => {
  if (facets.wf.state === "ok") {
    runValidation();
    return;
  }
  heldFor = null;
  // A check that ended without a result is asked again; a result is shown again.
  if (parsed?.text === editor.text && parsed.state === "unchecked") {
    parsed = null;
    asking = { text: null, promise: Promise.resolve(null) };
    setCheck("wf", "busy", "Prüfe …");
  }
  await check();
  if (wellFormedNow() === false && xmlError?.line) editor.jumpTo(xmlError.line, xmlError.column);
});

/**
 * Validates the text against the schema of the source and records the result with the exact
 * text it ran on, so render can show it for as long as the text is that.
 * @returns {Promise<boolean>} whether the editor text is now known to be valid
 */
async function runValidation() {
  heldFor = null;
  validating++;
  setCheck("valid", "busy", "Prüfe …");
  try {
    // Only a text known to be well-formed is validated.
    await check();
    if (wellFormedNow() !== true) {
      setCheck("valid", "error", "Nicht prüfbar");
      return false;
    }
    const text = editor.text;
    const openedAt = opened;
    const started = performance.now();
    const schema = await schemaReady;
    const r = await validator.validate(text, schema.url);
    if (!r.ok) {
      // Not validated is not invalid: the document keeps counting as not validated.
      setCheck("valid", "unchecked", "Nicht geprüft");
      // The validation may have waited behind the preparation of the schema in the same worker, each step under its own limit, so the time named is the one that passed.
      const waited = ((performance.now() - started) / 1000).toLocaleString("de-AT", { maximumFractionDigits: 1 });
      const what = `Die Prüfung gegen ${schema.label}`;
      const why = r.cause === "timeout" ? `${what} hat nach ${waited} s nicht geantwortet und wurde beendet.` : whyUnchecked(what, r);
      showMessages([{ message: `Nicht validiert: ${why} Das Dokument gilt als nicht validiert.`, line: 0, column: 0 }]);
      return false;
    }
    // A result for a document opened meanwhile would only coincide by text.
    if (openedAt === opened) validation = { text, problems: r.value };
  } catch (err) {
    setCheck("valid", "error", "Prüfung fehlgeschlagen");
    showMessages([{ message: err instanceof Error ? err.message : String(err), line: 0, column: 0 }]);
    return false;
  } finally {
    validating--;
    checkButton.disabled = validating > 0 && facets.wf.state === "ok";
  }
  // Shows the result where the text is still the one validated; another text is checked first.
  check();
  return validated() && !validation?.problems.length;
}

// Working state and acceptance. Saving stays possible in every state (ADR-008).

function updateDocState() {
  // Every answer of a check passes here; the list of documents is built after the files.
  if (editorReady) rememberFileAnswer();
  // A text that claims an acceptance and is not exactly the text accepted counts as changed since, as after an undo past a withdrawal.
  const changedSinceAcceptance = docStatus === "approved" && editor.text !== acceptedText;
  // A check that runs is named as running, and a check that ended without a result as not checked; neither has a count.
  const spots = spotState();
  const text = editor.text;
  const facts = workingState({
    wellFormed: checked.text === text ? checked.wellFormed : parsed?.text === text && parsed.state === "unchecked" ? null : "checking",
    valid: validated() && !validation?.problems.length,
    open: spots === "ok" ? currentSpots().length + referenceCheck.problems.filter((problem) => problem.severity === "error").length : spots === "running" ? "checking" : null,
    status: docStatus,
    // The opened file, unedited, keeps the state it records while its first check runs.
    recorded: text === openedState.text && parsed?.text !== text ? openedState.status : "",
    changedSinceAcceptance,
    // Saving would keep the acceptance, or a save already kept it, so the state shows what the file says.
    withdrawalBlocked: changedSinceAcceptance && (withdrawalRefused || !!withdrawalEdits(editor.docText()).reason),
  });
  $("doc-state").dataset.state = facts.state;
  $("doc-state-label").textContent = facts.label;
  $("doc-state-detail").textContent = facts.detail;
  $("accept").hidden = facts.state !== "ready";
  return facts;
}

/** Today in the local calendar, so an acceptance after midnight is not dated the day before. */
function localDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Who accepted is left to the editorial rules of S4.
$("accept").addEventListener("click", async () => {
  // An acceptance records its editor, so the first one without a code asks for it.
  if (!(await codeSettled("accept"))) return;
  // The pending check runs first: an edit inside the debounce interval must
  // not be accepted on the strength of a validation of the earlier text.
  await check();
  const before = updateDocState();
  if (before.state !== "ready") {
    report("error", `Nicht abgenommen: ${before.label}${before.detail ? `, ${before.detail}` : ""}.`);
    return;
  }
  const text = editor.docText();
  const who = pseudonym ? edition.editorRecord.id(pseudonym) : undefined;
  const { edits, reason } = acceptanceEdits(text, { date: localDate(), note: `Abgenommen im ${edition.product}.`, who });
  if (!edits.length) {
    report("error", `Nicht abgenommen: ${reason || "Die Abnahme hat im teiHeader keinen Platz"}.`);
    return;
  }
  // The record names its editor, so the editor is declared in the same step.
  const declared = who ? declarationEdits(text, [{ id: who, xml: edition.editorRecord.xml(pseudonym) }]) : { edits: [], reason: "" };
  if (declared.reason) {
    report("error", `Nicht abgenommen: Der Eintrag der Abnahme verweist auf ${who}, das sich nicht eintragen lässt: ${declared.reason}.`);
    return;
  }
  // One transaction, so one undo takes the whole acceptance back, and only once a parser confirms it.
  const problem = applyChecked([...edits, ...declared.edits], { wasWellFormed: true, pointers: who ? [who] : [], status: "approved" });
  if (problem) {
    report("error", `Nicht abgenommen: Der Eintrag der Abnahme besteht die Prüfung vor dem Schreiben nicht, ${problem}. Der Text ist unverändert.`);
    return;
  }
  check();
  acceptedText = editor.text;
  withdrawalRefused = false;
  updateDocState();
  report("ok", "Abgenommen. Speichern hält die Abnahme in der Datei fest.");
  // Only the header changed; validating again shows the accepted text as valid.
  if (await runValidation()) report("ok", `Abgenommen und gültig gegen ${(await schemaReady).label}. Speichern hält die Abnahme in der Datei fest.`);
  else report("error", "Abgenommen, aber der Text mit der Abnahme ist nicht gültig. Strg+Z nimmt die Abnahme zurück; die Fehler stehen unten.");
});

// Open work: what the detectors find, worked through with F8.

function updateOpenWork() {
  const state = spotState();
  if (state === "unchecked") {
    setOpenWork("unchecked", "Offene Stellen nicht geprüft");
    return;
  }
  if (state === "running") {
    setOpenWork("busy", "Offene Stellen werden geprüft");
    return;
  }
  const spots = currentSpots();
  if (!spots.length) {
    setOpenWork("ok", "Keine offenen Stellen");
    return;
  }
  const kinds = [...openWork, { key: "proposal", label: "KI-Vorschlag" }]
    .map(({ key, label }) => ({ label, count: spots.filter((s) => s.key === key).length }))
    .filter((k) => k.count)
    .map((k) => `${k.label} ${k.count}`);
  setOpenWork("stale", spots.length === 1 ? "1 offene Stelle" : `${spots.length} offene Stellen`, String(spots.length), kinds.join(", "));
}

/** What the menu says for a kind of open work without a usable action. @param {import("./state.js").Detector | undefined} kind */
function openRuleNote(kind) {
  const action = actions.find((a) => a.resolves?.kind === kind?.key);
  if (action?.refused) return `${kind?.label}: Die Aktion ${action.label} ist nicht geladen. ${action.refused} F8 springt weiter.`;
  if (action && !action.enabled) return `${kind?.label}: Die Aktion ${action.label} ist unter „Aktionen“ ausgeschaltet. F8 springt weiter.`;
  if (action && !action.views.includes(mode)) return `${kind?.label}: Die Aktion ${action.label} steht in dieser Ansicht nicht zur Verfügung. F8 springt weiter.`;
  return `${kind?.label}: Die Kodierungsregel ist noch offen, daher gibt es hier noch keine Aktion. F8 springt weiter.`;
}

/**
 * Selects the next open spot after the caret, wrapping around, and offers its
 * action; a kind without one is named in the menu instead.
 */
function nextOpenSpot() {
  // The spots of exactly this text are needed to go to one; a check that runs is waited for.
  if (spotState() !== "ok") {
    const text = editor.docText();
    check().then(() => {
      if (spotState() === "ok") goToNextSpot();
      else if (spotState() === "unchecked") report("error", `Offene Stellen nicht geprüft: ${spotCheck.why} Die Muster stehen unter „Aktionen“.`);
      // The text changed while its spots were checked; the next F8 asks for the text then.
      else if (editor.docText() !== text) report("", "Die offenen Stellen werden noch geprüft, weil sich der Text geändert hat. F8 springt danach weiter.");
    });
    return true;
  }
  return goToNextSpot();
}

function goToNextSpot() {
  const spots = currentSpots();
  if (!spots.length) {
    report("ok", "Keine offenen Stellen mehr.");
    return true;
  }
  const { from } = editor.selection();
  const next = spots.find((s) => s.from > from) ?? spots[0];
  editor.select(next.from, next.to);
  const kind = openWork.find((d) => d.key === next.key);
  if (next.key === "proposal") {
    const p = review.pending().find((x) => x.from === next.from);
    if (p) review.open(p, true);
    return true;
  }
  if (next.key === "unlinked") {
    // A missing value is given through the card of the mark, which the text
    // view opens; the XML view names the way there.
    const mark = tv?.markAt(editor.state, next.from) ?? null;
    if (mark && mode === "text") card.openWithFocus(mark);
    else menu.open(true, `${kind?.label}: In der Textansicht öffnet F8 hier die Karte, über die sich die fehlende Angabe ergänzen lässt.`);
    return true;
  }
  const usable = kind?.action && offered(actions, mode).some((a) => a.id === kind.action);
  menu.open(true, usable ? "" : openRuleNote(kind));
  return true;
}

workButton.addEventListener("click", nextOpenSpot);
document.addEventListener("keydown", (e) => {
  if (e.key === "F8" && !reading && !e.defaultPrevented && !document.querySelector("dialog[open]") && !("empty" in document.body.dataset)) {
    e.preventDefault();
    nextOpenSpot();
  }
});

// The text view: the same document with the markup hidden (js/textview.js).

const card = createMarkCard({
  editor,
  markAt: (pos) => tv?.markAt(editor.state, pos) ?? null,
  outerOf: (mark) => tv?.outerMark(editor.state, mark) ?? null,
  titleOf: (mark) => entryOfMark(mark)?.label ?? markName(edition.textView, mark.name),
  describe: (mark) =>
    describeMark(mark, entryOfMark(mark), {
      fallbackTitle: markName(edition.textView, mark.name),
      identify: (field, value) => identify(field, value, sources),
    }),
  onChange(mark) {
    const action = entryOfMark(mark);
    if (!action) return;
    const tag = editor.slice(mark.openFrom, mark.openTo);
    const sel = { from: mark.openTo, to: mark.closeFrom, text: editor.slice(mark.openTo, mark.closeFrom) };
    /** Sets attributes on the opening tag, if it is still where it was. @param {Record<string, string | null>} changes */
    const change = (changes) => {
      if (editor.slice(mark.openFrom, mark.openTo) !== tag) {
        stale("Die Auszeichnung hat sich verändert; bitte erneut öffnen.");
        return;
      }
      const next = withAttributes(tag, changes);
      if (next.tag === null) {
        report("error", `Nicht geändert: ${next.reason}.`);
        return;
      }
      editor.replace(mark.openFrom, mark.openTo, next.tag);
    };
    openMarkDialog(sel, action, { current: attributesOf(tag), apply: change });
  },
});

// Proposals of an outside producer, decided one by one (ADR-016).

const review = createReview({
  editor,
  documentId: () => {
    const { doc } = parseXml(editor.text);
    return doc && edition.review ? edition.review.documentId(documentFacts(doc).idnos) : "";
  },
  actions: () => actions.filter((a) => !a.refused),
  lineBreak: edition.textView.lineBreak,
  values: valuesCheck,
  async describe(p) {
    // A proposal is described as the card describes the mark it would write.
    const facts = await describeMark({ name: p.element, attrs: Object.entries(p.attributes).map(([n, v]) => ` ${n}="${v}"`).join(""), openFrom: 0, openTo: 0, closeFrom: 0, closeTo: 0 }, entryOf(p.element, p.attributes), {
      fallbackTitle: markName(edition.textView, p.element),
      identify: (field, value) => identify(field, value, sources),
    });
    // Every value the acceptance would write is shown, also one the entry's rules do not describe.
    const entry = entryOf(p.element, p.attributes);
    const described = new Set([...(entry?.fields.map((f) => f.name) ?? []), ...Object.keys(entry?.fixed ?? {})]);
    const extra = Object.entries(p.attributes).filter(([n]) => !described.has(n)).map(([n, v]) => `@${n}: ${v}`);
    // One value stands alone, as on the card of a mark.
    const lines = facts.lines.length === 1 && !extra.length ? [facts.lines[0].value] : [...facts.lines.map((l) => `${l.label}: ${l.value}`), ...extra];
    return { title: facts.title, detail: lines.join(" | "), unlinked: facts.unlinked };
  },
  accept(p) {
    // What is known about the text now decides how strictly the edit is checked before it is written.
    const known = guardWellFormed();
    const action = entryOf(p.element, p.attributes);
    const text = editor.docText();
    if (!action || text.slice(p.from, p.to) !== p.text) return "Der Vorschlag passt nicht mehr zum Text und wurde nicht übernommen.";
    // Checked again on acceptance: the registry or a register of the document may have changed since loading.
    const refused = valuesCheck(action, p.attributes);
    if (refused) return `Der Vorschlag ist nicht übernommen: ${refused}.`;
    const { producer, reviewer } = edition.review;
    // Markup whose @resp points to undeclared roles is not written at all.
    const declared = declarationEdits(text, [producer, reviewer]);
    if (declared.reason) return `Der Vorschlag ist nicht übernommen, weil sich die Rollen für @resp nicht eintragen lassen: ${declared.reason}.`;
    let written;
    try {
      written = tags(action, { ...p.attributes, resp: `#${producer.id} #${reviewer.id}` });
    } catch (err) {
      return `Der Vorschlag ist nicht übernommen: ${err instanceof Error ? err.message : err}.`;
    }
    // Markup and declarations in one transaction, so one undo takes both back, and only once the roles it points to pass the check.
    // The transaction names the proposal it decides, so exactly that one is withdrawn.
    const problem = applyChecked([...declared.edits, ...wrapChanges(p.from, p.to, written)], { wasWellFormed: known.wellFormed, pointers: [producer.id, reviewer.id] }, [dropProposal.of(p.id)]);
    if (problem) return `Der Vorschlag ist nicht übernommen: Die Auszeichnung besteht die Prüfung vor dem Schreiben nicht, ${problem}.`;
    check();
    return "";
  },
  change(p) {
    const action = entryOf(p.element, p.attributes);
    if (!action) return;
    // The dialog writes the markup in a transaction that names the proposal, so exactly that one is withdrawn.
    const sel = { from: p.from, to: p.to, text: p.text, effects: [dropProposal.of(p.id)] };
    editor.select(p.from, p.to);
    // A reference the proposal names stands in the dialog to be confirmed; dates are read afresh from the text.
    const current = p.attributes.ref ? { ref: p.attributes.ref } : null;
    openMarkDialog(sel, action, current ? { current, apply: null } : undefined);
  },
  report,
  onDecided() {
    updateOpenWork();
    updateDocState();
  },
  next: () => {
    const p = review.pending().find((x) => x.from >= editor.selection().from) ?? review.pending()[0];
    if (p) {
      editor.select(p.from, p.to);
      review.open(p, true);
    } else report("ok", "Alle Vorschläge sind entschieden. Das Prüfprotokoll lässt sich speichern.");
  },
});

const hooks = {
  // The spots the worker last found, following the edits; the patterns do not run here.
  openWork: (/** @type {string} */ _text, /** @type {import("../vendor/codemirror/codemirror.js").EditorState} */ state) => openSpotsIn(state),
  refresh: (/** @type {import("../vendor/codemirror/codemirror.js").Transaction} */ tr) => tr.effects.some((e) => e.is(setOpenSpots)),
  // The refused edit did not happen, so the explanation is calm, not an error.
  onRefuse: (/** @type {string} */ message) => report("", message),
  // A page divider turns the facsimile to its page.
  onPage: (/** @type {number} */ pos) => viewer.show(pageAtOffset(editor.slice(0, pos + 4), pos + 4)),
  onMarkKey: (/** @type {import("./textview.js").Mark} */ mark) => card.openWithFocus(mark),
};

/** The layout a document opens in: the remembered choice for its kind, else lines where it marks line breaks. */
function layoutFor(/** @type {string} */ text) {
  const kind = hasLineBreaks(text, edition.textView) ? "lb" : "plain";
  const stored = remembered(`layout:${kind}`);
  return stored === "lines" || stored === "flow" ? stored : kind === "lb" ? "lines" : "flow";
}

/**
 * Switches between XML and text on the same state; text, selection and undo
 * history stay. Only a document known to be well-formed enters the text view.
 * @param {"xml" | "text"} next @param {{ remember?: boolean, layout?: "lines" | "flow" }} [options]
 */
function setView(next, { remember: keep = true, layout: chosen } = {}) {
  if (next === "text" && wellFormedNow() !== true) {
    report("error", textRefusal());
    return false;
  }
  card.close();
  mode = next;
  if (next === "text") {
    layout = chosen ?? layoutFor(editor.text);
    tv = textView(textViewConfig, hooks, layout);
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
  if (keep && !reading) remember("view", next);
  $("view-xml").setAttribute("aria-pressed", String(next === "xml"));
  $("view-text").setAttribute("aria-pressed", String(next === "text"));
  $("layout-switch").hidden = next !== "text";
  $("layout-lines").setAttribute("aria-pressed", String(layout === "lines"));
  $("layout-flow").setAttribute("aria-pressed", String(layout === "flow"));
  $("wrap-toggle").hidden = next === "text";
  menu.setActions(offered(actions, mode));
  return true;
}

function textRefusal() {
  const need = "Die Textansicht braucht ein wohlgeformtes Dokument.";
  if (wellFormedNow() === null) return `${need} Die Wohlgeformtheit wurde nicht geprüft${parsed?.text === editor.text && parsed.state === "unchecked" ? `: ${parsed.why}` : "."}`;
  return `${need} ${xmlError?.message === "Git-Konflikt" ? "Erst den Git-Konflikt auflösen" : `Erst den Fehler${xmlError?.line ? ` in Zeile ${xmlError.line}` : ""} beheben`}, dann umschalten.`;
}

/** Keeps the text button's availability in step with well-formedness. */
function updateViewSwitch() {
  const blocked = wellFormedNow() !== true;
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
  if (wellFormedNow() === false) return "Dieses Dokument ist nicht wohlgeformt und lässt sich daher nicht als Text zeigen. Das Faksimile kannst du trotzdem ansehen.";
  if (wellFormedNow() === null && parsed?.text === editor.text && parsed.state === "unchecked") return "Dieses Dokument ließ sich nicht prüfen und wird daher nicht als Text gezeigt. Das Faksimile kannst du trotzdem ansehen.";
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
  await check();
  setView("text");
});
for (const [id, value] of /** @type {const} */ ([["layout-lines", "lines"], ["layout-flow", "flow"]])) {
  $(id).addEventListener("click", async () => {
    remember(`layout:${hasLineBreaks(editor.text, edition.textView) ? "lb" : "plain"}`, value);
    await check();
    setView("text", { layout: value });
  });
}

// Opening a document

/** @param {string} notice what opening found about the file, shown above the findings of its checks until the text changes */
function documentOpened(notice) {
  openingNotice = { text: notice ? editor.text : null, message: notice };
  heldFor = null;
  delete document.body.dataset.empty;
  $("start").hidden = true;
  // The check below covers the new text; the one the edit scheduled is redundant.
  clearTimeout(checkTimer);
  review.reset();
  opened++;
  validation = null;
  // Title and state of the previous document must not survive a new one that
  // is not well-formed; the parse below sets them when it can.
  docStatus = "";
  statusRead = false;
  // The file is identified at once; the header facts follow with the first answer of the check that reads them.
  $("doc-title").textContent = files.name;
  showMeta();
  openedState = { text: editor.text, status: scannedFacts(editor.docText()).status };
  withdrawalRefused = false;
  openingReferenceProblems = [];
  const text = editor.text;
  const openedAt = opened;
  // A file opened as accepted is remembered so. Until the parser has answered, and where it cannot read the text, the scanner says whether it is.
  acceptedText = scannedFacts(editor.docText()).status === "approved" ? text : null;
  // Nothing is known about this text yet, and the buttons say so. The open
  // spots of an earlier document are positions in another text, also where
  // the two texts are equal.
  spotCheck = { text: null, actions: null, ok: false, why: "", document: -1 };
  setCheck("wf", "busy", "Prüfe …");
  updateOpenWork();
  updateDocState();
  checkSpots(editor.docText());
  // What the opened text was found to be holds for the document, whatever is typed before the answer comes; no newer text takes the place of this request.
  const answered = askParser(text, "").then((answer) => {
    if (openedAt !== opened || !answer) return;
    const facts = answer.state === "ok" ? answer.facts : null;
    if (facts) {
      referenceCheck = { text, problems: referenceProblems(text) };
      openingReferenceProblems = referenceCheck.problems;
      acceptedText = facts.status === "approved" ? text : null;
    }
    if (facts) showFacsimile(facts);
    // Without header facts there is nothing to look up yet; the field for a manifest opens, and a later successful check still looks it up.
    else if (!iiifInput.value) toggleSource(true);
  });
  // Work happens in the text, so the caret starts at its first page break.
  const lines = editor.docText().split("\n");
  const start = lines.findIndex((l) => /<pb\b/.test(l));
  const body = lines.findIndex((l) => /<body\b/.test(l));
  if (start >= 0 || body >= 0) editor.jumpTo((start >= 0 ? start : body) + 1, 1);
  // XML opens first; the text view returns where it was chosen before, once
  // the text is known to be well-formed. An open text view gives way to XML
  // until then, since it shows and edits only text that was checked.
  const wanted = reading || mode === "text" || remembered("view") === "text" ? "text" : "xml";
  if (reading) $("reading-note").textContent = readingNote();
  if (mode === "text") setView("xml", { remember: false });
  // The facsimile of the previous document must not stand beside this one,
  // also while the new one loads or when it fails.
  clearFacsimile();
  iiifInput.value = "";
  answered
    .then(() => check())
    .then(() => {
      // A phone reads the paragraphs as running text; the lines of the original would break again at its width.
      if (openedAt === opened && wanted === "text" && mode !== "text" && wellFormedNow() === true) setView("text", { remember: false, layout: reading ? "flow" : undefined });
    });
}

/**
 * Loads the facsimile the header facts of the open document name, once per
 * document and only while nobody has entered a manifest by hand: with the
 * first answer of the check that has the facts, also when the opening check
 * ended without them. An address typed by hand comes first, then the IIIF
 * manifest of the edition, then the images the document names in its own
 * facsimile, resolved against the address of a document of the list.
 * @param {HeaderFacts} facts
 */
function showFacsimile(facts) {
  if (facsimileOf === opened || iiifInput.value) return;
  facsimileOf = opened;
  const manifest = edition.manifestFor(facts.idnos);
  if (manifest) {
    iiifInput.value = manifest;
    loadImages(manifest);
  } else if (!teiFacsimile.show(editor.text, files.path ? new URL(files.path, location.href).href : null)) toggleSource(true);
}

function clearFacsimile() {
  teiFacsimile.clear();
  pageLabels = [];
  viewer.clear();
  $("view-tools").hidden = true;
  $("page-label").replaceChildren();
  $("page-prev").disabled = true;
  $("page-next").disabled = true;
}

// Facsimile

/** @param {string} url */
async function loadImages(url) {
  // A result for a document opened meanwhile is dropped.
  const openedAt = opened;
  setStatus(iiifStatus, "", "Lade …");
  try {
    const resolved = await resolveIiif(url);
    if (openedAt !== opened) return;
    if (!resolved.pages.length) throw new Error("Das Manifest enthält keine Bilder.");
    teiFacsimile.clear();
    pageLabels = resolved.pages.map((p) => p.label);
    viewer.load(resolved.pages);
    $("view-tools").hidden = false;
    setStatus(iiifStatus, "", "");
    toggleSource(false);
  } catch (err) {
    if (openedAt !== opened) return;
    clearFacsimile();
    setStatus(iiifStatus, "error", err instanceof Error ? err.message : String(err));
    toggleSource(true);
  }
}

/**
 * The image source field opens below the facsimile, where its link stays in
 * view also when a document has no facsimile; the link opens and closes it.
 * @param {boolean} [open]
 */
function toggleSource(open) {
  const form = $("iiif-form");
  const show = open ?? form.hidden;
  form.hidden = !show;
  $("source-toggle").setAttribute("aria-expanded", String(show));
  $("source-toggle").textContent = show ? "Abbrechen" : "Anderes Faksimile laden";
  if (show && open === undefined) iiifInput.focus();
}

$("source-toggle").addEventListener("click", () => toggleSource());
iiifInput.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
  if (e.key !== "Escape") return;
  e.preventDefault();
  toggleSource(false);
  $("source-toggle").focus();
});
$("iiif-form").addEventListener("submit", (/** @type {SubmitEvent} */ e) => {
  e.preventDefault();
  loadImages(iiifInput.value.trim());
});
$("page-prev").addEventListener("click", () => viewer.show(viewer.index - 1));
$("page-next").addEventListener("click", () => viewer.show(viewer.index + 1));
$("img-in").addEventListener("click", () => viewer.zoom(1.4));
$("img-out").addEventListener("click", () => viewer.zoom(1 / 1.4));
$("img-fit").addEventListener("click", () => viewer.fit());
$("rotate").addEventListener("click", () => viewer.rotate(90));

// Editor view

$("zoom-in").addEventListener("click", () => editor.zoomBy(1));
$("zoom-out").addEventListener("click", () => editor.zoomBy(-1));
$("zoom-reset").addEventListener("click", () => editor.zoomBy(0));
$("wrap-toggle").addEventListener("click", () => {
  $("wrap-toggle").setAttribute("aria-pressed", String(editor.toggleWrap()));
});
$("diff-button").addEventListener("click", () =>
  showChanges({ before: files.savedText, after: editor.text, since: files.savedBy, jumpTo: (line) => editor.jumpTo(line, 1) }),
);

// The editor starts empty and offers to open a document. ?doc= opens a
// document of this site directly, for links and for the browser check; only
// a TEI file under data/ is accepted, so the parameter cannot reach elsewhere.
const requested = new URLSearchParams(location.search).get("doc");
if (requested && /^data\/[\w./-]+\.tei\.xml$/.test(requested) && !requested.includes("..")) files.load(requested);
else {
  document.body.dataset.empty = "";
  $("start").hidden = false;
}
$("start-open").addEventListener("click", () => $("tei-open").click());
attachTooltips();
$("start-docs").addEventListener("click", () => $("docs-button").click());
