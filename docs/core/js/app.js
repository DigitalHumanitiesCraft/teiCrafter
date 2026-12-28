// Composition root: the only module that reads the edition. It loads the
// action registry, creates editor, facsimile, checks and dialogs, connects
// them, and opens a document. The tasks live in their own modules: the checks
// and what they show (js/checks.js), working state and acceptance
// (js/acceptance.js), the programmatic edits of a save (js/savepath.js), the
// views of the text pane (js/views.js), the facsimile (js/facsimile.js), the
// open work with F8 (js/nextspot.js), the editor code (js/pseudonym.js) and
// the status area (js/status.js).

import { createAcceptance } from "./acceptance.js";
import { createApparatusFiles } from "./apparatusfiles.js";
import { attributesOf, checkAgainstSchema, elementSuggestions, entryFor, holdsOne, loadActions, missing, offered, standsHere, tags, unwrapChanges, withAttributes, wrapChanges, wrapping } from "./actions.js";
import { elementsAround, valuesShown } from "./around.js";
import { zoneKind } from "./attached.js";
import { fillChanges } from "./changes.js";
import { createColumns } from "./columns.js";
import { commentsExtension, createCommentField } from "./commentfield.js";
import { attachedOf, bordersPassage, companionEdit, companionElements, companionOf, companionsExtension, companionsOf, companionText, createCompanionView, loadCompanions, pointedOf, renameSpec } from "./companions.js";
import { createChecks, fitCheckLabels, patternCheck, whyUnchecked } from "./checks.js";
import { parseDate } from "./dates.js";
import { createDocumentList } from "./docs.js";
import { withoutDate } from "./edition-check.js";
import { createEditor } from "./editor.js";
import { createFacsimile } from "./facsimile.js";
import { exchange, exchangeOffer } from "./exchange.js";
import { createPageNavigation } from "./pagenavigation.js";
import { createPalette } from "./palette.js";
import { commentFiles, createFolderPicker, filesToOpen, folderDocuments, folderOfHandle } from "./folder.js";
import { createFolderReader } from "./folderreader.js";
import { createFolderSearch } from "./foldersearch.js";
import { createFolderWork } from "./folderwork.js";
import { createGoTo } from "./goto.js";
import { explanation, WORDS } from "./explain.js";
import { canWriteInPlace, createFiles, decodeXml } from "./files.js";
import { createMarkCard, describeMark } from "./markcard.js";
import { createMarkDialog } from "./markdialog.js";
import { createActionMenu, keptProblem, passageAt } from "./menu.js";
import { attachMenus } from "./menus.js";
import { createNewDocument } from "./newdoc.js";
import { createNumberingView } from "./numberingview.js";
import { createNextSpot } from "./nextspot.js";
import { declarationEdits, dropProposal, partEntries, proposalField } from "./proposals.js";
import { createPseudonym } from "./pseudonym.js";
import { fold, parseRegisterFile, referenceForms, registerEntries, useLocalRegisters } from "./register.js";
import { createRegisterChange } from "./registerchange.js";
import { createRegisterPanel } from "./registerpanel.js";
import { createRegisterPlaces } from "./registerplaces.js";
import { createUnfinished } from "./unfinished.js";
import { createReview } from "./review.js";
import { checkedPlan, createSavePath } from "./savepath.js";
import { acceptanceScope, WHOLE } from "./scope.js";
import { schemaReader } from "./schema.js";
import { createSettings } from "./settings.js";
import { createShortcuts, isMac, keyLabel } from "./shortcuts.js";
import { createLinkHistory, plainText } from "./linkhistory.js";
import { createWordField, PROPOSAL_KEY } from "./wordfield.js";
import { proposing } from "./wordproposal.js";
import { escapeText } from "./lib/escape.js";
import { scan } from "./lib/xmlscan.js";
import { createWorkerClient } from "./lib/worker-client.js";
import { createWorkNotes, notesOf } from "./worknotes.js";
import { openWorkFor } from "./openwork.js";
import { changePair, idsOutside, pairAt, pairTarget, readingIn, removePair, setPair, suggestSecond } from "./pairs.js";
import { likelyFirst, isInFirstHalf, paragraphAt, PARTS, partChanges, restoreAt } from "./parts.js";
import { addedLines, createPlacementCheck, openElementsAt, TEXT as PLACEMENT } from "./placement.js";
import { edition } from "./slots.js";
import { attachSplit } from "./split.js";
import { openSpotsField, openSpotsIn, setOpenSpots } from "./spots.js";
import { list, t } from "./labels.js";
import { createStatus, reportUnhandled } from "./status.js";
import { caretStart, documentFacts, parseXml, pointerTargets, pointsTo } from "./tei.js";
import { crossesCell, isMark, LETTER_KEYS, markName, shownPart, wordView } from "./textview.js";
import { elementLabel, elementText, insideWord, readReserved, RESERVED_LIMIT, unitsAround, wordLines } from "./words.js";
import { attachTooltips } from "./tooltip.js";
import { $, ask, icon, preferences, sameDoc } from "./ui.js";
import { identify, valuesProblem } from "./valueeditors.js";
import { chooseSchema, createRulesChecker, createValidator } from "./validate.js";
import { createRulesDialog } from "./rulesdialog.js";
import { createViews } from "./views.js";
import { createImageSheet, imageSheetExtension } from "./imagesheet.js";
import { createCrossFiles } from "./crossfiles.js";
import { inPlace, renamedIncludes } from "./includes.js";
import { EditorState, EditorView, Prec, ViewPlugin } from "../vendor/codemirror/codemirror.js";

/**
 * The reading version: on a small touch screen, or on every touch screen where
 * the edition says so (readingVersion), the document is read, not edited,
 * since a phone keyboard and a finger cannot place markup with care.
 * A narrow window on a computer stays a full editor. Decided once at load, so
 * turning a tablet while editing never takes the editor away. CSS reads the
 * attribute on the root element.
 */
const reading = matchMedia(edition.readingVersion === "touch" ? "(pointer: coarse) and (hover: none)" : "(pointer: coarse) and (hover: none) and (max-width: 37.5rem), (pointer: coarse) and (hover: none) and (max-height: 37.5rem)").matches;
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
    companionView?.show("");
    editor.jumpTo(line, column);
  },
  // Without a document the status area is hidden, so a report, such as the reason a file was refused, stands on the start page.
  () => ("empty" in document.body.dataset ? $("start-note") : null),
  () => {
    const companion = $("companion-editor");
    if (companion.hidden) editor.focus();
    else /** @type {HTMLElement | null} */ (companion.querySelector(".cm-content"))?.focus();
  },
);
const { report } = status;

/** The place a standing note asks to look at, following the edits in it; null where any edit ends the note. @type {{ from: number, to: number } | null} */
let notePlace = null;
/**
 * Shows what an edit did that the person should know or check. The note
 * stays beside the findings of the checks until an edit elsewhere, an undo,
 * another report or its button ends it. What typing letters adds joins the
 * note that still stands there, since that one is not settled by it.
 * @param {string} message "" ends the standing note, which no longer holds
 * @param {{ from: number, after: number, letters?: boolean } | null} [place] its start, the number of characters behind it and whether letters were typed
 */
function note(message, place = null) {
  if (!message) return noteEdited(null);
  const standing = place?.letters && notePlace ? status.noted() : "";
  if (standing.includes(message)) return;
  if (!standing) notePlace = place && { from: place.from, to: editor.state.doc.length - place.after };
  status.setNote(standing ? `${standing} ${message}` : message);
}
/** The place of changes already written, for a note on them. @param {{ from: number, to: number, insert?: string }[]} changes in positions before them */
function placeAfter(changes) {
  const before = editor.state.doc.length - changes.reduce((sum, c) => sum + (c.insert ?? "").length - (c.to - c.from), 0);
  return { from: Math.min(...changes.map((c) => c.from)), after: before - Math.max(...changes.map((c) => c.to)) };
}
/** Ends the note after an edit outside its place. @param {import("../vendor/codemirror/codemirror.js").ChangeSet | null} changes null for an edit that is none of the document or takes one back */
function noteEdited(changes) {
  const place = notePlace;
  let inside = !!place && !!changes;
  changes?.iterChangedRanges((from, to) => (inside &&= !!place && from >= place.from && to <= place.to));
  notePlace = inside && place && changes ? { from: changes.mapPos(place.from, -1), to: changes.mapPos(place.to, 1) } : null;
  if (!notePlace) status.clearNote();
}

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
  return { wellFormed: limit("wellFormed", 10000), patterns: limit("patterns", 2000), validation: limit("validation", 60000), rules: limit("rules", 60000) };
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
/** The project rules of the edition with the worker of their automatic phase; null without them. The dialog has a worker of its own. */
const projectRules = edition.projectRules ? { slot: edition.projectRules, checker: createRulesChecker(LIMITS.rules) } : null;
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
/**
 * The folder the person opened for its documents (slot folder), with the key
 * its entries begin with, and the entry the open document was opened from,
 * which it stays while the document saves to the handle it was opened with.
 */
let folder = /** @type {import("./folderreader.js").OpenFolder | null} */ (null);
/** The reading of the notes beside the document opened last. @type {Promise<unknown>} */
let notesRead = Promise.resolve();
/** The access of the program that gives the folder (slot folder.open). @type {import("./folderwork.js").FolderWork | null} */
let folderWork = null;
let fromFolder = { opened: -1, path: "", handle: /** @type {any} */ (null) };
/** The path the list knows the open document by. */
const listPath = () => (fromFolder.opened === opened && fromFolder.handle === files.handle ? fromFolder.path : files.path);
/** The text view of the edition, which draws a mark that lacks a value its registry entry requires. */
/** The indices other files reserve, as read with the open document (words.reserved). @type {import("./words.js").ReservedRead} */
let reserved = { value: null, why: "" };
const textViewConfig = {
  ...edition.textView,
  // What the anchors of the apparatus stand for, since a refusal that names the element alone says nothing to the person.
  labels: edition.apparatus ? { [edition.apparatus.anchor]: t("apparatus.anchorLabel", { label: edition.apparatus.label }) } : undefined,
  // An element chosen beside the registry is drawn and opened like every mark.
  otherMarks: edition.otherElements,
  missing: (/** @type {string} */ name, /** @type {string} */ attrs) => {
    const values = attributesOf(`<${name}${attrs}>`);
    const entry = entryOf(name, values);
    return !!entry && missing(entry, values).length > 0;
  },
  action: (/** @type {string} */ name, /** @type {string} */ attrs) => entryOf(name, attributesOf(`<${name}${attrs}>`))?.id ?? "",
  // The label of a pair says what choosing it does, so its readings go by their names as marks.
  titleOf: (/** @type {string} */ name, /** @type {string} */ attrs) => {
    const entry = entryOf(name, attributesOf(`<${name}${attrs}>`));
    return entry && !entry.pair ? entry.label : "";
  },
  second: (/** @type {string} */ name, /** @type {string} */ before) => registry.actions.some((a) => !a.refused && a.pair?.element === name && a.element === before),
  words: edition.words,
  reserved: () => reserved,
  letters: () => offered(registry.actions, "text").some((a) => a.where === "inside" || a.where === "both"),
  // A companion keeps the passages it places in the text, whatever happens to the words they end at.
  pointedFrom: (/** @type {string} */ id, /** @type {"start" | "end" | undefined} */ side) =>
    companionsOf(editor.state).filter((c) => pointedOf(c).has(id) && (!side || !edition.apparatus || bordersPassage(c, edition.apparatus, id, side))).map((c) => c.name),
  imageAttribute: edition.facsimileZones?.attribute,
  passageAnchor: edition.apparatus?.anchor,
  insertions: edition.insertions,
  writtenForm: edition.writtenForm,
};
/** The document as the word model reads it. */
const docLike = () => ({ length: editor.state.doc.length, sliceString: (/** @type {number} */ a, /** @type {number} */ b) => editor.slice(a, b) });
/**
 * How a passage stands to the words of the edition, for the place an action
 * names (`where`), or null without a word model.
 * @param {number} from @param {number} to
 */
