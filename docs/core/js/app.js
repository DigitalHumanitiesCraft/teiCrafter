// Composition root: the only module that reads the edition. It loads the
// action registry, creates editor, facsimile, checks and dialogs, connects
// them, and opens a document. The tasks live in their own modules: the checks
// and what they show (js/checks.js), working state and acceptance
// (js/acceptance.js), the programmatic edits of a save (js/savepath.js), the
// views of the text pane (js/views.js), the facsimile (js/facsimile.js), the
// open work with F8 (js/nextspot.js), the editor code (js/pseudonym.js) and
// the status area (js/status.js).

import { createAcceptance } from "./acceptance.js";
import { attributesOf, checkAgainstSchema, elementSuggestions, entryFor, loadActions, missing, offered, tags, withAttributes, wrapChanges, wrapping } from "./actions.js";
import { elementsAround, valuesShown } from "./around.js";
import { showChanges } from "./changes.js";
import { createChecks, fitCheckLabels, patternCheck, whyUnchecked } from "./checks.js";
import { parseDate } from "./dates.js";
import { createDocumentList } from "./docs.js";
import { withoutDate } from "./edition-check.js";
import { createEditor } from "./editor.js";
import { createFacsimile } from "./facsimile.js";
import { explanation, WORDS } from "./explain.js";
import { canWriteInPlace, createFiles } from "./files.js";
import { createMarkCard, describeMark } from "./markcard.js";
import { createMarkDialog } from "./markdialog.js";
import { createActionMenu } from "./menu.js";
import { createNewDocument } from "./newdoc.js";
import { createNextSpot } from "./nextspot.js";
import { declarationEdits, dropProposal, proposalField } from "./proposals.js";
import { createPseudonym } from "./pseudonym.js";
import { fold } from "./register.js";
import { createReview } from "./review.js";
import { applyChecked, createSavePath } from "./savepath.js";
import { schemaReader } from "./schema.js";
import { createSettings } from "./settings.js";
import { createShortcuts } from "./shortcuts.js";
import { escapeText } from "./lib/escape.js";
import { scan } from "./lib/xmlscan.js";
import { createWorkerClient } from "./lib/worker-client.js";
import { openWorkFor } from "./openwork.js";
import { paragraphAt, PARTS, partChanges, restoreAt } from "./parts.js";
import { createPlacementCheck, openElementsAt, TEXT as PLACEMENT } from "./placement.js";
import { edition } from "./slots.js";
import { attachSplit } from "./split.js";
import { openSpotsField, openSpotsIn, setOpenSpots } from "./spots.js";
import { t } from "./labels.js";
import { scannedFacts } from "./state.js";
import { createStatus, reportUnhandled } from "./status.js";
import { documentFacts, pageAtOffset, parseXml, pointsTo } from "./tei.js";
import { crossesCell, isMark, markName } from "./textview.js";
import { attachTooltips } from "./tooltip.js";
import { $, icon, preferences } from "./ui.js";
import { identify, valuesProblem } from "./valueeditors.js";
import { chooseSchema, createValidator } from "./validate.js";
import { createViews } from "./views.js";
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

const status = createStatus(
  $("xml-status"),
  (line, column) => {
    // Line numbers belong to the source, so the jump shows it.
    if (views.mode === "text") views.setView("xml");
    editor.jumpTo(line, column);
  },
  // Without a document the status area is hidden, so a report, such as the reason a file was refused, stands on the start page.
  () => ("empty" in document.body.dataset ? $("start-note") : null),
);
const { report } = status;
reportUnhandled(report);
fitCheckLabels();

// Per-browser conveniences; blocked storage only loses the preference.
const prefs = preferences(edition.storageKey);

/**
 * Open work as the edition sets it, with the texts of its template for new
 * documents that a person replaces: the fixed ones and those an empty field
 * leaves, as they stand escaped in the text.
 */