const wordPlaceOf = (from, to) =>
  edition.words ? { inside: insideWord(docLike(), from, to, edition.words, wordView(textViewConfig, "lines")), letters: views.mode === "text" && !!views.tv?.letters(editor.state) } : null;
/** Why an action does not stand at a passage, or "". @param {import("./actions.js").LoadedAction} action @param {number} from @param {number} to @param {boolean} [chosen] whether the passage is what the person selected */
const placeProblemOf = (action, from, to, chosen = true) => {
  if (action.holds && !holdsOne(editor.slice(from, to), action.holds)) return t("menu.onlyOne", { label: action.label, element: elementLabel({ ...wordView(textViewConfig, "lines"), config: /** @type {any} */ (edition.words) }, action.holds, action.holds) });
  const at = wordPlaceOf(from, to);
  return !at || standsHere(action, at.inside, chosen && at.letters) ? "" : t(action.where === "inside" ? "menu.onlyInside" : "menu.onlyAround", { label: action.label });
};
/** The order in which a tag the editor writes names its attributes. */
const attributeOrder = edition.writtenForm?.attributeOrder ?? "given";
/**
 * The changes that write tags around a passage in the form the edition asks
 * for (writtenForm): around whole words on lines of their own each tag takes
 * a line of its own.
 * @param {number} from @param {number} to @param {{ open: string, close: string }} written @param {[number, number]} [kept]
 */
const wrapWritten = (from, to, written, kept) =>
  wrapChanges(from, to, written, kept, edition.writtenForm?.block && edition.words ? wordLines(docLike(), from, to, edition.words, wordView(textViewConfig, "lines")) : null);
// A passage holds complete elements within the root of the text view, no block, cell, page or column break, since a
// mark stands within one line of the text view, and only the elements an edition that restricts passages names.
// Actions and proposals share these rules.
/** @type {import("./menu.js").PassageRules} */
const passageRules = {
  only: edition.passages?.elements ?? null,
  blocks: [...edition.textView.blocks, ...(edition.textView.root === (edition.textView.container ?? "text") ? ["front", "body", "back"] : []), ...(edition.textView.cells ?? []), edition.textView.pageBreak, edition.textView.columnBreak].filter(Boolean),
  lineBreak: edition.textView.lineBreak,
  root: { name: edition.textView.root, shown: (s) => shownPart(s, textViewConfig) },
};
let scrollFrame = 0;

/** The key of the palette; on macOS the command key with a comma belongs to the browser. */
const PALETTE_KEY = isMac() ? "Ctrl-," : "Mod-,";
/** The palette of signs, null where the edition names none or the document is only read. @type {ReturnType<typeof createPalette> | null} */
let palette = null;

/** The keys the application binds in the editor, each with the words the overview of shortcuts shows (js/shortcuts.js). */
const commands = [
  { key: "Mod-s", run: () => (menu.leave(), files.save(), true), label: t("save.button") },
  { key: "F8", run: () => nextSpot.nextOpenSpot(), label: t("keys.next") },
  { key: "Mod-.", run: () => menu.open(true), label: t("keys.menu") },
  ...(edition.insertions?.groups || edition.insertions?.forms ? [{ key: PALETTE_KEY, run: () => (palette?.open(), true), label: t("palette.key") }] : []),
  ...(edition.folder && !reading ? [{ key: "Mod-Shift-f", run: () => (searchFolder(), true), label: t("search.label") }] : []),
  ...(edition.words?.field ? [{ key: "F2", run: () => (wordField?.edit(), true), label: t("wordfield.change", { label: edition.words.field.label }) }] : []),
  ...(proposing(edition.words) ? [{ key: PROPOSAL_KEY, run: () => wordField?.accept() ?? false, label: t("keys.proposal", { label: edition.words.field.label }) }] : []),
];

/** The files of the stand-off apparatus where the edition names one, set once the text view is known; its findings join those of the files. @type {ReturnType<typeof createApparatusFiles> | null} */
let apparatus = null;
/** The field for comments beside the text (js/commentfield.js). @type {ReturnType<typeof createCommentField> | null} */
let commentField = null;
/** The line about the word at the caret, below the text. @type {ReturnType<typeof createWordField> | null} */
let wordField = null;
/** The field that goes to a passage by its identifier. @type {ReturnType<typeof createGoTo> | null} */
let goTo = null;

/** The page field, the column buttons and the place in the address (js/pagenavigation.js), null where the edition names none. @type {ReturnType<typeof createPageNavigation> | null} */
let pageNavigation = null;
/** The sheet of the attached document, null without one (js/imagesheet.js). @type {ReturnType<typeof createImageSheet> | null} */
let imageSheet = null;
/** Shows the page of a place of the text, unless a region chosen in the image keeps its page. @param {number} pos */
const followPage = (pos) => {
  if (!imageSheet?.holds) viewer.show(editor.pageAt(pos));
};
/** The rows of the counted passages (js/numberingview.js), null where the edition counts none. @type {ReturnType<typeof createNumberingView> | null} */
let numberingView = null;

/** What the files say about each other. The companions are read with them, with the files at rest, so the first letter typed at a passage of a large companion does not wait for it. */
const crossFiles = createCrossFiles({ outside: edition.externalTargets ?? undefined, onRead: (loaded) => edition.words && loaded.forEach(pointedOf) });
const editor = createEditor($("editor"), {
  elements: elementSuggestions(registry.actions, edition.elements),
  completeEndTags: edition.xmlView.completeEndTags,
  pageBreak: edition.textView.pageBreak,
  fold: edition.xmlView.fold,
  foldExtraTargets: edition.apparatus ? (state, pos) => apparatus?.coveringAnchors(state, pos) ?? [] : undefined,
  onFoldRefuse: (message) => (status.setRefusal ? status.setRefusal(message) : report("", message)),
  // The reading version offers no command of the editor and no edit: no keyboard opens and no caret writes.
  keys: reading ? [] : commands,
  extensions: [
    proposalField,
    openSpotsField,
    edition.apparatus
      ? Prec.high(
          ViewPlugin.fromClass(
            class {
              /** @param {import("../vendor/codemirror/codemirror.js").ViewUpdate} u */
              update(u) {
                if (u.docChanged) apparatus?.onChange(u.changes, u.startState.doc, u.state.doc);
              }
            },
          ),
        )
      : [],
    edition.attached && !reading
      ? imageSheetExtension(() => {
          imageSheet?.changed();
          files.updateMark();
        })
      : [],
    edition.apparatus ? commentsExtension((done) => commentField?.follow(done)) : [],
    reading ? [EditorView.editable.of(false), EditorState.readOnly.of(true)] : [],
    edition.companions
      ? [
          companionsExtension((state, changes) => companionsChanged(state, changes)),
          // While a companion is shown the document has no focus, so a selection set in it comes from a step that leads to a place of the document, such as the next open spot or a page of the facsimile, and the document is shown.
          EditorView.updateListener.of((u) => {
            if (companionView?.shown && u.transactions.some((tr) => tr.selection && !tr.isUserEvent("undo") && !tr.isUserEvent("redo"))) companionView.show("");
          }),
        ]
      : [],
  ],
  onChange(changes, beforeDoc, stepped) {
    const doc = editor.state.doc;
    noteEdited(stepped ? null : changes);
    apparatus?.onChange(changes, beforeDoc, doc);
    crossFiles.onChange(changes, beforeDoc, doc);
    facsimile.noteChange(changes, beforeDoc, doc);
    status.clearRefusal?.();
    checks.onEdit(changes, beforeDoc);
    wordField?.note(changes, beforeDoc, doc);
    views.follow?.(changes, beforeDoc, doc);
    checks.release();
    // A card describes positions of the text it opened on.
    card.close();
    menu.leave();
    review.sync();
    checks.schedule();
    files.updateMark();
    registerPanel.changed();
    imageSheet?.textChanged();
    numberingView?.changed(changes);
    commentField?.changed(changes);
    linkHistory.changed(changes);
    registerPlaces?.changed(listPath(), changes);
    folderSearch?.changed(listPath(), changes);
    pageNavigation?.changed(changes, beforeDoc, doc);
    nextSpot.changed(changes);
  },
  onCaret(offset) {
    followPage(offset);
    facsimile.caretMoved();
    imageSheet?.caretMoved();
    pageNavigation?.sync();
    menu.hideWithoutSelection();
    nextSpot.caretMoved(offset);
    wordField?.sync();
    numberingView?.caretMoved();
    commentField?.caretMoved();
  },
  onPointerSelect: () => reading || menu.open(false),
  onZoom(percent) {
    // The rows of the counted passages follow the size of the text.
    $("numbering").style.setProperty("--size", String(percent / 100));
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
      if (top === null) return;
      followPage(top);
      commentField?.scrolled(editor.pageAt(top));
    });
  },
});

const facsimile = createFacsimile({
  opened: () => opened,
  manifestFor: edition.manifestFor,
  imageService: edition.imageService,
  pageBreak: edition.textView.pageBreak,
  // A document of the list has an address its images are resolved against; a file of the computer has none.
  source: () => ({ text: withCompanions(editor.text).text, base: files.path ? new URL(files.path, location.href).href : null }),
  // The text goes to the page break of the page, with the caret behind it, so
  // that the image does not follow the scroll back to the page above; the
  // focus stays on the button.
  onTurn(index) {
    viewer.show(index);
    const at = editor.pageStarts()[viewer.index];
    if (at !== undefined) {
      const slice = editor.slice(at, Math.min(editor.state.doc.length, at + 4096));
      const end = slice.indexOf(">");
      editor.showPage(end >= 0 ? at + end + 1 : at);
    }
  },
  zones: edition.facsimileZones && { ...edition.facsimileZones, columnBreak: edition.textView.columnBreak },
  prefs,
  onPage: () => pageNavigation?.sync(),
  selected() {
    const { from, to, head } = editor.view.state.selection.main;
    const starts = editor.pageStarts();
    const page = editor.pageAt(from);
    const start = starts.length && starts[0] <= from ? starts[page] : 0;
    return { text: editor.slice(start, to), from: from - start, page, backward: head < to, ahead: editor.slice(from, Math.min(editor.state.doc.length, from + 2048)) };
  },
  // The text of a page runs from its page break to the next, counted as the page buttons count them.
  pageText(index) {
    const breaks = editor.pageStarts();
    const len = editor.state.doc.length;
    if (!breaks.length) return index === 0 ? { from: 0, text: editor.docText() } : null;
    const from = breaks[index];
    return from === undefined ? null : { from, text: editor.slice(from, breaks[index + 1] ?? len) };
  },
  select: (pos) => editor.select(pos, pos),
  regions: !edition.attached || reading ? undefined : {
    pickable: new Set(edition.attached.kinds.map((/** @type {import("./attached.js").KindSlot} */ k) => zoneKind(k, edition.facsimileZones.kinds))),
    under: (ids, spot, line) => imageSheet?.under(ids, spot, line) ?? false,
    changed: () => imageSheet?.regionsChanged(),
  },
});
const { viewer } = facsimile;
if (edition.pageNavigation) {
  pageNavigation = createPageNavigation({
    editor,
    viewer,
    slot: edition.pageNavigation,
    pageTemplate: edition.textView.placeLabels?.page,
    pageBreak: edition.textView.pageBreak,
    columnBreak: edition.textView.columnBreak,
    labels: facsimile.labels,
    turn: facsimile.turn,
    path: () => files.path,
  });
}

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

/** Whether the working state is kept for the whole document or per division (js/scope.js). */
const scope = acceptanceScope(edition.acceptance);
/** The stored state of a text the worker read as well-formed: revisionDesc/@status as it read it, or per division as the scanner reads it. @param {string} text @param {{ status: string }} facts */
const storedStatus = (text, facts) => (scope.divided(text) ? scope.status(text) : facts.status);

const checks = createChecks({
  editor,
  parser,
  patterns,
  validator,
  schemaReady,
  limits: LIMITS,
  registry,
  rules: openWorkRules,
  references: (texts) => ({ external: edition.externalTargets, targets: companionTargets(texts) }),
  hasExternal: !!edition.externalTargets,
  wanted: () => apparatus?.wanted() ?? null,
  acceptanceSlot: edition.acceptance ?? null,
  companions: edition.companions
    ? { key: () => companionsOf(editor.state), edited: () => companionsTouched, inPlace: withCompanions, problems: () => [...companionProblems(), ...(apparatus?.findings() ?? [])], files: () => companionsOf(editor.state), readable: companionsReadable, faults: crossFindings }
    : edition.apparatus
      ? { key: () => null, inPlace: (text) => ({ text, origin: (line) => ({ file: "", line }) }), problems: () => apparatus?.findings() ?? [] }
      : undefined,
  opened: () => opened,
  name: () => files.name,
  status,
  projectRules,
  storedStatus,
  manuscript: edition.textView.lineNumbers ? edition.textView : null,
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
  rulesLabel: edition.projectRules?.label ?? "",
  scope,
  schemaReady,
  report,
  // The list of documents is built after the files.
  onState: () => {
    if (editorReady) rememberFileAnswer();
  },
  others: () => companionsOf(editor.state).map((c) => `${c.name}\0${companionText(c)}`).join("\0"),
  othersDocs: () => companionsOf(editor.state),
  // A companion whose check has not answered for its present doc counts as well, so an acceptance never runs ahead of it.
  othersFaults: () => [
    ...companionsOf(editor.state)
      .filter((c) => {
        const answer = companionAnswer(c);
        return !answer || answer.state === "error" || answer.state === "unchecked";
      })
      .map((c) => ({ message: c.name, inherited: false })),
    ...crossFaults(),
  ],
});

/** Settles the notes whose comments the save wrote. They belong to the file in the folder, so a document saved elsewhere leaves them. @param {any} written the state that was saved */
async function keepNotes(written) {
  const { handle } = files;
  const from = fromFolder;
  if (from.opened === opened && from.handle !== handle) {
    const same = await Promise.resolve(from.handle?.isSameEntry?.(handle)).catch(() => false);
    await commentField?.settled();
    if (from.opened !== opened || files.handle !== handle) return;
    if (!same) return commentField?.attach(null);
    from.handle = handle;
  }
  await commentField?.saved(written);
}

const savePath = createSavePath({ editor, checks, acceptance, pseudonym, editorRecord: edition.editorRecord, scope });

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
  onSaved(overwrote, written) {
    if (overwrote) documentList.forget(overwrote);
    linkHistory.saved();
    showMeta();
    registerPanel.refresh();
    void keepNotes(written);
  },
  alsoUnsaved: () => commentField?.draft() ?? "",
  prefs,
  alsoTyped: () => JSON.stringify(commentField?.pending() ?? null),
  settled: () => commentField?.settled() ?? Promise.resolve(),
  // A note its file could not take is in no draft.
  kept: async () => !commentField?.notesUnsaved && ((await folderWork?.kept()) ?? false),
  onData: (name, text, file) => folderWork?.onData(name, text, file),
  onMark: () => folderWork?.onChange(),
  holdStatus: checks.holdStatus,
  statusMark: status.mark,
  // A plain text becomes a new document through the form, where the edition offers new documents.
  onText: edition.newDocument && !reading ? (text, name) => newDocument?.start({ text, name }) : undefined,
  madeNote: edition.documents ? t("newdoc.listNote") : "",
  companions: edition.companions
    ? {
        roles: edition.companions.roles,
        load: (list) => editor.dispatch(loadCompanions(list.map(companionOf))),
        texts: () => new Map(companionsOf(editor.state).map((c) => [c.name, companionText(c)])),
        docs: () => new Map(companionsOf(editor.state).map((c) => [c.name, c.doc])),
        rename: (names) => editor.dispatch(renameSpec(names, companionsOf(editor.state), renamedIncludes(editor.docText(), names))),
      }
    : null,
  attached: edition.attached && !reading ? { name: edition.attached.file, take: (from) => imageSheet?.take(from) } : null,
  // The indices other files reserve are read with each document; a missing or malformed file leaves none.
  sideFile: edition.words?.reserved
    ? {
        name: edition.words.reserved.file,
        limit: RESERVED_LIMIT,
        take(found) {
          const { file, path } = /** @type {{ file: string, path: string[] }} */ (edition.words?.reserved);
          if (!found) reserved = { value: null, why: t("words.reservedNone", { file }) };
          else if ("why" in found) reserved = { value: null, why: t("words.reservedMissing", { file, reason: found.why }) };
          else reserved = readReserved(found.text, path);
        },
      }
    : null,
});

useLocalRegisters((name) => files.dataText(name));
// A register file served without a rule for its identifiers answers whether a value is one of them from its entries, so it is read at once.
for (const r of Object.values(edition.registers)) if (r.file && !r.isId) registerEntries(r).catch(() => {});

/** The places where the action registry points into a register. @param {string} key */
const registerForms = (key) => referenceForms(registry.actions, key, edition.registers);
/** What the links of the documents say about the next one, for the annotation dialog and the search of the register. */
const linkHistory = createLinkHistory({
  registers: reading ? {} : edition.registers,
  forms: registerForms,
  doc: () => editor.state.doc,
  ask: (question) => checks.links(question),
  ready: () => registerPanel.respelled(),
});

/** How much of the text around a link is read for the words beside it. */
const BESIDE = 600;
/**
 * Where a link of the open document stands, with the words around it, for telling namesakes apart.
 * @param {number} from
 */
function placeOfLink(from) {
  const { doc } = editor.state;
  const word = edition.words?.element ?? "";
  const page = facsimile.labels()[editor.pageAt(from)];
  // A piece begins behind the first tag it cuts and ends before the last one.
  const before = doc.sliceString(Math.max(0, from - BESIDE), from).replace(/^[^<>]*>/, "").replace(/<[^>]*$/, "");
  const after = doc.sliceString(from, from + BESIDE).replace(/<[^>]*$/, "");
  const text = `${plainText(before, word).split(" ").slice(-4).join(" ")} ${plainText(after, word).split(" ").slice(0, 6).join(" ")}`.trim();
  return page ? t("linked.placeOn", { page, text }) : t("linked.place", { text });
}

const columns = createColumns(prefs);
/** Goes from the right column to a passage of the text. @param {number} from @param {number} to */
function showPassage(from, to) {
  companionView?.show("");
  // A reading version that shows one pane at a time turns to the text the entry leads to.
  if (reading) views.showInReading("text");
  editor.select(from, to);
}

/** Opens a document of the folder after the question about unsaved work, and says whether it is open. @param {string} path */
async function changeTo(path) {
  if (!(await files.mayDiscard())) return false;
  await openFromFolder(path);
  return path === listPath();
}

/**
 * Opens a document of the folder at a place.
 * @param {string} path @param {import("./hitlist.js").Place} hit
 * @returns {Promise<"shown" | "kept" | "moved">} "kept" where the person or a fault kept the open document, "moved" where the place is no longer there
 */
async function openPlace(path, { from, to, raw, beside }) {
  if (path !== listPath() && !(await changeTo(path))) return "kept";
  companionView?.show(beside ?? "");
  if (beside) return "shown";
  if (editor.slice(from, from + raw.length) !== raw) return "moved";
  editor.select(from, to);
  return "shown";
}

/** The plain form of each special letter in the search: that of the spelling, with what the edition says for the search alone before it. @type {Record<string, string>} */
const searchLetters = { ...edition.words?.normalised?.letters, ...edition.words?.normalised?.searchLetters };
/** The documents of the opened folder for the search and the register; null without the slot folder and in the reading version. */
const folderReader = edition.folder && !reading
  ? createFolderReader({
      spawn: () => new Worker(new URL("./folder-worker.js", import.meta.url), { type: "module" }),
      // Only data goes to the worker, so the functions of the slots stay here.
      reading: JSON.parse(JSON.stringify({ view: edition.textView, words: edition.words ? { element: edition.words.element, firstChild: edition.words.firstChild, normalised: edition.words.normalised && { attribute: edition.words.normalised.attribute, letters: searchLetters } } : null })),
      folder: () => folder,
      own: () => (folder && listPath().startsWith(folder.key) ? listPath() : ""),
      doc: () => editor.state.doc,
      question: () => linkHistory.question(),
    })
  : null;
const folderSearch = folderReader && createFolderSearch({ reader: folderReader, columns, letters: Object.keys(searchLetters).length > 0, openPlace, report });
/** Shows the search over the folder, with the selected words as its query. */
function searchFolder() {
  const { text } = editor.selection();
  folderSearch?.show(text.length <= 1000 ? plainText(text, edition.words?.element ?? "") : "");
}

/** Whether the text accepted is that of the file, which a change of the register gives another state. */
let acceptedInFile = false;
const registerChange = folderReader && createRegisterChange({
  registers: edition.registers,
  forms: registerForms,
  reader: folderReader,
  files,
  editor,
  companionTexts: () => new Map(companionsOf(editor.state).map((c) => [c.name, companionText(c)])),
  attached: edition.attached ? { name: edition.attached.file, text: () => attachedOf(editor.state)?.doc.toString() ?? "" } : null,
  unfinished: createUnfinished(prefs),
  before: (handles) => folderWork?.onTogether(handles),
  // An acceptance that covered the text covers it still, as in the files.
  apply(changes, inAttached) {
    const covered = acceptance.covers();
    acceptedInFile = !covered && !!acceptance.acceptedDoc && sameDoc(acceptance.acceptedDoc, files.savedDoc);
    const beside = inAttached.length ? attachedOf(editor.state) : null;
    if (changes.length || beside) editor.dispatch({ changes, effects: beside ? [companionEdit(beside, inAttached)] : [] });
    editor.forgetHistory();
    if (covered) acceptance.acceptedDoc = editor.state.doc;
  },
  afterwards(documents) {
    if (acceptedInFile) acceptance.acceptedDoc = files.savedDoc;
    for (const { path, elements } of documents) linkHistory.other(path, folder?.documents.find((d) => d.path === path)?.title ?? path, elements);
    registerPanel.refresh();
    void sayHalfDone();
  },
});
/** Says in the list of documents which changes of the register the browser was closed in, until they are done again. @returns {Promise<string>} */
async function sayHalfDone() {
  const from = folder;
  const said = from ? await registerChange?.halfDone(from.files) : "";
  if (from !== folder) return "";
  $("docs-folder-unfinished").hidden = !said;
  $("docs-folder-unfinished").textContent = said ?? "";
  return said ?? "";
}
const registerPlaces = folderReader && registerChange && createRegisterPlaces({
  registers: edition.registers,
  forms: registerForms,
  reader: folderReader,
  counts: (key) => linkHistory.counts(key),
  writable: (key) => files.dataText(edition.registers[key].local ?? "") !== null,
  unsaved: (key) => files.dataEdited(edition.registers[key].local ?? ""),
  openPlace,
  report,
  change: registerChange,
});

const registerPanel = createRegisterPanel({
  registers: edition.registers,
  actions: () => registry.actions,
  docText: () => editor.docText(),
  select: showPassage,
  files: reading
    ? null
    : {
        open: openRegisterFile,
        edited: (name) => files.dataEdited(name),
        isOpen: (name) => files.dataText(name) !== null,
        text: (name) => files.dataText(name),
        write: (name, text) => files.setData(name, text),
      },
  authorities: edition.authorities,
  spellings: (key) => linkHistory.spellings(key),
  places: registerPlaces,
  columns,
});