const openWorkRules = {
  ...edition.openWork,
  placeholders: edition.newDocument ? [...edition.newDocument.placeholders, ...edition.newDocument.fields.flatMap((/** @type {{ placeholder?: string }} */ f) => (f.placeholder ? [escapeText(f.placeholder)] : []))] : [],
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

// Two instances of the check worker: one reads the text with libxml2, one
// runs the patterns of the action registry, so a pattern caught in
// backtracking neither holds up the well-formedness check nor costs the parser.
const checkWorker = () => new Worker(new URL("./check-worker.js", import.meta.url), { type: "module" });
const parser = createWorkerClient(checkWorker);
const patterns = createWorkerClient(checkWorker);

// The action registry

const registry = {
  /** @type {import("./actions.js").LoadedAction[]} */
  actions: [],
  /** The registry as plain data, as the check worker receives it; a new object for every change of the registry. @type {any[]} */
  data: [],
  /** @type {import("./state.js").Detector[]} */
  openWork: openWorkFor([], openWorkRules),
  /** The schema as read for the attribute rules and value checks; null until it is read, and when no schema loads. @type {ReturnType<typeof schemaReader> | null} */
  reader: null,
};

// The schema: the strictest of the edition that loads.
// The worker compiles it right away, so the first validation finds it ready.
const validator = createValidator(LIMITS.validation);
const schemaReady = chooseSchema(edition.schemas);
schemaReady.then((schema) => validator.prepare(schema.url)).catch(() => {});
const schemaNames = edition.schemas.map((s) => s.label).join(", ");
// The schema is read once for every edition, also one without a registry, since the choice of another element reads it too.
schemaReady.then((schema) => (registry.reader ??= schemaReader(schema.text))).catch(() => {});
/** Whether an element outside the registry is written only where the schema allows it. */
const placement = createPlacementCheck({ validator, schemaReady });

/** Reads the action registry of the edition, completes its rules from the schema and refuses the actions the schema does not allow. */
async function loadRegistry() {
  // Revalidated, so that an updated registry is read at once (as in js/boot.js).
  const text = await fetch(edition.actions, { cache: "no-cache" }).then((r) => (r.ok ? r.text() : Promise.reject(new Error(t("common.status", { status: String(r.status) })))));
  let json;
  try {
    json = JSON.parse(text);
  } catch (err) {
    throw new Error(t("actions.notJson", { path: edition.actions, error: String(err instanceof Error ? err.message : err) }));
  }
  const loaded = loadActions(json);
  try {
    registry.reader = schemaReader((await schemaReady).text);
    checkAgainstSchema(loaded, registry.reader);
  } catch (err) {
    for (const a of loaded) a.refused ||= t("actions.noSchema", { schemas: schemaNames, error: err instanceof Error ? `: ${err.message}` : "" });
  }
  // A register or authority lookup the edition does not set up switches the action off, which would point nowhere.
  for (const a of loaded) {
    for (const x of a.attributes ?? []) {
      const key = (x.registers ?? []).find((k) => !edition.registers[k]) ?? Object.keys(x.authorities ?? {}).find((k) => !edition.authorities[k]);
      if (key) a.refused ||= t("actions.noRegister", { key, attribute: x.name });
    }
  }
  return { text, actions: loaded, comment: json.$comment };
}

/** Hands an edited or loaded registry to menu, counter and tooltips. @param {import("./actions.js").LoadedAction[]} list */
function applyActions(list) {
  registry.actions = list;
  registry.data = JSON.parse(JSON.stringify(list));
  registry.openWork = openWorkFor(list, openWorkRules);
  const refused = list.filter((a) => a.refused).length;
  const on = list.filter((a) => a.enabled && !a.refused).length;
  $("actions-button").dataset.tip = `${t("actions.setUp")}\n${refused ? t("actions.countRefused", { on, refused }) : t("actions.count", { count: on })}`;
  $("actions-button").toggleAttribute("data-refused", refused > 0);
  if (editorReady) {
    offerActions();
    if (opened) checks.check();
  }
}

/** Offers the menu the actions of the registry for the view shown. */
function offerActions() {
  menu.setActions(offered(registry.actions, views.mode));
}

let editorReady = false;
// From here the interface answers. js/boot.js starts this module once the
// edition has passed its check, which can be after the load event of the
// page, so whoever drives the page waits for this mark instead.
document.documentElement.dataset.started = "";

// An edition without an action registry offers no actions, and no control to set them up.
const settings = createSettings({ path: edition.actions ?? "", load: loadRegistry, onChange: applyActions, schema: schemaReady });
if (!edition.actions) {
  applyActions([]);
  $("actions-button").hidden = true;
} else {
  try {
    await settings.init();
  } catch (err) {
    applyActions([]);
    report("error", t("actions.notLoaded", { error: String(err instanceof Error ? err.message : err) }));
  }
}
// An edition without review roles loads no proposals.
if (!edition.review) $("proposals-button").hidden = true;
// The header names the editor of the edition until a document is open; a name
// the wordmark beside it already says is only read out, not shown twice.
$("doc-title").textContent = edition.product;
if (edition.product === document.querySelector(".wordmark")?.getAttribute("aria-label")) {
  $("doc-title").classList.add("visually-hidden");
  // The switcher then shows nothing, so it leaves the order of the tab key until a document names it; the start page offers the list.
  $("docs-button").tabIndex = -1;
}

/** Counts opened documents, so a validation finishing later is not applied to another one. */
let opened = 0;
/** The text view of the edition, which draws a mark that lacks a value its registry entry requires. */
const textViewConfig = {
  ...edition.textView,
  // An element chosen beside the registry is drawn and opened like every mark.
  otherMarks: edition.otherElements,
  missing: (/** @type {string} */ name, /** @type {string} */ attrs) => {
    const values = attributesOf(`<${name}${attrs}>`);
    const entry = entryOf(name, values);
    return !!entry && missing(entry, values).length > 0;
  },
  action: (/** @type {string} */ name, /** @type {string} */ attrs) => entryOf(name, attributesOf(`<${name}${attrs}>`))?.id ?? "",
};
let scrollFrame = 0;

/** The keys the application binds in the editor, each with the words the overview of shortcuts shows (js/shortcuts.js). */
const commands = [
  { key: "Mod-s", run: () => (files.save(), true), label: t("save.button") },
  { key: "F8", run: () => nextSpot.nextOpenSpot(), label: t("keys.next") },
  { key: "Mod-.", run: () => menu.open(true), label: t("keys.menu") },
];

const editor = createEditor($("editor"), {
  elements: elementSuggestions(registry.actions, edition.elements),
  // The reading version offers no command of the editor and no edit: no keyboard opens and no caret writes.
  keys: reading ? [] : commands,
  extensions: [proposalField, openSpotsField, reading ? [EditorView.editable.of(false), EditorState.readOnly.of(true)] : []],
  onChange() {
    checks.release();
    // A card describes positions of the text it opened on.
    card.close();
    review.sync();
    checks.schedule();
    files.updateMark();
  },
  onCaret(offset) {
    const before = editor.slice(0, offset);
    viewer.show(pageAtOffset(before, before.length));
    menu.hideWithoutSelection();
  },
  onPointerSelect: () => reading || menu.open(false),
  onZoom(percent) {
    $("zoom-reset").textContent = t("size.percent", { percent });
  },
  onScroll() {
    menu.follow();
    if (views.mode !== "text") return;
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

const facsimile = createFacsimile({
  opened: () => opened,
  manifestFor: edition.manifestFor,
  // A document of the list has an address its images are resolved against; a file of the computer has none.
  source: () => ({ text: editor.text, base: files.path ? new URL(files.path, location.href).href : null }),
  // The text goes to the page break of the page, with the caret behind it, so
  // that the image does not follow the scroll back to the page above; the
  // focus stays on the button.
  onTurn(index) {
    viewer.show(index);
    const text = editor.docText();
    const pb = [...text.matchAll(/<pb[\s/>]/g)][viewer.index];
    if (pb?.index !== undefined) editor.showPage(text.indexOf(">", pb.index) + 1);
  },
});
const { viewer } = facsimile;

attachSplit({ workspace: $("workspace"), splitter: $("splitter"), hide: $("facs-hide"), show: $("facs-show"), storageKey: `${edition.storageKey}:split` });

const stale = (/** @type {string} */ message) => report("error", message);

const pseudonym = createPseudonym({ recording: !!edition.editorRecord, storageKey: edition.storageKey, prefs });

/** The shelfmark the edition takes out of the title of the open document (titleParts), "" where it names none. */
let shelfmark = "";

/**
 * The file name is known even when the document cannot be parsed. With the
 * shelfmark it is the description of the title for assistive technology, the
 * tooltip of the title names the shelfmark below its action, and the tooltip
 * of saving shows the file name.
 */
function showMeta() {
  $("doc-meta").textContent = [files.name, shelfmark && t("header.shelfmark", { shelfmark }), edition.name].filter(Boolean).join(" | ");
  const button = $("docs-button");
  const [action] = (button.dataset.tip ?? "").split("\n");
  button.dataset.tip = shelfmark ? `${action}\n${t("header.shelfmark", { shelfmark })}` : action;
}

const checks = createChecks({
  editor,
  parser,
  patterns,
  validator,
  schemaReady,
  limits: LIMITS,
  registry,
  rules: openWorkRules,
  opened: () => opened,
  status,
  after: {
    updateDocState: () => acceptance.updateDocState(),
    updateViewSwitch: () => views.updateViewSwitch(),
    showMeta,
    showFacts(facts) {
      const parts = edition.titleParts(facts.title);
      $("doc-title").textContent = parts.title || files.name;
      shelfmark = parts.shelfmark;
      showMeta();
      facsimile.showFacsimile(facts);
    },
  },
});

const acceptance = createAcceptance({
  editor,
  checks,
  pseudonym,
  editorRecord: edition.editorRecord,
  product: edition.product,
  schemaReady,
  report,
  // The list of documents is built after the files.
  onState: () => {
    if (editorReady) rememberFileAnswer();
  },
});

const savePath = createSavePath({ editor, checks, acceptance, pseudonym, editorRecord: edition.editorRecord });

const files = createFiles({
  editor,
  fallbackName: t("save.fallbackName"),
  report,
  readOnly: reading,
  onOpened: documentOpened,
  // The first save that records work asks for the code; the click in the dialog carries on to the file picker.
  confirmSave: (edited) => (edited ? pseudonym.codeSettled("save") : Promise.resolve(true)),
  planSave: savePath.planSave,
  stateNote: savePath.stateNote,
  // A save writes the file the picker returns, so no entry of the list speaks of the saved text. Where that file
  // has the name of the entry's file it may be that file, so the answer for the text it held is dropped and the entry shows the index.
  onSaved(overwrote) {
    if (overwrote) documentList.forget(overwrote);
    showMeta();
  },
  holdStatus: checks.holdStatus,
  statusMark: status.mark,
  // A plain text becomes a new document through the form, where the edition offers new documents.
  onText: edition.newDocument && !reading ? (text, name) => newDocument?.start({ text, name }) : undefined,
  madeNote: edition.documents ? t("newdoc.listNote") : "",
});

/** The registry entry a mark or proposal belongs to, by its element and fixed values. @param {string} element @param {Record<string, string>} [attrs] */
const entryOf = (element, attrs = {}) => entryFor(registry.actions, element, attrs);
/** The registry entry that writes the mark of a proposal. @param {string} element @param {Record<string, string>} attrs */
const entryWriting = (element, attrs) => entryFor(wrapping(registry.actions), element, attrs);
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
    if (!quiet) report("error", t("mark.notMarked", { reason: String(err instanceof Error ? err.message : err) }));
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
  documentDate: () => edition.documentDate(editor.docText(), { parseDate: (/** @type {string} */ text, /** @type {any} */ ctx) => parseDate(text, ctx, edition.dateWords.months) }),
  months: edition.dateWords.months,
  /** Whether incomplete dates are completed from the date of the document, as the edition says. */
  completes: edition.documentDate !== withoutDate,
};

/** The reason the schema refuses a value of an action's attribute, or "". @param {import("./actions.js").LoadedAction} action @param {string} name @param {string} value */
const schemaCheck = (action, name, value) => registry.reader?.field(action.element, name)?.check(value) ?? "";
/** Why values from outside the dialog cannot be written by an action, or "", by the rules of the dialog. @param {import("./actions.js").LoadedAction} action @param {Record<string, string>} attrs */
const valuesCheck = (action, attrs) => valuesProblem(action, attrs, sources, (name, value) => schemaCheck(action, name, value));

/** The element that encloses a position of the document, as the scanner reads it. @param {number} pos */
const parentAt = (pos) => openElementsAt(editor.docText(), pos).at(-1) ?? "";

/**
 * Writes changes once the schema allows what they write where it stands: the
 * document is validated before and after, and a change that adds a finding is
 * not written. Without an answer in time the person decides, and `force`
 * writes without asking again.
 * @param {string} element the element the changes write, named in a refusal
 * @param {{ from: number, to: number, insert: string }[]} changes
 * @param {any[] | undefined} effects @param {boolean} force
 * @returns {Promise<{ state: "ok" | "refused" | "unchecked" | "stale", message: string }>}
 */
async function placeChecked(element, changes, effects, force) {
  const plan = editor.plan(changes, effects);
  if (!force) {
    // The check can take seconds the first time, so the status line says that it runs.
    report("", t("placement.checking", { element }));
    const asking = status.mark();
    const verdict = await placement.check(editor.text, plan.text);
    if (verdict.state === "ok" && status.mark() === asking) report("", "");
    if (verdict.state === "refused") {
      const parent = parentAt(Math.min(...changes.map((c) => c.from)));
      // Places the document already uses come first, since they are where a person looks.
      const used = new Set(scan(editor.docText()).tokens.map((t) => t.name));
      const places = (registry.reader?.parentsOf(element) ?? []).sort((a, b) => Number(used.has(b)) - Number(used.has(a)));
      return { state: "refused", message: PLACEMENT.refused(element, parent, places) };
    }
    if (verdict.state === "unchecked") return { state: "unchecked", message: PLACEMENT.unchecked(verdict.reason) };
  }
  try {
    plan.apply();
  } catch {
    return { state: "stale", message: t("mark.changedWhileChecked") };
  }
  editor.focus();
  return { state: "ok", message: "" };
}

// Parts that take the place of a paragraph (js/parts.js), written only where the schema allows them.

/** The parts the registry offers in the current view. */
const partActions = () => offered(registry.actions, views.mode).filter((a) => a.replaces);
/** The parts as restoring reads them. */
const partShapes = () => registry.actions.filter((a) => a.replaces && !a.refused).map((a) => ({ element: a.element, within: /** @type {string} */ (a.within) }));
const replaced = () => [...new Set(partActions().flatMap((a) => a.replaces ?? []))];

/** Writes a part over the paragraph the selection covers, or says why not. @param {import("./actions.js").LoadedAction} action */
async function writePart(action) {
  const { from, to } = editor.selection();
  const text = editor.docText();
  const at = paragraphAt(text, from, to, action.replaces ?? []);
  if (!at || "reason" in at) return report("", at ? at.reason : PARTS.partial);
  const within = /** @type {string} */ (action.within);
  const result = await placeChecked(action.element, partChanges(text, at, { element: action.element, within }));
  if (result.state === "refused") {
    const order = partActions().filter((a) => a.within === within).map((a) => a.label);
    report("", PARTS.refused(action.label, within, order));
  } else if (result.state !== "ok") report("", result.message);
}

/** Turns the part around the selection back into its paragraph. */
async function restorePart() {
  const { from, to } = editor.selection();
  const paragraph = replaced()[0] ?? "p";
  const found = restoreAt(editor.docText(), from, to, partShapes(), paragraph);
  if (!found) return;
  if ("reason" in found) return report("", found.reason);
  const result = await placeChecked(paragraph, found.changes);
  if (result.state !== "ok") report("", result.state === "refused" ? t("parts.paragraphRefused") : result.message);
}

/** The elements around a place whose attributes the registry edits. @param {number} from @param {number} to */
const around = (from, to) =>
  elementsAround(editor.docText(), from, to, registry.actions, (name) => isMark(textViewConfig, name))
    // An entry that only describes elements stands in the views it names; one that wraps names there where it wraps.
    .filter((a) => a.entry.wraps !== false || a.entry.views.includes(views.mode));

/** Opens the attributes of the element around the selection that an entry describes. @param {string} id */
function changeAround(id) {
  const { from, to } = editor.selection();
  const found = around(from, to).find((a) => a.entry.id === id);
  if (!found) {
    const action = registry.actions.find((a) => a.id === id);
    report("", t("around.none", { label: action?.label ?? id, element: action?.element ?? "" }));
    editor.focus();
    return;
  }
  const tag = editor.slice(found.openFrom, found.openTo);
  openMarkDialog({ from: found.openTo, to: found.closeFrom, text: editor.slice(found.openTo, found.closeFrom) }, found.entry, { current: found.attrs, tag, apply: tagChange(found, tag) });
}

/**
 * Sets attributes on an opening tag, if it is still where it was.
 * @param {{ openFrom: number, openTo: number }} at @param {string} tag
 * @returns {(changes: Record<string, string | null>) => void}
 */
const tagChange = (at, tag) => (changes) => {
  if (editor.slice(at.openFrom, at.openTo) !== tag) {
    stale(t("card.changed"));
    return;
  }
  const next = withAttributes(tag, changes);
  if (next.tag === null) report("error", t("card.notChanged", { reason: next.reason }));
  // An attribute left as it was is no edit.
  else if (next.tag !== tag) editor.replace(at.openFrom, at.openTo, next.tag);
};

const openMarkDialog = createMarkDialog({
  editor,
  sources,
  check: schemaCheck,
  tagsOf,
  onStale: stale,
  reader: () => registry.reader,
  parentAt,
  guard: (action, changes, effects, force) => placeChecked(action.element, changes, effects, force),
});

// The text view: the same document with the markup hidden (js/textview.js).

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

const views = createViews({ editor, checks, viewer, reading, prefs, config: textViewConfig, hooks, report, closeCard: () => card.close(), onMode: offerActions });

const menu = createActionMenu({
  editor,
  // An open menu and the card of a mark would lie on each other, so the menu closes the card.
  onShow: () => card.close(),
  lineBreak: edition.textView.lineBreak,
  // The action that resolves the open spot the selection is, known without asking the patterns.
  spotAction() {
    if (checks.spotState() !== "ok") return null;
    const { from, to } = editor.selection();
    const spot = openSpotsIn(editor.state).find((s) => s.from === from && s.to === to);
    const id = registry.openWork.find((d) => d.key === spot?.key)?.action;
    return id && offered(registry.actions, views.mode).some((a) => a.id === id) ? id : null;
  },
  onDialog: (action, sel) => openMarkDialog(sel, action),
  // Another element of the schema, where the edition allows one; the reading version writes nothing.
  onOther: edition.otherElements && !reading ? (sel) => (registry.reader ? openMarkDialog.other(sel) : report("error", t("other.noSchema", { schemas: schemaNames }))) : undefined,
  onNext: () => nextSpot.nextOpenSpot(),
  // Parts write through the schema check; the reading version writes nothing.
  parts: reading
    ? undefined
    : {
        at(from, to) {
          const text = editor.docText();
          const fit = paragraphAt(text, from, to, replaced());
          return { fits: !!fit && !("reason" in fit), restore: !!restoreAt(text, from, to, partShapes(), replaced()[0] ?? "p") };
        },
        onPart: (action) => void writePart(action),
        onRestore: () => void restorePart(),
      },
  // The reading version writes nothing.
  around: reading ? undefined : { at: (from, to) => around(from, to).map((a) => ({ id: a.entry.id, label: a.entry.label, element: a.entry.element, key: a.entry.wraps === false ? a.entry.key : "", value: valuesShown(a) })), onChoose: changeAround },
  // The marker and suggestion patterns of the registry run in the pattern worker under its time limit.
  async match(text, list) {
    const ids = new Set(list.map((a) => a.id));
    const r = await patterns.request({ kind: "match", text, actions: registry.data.filter((a) => ids.has(a.id)) }, { limit: LIMITS.patterns });
    return r.ok ? { ok: true, ...r.value } : { ok: false, reason: whyUnchecked(patternCheck(r), r) };
  },
  // A selection that cannot be annotated endangers nothing, so the tone is neutral.
  report: (message) => report("", message),
  markupNote: () =>
    crossesCell(editor.docText(), editor.selection().from, editor.selection().to, textViewConfig)
      ? t("textview.cellSelection")
      : views.mode === "text"
      ? t("mark.selectionCrosses")
      : t("mark.selectionHasMarkup"),
});
offerActions();
editorReady = true;

const documentList = createDocumentList({
  index: edition.documents,
  collections: edition.collections,
  titleParts: edition.titleParts,
  canCreate: !!edition.newDocument && !reading,
  current: () => ({ path: files.path, open: checks.spotsInText(), status: checks.statusRead ? checks.docStatus : null, ready: acceptance.updateDocState().state === "ready" }),
  async choose(path) {
    if (await files.mayDiscard()) files.load(path);
  },
});

/** Records the answers of the checks that hold for the text the file of a document of the list holds; an answer for an edited text is none for the file. */
function rememberFileAnswer() {
  const path = files.path;
  if (!path) return;
  const text = files.savedText;
  /** @type {{ open?: number | null, status?: string }} */
  const found = {};
  if (editor.text === text) {
    const open = checks.spotsInText();
    if (open !== "checking") found.open = open;
    if (checks.statusOf.text === text) found.status = checks.statusOf.status;
  }
  documentList.remember(path, text, found);
}

const nextSpot = createNextSpot({ editor, checks, registry, views, menu, around: (/** @type {number} */ from, /** @type {number} */ to) => around(from, to).some((a) => a.openTo === from && a.closeFrom === to), card: () => card, review: () => review, reading, report });

const card = createMarkCard({
  editor,
  blocked: () => !$("actions").hidden,
  markAt: (pos) => views.tv?.markAt(editor.state, pos) ?? null,
  outerOf: (mark) => views.tv?.outerMark(editor.state, mark) ?? null,
  titleOf: (mark) => entryOfMark(mark)?.label ?? markName(edition.textView, mark.name),
  describe: (mark) =>
    describeMark(mark, entryOfMark(mark), {
      fallbackTitle: markName(edition.textView, mark.name),
      identify: (field, value) => identify(field, value, sources),
      other: edition.otherElements && !!registry.reader,
      pointedAt: (id) => pointsTo(editor.docText(), id),
    }),
  onChange(mark) {
    const action = entryOfMark(mark);
    if (!action && !(edition.otherElements && registry.reader)) return;
    const tag = editor.slice(mark.openFrom, mark.openTo);
    const sel = { from: mark.openTo, to: mark.closeFrom, text: editor.slice(mark.openTo, mark.closeFrom) };
    const change = tagChange(mark, tag);
    if (action) openMarkDialog(sel, action, { current: attributesOf(tag), tag, apply: change });
    else openMarkDialog.other(sel, { element: mark.name, current: attributesOf(tag), tag, apply: change });
  },
});

// Proposals of an outside producer, decided one by one.

const review = createReview({
  editor,
  documentId: () => {
    const { doc } = parseXml(editor.text);
    return doc && edition.review ? edition.review.documentId(documentFacts(doc).idnos) : "";
  },
  actions: () => registry.actions.filter((a) => !a.refused),
  lineBreak: edition.textView.lineBreak,
  values: valuesCheck,
  async describe(p) {
    // A proposal is described as the card describes the mark it would write.
    const facts = await describeMark({ name: p.element, attrs: Object.entries(p.attributes).map(([n, v]) => ` ${n}="${v}"`).join(""), openFrom: 0, openTo: 0, closeFrom: 0, closeTo: 0 }, entryWriting(p.element, p.attributes), {
      fallbackTitle: markName(edition.textView, p.element),
      identify: (field, value) => identify(field, value, sources),
    });
    // Every value the acceptance would write is shown, also one the entry's rules do not describe.
    const entry = entryWriting(p.element, p.attributes);
    const described = new Set([...(entry?.fields.map((f) => f.name) ?? []), ...Object.keys(entry?.fixed ?? {})]);
    const extra = Object.entries(p.attributes).filter(([n]) => !described.has(n)).map(([n, v]) => `@${n}: ${v}`);
    // One value stands alone, as on the card of a mark.
    const lines = facts.lines.length === 1 && !extra.length ? [facts.lines[0].value] : [...facts.lines.map((l) => `${l.label}: ${l.value}`), ...extra];
    return { title: facts.title, detail: lines.join(" | "), unlinked: facts.unlinked };
  },
  accept(p) {
    // What is known about the text now decides how strictly the edit is checked before it is written.
    const known = checks.guardWellFormed();
    const action = entryWriting(p.element, p.attributes);
    const text = editor.docText();
    if (!action || text.slice(p.from, p.to) !== p.text) return t("proposal.noLongerFits");
    // Checked again on acceptance: the registry or a register of the document may have changed since loading.
    const refused = valuesCheck(action, p.attributes);
    if (refused) return t("proposal.notTaken", { reason: refused });
    const { producer, reviewer } = edition.review;
    // Markup whose @resp points to undeclared roles is not written at all.
    const declared = declarationEdits(text, [producer, reviewer]);
    if (declared.reason) return t("proposal.rolesRefused", { reason: declared.reason });
    let written;
    try {
      written = tags(action, { ...p.attributes, resp: `#${producer.id} #${reviewer.id}` });
    } catch (err) {
      return t("proposal.notTaken", { reason: String(err instanceof Error ? err.message : err) });
    }
    // Markup and declarations in one transaction, so one undo takes both back, and only once the roles it points to pass the check.
    // The transaction names the proposal it decides, so exactly that one is withdrawn.
    const problem = applyChecked(editor, [...declared.edits, ...wrapChanges(p.from, p.to, written)], { wasWellFormed: known.wellFormed, pointers: [producer.id, reviewer.id] }, [dropProposal.of(p.id)]);
    if (problem) return t("proposal.checkFailed", { problem });
    checks.check();
    return "";
  },
  change(p) {
    const action = entryWriting(p.element, p.attributes);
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
    checks.updateOpenWork();
    acceptance.updateDocState();
  },
  next: () => {
    const p = review.pending().find((x) => x.from >= editor.selection().from) ?? review.pending()[0];
    if (p) {
      editor.select(p.from, p.to);
      review.open(p, true);
    } else report("ok", t("proposal.allDecided"));
  },
});

// How the open spots, the check and the proposals come about, beside each.

/** The schema the check validates against, once chosen, for its explanation. @type {{ label: string, fallback: boolean } | null} */
let chosenSchema = null;
schemaReady.then((schema) => (chosenSchema = { label: schema.label, fallback: !!schema.fallback })).catch(() => {});
$("work-button").after(explanation(WORDS.openWork.topic, () => WORDS.openWork.text([...new Set(registry.openWork.map((d) => d.label))])));
$("check-facts").after(explanation(WORDS.check.topic, () => WORDS.check.text(chosenSchema?.label ?? schemaNames, chosenSchema ? chosenSchema.fallback : edition.schemas.every((/** @type {{ fallback?: boolean }} */ s) => s.fallback))));
$("proposal-card-head").append(explanation(WORDS.proposals.topic, WORDS.proposals.text));

// Opening a document

/**
 * @param {string} notice what opening found about the file, shown above the findings of its checks until the text changes
 * @param {"ok" | "error"} [level] "ok" for a notice that warns of nothing, such as the one of a new document
 */
function documentOpened(notice, level) {
  checks.opening(notice, level);
  delete document.body.dataset.empty;
  $("start").hidden = true;
  review.reset();
  opened++;
  // The file is identified at once; the header facts follow with the first answer of the check that reads them.
  $("doc-title").textContent = files.name;
  $("doc-title").classList.remove("visually-hidden");
  $("docs-button").removeAttribute("tabindex");
  shelfmark = "";
  showMeta();
  acceptance.openedState = { text: editor.text, status: scannedFacts(editor.docText()).status };
  acceptance.withdrawalRefused = false;
  const text = editor.text;
  const openedAt = opened;
  // A file opened as accepted is remembered so. Until the parser has answered, and where it cannot read the text, the scanner says whether it is.
  acceptance.acceptedText = scannedFacts(editor.docText()).status === "approved" ? text : null;
  checks.setCheck("wf", "busy", t("check.running"));
  checks.updateOpenWork();
  acceptance.updateDocState();
  checks.checkSpots(editor.docText());
  // What the opened text was found to be holds for the document, whatever is typed before the answer comes; no newer text takes the place of this request.
  const answered = checks.askParser(text, "").then((answer) => {
    if (openedAt !== opened || !answer) return;
    const facts = answer.state === "ok" ? answer.facts : null;
    if (facts) {
      checks.openedReferences(text);
      acceptance.acceptedText = facts.status === "approved" ? text : null;
    }
    if (facts) facsimile.showFacsimile(facts);
    // Without header facts there is nothing to look up yet; the field for a manifest opens, and a later successful check still looks it up.
    else facsimile.noFacts();
  });
  // Work happens in the text, so the caret starts at its first page break.
  const lines = editor.docText().split("\n");
  const start = lines.findIndex((l) => /<pb\b/.test(l));
  const body = lines.findIndex((l) => /<body\b/.test(l));
  if (start >= 0 || body >= 0) editor.jumpTo((start >= 0 ? start : body) + 1, 1);
  // XML opens first; the text view returns where it was chosen before, once
  // the text is known to be well-formed. An open text view gives way to XML
  // until then, since it shows and edits only text that was checked.
  const wanted = reading || views.mode === "text" || prefs.get("view") === "text" ? "text" : "xml";
  if (reading) $("reading-note").textContent = views.readingNote();
  if (views.mode === "text") views.setView("xml", { remember: false });
  facsimile.clear();
  answered
    .then(() => checks.check())
    .then(() => {
      // A phone reads the paragraphs as running text; the lines of the original would break again at its width.
      if (openedAt === opened && wanted === "text" && views.mode !== "text" && checks.wellFormedNow() === true) views.setView("text", { remember: false, layout: reading ? "flow" : undefined });
    });
}

// New documents from the template of the edition (js/newdoc.js); the reading version makes none.

const newDocument =
  edition.newDocument && !reading
    ? createNewDocument({
        slot: edition.newDocument,
        lineBreak: edition.textView.lineBreak,
        pageBreak: edition.textView.pageBreak,
        mayDiscard: () => files.mayDiscard(),
        create(text, name, notice, caret) {
          // The caret waits in the empty paragraph, in the XML view and in the text view alike.
          if (files.create(text, name, notice) && caret !== null) editor.select(caret, caret);
        },
        report,
      })
    : null;
if (!newDocument) {
  for (const el of document.querySelectorAll(".new-only")) /** @type {HTMLElement} */ (el).hidden = true;
  // Without new documents a plain text is no file the editor offers to open.
  $("tei-file").accept = ".xml,application/xml,text/xml";
}
$("new-doc").addEventListener("click", () => {
  /** @type {HTMLDialogElement} */ ($("docs-dialog")).close();
  newDocument?.start(null);
});
$("start-new").addEventListener("click", () => newDocument?.start(null));

// Editor view

createShortcuts({ commands, actions: () => registry.actions });
$("zoom-in").addEventListener("click", () => editor.zoomBy(1));
$("zoom-out").addEventListener("click", () => editor.zoomBy(-1));
$("zoom-reset").addEventListener("click", () => editor.zoomBy(0));
// The size panel opens below its button by anchor positioning in css/app.css;
// a browser without it gets the same place from here, from the button's box.
if (!CSS.supports("position-area: block-end")) {
  $("size-panel").addEventListener("toggle", (/** @type {any} */ e) => {
    if (e.newState !== "open") return;
    const panel = $("size-panel");
    const button = $("size-button").getBoundingClientRect();
    panel.style.top = `${button.bottom}px`;
    panel.style.left = `${Math.max(0, button.right - panel.offsetWidth)}px`;
  });
}
$("wrap-toggle").addEventListener("click", () => {
  $("wrap-toggle").setAttribute("aria-pressed", String(editor.toggleWrap()));
});
// A pointer on the button leaves the focus where it was, so that closing the
// changes gives it back there, to the text if it was in the text.
$("diff-button").addEventListener("mousedown", (e) => e.preventDefault());
$("diff-button").addEventListener("click", () =>
  showChanges({ before: files.savedText, after: editor.text, since: files.savedBy, jumpTo: (line) => editor.jumpTo(line, 1) }),
);

// The editor starts empty and offers to open a document. ?doc= opens a
// document of this site directly, for links and for the browser check; only
// an XML file under data/ is accepted, so the parameter cannot reach
// elsewhere. Its name may hold any character but those that would change the
// address it is fetched from (? # % \ and control characters). A refused
// address, and one that does not load, is named on the start page.
/** @param {string} note */
const showStart = (note) => {
  document.body.dataset.empty = "";
  $("start").hidden = false;
  if (note) report("error", note);
};
const requested = new URLSearchParams(location.search).get("doc");
if (requested && /^data\/[^?#%\\\0-\x1f\x7f]+\.xml$/.test(requested) && !requested.includes("..")) {
  files.load(requested).then((why) => {
    if (why && !opened) showStart(t("start.addressNames", { path: requested, reason: why }));
  });
} else showStart(requested ? t("start.addressRefused", { path: requested }) : "");
// The start page says how saving goes in this browser.
$(canWriteInPlace() ? "start-save-download" : "start-save-file").hidden = true;
$("start-open").addEventListener("click", () => $("tei-open").click());
attachTooltips();
$("start-docs").addEventListener("click", () => $("docs-button").click());