/** The registry entry a mark or proposal belongs to, by its element and fixed values. @param {string} element @param {Record<string, string>} [attrs] */
const entryOf = (element, attrs = {}) => entryFor(registry.actions, element, attrs);
/** The registry entry that writes the mark of a proposal. @param {string} element @param {Record<string, string>} attrs */
const entryWriting = (element, attrs) => entryFor(wrapping(registry.actions), element, attrs);
/** The pair a mark in the text view is a reading of, with its registry entry, or null. @param {import("./textview.js").Mark} mark */
function pairOf(mark) {
  for (const action of registry.actions) {
    if (action.refused || !action.pair || ![action.element, action.pair.element].includes(mark.name)) continue;
    const pair = pairAt(docLike(), mark.openFrom, action);
    if (pair && [pair.first.openFrom, pair.second?.openFrom].includes(mark.openFrom)) return { action, pair };
  }
  return null;
}
/** The registry entry of a mark in the text view; an element a pair would write is none of its marks outside one. @param {import("./textview.js").Mark} mark */
const entryOfMark = (mark) => {
  const entry = entryOf(mark.name, attributesOf(`<${mark.name}${mark.attrs}>`));
  return pairOf(mark)?.action ?? (entry?.pair ? undefined : entry);
};

/**
 * The tags an action writes around a selection, or null with the reason in
 * the status area, so nothing half-written appears: a value XML cannot hold.
 * A preview asks `quiet`, since it writes nothing and must not report as if
 * it had tried.
 * @param {import("./actions.js").LoadedAction} action @param {Record<string, string>} attrs @param {boolean} [quiet]
 */
function tagsOf(action, attrs, quiet = false) {
  try {
    return tags(action, attrs, attributeOrder);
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
  links: { proposals: linkHistory.proposals, place: placeOfLink },
  documentDate: () => edition.documentDate(editor.docText(), { parseDate: (/** @type {string} */ text, /** @type {any} */ ctx) => parseDate(text, ctx, edition.dateWords.months) }),
  months: edition.dateWords.months,
  /** Whether incomplete dates are completed from the date of the document, as the edition says. */
  completes: edition.documentDate !== withoutDate,
  // A register file of the computer is held by the save path, which writes a new entry with the next save of the document.
  registerFiles: reading
    ? undefined
    : {
        text: (/** @type {string} */ name) => files.dataText(name),
        open: (/** @type {import("./valueeditors.js").Register} */ r) => openRegisterFile(r),
        write(/** @type {string} */ name, /** @type {string} */ text) {
          files.setData(name, text);
          registerPanel.refresh();
        },
      },
};

/**
 * Opens the register file of the computer a register names and shows the
 * register as read from it: from the folder the person opened for its
 * documents where the file lies at its top, else from a click through the
 * open dialog.
 * @param {import("./valueeditors.js").Register} r
 */
async function openRegisterFile(r) {
  const inFolder = folder ? await folder.files.get(/** @type {string} */ (r.local)) : undefined;
  const text = await files.openData(/** @type {string} */ (r.local), (read) => void parseRegisterFile(read, r), inFolder);
  if (text !== null) registerPanel.refresh();
  return text;
}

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
 * @param {number} [place] where the element is written, by default the first change
 * @returns {Promise<{ state: "ok" | "refused" | "unchecked" | "stale", message: string, moved?: boolean }>} `moved` where the person selected something else meanwhile
 */
async function placeChecked(element, changes, effects = undefined, force = false, place = Math.min(...changes.map((c) => c.from)), wanted = () => true) {
  const plan = editor.plan(changes, effects);
  const { selection } = editor.state;
  if (!force) {
    // The check can take seconds the first time, so the status line says that it runs.
    report("", t("placement.checking", { element }));
    const asking = status.mark();
    const verdict = await placement.check(editor.text, plan.text, addedLines(editor.docText(), changes));
    if ((verdict.state === "ok" || !wanted()) && status.mark() === asking) report("", "");
    if (!wanted()) return { state: "withdrawn", message: "" };
    if (verdict.state === "refused") {
      const parent = parentAt(place);
      // Places the document already uses come first, since they are where a person looks.
      const used = new Set(scan(editor.docText()).tokens.map((t) => t.name));
      const places = (registry.reader?.parentsOf(element) ?? []).sort((a, b) => Number(used.has(b)) - Number(used.has(a)));
      return { state: "refused", message: PLACEMENT.refused(element, parent, places) };
    }
    if (verdict.state === "unchecked") return { state: "unchecked", message: PLACEMENT.unchecked(verdict.reason) };
  }
  // Who went on to another passage while the schema was asked keeps the selection and the focus there, as in the menu open on it.
  const moved = menu.shown || !editor.state.selection.eq(selection);
  try {
    plan.apply();
  } catch {
    return { state: "stale", message: t("mark.changedWhileChecked") };
  }
  if (!moved) editor.focus();
  return { state: "ok", message: "", moved };
}

/**
 * Writes a wrap once the schema allows it, as placeChecked does, and puts the
 * caret after it as an edit of the application does, so a repeated action
 * letter does not wrap the new element again.
 * @param {string} element @param {{ from: number, to: number, insert: string }[]} changes
 * @param {any[] | undefined} effects @param {boolean} force
 */
async function wrapChecked(element, changes, effects, force) {
  const result = await placeChecked(element, changes, effects, force);
  if (result.state === "ok" && !result.moved) {
    const end = Math.max(...changes.map((c) => c.to)) + changes.reduce((n, c) => n + c.insert.length - (c.to - c.from), 0);
    editor.dispatch({ selection: { anchor: end } });
  }
  return result;
}

// Parts that take the place of a paragraph (js/parts.js), written only where the schema allows them.

/** The parts the registry offers in the current view. */
const partActions = () => offered(registry.actions, views.mode).filter((a) => a.replaces);
/** The parts as restoring reads them. */
const partShapes = () => registry.actions.filter((a) => a.replaces && !a.refused).map((a) => ({ element: a.element, within: /** @type {string} */ (a.within) }));
/** The @resp of an accepted proposal, "" without the slot review. */
const reviewedBy = () => (edition.review ? `#${edition.review.producer.id} #${edition.review.reviewer.id}` : "");
const replaced = () => [...new Set(partActions().flatMap((a) => a.replaces ?? []))];

/**
 * Why the schema refuses a part, with the order in which the parts of its
 * parent can be marked and, for one towards the end of the text, the paragraph
 * that still follows, which often is what the parent may not stand before.
 * @param {import("./actions.js").LoadedAction} action @param {string} text
 * @param {{ pair: { open: number, close: number }, tokens: import("./lib/xmlscan.js").Token[] }} at what paragraphAt found
 */
function partRefused(action, text, at) {
  const within = /** @type {string} */ (action.within);
  const order = partActions().filter((a) => a.within === within).map((a) => a.label);
  const next = at.tokens[at.pair.close + 1];
  let behind = "";
  if (next?.kind === "start" && action.replaces?.includes(next.name) && !isInFirstHalf(at)) {
    const words = text.slice(next.to, text.indexOf(`</${next.name}`, next.to)).replace(/<[^<>]*>/g, "").replace(/\s+/g, " ").trim();
    behind = [...words].length > 40 ? `${[...words].slice(0, 40).join("")}…` : words;
  }
  return PARTS.refused(action.label, within, order, behind);
}

/** Writes a part over the paragraph the selection covers, or says why not. @param {import("./actions.js").LoadedAction} action */
async function writePart(action) {
  const { from, to } = editor.selection();
  const text = editor.docText();
  const at = paragraphAt(text, from, to, action.replaces ?? []);
  if (!at || "reason" in at) return report("", at ? at.reason : PARTS.partial);
  const within = /** @type {string} */ (action.within);
  const result = await placeChecked(action.element, partChanges(text, at, { element: action.element, within }));
  if (result.state === "refused") report("", partRefused(action, text, at));
  else if (result.state !== "ok") report("", result.message);
}

/** Turns the part around the selection back into its paragraph. */
async function restorePart() {
  const { from, to } = editor.selection();
  const paragraph = replaced()[0] ?? "p";
  const found = restoreAt(editor.docText(), from, to, partShapes(), paragraph, reviewedBy());
  if (!found) return;
  if ("reason" in found) return report("", found.reason);
  const result = await placeChecked(paragraph, found.changes);
  if (result.state !== "ok") report("", result.state === "refused" ? t("parts.paragraphRefused") : result.message);
}

/** The elements around a place whose attributes the registry edits. @param {number} from @param {number} to */
const around = (from, to) =>
  elementsAround(editor.docText(), from, to, registry.actions, (name, attrs) => isMark(textViewConfig, name, attrs) && (attrs !== undefined || typeof edition.textView.marks?.[name] !== "object"), edition.words?.element ?? null)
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
  const next = withAttributes(tag, changes, attributeOrder);
  if (next.tag === null) report("error", t("card.notChanged", { reason: next.reason }));
  // An attribute left as it was is no edit.
  else if (next.tag !== tag) editor.replace(at.openFrom, at.openTo, next.tag);
};

const openMarkDialog = createMarkDialog({
  editor,
  sources,
  check: schemaCheck,
  tagsOf,
  order: attributeOrder,
  wrap: wrapWritten,
  onStale: stale,
  reader: () => registry.reader,
  parentAt,
  guard: (action, changes, effects, force) => wrapChecked(action.pair ? /** @type {string} */ (action.within) : action.element, changes, effects, force),
});

// Paired readings (js/pairs.js): the dialog asks for the second one, and the card of either changes or removes the pair.

const pairContext = () => ({ words: edition.words, view: wordView(textViewConfig, "lines"), block: !!edition.writtenForm?.block });
/** What a pair does to the normalised reading of its word, in words, "" where nothing. @param {import("./pairs.js").PairOutcome} outcome */
function wordReads(outcome) {
  if ("refused" in outcome) return "";
  const { attribute } = edition.words?.normalised ?? { attribute: "" };
  const label = edition.words?.field?.attribute === attribute ? edition.words.field.label : `@${attribute}`;
  if (outcome.reads !== undefined) return t("pair.reads", { label, value: outcome.reads });
  if (!outcome.kept) return "";
  return outcome.kept.value ? t("pair.kept", { label, ...outcome.kept }) : t("pair.keptEmpty", { label, expected: outcome.kept.expected });
}
/** Says after an edit of a pair where the normalised reading did not follow, since a person then decides it. @param {import("./pairs.js").PairOutcome} outcome */
const reportKept = (outcome) => {
  if (!("changes" in outcome) || !outcome.kept) return;
  note(wordReads(outcome), placeAfter(outcome.changes));
};
/** The names of the two readings of a pair, the first by its mark. @param {import("./actions.js").LoadedAction} action */
const pairNames = (action) => ({ first: markName(edition.textView, action.element), second: /** @type {import("./actions.js").SecondReading} */ (action.pair).label });

/**
 * Opens the dialog for the second reading of a pair.
 * @param {import("./actions.js").LoadedAction} action @param {{ from: number, to: number }} first the first reading, or what becomes it
 * @param {{ from: number, to: number }} source the passage that must stand as it is until the edit @param {boolean} change
 * @param {string} value @param {(value: string) => import("./pairs.js").PairOutcome} outcome
 */
function openPairDialog(action, first, source, change, value, outcome) {
  const text = editor.slice(first.from, first.to);
  const { element, within, pair } = action;
  openMarkDialog({ ...first, text, markup: !change && scan(text).tokens.length > 0 }, action, undefined, {
    label: pairNames(action).second,
    value,
    change,
    source: { ...source, text: editor.slice(source.from, source.to) },
    outcome,
    preview: (typed) => `<${within}><${element}>${text.trim()}</${element}><${pair?.element}>${escapeText(typed)}</${pair?.element}></${within}>`,
    note: wordReads,
    done: reportKept,
  });
}

/** Asks for the second reading of a selection. @param {import("./actions.js").LoadedAction} action @param {{ from: number, to: number }} sel */
function markPair(action, sel) {
  const context = pairContext();
  const target = pairTarget(docLike(), sel.from, sel.to, action, context);
  if ("refused" in target) {
    report("", target.refused);
    editor.focus();
    return;
  }
  const at = { from: target.from, to: target.to };
  const source = target.unit ? { from: target.unit.from, to: target.unit.to } : at;
  openPairDialog(action, at, source, false, suggestSecond(docLike(), target, action, context), (value) => setPair(docLike(), target, action, value, context));
}

// The text view: the same document with the markup hidden (js/textview.js).

const hooks = {
  // The spots the worker last found, following the edits; the patterns do not run here.
  openWork: (/** @type {string} */ _text, /** @type {import("../vendor/codemirror/codemirror.js").EditorState} */ state) => openSpotsIn(state),
  refresh: (/** @type {import("../vendor/codemirror/codemirror.js").Transaction} */ tr) => tr.effects.some((e) => e.is(setOpenSpots)),
  // The refused edit did not happen, so the explanation is calm, not an error.
  onNote: note,
  onRefuse: (/** @type {string} */ message) => (status.setRefusal ? status.setRefusal(message) : report("", message)),
  // A page divider turns the facsimile to its page.
  onPage: followPage,
  onMarkKey: (/** @type {import("./textview.js").Mark} */ mark) => card.openWithFocus(mark),
  // A typed sign with several meanings.
  onChoose: (/** @type {import("./insert.js").Entry[]} */ entries) => palette?.open(entries),
};

const views = createViews({ editor, checks, viewer, reading, prefs, config: textViewConfig, hooks, report, status, closeCard: () => card.close(), onMode: offerActions });

if (!reading && (edition.insertions?.groups || edition.insertions?.forms)) {
  // The line about the word at the caret is where a person types and has room; the bar takes the button where there is no such line.
  const mount = (/** @type {HTMLElement} */ button) => (edition.words?.field ? $("word-line").append(button) : $("apparatus-button").after(button));
  palette = createPalette({ editor, slot: edition.insertions, prefs, textView: () => (views.mode === "text" ? views.tv : null), ready: () => editor.view.dom.checkVisibility() && !editor.state.readOnly, mount, key: keyLabel(PALETTE_KEY, isMac()), report: hooks.onRefuse });
}

/** The entry of the action menu that marks two words as exchanged or takes it back (js/exchange.js). */
const EXCHANGE = "#exchange";
const exchangeSlot = edition.words ? edition.insertions?.exchange : null;
/** @returns {import("./insert.js").Context} */
const insertContext = () => ({ words: edition.words, view: wordView(textViewConfig, "lines"), leaves: (name) => !passageRules.blocks?.includes(name) && name !== edition.textView.root, order: attributeOrder, block: !!edition.writtenForm?.block, reserved });
const exchangeEntry = (/** @type {number} */ from, /** @type {number} */ to) => {
  const offer = exchangeSlot ? exchangeOffer(docLike(), from, to, exchangeSlot, insertContext()) : "";
  return offer ? [{ id: EXCHANGE, label: t(offer === "write" ? "exchange.write" : "exchange.undo"), element: "", key: "", value: "", tip: t(offer === "write" ? "exchange.tip" : "exchange.undoTip") }] : [];
};
function runExchange() {
  const { from, to } = editor.selection();
  const done = exchange(docLike(), from, to, /** @type {import("./exchange.js").Exchange} */ (exchangeSlot), insertContext());
  if ("refused" in done) hooks.onRefuse(done.refused);
  else {
    editor.apply(done.changes);
    note(done.note, placeAfter(done.changes));
  }
  editor.focus();
}

// Companion documents (js/companions.js): their view beside the XML view, their checks and their part in validation, pointers and facsimile.

const companionView = edition.companions ? createCompanionView({ editor, ...companionElements(), name: () => files.name, save: () => files.save(), readOnly: reading, onShow: () => wordField?.sync() }) : null;
// Choosing a presentation of the document shows the document again.
$("view-switch").addEventListener("click", () => companionView?.show(""), true);
if (edition.numbering && !reading) numberingView = createNumberingView({ editor, slot: edition.numbering, textView: edition.textView, words: edition.words, mode: () => views.mode, showDocument: () => companionView?.show(""), report });
if (edition.companions || edition.attached || edition.words?.reserved) /** @type {HTMLInputElement} */ ($("tei-file")).multiple = true;

// The stand-off apparatus (js/apparatusfiles.js): its entries are written within the part the text view shows, from the field beside the text.
if (edition.apparatus) {
  const slot = edition.apparatus;
  apparatus = createApparatusFiles({ slot, editor, shown: (s) => shownPart(s, textViewConfig), name: () => files.name });
  const word = slot.word ?? edition.words?.element;
  // The lists of comments are read in a worker of their own, so the documents of a folder hold up no check of the open one.
  const reader = createWorkerClient(checkWorker);
  commentField = createCommentField({
    editor,
    files: apparatus,
    slot,
    words: word ? { element: word, firstChild: edition.words?.firstChild ?? [] } : null,
    view: edition.textView.placeLabels || edition.textView.lineNumbers ? edition.textView : null,
    async ask(message, key = "") {
      const answer = await reader.request(message, { limit: LIMITS.wellFormed, key });
      return answer.ok ? answer.value : null;
    },
    columns,
    prefs,
    code: () => pseudonym.code,
    report,
    reading,
    onTyped: () => folderWork?.onChange(),
    select: showPassage,
    folder: () => (folder && fromFolder.opened === opened ? folder.documents.filter((d) => d.path !== listPath()) : []),
    async readFrom(path) {
      if (!folder || !path.startsWith(folder.key)) return null;
      const name = path.slice(folder.key.length);
      const found = await commentFiles(folder.files, name, slot.in ?? "");
      return found && { ...found, notes: await notesOf(folder.files, name) };
    },
    openFrom: changeTo,
  });
}

/** The document with its companions in place, as validation and the facsimile read it. @param {string} text */
function withCompanions(text) {
  const loaded = companionsOf(editor.state);
  return loaded.length ? inPlace(text, new Map(loaded.map((c) => [c.name, companionText(c)]))) : { text, origin: (/** @type {number} */ line) => ({ file: "", line }) };
}

/** Memoized pointerTargets per companion Text so a large facsimile is parsed once per text state. @type {WeakMap<object, Map<string, string>>} */
const companionTargetCache = new WeakMap();
/**
 * The identifiers of the companions, against which the pointers that
 * externalTargets places outside are checked, once every companion the
 * document names is loaded; null while one is missing, so those pointers
 * stay not checked.
 */
function companionTargets(texts = openTexts()) {
  const loaded = crossFiles.companions(texts);
  if (!loaded) return null;
  /** @type {Map<string, string>} */
  const out = new Map();
  for (const c of loaded) {
    let ids = companionTargetCache.get(c.doc);
    if (!ids) companionTargetCache.set(c.doc, (ids = pointerTargets(companionText(c))));
    for (const [k, v] of ids) out.set(k, v);
  }
  return out;
}

/** The document and its companions as the editor holds them. @returns {{ doc: any, files: readonly import("./companions.js").Companion[] }} */
const openTexts = () => ({ doc: editor.state.doc, files: companionsOf(editor.state) });
function crossFindings(texts = openTexts()) {
  return crossFiles.findings(texts);
}
/** The same as faults, each known or new. A damaged file is not asked, since all behind the damage would seem to be missing. */
const crossFaults = () => (checks.wellFormedNow() === false || companionsWellFormed() === false ? [] : checks.labelFaults(crossFindings()));

/** What the check worker said about the text of each companion, by its name. @type {Map<string, { doc: any, value: any }>} */
const companionChecks = new Map();
/** The same by the text, so what was said about a companion as it opened outlasts an edit. @type {WeakMap<object, any>} */
const companionVerdicts = new WeakMap();
/** The texts of companions asked about without a place another request may take. @type {WeakSet<object>} */
const askedOpened = new WeakSet();
/** The companions as they opened, whose checks no later text may supersede. @type {readonly import("./companions.js").Companion[]} */
let openedCompanions = [];
let companionTimer = 0;

/** Checks the well-formedness of every companion, as it opened and as it is, whose doc has no answer yet, then the document again. @returns {Promise<unknown>} */
function checkCompanions() {
  const asks = [...new Set([...openedCompanions, ...companionsOf(editor.state)])].map((c) => {
    const doc = c.doc;
    if (companionAnswer(c) || askedOpened.has(doc)) return null;
    if (openedCompanions.includes(c)) askedOpened.add(doc);
    const text = companionText(c);
    return parser.request({ kind: "wellformed", text }, { limit: LIMITS.wellFormed, key: openedCompanions.includes(c) ? "" : `companion:${c.name}` }).then((r) => {
      if (!r.ok && r.cause === "superseded") return;
      const value = r.ok ? r.value : { state: "unchecked", why: whyUnchecked(t("check.theCheck"), r) };
      companionVerdicts.set(doc, value);
      // The answer on the opened text can arrive after an edit, and then says nothing about the text now there.
      if (companionsOf(editor.state).some((now) => sameDoc(now.doc, doc))) companionChecks.set(c.name, { doc, value });
    });
  });
  return asks.some(Boolean) ? Promise.all(asks).then(() => checks.check()) : Promise.resolve();
}

/** What the check said about the text of a companion, undefined before it answered. @param {import("./companions.js").Companion} c */
function companionAnswer(c) {
  const answer = companionChecks.get(c.name);
  return answer && sameDoc(answer.doc, c.doc) ? answer.value : companionVerdicts.get(c.doc);
}

/** Whether every companion is well-formed: false when one is not, null while one has no answer for its text. @param {readonly import("./companions.js").Companion[]} [files] */
function companionsWellFormed(files = companionsOf(editor.state)) {
  const states = files.map((c) => {
    const value = companionAnswer(c);
    return !value || value.state === "unchecked" ? null : value.state !== "error";
  });
  return states.includes(false) ? false : states.includes(null) ? null : true;
}
/** The same once every check has ended, where a companion that could not be checked is none that can be read. @param {readonly import("./companions.js").Companion[]} files */
function companionsReadable(files) {
  return files.every(companionAnswer) ? companionsWellFormed(files) === true : null;
}

/** The findings about the companions, for the status area: each one that is not well-formed or was not checked. */
function companionProblems() {
  const cross = crossFaults().map((f) => ({ message: f.message, line: 0, column: 0, inherited: f.inherited }));
  return [...cross, ...companionsOf(editor.state).flatMap((c) => {
    const answer = companionAnswer(c);
    if (answer?.state === "error") return [{ message: t("companions.notWellFormed", { name: c.name, line: answer.error.line, reason: answer.error.message }), line: 0, column: 0, urgent: true }];
    if (answer?.state === "unchecked") return [{ message: t("companions.unchecked", { name: c.name, reason: answer.why }), line: 0, column: 0, urgent: true }];
    return [];
  })];
}

/** Whether a companion was edited since the document opened, also where the edit is saved. */
let companionsTouched = false;
/** What follows an edit or a load of the companions: their view, the mark of unsaved work and the checks. @param {EditorState} state @param {any[]} changes */
function companionsChanged(state, changes) {
  noteEdited(null);
  if (changes.some((c) => c.kind === "edit")) companionsTouched = true;
  facsimile.markDirty();
  companionView?.changed(state, changes);
  commentField?.changed(null);
  files.updateMark();
  clearTimeout(companionTimer);
  companionTimer = /** @type {any} */ (setTimeout(() => {
    checkCompanions();
    checks.schedule();
  }, changes.some((c) => c.kind === "load") ? 0 : 400));
}

/** The keys that select letters of a word, as this system names them. */
const lettersKeys = () => ({ alt: isMac() ? "⌥" : t("keys.alt"), keys: LETTER_KEYS.map((k) => keyLabel(k, isMac()).replace("ArrowLeft", "←").replace("ArrowRight", "→")).join(", ") });

/**
 * What the marker and suggestion patterns of some actions say about a text;
 * they run in the pattern worker under its time limit.
 * @param {string} text @param {import("./actions.js").LoadedAction[]} list
 * @returns {Promise<import("./menu.js").Matched>}
 */
async function matchPatterns(text, list) {
  const ids = new Set(list.map((a) => a.id));
  const r = await patterns.request({ kind: "match", text, actions: registry.data.filter((a) => ids.has(a.id)) }, { limit: LIMITS.patterns });
  return r.ok ? { ok: true, ...r.value } : { ok: false, reason: whyUnchecked(patternCheck(r), r) };
}

const menu = createActionMenu({
  editor,
  // An open menu and the card of a mark would lie on each other, so the menu closes the card.
  onShow: () => card.close(),
  passage: passageRules,
  wrap: (action, from, to, kept) => wrapWritten(from, to, tags(action, {}, attributeOrder), kept),
  placeProblem: placeProblemOf,
  // How letters of a word are selected is said where one whole word is selected and an action stands inside it.
  hint(from, to) {
    if (reading || !edition.words || views.mode !== "text" || views.tv?.letters(editor.state) || !textViewConfig.letters()) return "";
    const [unit, more] = from < to ? unitsAround(docLike(), from, to, edition.words, wordView(textViewConfig, "lines")) : [];
    if (!unit?.word || more || from > unit.from || to < unit.to) return "";
    return t("menu.lettersHint", lettersKeys());
  },
  // A passage that holds markup is wrapped only where the schema allows the new element around it; the reading version writes nothing.
  checkPlace: reading ? undefined : (element, changes) => wrapChecked(element, changes, undefined, false),
  // The action that resolves the open spot the selection is, known without asking the patterns.
  spotAction() {
    if (checks.spotState() !== "ok") return null;
    const { from, to } = editor.selection();
    const spot = openSpotsIn(editor.state).find((s) => s.from === from && s.to === to);
    const id = registry.openWork.find((d) => d.key === spot?.key)?.action;
    return id && offered(registry.actions, views.mode).some((a) => a.id === id) ? id : null;
  },
  signsAround(action, from, to) {
    const keys = registry.openWork.filter((d) => d.action === action.id).map((d) => d.key);
    return openSpotsIn(editor.state).filter((s) => keys.includes(s.key) && s.from <= from && s.to >= to).sort((a, b) => a.to - a.from - (b.to - b.from));
  },
  wholeSigns(from, to) {
    // The XML view shows the marks of a sign, so there a person cuts one knowingly.
    if (views.mode !== "text") return { from, to };
    // The view hides the marks of a sign also where its action is switched off.
    const keys = registry.actions.flatMap((a) => (a.resolves ? [a.resolves.kind] : []));
    const signs = openSpotsIn(editor.state).filter((s) => keys.includes(s.key));
    const around = signs.filter((s) => s.from <= from && to <= s.to);
    const given = { from, to };
    // Taking one sign whole can cut the next, so the range grows until it cuts none.
    for (let cut = true; cut; ) {
      cut = false;
      for (const s of signs) {
        if (s.from < from && from < s.to && s.to < to) from = s.from;
        else if (from < s.from && s.from < to && to < s.to) to = s.to;
        else continue;
        cut = true;
      }
    }
    // A range inside a sign that would have to leave it stays there, as the words of a deletion whose last one is uncertain.
    return around.every((s) => s.from <= from && to <= s.to) ? { from, to } : given;
  },
  settle() {
    const { from, to, anchor, head } = editor.state.selection.main;
    const within = from < to ? views.tv?.withinBlocks(editor.state, from, to) : null;
    if (within && (within.from !== from || within.to !== to)) editor.dispatch({ selection: anchor < head ? { anchor: within.from, head: within.to } : { anchor: within.to, head: within.from } });
  },
  onDialog: (action, sel) => (action.pair ? markPair(action, sel) : openMarkDialog(sel, action)),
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
          return { fits: !!fit && !("reason" in fit), restore: !!restoreAt(text, from, to, partShapes(), replaced()[0] ?? "p", reviewedBy()) };
        },
        onPart: (action) => void writePart(action),
        onRestore: () => void restorePart(),
      },
  // The reading version writes nothing.
  around: reading ? undefined : { at: (from, to) => around(from, to).map((a) => ({ id: a.entry.id, label: a.entry.label, element: a.entry.element, key: a.entry.wraps === false ? a.entry.key : "", value: valuesShown(a) })).concat(exchangeEntry(from, to)), onChoose: (id) => (id === EXCHANGE ? runExchange() : changeAround(id)) },
  match: matchPatterns,
  // A selection that cannot be annotated endangers nothing, so the tone is neutral.
  report: (message) => report("", message),
  markupNote: (problem, element) =>
    crossesCell(editor.docText(), editor.selection().from, editor.selection().to, textViewConfig)
      ? t("textview.cellSelection")
      : problem === "cut"
      ? t("menu.passageCuts", { element })
      : problem === "block"
      ? t("menu.passageBlock", { element })
      : problem === "outside"
      ? t("menu.passageOutside", { element })
      : problem === "mismatch"
      ? t("menu.passageMismatch")
      : problem === "restricted"
      ? edition.passages?.elements.length
        ? t("menu.passageRestricted", { elements: list(edition.passages.elements.map((n) => `<${n}>`)) })
        : t("menu.passageRestrictedText")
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
  // The reading version opens documents from the list of the site only.
  folder: !!edition.folder && !reading,
  // A document of the folder is the entry it was opened from until another document is opened.
  current: () => ({ path: listPath(), open: checks.spotsInText(), status: checks.statusRead ? checks.docStatus : null, ready: acceptance.updateDocState().state === "ready" }),
  async choose(path) {
    if (!(await files.mayDiscard())) return;
    if (path.startsWith("folder:")) openFromFolder(path);
    else files.load(path);
  },
});

if (edition.folder && !reading) {
  // The open spots of the documents of a folder are counted in a pattern worker of their own, so a pattern that runs out of time there costs the open document nothing.
  const folderPatterns = createWorkerClient(checkWorker);
  const countOpen = async (/** @type {string} */ text) => {
    const r = await folderPatterns.request({ kind: "spots", text, actions: registry.data, rules: openWorkRules }, { limit: LIMITS.patterns });
    return r.ok ? r.value.length : null;
  };
  const note = (/** @type {string} */ message) => ($("docs-folder-status").textContent = message);
  let folders = 0;
  /** @param {import("./folder.js").Folder} chosen @param {string} label */
  const onFolder = async (chosen, label) => {
    const key = `folder:${++folders}/`;
    // Its documents open at once by their path, while the list still reads them.
    if (!folder) folder = { key, files: chosen, documents: [], unread: [] };
    note(t("folder.reading", { name: label }));
    linkHistory.clearOthers();
    const found = await folderDocuments(chosen, {
      label,
      index: edition.folder.index ?? null,
      collections: edition.collections,
      roles: Object.keys(edition.companions?.roles ?? {}),
      attached: edition.attached?.file,
      status: (text) => scope.status(text),
      countOpen,
      async onRead(path, title, text) {
        const question = linkHistory.question();
        if (!question) return;
        const r = await folderPatterns.request({ kind: "links", text, question }, { limit: LIMITS.wellFormed });
        if (r.ok && path.startsWith(`folder:${folders}/`)) linkHistory.other(path, title, r.value);
      },
      key,
    });
    // A folder opened meanwhile replaces this one; until its list stands, the entries of the earlier folder open from that folder.
    if (key !== `folder:${folders}/`) return;
    // A document the index names twice is one document.
    const documents = new Map(found.collections.flatMap((c) => c.documents).map((d) => [d.path, d]));
    folder = { key, files: chosen, documents: [...documents.values()], unread: found.problem ? [found.problem] : found.unread };
    registersFromFolder(chosen);
    imageSheet?.folderOpened();
    folderSearch?.refresh();
    registerPlaces?.refresh();
    registerPanel.refresh();
    void sayHalfDone().then((said) => said && report("error", said));
    documentList.showFolder(found.collections, found.problem || (found.unread.length ? t("folder.unread", { names: list(found.unread) }) : ""));
  };
  if (edition.folder.open) {
    folderWork = createFolderWork({
      async open(path) {
        await given;
        const open = !!folder && (await changeTo(folder.key + path));
        await notesRead;
        return open;
      },
      edited: () => files.edited() || files.companionsEdited(),
      ofFolder: () => fromFolder.opened === opened && fromFolder.handle === files.handle,
      data: () => ({ ...files.editedData(), ...imageSheet?.typing() }),
      setData: (name, text) => files.setData(name, text),
      readAttached: async () => imageSheet?.read(),
      comment: () => commentField?.pending() ?? null,
      async resumeComment(pending) {
        const now = opened;
        // Called as the document opens, before its notes are asked for.
        await null;
        await notesRead;
        return now === opened && (commentField?.resume(pending) ?? false);
      },
    });
    const given = (async () => {
      const dir = await edition.folder.open(folderWork);
      void onFolder(await folderOfHandle(dir), dir.name);
    })().catch((err) => {
      const reason = t("folder.refused", { reason: err instanceof Error ? err.message : String(err) });
      note(reason);
      report("error", reason);
    });
  } else createFolderPicker({ report: note, onFolder });
}

// The sheet of the attached document (js/imagesheet.js); the reading version offers none.
if (edition.attached && !reading) {
  imageSheet = createImageSheet({
    slot: edition.attached,
    kinds: edition.facsimileZones.kinds,
    editor,
    files,
    facsimile,
    prefs,
    workspace: $("workspace"),
    bar: $("view-tools"),
    folder: () => folder?.files ?? null,
    others: () =>
      documentList.documents().flatMap(({ path, title }) => {
        if (path === listPath()) return [];
        const read = async () => {
          if (!folder || !path.startsWith(folder.key)) return (await fetch(path)).text();
          const from = await folder.files.get(path.slice(folder.key.length));
          return from ? decodeXml(await (await from.file()).arrayBuffer(), path).text : "";
        };
        return [{ path, title: edition.titleParts(title).title, read }];
      }),
    order: attributeOrder,
    places: checks.places,
    onTyped: () => folderWork?.onChange(),
    shown(raw) {
      // A break of the file between two words is a space here.
      const s = scan(`<x>${raw.replace(/\s+/g, " ")}</x>`);
      return elementText(s.text, s.tokens, 0, s.tokens.length - 1, edition.words ?? { element: "" }).reading;
    },
  });
  imageSheet.start();
}

/**
 * Reads the register files a folder the person opened holds at its top, as the
 * clone of the data the documents and the registers belong to. A register
 * file already open with entries not yet saved stays, and a file that is no
 * register is said and left unread.
 * @param {import("./folder.js").Folder} chosen
 */
async function registersFromFolder(chosen) {
  for (const r of Object.values(edition.registers)) {
    if (!r.local || !chosen.top.includes(r.local) || files.dataEdited(r.local)) continue;
    try {
      const found = await chosen.get(r.local);
      if (found && (await files.openData(r.local, (read) => void parseRegisterFile(read, r), found)) !== null) registerPanel.refresh();
    } catch (err) {
      report("error", t("register.notRead", { file: r.local, reason: err instanceof Error ? err.message : String(err) }));
    }
  }
}

/** Counts the documents of a folder asked for, so only the last one asked for opens. */
let folderOpening = 0;

/**
 * Opens a document of the opened folder with the companions beside it. The
 * person was asked about unsaved work before; where the text changed while
 * the files were read, or another document opened meanwhile, the question
 * comes again or the request lapses.
 * @param {string} path the path of its entry in the list
 */
async function openFromFolder(path) {
  const from = folder;
  if (!from || !path.startsWith(from.key)) return;
  const name = path.slice(from.key.length);
  const request = ++folderOpening;
  // Without companions the field is absent, and its stand-in is a new empty list on every reading.
  const companionsNow = () => (edition.companions ? companionsOf(editor.state) : null);
  const now = () => ({ doc: editor.state.doc, companions: companionsNow(), comment: JSON.stringify(commentField?.pending() ?? null) });
  let was = now();
  const before = opened;
  const lapsed = () => request !== folderOpening || opened !== before;
  const moved = () => editor.state.doc !== was.doc || companionsNow() !== was.companions || now().comment !== was.comment;
  /** @type {((open: boolean, files?: File[]) => void) | undefined} */
  let opening;
  /** Whether the document may be replaced, asked again as long as the person works on while the answer is under way. */
  const ready = async () => {
    for (;;) {
      if (lapsed()) return false;
      if (moved()) {
        was = now();
        if (!(await files.mayDiscard())) return false;
        continue;
      }
      const next = await folderWork?.onOpen(name);
      if (!lapsed() && !moved()) {
        opening = next;
        return true;
      }
      next?.(false);
    }
  };
  try {
    const picked = await filesToOpen(from.files, name, !!edition.companions, edition.words?.reserved?.file ?? "");
    if (lapsed()) return;
    let why = "";
    try {
      why = await files.openPicked(picked, ready);
    } finally {
      const open = !why && opened !== before;
      if (opening && open) checks.seeBrought();
      opening?.(open, picked.map((p) => p.file));
    }
    // Opening may refuse while a save runs or hand a plain text to the form; only a document opened here is the entry.
    if (!why && opened !== before) {
      fromFolder = { opened, path, handle: files.handle };
      linkHistory.setOwn(path);
      if (commentField) {
        const notes = createWorkNotes({ folder: from.files, path: name, onChange: () => commentField?.notesChanged(notes) });
        commentField.attach(notes);
        notesRead = notes.load();
      }
    }
  } catch (err) {
    report("error", t("folder.notOpened", { name, reason: err instanceof Error ? err.message : String(err) }));
  }
}

/** Records the answers of the checks that hold for the doc the file of a document of the list holds; O(1) via Text references, falling back to savedText when savedDoc is absent. */
function rememberFileAnswer() {
  const path = listPath();
  if (!path) return;
  const saved = files.savedDoc ?? files.savedText;
  if (!saved) return;
  /** @type {{ open?: number | null, status?: string }} */
  const found = {};
  // Edited companions belong to the answers as well, so an answer for them is none for the files.
  if (!files.edited() && !files.companionsEdited()) {
    const open = checks.spotsInText();
    if (open !== "checking") found.open = open;
    const sameStatus = typeof saved === "string" ? checks.statusOf.text === saved : sameDoc(checks.statusOf.doc, saved);
    if (sameStatus) found.status = checks.statusOf.status;
  }
  documentList.remember(path, saved, found);
}

const nextSpot = createNextSpot({ editor, checks, registry, views, menu, around: (/** @type {number} */ from, /** @type {number} */ to) => around(from, to).some((a) => a.openTo === from && a.closeFrom === to), card: () => card, review: () => review, apparatus: () => commentField, reading, report, mark: status.mark });

const card = createMarkCard({
  editor,
  blocked: () => !$("actions").hidden,
  markAt: (pos) => views.tv?.markAt(editor.state, pos) ?? null,
  outerOf(mark) {
    const outer = views.tv?.outerMark(editor.state, mark) ?? null;
    // The element around a pair says nothing its card does not say.
    return outer && outer.openFrom === pairOf(mark)?.pair.openFrom ? (views.tv?.outerMark(editor.state, outer) ?? null) : outer;
  },
  titleOf(mark) {
    const entry = entryOfMark(mark);
    return entry && !entry.pair ? entry.label : markName(edition.textView, mark.name);
  },
  describe(mark) {
    const at = pairOf(mark);
    const names = at && pairNames(at.action);
    return describeMark(mark, entryOfMark(mark), {
      pair: at && names && {
        title: names.first,
        lines: [{ label: names.first, value: readingIn(docLike(), at.pair.first) }, { label: names.second, value: readingIn(docLike(), at.pair.second) || t("pair.none") }],
        ids: idsOutside(docLike(), at.pair),
      },
      fallbackTitle: markName(edition.textView, mark.name),
      identify: (field, value, attrs) => identify(field, value, sources, attrs),
      other: edition.otherElements && !!registry.reader,
      pointedAt: (id) => pointsTo(editor.docText(), id),
    });
  },
  // The lines of the block form go with the tags that were given them, and a pair goes as a whole but for its first reading.
  unwrap(removal, mark) {
    const at = pairOf(mark);
    if (!at) return edition.writtenForm?.block ? unwrapChanges(docLike(), removal) : removal;
    const outcome = removePair(docLike(), at.pair, pairContext());
    // No dialog has shown what the word reads without the pair, so the status area says it.
    const said = wordReads(outcome);
    // Said before the removal is written, which lies within the place of the note.
    if (said && "changes" in outcome) note(said, { from: Math.min(...outcome.changes.map((c) => c.from)), after: editor.state.doc.length - Math.max(...outcome.changes.map((c) => c.to)) });
    return "changes" in outcome ? outcome.changes : [];
  },
  onChange(mark) {
    const at = pairOf(mark);
    if (at) {
      const { first, openFrom, closeTo } = at.pair;
      const context = pairContext();
      openPairDialog(at.action, { from: first.openTo, to: first.closeFrom }, { from: openFrom, to: closeTo }, true, readingIn(docLike(), at.pair.second), (value) => changePair(docLike(), at.pair, at.action, value, context));
      return;
    }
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
  // A proposal is placed where an action could wrap the same selection.
  passage: passageRules,
  values: valuesCheck,
  async describe(p) {
    // A proposal is described as the card describes the mark it would write.
    const facts = await describeMark({ name: p.element, attrs: Object.entries(p.attributes).map(([n, v]) => ` ${n}="${v}"`).join(""), openFrom: 0, openTo: 0, closeFrom: 0, closeTo: 0 }, entryWriting(p.element, p.attributes), {
      fallbackTitle: markName(edition.textView, p.element),
      identify: (field, value, attrs) => identify(field, value, sources, attrs),
    });
    // Every value the acceptance would write is shown, also one the entry's rules do not describe.
    const entry = entryWriting(p.element, p.attributes);
    const described = new Set([...(entry?.fields.map((f) => f.name) ?? []), ...Object.keys(entry?.fixed ?? {})]);
    const extra = Object.entries(p.attributes).filter(([n]) => !described.has(n)).map(([n, v]) => `@${n}: ${v}`);
    // One value stands alone, as on the card of a mark.
    const lines = facts.lines.length === 1 && !extra.length ? [facts.lines[0].value] : [...facts.lines.map((l) => `${l.label}: ${l.value}`), ...extra];
    // A part that may stand in more than one parent shows what each would make of it, until the schema decides.
    const title = p.part ? [...new Set(partEntries(registry.actions, p).map((a) => a.label))].join(" / ") : facts.title;
    return { title, detail: lines.join(" | "), unlinked: facts.unlinked };
  },
  async accept(p, wanted) {
    // What is known about the text now decides how strictly the edit is checked before it is written.
    const wasWellFormed = checks.guardWellFormed().wellFormed;
    const text = editor.docText();
    const { doc } = editor.state;
    /** @param {string} why @param {boolean} [moved] */
    const answer = (why, moved = false) => ({ why, moved });
    const gone = answer(t("proposal.noLongerFits"));
    const entries = p.part ? partEntries(registry.actions, p) : [entryWriting(p.element, p.attributes)].filter((a) => a !== undefined);
    const paragraph = p.part && entries.length ? paragraphAt(text, p.from, p.to, entries[0].replaces ?? []) : null;
    if (!entries.length || text.slice(p.from, p.to) !== p.text || (p.part && (!paragraph || "reason" in paragraph))) return gone;
    const at = paragraph && !("reason" in paragraph) ? paragraph : null;
    const { producer, reviewer } = edition.review;
    // Markup whose @resp points to undeclared roles is not written at all.
    const declared = declarationEdits(text, [producer, reviewer]);
    if (declared.reason) return answer(t("proposal.rolesRefused", { reason: declared.reason }));
    /** @type {string[]} */
    const reasons = [];
    // A part may stand in more than one parent, as a salutation at the start and at the end; the schema says which one takes it here.
    for (const action of at ? likelyFirst(entries, at) : entries) {
      // Checked again on acceptance: the registry or a register of the document may have changed since loading.
      const refused = valuesCheck(action, p.attributes) || placeProblemOf(action, p.from, p.to, false);
      if (refused) return answer(t("proposal.notTaken", { reason: refused }));
      let written;
      try {
        written = tags(action, { ...p.attributes, resp: reviewedBy() }, attributeOrder);
      } catch (err) {
        return answer(t("proposal.notTaken", { reason: String(err instanceof Error ? err.message : err) }));
      }
      // An action that resolves a marker of the transcription takes the marker away, as when a person chooses it.
      /** @type {[number, number] | undefined} */
      let kept;
      if (action.resolves) {
        const found = await matchPatterns(p.text, [action]);
        if (!found.ok) return answer(t("proposal.notTaken", { reason: found.reason }));
        if (editor.state.doc !== doc) return gone;
        kept = found.kept[action.id];
        if (kept && keptProblem(p.text, kept)) return answer(t("proposal.notTaken", { reason: t("menu.markerMarkup") }));
      }
      const changes = at ? partChanges(text, at, { element: action.element, within: /** @type {string} */ (action.within), open: written.open }) : wrapWritten(p.from, p.to, written, kept);
      // Markup and declarations in one transaction, so one undo takes both back, and only once the roles it points to pass the check.
      // The transaction names the proposal it decides, so exactly that one is withdrawn.
      const edits = [...declared.edits, ...changes].sort((a, b) => a.from - b.from);
      const effects = [dropProposal.of(p.id)];
      const { problem } = checkedPlan(editor, edits, { wasWellFormed, pointers: [producer.id, reviewer.id] }, effects);
      if (problem) return answer(t("proposal.checkFailed", { problem }));
      let result = await placeChecked(action.element, edits, effects, false, p.from, wanted);
      if (result.state === "withdrawn") return { why: "", moved: true, withdrawn: true };
      // The positions belong to the text at the click, and the schema may answer seconds later.
      if (result.state !== "ok" && editor.state.doc !== doc) return gone;
      if (result.state === "unchecked") {
        const choice = await ask({
          title: t("proposal.uncheckedTitle"),
          // Nobody has decided between the parents of a part then, so the question names the one that would be written.
          text: entries.length > 1 ? `${result.message} ${t("proposal.uncheckedPart", { label: action.label, parent: action.within })}` : result.message,
          choices: [
            { value: "", label: t("common.cancel") },
            { value: "write", label: t("placement.writeUnchecked") },
          ],
        });
        if (choice !== "write") return answer(result.message);
        if (editor.state.doc !== doc) return gone;
        result = await placeChecked(action.element, edits, effects, true, p.from);
      }
      if (result.state === "ok") {
        checks.check();
        return answer("", result.moved);
      }
      if (result.state !== "refused") return answer(result.message);
      reasons.push(at ? partRefused(action, text, at) : result.message);
    }
    return answer(reasons[0] ?? "");
  },
  change(p) {
    const action = entryWriting(p.element, p.attributes);
    if (!action) return;
    const elsewhere = placeProblemOf(action, p.from, p.to, false);
    if (elsewhere) {
      report("", t("proposal.notTaken", { reason: elsewhere }));
      return;
    }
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
  next: (p) => {
    if (p) {
      editor.select(p.from, p.to);
      nextSpot.arrived(p);
      review.open(p, true);
      return;
    }
    // A note, since the check of the last edit writes its findings over a report.
    note(t("proposal.allDecided"));
  },
});

// How the open spots and the check come about, in the menu „Mehr“, and the proposals, on their card.

/** The schema the check validates against, once chosen, for its explanation. @type {{ label: string, fallback: boolean } | null} */
let chosenSchema = null;
schemaReady.then((schema) => (chosenSchema = { label: schema.label, fallback: !!schema.fallback })).catch(() => {});
$("more-about").append(
  explanation(WORDS.openWork.topic, () => WORDS.openWork.text([...new Set([...registry.openWork.map((d) => d.label), apparatus?.wanted()?.label ?? ""].filter(Boolean))]), true),
  explanation(WORDS.check.topic, () => WORDS.check.text(chosenSchema?.label ?? schemaNames, chosenSchema ? chosenSchema.fallback : edition.schemas.every((/** @type {{ fallback?: boolean }} */ s) => s.fallback)), true),
);
$("proposal-card-head").append(explanation(WORDS.proposals.topic, WORDS.proposals.text));

// Opening a document

/**
 * Reads the head of a document covering its teiHeader (and opening divisions)
 * without slicing a multi-megabyte body synchronously on open.
 * @param {any} doc
 */
function headerSlice(doc) {
  const len = doc.length;
  const head = doc.sliceString(0, Math.min(len, 65536));
  if (len <= 65536 || head.includes("</teiHeader>")) return head;
  const wider = doc.sliceString(0, Math.min(len, 524288));
  return wider.includes("</teiHeader>") ? wider : doc.toString();
}

/**
 * Reads the stored acceptance status from the opened document's header slice
 * in O(header), so opening a multi-megabyte file stays fast and an accepted
 * document still loses its acceptance on edit + save even if the initial
 * worker check crashes. For division-scoped acceptance (`edition.acceptance`),
 * a truncated slice cannot read every division reliably, so "" is returned and
 * the worker's `checkText` supplies the exact `scopeStatus` on the full text.
 * @param {any} doc
 */
function openedHeaderStatus(doc) {
  const head = headerSlice(doc);
  if (!edition.acceptance) return WHOLE.status(head);
  if (head.length < doc.length) return "";
  return scope.status(head);
}

/**
 * @param {string} notice what opening found about the file, shown above the findings of its checks until the text changes
 * @param {"ok" | "error"} [level] "ok" for a notice that warns of nothing, such as the one of a new document
 */
function documentOpened(notice, level) {
  document.getElementById("boot-loading")?.remove();
  numberingView?.close();
  views.open?.();
  const openedDoc = editor.state.doc;
  // Read before the caret moves, since its first move writes the place into the address.
  const place = pageNavigation?.opening() ?? null;
  apparatus?.onOpen(openedDoc);
  facsimile.markDirty();
  const initialStatus = openedHeaderStatus(openedDoc);
  status.reset();
  notePlace = null;
  companionsTouched = false;
  openedCompanions = companionsOf(editor.state);
  checks.opening(notice, level, initialStatus);
  registerPanel.refresh();
  goTo?.reset();
  delete document.body.dataset.empty;
  imageSheet?.opened();
  $("start").hidden = true;
  // While a document is open the footer gives its room to the text, and its links stand in the menu.
  if (!reading) $("more-about").append($("footer-links"));
  review.reset();
  opened++;
  // The file is identified at once; the header facts follow with the first answer of the check that reads them.
  $("doc-title").textContent = files.name;
  $("doc-title").classList.remove("visually-hidden");
  $("docs-button").removeAttribute("tabindex");
  shelfmark = "";
  showMeta();
  acceptance.openedState = { doc: openedDoc, text: null, status: initialStatus };
  acceptance.withdrawalRefused = false;
  const openedAt = opened;
  // A file opened as accepted is remembered so, even if the initial worker check crashes before answering.
  acceptance.acceptedDoc = initialStatus === "approved" ? openedDoc : null;
  checks.setCheck("wf", "busy", t("check.running"));
  checks.updateOpenWork();
  acceptance.updateDocState();
  facsimile.clear();
  // Always start parser before patterns so single-worker interception hits parser first.
  const answered = checks.askParser(openedDoc, "").then((answer) => {
    if (openedAt !== opened || !answer) return;
    const facts = answer.state === "ok" ? answer.facts : null;
    if (facts) {
      const status = answer.scopeStatus !== undefined ? answer.scopeStatus : storedStatus(answer.text, facts);
      acceptance.acceptedDoc = status === "approved" ? openedDoc : null;
      facsimile.showFacsimile(facts);
    }
    // Without header facts there is nothing to look up yet; the field for a manifest opens, and a later successful check still looks it up.
    else facsimile.noFacts();
  });
  checks.checkSpots(openedDoc);
  // The links wait for the first check, which the person waits for.
  linkHistory.opened(answered);
  commentField?.opened(answered);
  // Work happens in the text, so the caret starts at the first page break inside the configured root.
  const docLen = openedDoc.length;
  let start = caretStart(editor.slice(0, Math.min(docLen, 262144)), edition.textView);
  if (start < 0 && docLen > 262144) start = caretStart(editor.docText(), edition.textView);
  if (place !== null || start >= 0) {
    const at = place ?? openedDoc.lineAt(start).from;
    editor.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "center" }) });
    editor.focus();
  }
  const caret = editor.state.selection;
  wordField?.sync();
  // XML opens first unless the edition says otherwise; the text view returns where it was chosen before, once
  // the text is known to be well-formed. An open text view gives way to XML
  // until then, since it shows and edits only text that was checked.
  const wanted = reading || views.mode === "text" || (prefs.get("view") ?? edition.textView.first ?? "xml") === "text" ? "text" : "xml";
  if (reading) $("reading-note").textContent = views.readingNote();
  if (views.mode === "text") views.setView("xml", { remember: false });
  // The source is not shown on the way to the text view; the page says that the text loads.
  $("workspace").toggleAttribute("data-opening", wanted === "text");
  answered
    .then(() => checks.check())
    .then(() => {
      // A damaged file is worked on at the damage, unless the person is at work elsewhere by now.
      const fault = openedAt === opened && checks.wellFormedNow() === false ? checks.xmlError : null;
      if (fault?.line && editor.state.doc === openedDoc && editor.state.selection.eq(caret)) editor.jumpTo(fault.line, fault.column);
      // A phone reads the paragraphs as running text; the lines of the original would break again at its width.
      if (openedAt === opened && wanted === "text" && views.mode !== "text" && checks.wellFormedNow() === true) views.setView("text", { remember: false, layout: reading ? "flow" : undefined });
    })
    .finally(() => {
      if (openedAt === opened) $("workspace").removeAttribute("data-opening");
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
        askedAgain: () => files.askedAgain(),
        create(text, name, caret) {
          // The caret waits in the empty paragraph, in the XML view and in the text view alike.
          if (files.create(text, name) && caret !== null) editor.select(caret, caret);
        },
        openText: (file) => files.openPicked([{ file }]).catch((err) => report("error", t("files.openFailed", { reason: err instanceof Error ? err.message : String(err) }))),
        report,
      })
    : null;
if (!newDocument) {
  for (const el of document.querySelectorAll(".new-only")) /** @type {HTMLElement} */ (el).hidden = true;
  // Without new documents a plain text is no file the editor offers to open.
  $("start-open-label").textContent = t("start.open");
  $("tei-file").accept = ".xml,application/xml,text/xml";
}
// The file of reserved indices is chosen together with the document; alone it opens nothing.
if (edition.words?.reserved) /** @type {HTMLInputElement} */ ($("tei-file")).accept += ",.json,application/json";
$("new-doc").addEventListener("click", () => {
  /** @type {HTMLDialogElement} */ ($("docs-dialog")).close();
  newDocument?.start(null);
});
$("start-new").addEventListener("click", () => newDocument?.start(null));

// Editor view

createShortcuts({ commands, actions: () => registry.actions, letters: () => (!reading && textViewConfig.letters() && edition.words ? LETTER_KEYS : []) });
// Going to a passage by its identifier, where the edition names the element and attribute that identify one.
if (edition.goTo) goTo = createGoTo({ editor, slot: edition.goTo, opened: () => opened, report });
if (edition.words?.field && !reading) {
  wordField = createWordField({
    editor,
    slot: edition.words,
    blocks: edition.textView.blocks,
    root: edition.textView.root,
    opened: () => opened,
    report,
    // The word line shows the value, and a note that asks to check it here stays.
    written: (message) => {
      if (!notePlace) report("", message);
    },
    order: attributeOrder,
    async mark() {
      // The nearest mark that names someone or something, else the innermost one.
      const innermost = views.tv?.markAt(editor.state, editor.selection().from) ?? null;
      let mark = innermost;
      while (mark && !entryOfMark(mark)?.fields.some((f) => f.kind === "reference")) mark = views.tv?.outerMark(editor.state, mark) ?? null;
      const shown = mark ?? innermost;
      if (!shown) return null;
      const { title, lines } = await card.describe(shown);
      return { text: [title, lines.map((l) => l.value).join(", ")].filter(Boolean).join(": "), open: () => card.openWithFocus(shown) };
    },
    comment() {
      const text = apparatus?.shownAt(editor.selection().from);
      return text ? { text, open: () => commentField?.reveal() } : null;
    },
  });
}
$("zoom-in").addEventListener("click", () => editor.zoomBy(1));
$("zoom-out").addEventListener("click", () => editor.zoomBy(-1));
$("zoom-reset").addEventListener("click", () => editor.zoomBy(0));
$("ids-toggle").hidden = !editor.folds;
$("ids-toggle").addEventListener("click", () => $("ids-toggle").setAttribute("aria-pressed", String(editor.toggleIds())));
$("wrap-toggle").addEventListener("click", () => {
  $("wrap-toggle").setAttribute("aria-pressed", String(editor.toggleWrap()));
});
if (projectRules?.slot.onRequest) {
  createRulesDialog({
    slot: projectRules.slot,
    checker: createRulesChecker(LIMITS.rules),
    text: () => withCompanions(editor.text),
    // The rules read the companions in place, so each of them must be well-formed as well.
    wellFormed: async () => {
      await checks.check();
      await checkCompanions();
      const own = checks.wellFormedNow();
      return own === true ? companionsWellFormed() : own;
    },
    jumpTo: (line) => editor.jumpTo(line, 1),
    places: checks.places,
  });
}
$("diff-panel").addEventListener("beforetoggle", (/** @type {any} */ e) => {
  if (e.newState === "open") fillChanges({ before: files.savedText, after: editor.text, since: files.savedBy, jumpTo: (line) => editor.jumpTo(line, 1) });
});

// The editor starts empty and offers to open a document. ?doc= opens a
// document of this site directly, for links and for the browser check; only
// an XML file under data/ is accepted, so the parameter cannot reach
// elsewhere. Its name may hold any character but those that would change the
// address it is fetched from (? # % \ and control characters). A refused
// address, and one that does not load, is named on the start page.
/** @param {string} note */
const showStart = (note) => {
  document.getElementById("boot-loading")?.remove();
  document.body.dataset.empty = "";
  $("start").hidden = false;
  if (note) report("error", note);
};
const requested = new URLSearchParams(location.search).get("doc");
if (requested && /^data\/[^?#%\\\0-\x1f\x7f]+\.xml$/.test(requested) && !requested.includes("..")) {
  files.load(requested).then((why) => {
    if (why && !opened) showStart(t("start.addressNames", { path: requested, reason: why }));
    else document.getElementById("boot-loading")?.remove();
  });
} else showStart(requested ? t("start.addressRefused", { path: requested }) : "");
// The start page says how saving goes in this browser.
$(canWriteInPlace() ? "start-save-download" : "start-save-file").hidden = true;
$("start-open").addEventListener("click", () => $("tei-open").click());
attachTooltips();
attachMenus();
$("start-docs").addEventListener("click", () => $("docs-button").click());
