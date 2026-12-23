// The sheet of the attached document (slot attached): beside the image it
// lists the regions of the page, shows the entry of the one chosen in the
// image or in the list, and gives the passage it belongs to a quiet
// background in the text. With the caret in a passage it names the regions
// that belong to it. The entries are read and their edits planned in
// js/attached.js; the text of the file lies in the state of the editor
// (js/companions.js), and js/files.js reads and writes it. The sheet makes
// its own elements, so the shell holds nothing of it. A chosen region keeps
// its page in the image while the text scrolls.

import { Decoration, EditorView, redo, StateEffect, StateField, undo } from "../vendor/codemirror/codemirror.js";
import { fieldEdits, fieldsOf, newEntryEdits, originalOf, passageEdits, passageOf, placeRange, placesOf, readAttached, regionAt, surfacesOf, titleOf, wordsAt, wordsNamed, zoneKind } from "./attached.js";
import { attachedExtension, attachedOf, companionEdit, companionText, loadAttached } from "./companions.js";
import { APP_EDIT } from "./editor.js";
import { t } from "./labels.js";
import { applied } from "./numbering.js";
import { ask, icon, setStatus } from "./ui.js";

/**
 * @typedef {import("./attached.js").Slot} Slot
 * @typedef {import("./attached.js").Model} Model
 * @typedef {import("./attached.js").Entry} Entry
 * @typedef {{ zone: string, from: number, to: number }} Passage the text the entry of a region belongs to, from its first word to its last
 * @typedef {{ passages: Passage[], shown: string }} Placed the passages of all entries, and the region whose passage is marked
 */

/** Sets the passages, or the region whose passage is marked. @type {import("../vendor/codemirror/codemirror.js").StateEffectType<Partial<Placed>>} */
const setPlaced = StateEffect.define();
/** The passages in the text, which follow its edits until they are read again. @type {StateField<Placed>} */
const placedField = StateField.define({
  create: () => ({ passages: [], shown: "" }),
  update(value, tr) {
    if (tr.docChanged && value.passages.length) {
      // Text written before the first word or after the last one stays outside.
      const passages = value.passages.map((p) => ({ ...p, from: tr.changes.mapPos(p.from, 1), to: tr.changes.mapPos(p.to, -1) })).filter((p) => p.from < p.to);
      value = { ...value, passages };
    }
    for (const e of tr.effects) if (e.is(setPlaced)) value = { ...value, ...e.value };
    return value;
  },
  provide: (f) =>
    EditorView.decorations.from(f, ({ passages, shown }) => {
      const p = passages.find((x) => shown && x.zone === shown);
      return p ? Decoration.set([Decoration.mark({ class: "cm-image-passage" }).range(p.from, p.to)]) : Decoration.none;
    }),
});

/** The extension that keeps the attached document and its passages in the state. @param {() => void} onChange told after every edit or load of the attached document */
export const imageSheetExtension = (onChange) => [attachedExtension(onChange), placedField];

/** How long the text rests before its passages are read again. */
const REST_MS = 400;
/** The most characters of a passage shown from its start and from its end. */
const EXCERPT = 48;

/** @param {string} tag @param {Record<string, any>} [props] @param {...(Node | string | null | false | undefined)} children @returns {any} */
function make(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (name in el && name !== "list") /** @type {any} */ (el)[name] = value;
    else el.setAttribute(name, value);
  }
  el.append(...children.filter((c) => c));
  return el;
}

/** The start and the end of a passage, cut between words. @param {string} text */
function excerpt(text) {
  const words = text.replace(/\s+/g, " ").trim();
  if (words.length <= 2 * EXCERPT + 5) return words;
  return `${words.slice(0, EXCERPT).replace(/\s\S*$/, "")} … ${words.slice(-EXCERPT).replace(/^\S*\s/, "")}`;
}

/**
 * @param {{
 *   slot: Slot, kinds: { type: string, subtype?: string[] }[],
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   files: ReturnType<typeof import("./files.js").createFiles>,
 *   facsimile: ReturnType<typeof import("./facsimile.js").createFacsimile>,
 *   prefs: ReturnType<typeof import("./ui.js").preferences>,
 *   workspace: HTMLElement, bar: HTMLElement,
 *   folder: () => import("./folder.js").Folder | null,
 *   others: () => { path: string, title: string, read: () => Promise<string> }[],
 *   order: import("./actions.js").AttributeOrder,
 *   places: (points: { line: number, column: number }[]) => Promise<string[]>,
 *   shown: (raw: string) => string,
 * }} options `kinds` are those of the slot facsimileZones, `bar` the place of
 *   the button that opens the sheet, `folder` the one the person opened,
 *   `others` the other documents of the edition, in which a word that the
 *   open one lacks is looked for, `order` is the one of the attributes of a
 *   tag, `places` names points of the text as the
 *   text view does, `shown` gives the text of a passage as it is read, and
 *   `onTyped` is called while a field is typed in
 */
export function createImageSheet({ slot, kinds, editor, files, facsimile, prefs, workspace, bar, folder, others, order, places, shown, onTyped = () => {} }) {
  const { viewer } = facsimile;
  /** The index of the kind of entry for each kind of zone. */
  const kindOf = new Map(slot.kinds.map((k, i) => [zoneKind(k, kinds), i]));

  let open = false;
  let chosen = "";
  /** The page of the chosen region, -1 where the document shows it on none, whose entry is shown all the same. */
  let chosenPage = -1;
  /** A region of another page, chosen once that page shows. */
  let awaited = "";
  /** @type {{ x: number, y: number, id: string } | null} */
  let clicked = null;
  /** @type {{ doc: any, model: Model } | null} */
  let read = null;
  /** The ends of the passages as last found in the text. @type {{ doc: any, model: Model, places: ReturnType<typeof placesOf> } | null} */
  let found = null;
  let timer = 0;
  /** Why the file is not open, and the addresses it was not found at. */
  let trouble = "";
  /** The reading of the file that runs, so a second one never puts the text of the file over what the first brought in. @type {Promise<void> | null} */
  let loading = null;
  /** The folder the file was read from, null where it came from elsewhere. @type {any} */
  let source = null;
  /** @type {Set<string>} */
  const absent = new Set();

  const toggle = make("button", { type: "button", id: "image-sheet-button", className: "word-button", textContent: slot.label });
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-controls", "image-sheet");
  bar.before(toggle);

  const back = make("button", { type: "button", className: "icon-button", hidden: true }, icon("prev"));
  back.setAttribute("aria-label", t("sheet.back"));
  back.dataset.tip = t("sheet.back");
  const heading = make("h2", { id: "image-sheet-heading", tabIndex: -1 });
  const close = make("button", { type: "button", className: "icon-button" }, icon("close"));
  close.setAttribute("aria-label", t("sheet.close"));
  close.dataset.tip = t("sheet.close");
  const passageBox = make("div", { className: "image-passage" });
  const body = make("div", { className: "image-body" });
  const here = make("div", { className: "image-here" });
  const status = make("p", { className: "status" });
  status.setAttribute("role", "status");
  const sheet = make("section", { id: "image-sheet", className: "pane image-sheet", hidden: true }, make("div", { className: "toolbar" }, back, heading, make("span", { className: "toolbar-gap" }), close), make("div", { className: "image-scroll" }, passageBox, body, here), status);
  sheet.setAttribute("aria-labelledby", heading.id);
  /** @type {HTMLElement} */ (bar.closest(".pane")).append(sheet);

  /** Whether the file is open as the document itself, whose own text is edited then. */
  const isDocument = () => files.name === slot.file;
  /** The entries of the file, null where it is not open. @returns {Model | null} */
  function model() {
    const doc = isDocument() ? null : attachedOf(editor.state)?.doc;
    if (!doc) return null;
    if (read?.doc !== doc) read = { doc, model: readAttached(slot, doc.toString()) };
    return read.model;
  }
  /** @param {Model} m @param {string} zone */
  const original = (m, zone) => {
    const e = m.byZone.get(zone);
    return e ? originalOf(m, e) : null;
  };

  // The file.

  /** The text of the file as it is written, kept until the state holds another one. @type {{ of: any, text: string }} */
  let written = { of: null, text: "" };
  const held = {
    text() {
      const a = attachedOf(editor.state);
      if (a && written.of !== a) written = { of: a, text: companionText(a) };
      return a ? written.text : "";
    },
    load: (/** @type {string} */ text) => editor.dispatch(loadAttached({ name: slot.file, text })),
    settle: () => commit(),
  };
  /** @param {string} text */
  const check = (text) => {
    const { problem } = readAttached(slot, text.replace(/\r\n?/g, "\n"));
    if (problem) throw new Error(problem);
  };
  /** @param {{ file: () => Promise<File>, handle?: any, url?: string }} [from] */
  async function load(from) {
    try {
      const text = await files.openData(slot.file, check, from, held);
      if (text !== null) trouble = "";
    } catch (err) {
      trouble = t("sheet.notRead", { file: slot.file, reason: err instanceof Error ? err.message : String(err) });
    }
  }
  /** Reads the file from the opened folder, else from beside the document of the site, where it is not open yet. */
  const ensure = () => loading ?? inTurn(async () => {
    if (files.dataText(slot.file) !== null || isDocument()) return;
    const inFolder = folder();
    if (inFolder?.top.includes(slot.file)) {
      source = inFolder;
      return await load(await inFolder.get(slot.file));
    }
    const url = files.path && new URL(slot.file, new URL(files.path, location.href)).href;
    if (!url || absent.has(url)) return;
    const r = await fetch(url, { cache: "no-cache" }).catch(() => null);
    if (!r?.ok) return void absent.add(url);
    const bytes = await r.blob();
    // A folder opened meanwhile may have given its file.
    if (files.dataText(slot.file) !== null) return;
    await load({ url, file: async () => new File([bytes], slot.file) });
  });
  /** Runs one reading after the other. @param {() => Promise<void>} step */
  function inTurn(step) {
    const run = (loading ?? Promise.resolve()).then(step).finally(() => {
      if (loading === run) loading = null;
      refresh();
    });
    return (loading = run);
  }

  // The passages.

  /** Reads the ends of all passages again and gives the state their places. */
  function locate() {
    clearTimeout(timer);
    timer = 0;
    const m = open ? model() : null;
    const doc = editor.state.doc;
    if (!m) {
      found = null;
      if (editor.state.field(placedField).passages.length) editor.dispatch({ effects: setPlaced.of({ passages: [] }) });
      return;
    }
    if (found && found.doc === doc && found.model === m) return;
    found = { doc, model: m, places: placesOf(editor.docText(), wordsNamed(slot, m), slot.word) };
    /** @type {Passage[]} */
    const passages = [];
    for (const e of m.entries) {
      if (e.same || !e.zone) continue;
      const placed = passageOf(slot, m, e).ranges.map((r) => placeRange(r, /** @type {any} */ (found).places)).find((p) => p.from >= 0);
      if (placed) passages.push({ zone: e.zone, from: placed.from, to: placed.to });
    }
    editor.dispatch({ effects: setPlaced.of({ passages }) });
  }

  /** The regions whose passage holds the caret, the shortest passage first. @returns {string[]} */
  function atCaret() {
    const { head } = editor.view.state.selection.main;
    return editor.state
      .field(placedField)
      .passages.filter((p) => p.from <= head && head <= p.to)
      .sort((a, b) => a.to - a.from - (b.to - b.from))
      .map((p) => p.zone);
  }

  /** The words the open document lacks, by the title of the document that holds them, null while it is looked for. @type {Map<string, string | null>} */
  const elsewhere = new Map();
  /** The words each other document holds of those the entries name. @type {Map<string, { ids: Set<string>, has: Set<string> }>} */
  const searched = new Map();
  /** Looks for a word in the other documents of the edition, one after the other. @param {string} id */
  async function lookElsewhere(id) {
    if (elsewhere.has(id)) return;
    elsewhere.set(id, null);
    const m = model();
    const ids = m ? wordsNamed(slot, m) : new Set([id]);
    for (const other of others()) {
      let known = searched.get(other.path);
      if (!known?.ids.has(id)) {
        try {
          known = { ids, has: new Set([...placesOf(await other.read(), ids, slot.word)].filter(([, at]) => at.word).map(([key]) => key)) };
        } catch {
          continue;
        }
        searched.set(other.path, known);
      }
      if (known.has.has(id)) {
        elsewhere.set(id, other.title);
        refresh();
        return;
      }
    }
    elsewhere.set(id, "");
    refresh();
  }

  // The choice.

  /** @type {{ text: string, model: Model | null, surfaces: Map<string, string> }} */
  let pages = { text: "", model: null, surfaces: new Map() };
  /** The index of the page of a region, -1 where the document has none. @param {string} zone */
  function pageOf(zone) {
    const text = facsimile.text();
    const m = model();
    if (pages.text !== text || pages.model !== m || !pages.surfaces.has(zone)) pages = { text, model: m, surfaces: surfacesOf(text, new Set([...(m?.byZone.keys() ?? []), zone])) };
    return facsimile.pageOfSurface(pages.surfaces.get(zone) ?? "");
  }

  /**
   * Chooses a region, "" for none: its outline is marked, its passage gets a
   * background and is brought into view, and the caret stays where it is.
   * @param {string} zone @param {{ focus?: boolean, bring?: boolean }} [how] `bring` moves the image to the region, which a click in the image leaves where it is
   */
  function choose(zone, { focus = false, bring = true } = {}) {
    // A text that cannot be written stays in its field, with the reason below it.
    if (!commit()) return;
    const page = !zone || facsimile.regions().some((r) => r.id === zone) ? viewer.index : pageOf(zone);
    if (page >= 0 && page !== viewer.index) {
      awaited = zone;
      viewer.show(page);
      if (awaited) return;
    } else {
      const left = chosen;
      chosen = zone;
      chosenPage = page;
      awaited = "";
      setStatus(status, "", "");
      viewer.chooseRegion(zone, bring && !!zone);
      const m = model();
      const passage = (m && original(m, zone)?.zone) || "";
      const at = editor.state.field(placedField).passages.find((p) => p.zone === passage);
      editor.dispatch({ effects: [setPlaced.of({ shown: passage }), ...(at ? [EditorView.scrollIntoView(at.from, { y: "center" })] : [])] });
      refresh();
      if (left !== zone) sheet.querySelector(".image-scroll").scrollTop = 0;
    }
    if (focus) (zone ? heading : (body.querySelector("button") ?? heading)).focus();
  }

  /** @param {string[]} ids @param {{ x: number, y: number }} spot @param {boolean} line */
  function under(ids, spot, line) {
    // With the sheet closed a line under the pointer keeps its click.
    if (!open && line) return false;
    const id = regionAt(ids, spot, clicked && clicked.id === chosen ? clicked : null);
    clicked = { ...spot, id };
    if (!open) setOpen(true);
    choose(id, { bring: false });
    return true;
  }

  // What the sheet writes.

  /**
   * Writes a planned edit of the file as one undo step and says why where it
   * cannot be written.
   * @param {(m: Model) => import("./attached.js").Change[]} plan @param {string} [done] what is said once it is written
   * @returns {boolean} false where it could not be written
   */
  function writeFile(plan, done = "") {
    const m = model();
    const attached = attachedOf(editor.state);
    if (!m || !attached) return false;
    try {
      const edits = plan(m).map((c) => ({ ...c, insert: c.insert.replaceAll("\n", attached.separator) }));
      if (edits.length) editor.dispatch({ effects: companionEdit(attached, edits), userEvent: APP_EDIT });
      setStatus(status, "", edits.length ? done : "");
      return true;
    } catch (err) {
      setStatus(status, "error", err instanceof Error ? err.message : String(err));
      return false;
    }
  }

  /**
   * Writes a planned edit of the entry of a region, read again first, since a
   * control may have been drawn before an edit that moved it.
   * @param {string} zone @param {(m: Model, e: Entry) => import("./attached.js").Change[]} plan @param {string} [done]
   */
  const write = (zone, plan, done) =>
    writeFile((m) => {
      const e = m.byZone.get(zone);
      return e ? plan(m, e) : [];
    }, done);

  /** The controls of the fields shown, each with the value it last had from the file. @type {{ zone: string, field: import("./attached.js").FieldSlot, control: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, seen: string }[]} */
  let controls = [];
  /** White space is closed up in the file, so it is no change. @param {string} value */
  const closed = (value) => value.replace(/\s+/g, " ").trim();
  /** Whether a field holds what was typed and not yet written. @param {(typeof controls)[number]} c */
  const typed = (c) => closed(c.control.value) !== closed(c.seen);
  /** Writes what was typed into a field and not yet left. @returns {boolean} false where it could not be written */
  const commit = () => controls.filter(typed).map(store).every(Boolean);
  /** The text of the file with what stands in fields not yet left, kept while neither changes. @type {{ of: any, values: string, text: string | null }} */
  let ahead = { of: null, values: "", text: null };
  /** @returns {string | null} null where every field is written */
  function textAhead() {
    const waiting = controls.filter(typed);
    const attached = attachedOf(editor.state);
    if (!waiting.length || !attached) return null;
    const values = JSON.stringify(waiting.map((c) => c.control.value));
    if (ahead.of === attached && ahead.values === values) return ahead.text;
    let text = attached.doc.toString();
    for (const c of waiting) {
      try {
        const m = readAttached(slot, text);
        const e = m.byZone.get(c.zone);
        if (e) text = applied(text, fieldEdits(slot, m, e, c.field, c.control.value, order, pageLabel()));
      } catch {
        // What the file cannot hold stays in its field, which says so once it is left.
      }
    }
    ahead = { of: attached, values, text: text === attached.doc.toString() ? null : text.replaceAll("\n", attached.separator) };
    return ahead.text;
  }
  /** @param {(typeof controls)[number]} c */
  function store(c) {
    const { value } = c.control;
    const stored = write(c.zone, (m, e) => fieldEdits(slot, m, e, c.field, value, order, pageLabel()));
    if (stored) c.seen = closed(value);
    c.control.setAttribute("aria-invalid", String(!stored));
    return stored;
  }
  /** The label of the page shown, for an element whose template names it. */
  const pageLabel = () => (chosenPage < 0 ? "" : (facsimile.labels()[chosenPage] ?? ""));

  /** Adds an entry in the form of its template for a region that has none, and goes to its first field. @param {string} zone */
  function create(zone) {
    const kind = entryKind(model(), zone);
    const region = { zone, page: viewer.index, label: pageLabel() };
    if (!writeFile((m) => newEntryEdits(slot, m, kind, region, pageOf).edits, t("sheet.created"))) return;
    queueMicrotask(() => controls[0]?.control.focus());
  }

  /** The words the person marked in the text, or the word of the caret with `one`; none is said. @param {boolean} [one] */
  function chosenWords(one = false) {
    const { from, to } = editor.selection();
    const words = from === to && !one ? [] : wordsAt(editor.docText(), from, to, slot.word);
    const nameless = [words[0], words.at(-1)].find((w) => w && !w.id);
    if (!words.length) setStatus(status, "error", one ? t("sheet.wordFirst") : t("sheet.markFirst"));
    else if (nameless) setStatus(status, "error", t("sheet.noId", { word: shown(editor.slice(nameless.from, nameless.to)) }));
    else return words;
    return null;
  }

  /** Links the entry of a region with the marked words, or sets one end of its passage. @param {string} zone @param {"" | "first" | "last"} end */
  function link(zone, end) {
    const words = chosenWords(!!end);
    if (!words) return;
    write(zone, (m, e) => {
      const [now] = passageOf(slot, m, e).ranges;
      const range = { first: end === "last" ? now.first : words[0].id, last: end === "first" ? now.last : /** @type {{ id: string }} */ (words.at(-1)).id };
      if (placeRange(range, placesOf(editor.docText(), new Set([range.first, range.last]), slot.word)).reversed) throw new Error(t("sheet.reversed"));
      return passageEdits(slot, m, e, range, order, pageLabel());
    }, t("sheet.linked"));
  }

  /** Notes that the image was examined and belongs to no passage; another text in that place goes only when the person says so. @param {string} zone @param {string} text */
  async function sayNone(zone, text) {
    if (text && (await ask({ title: t("sheet.replaceTitle"), text: t("sheet.replaceText", { text }), choices: [{ value: "", label: t("common.cancel") }, { value: "replace", label: t("sheet.replace"), primary: true }] })) !== "replace") return;
    write(zone, (m, e) => passageEdits(slot, m, e, "none", order, pageLabel()), t("sheet.saidNone"));
  }

  /** The buttons that change the passage of an entry. @param {Entry} e @param {import("./attached.js").Passage} p @param {ReturnType<typeof placeRange>[]} placed @returns {Node | null} */
  function passageTools(e, p, placed) {
    if (p.rest && !p.ranges.length) return make("p", { className: "image-open", textContent: t("sheet.otherForm", { text: p.rest }) });
    if (p.several) return make("p", { className: "image-note", textContent: t("sheet.severalPassages") });
    const [at] = placed;
    const button = (/** @type {string} */ focus, /** @type {string} */ label, /** @type {() => void} */ run, main = false) => {
      const b = make("button", { type: "button", textContent: label, className: main ? "primary" : "", onclick: run });
      b.dataset.focus = focus;
      return b;
    };
    const lacks = at && at.from >= 0 && !at.reversed ? (at.first !== "found" ? "first" : at.last !== "found" ? "last" : "") : "";
    const tools = make(
      "div",
      { className: "image-tools" },
      lacks && button("end", lacks === "first" ? t("sheet.setFirst") : t("sheet.setLast"), () => link(e.zone, lacks), true),
      button("link", p.ranges.length ? t("sheet.relink") : t("sheet.link"), () => link(e.zone, ""), !p.ranges.length && !p.none),
      p.ranges.length > 0 && button("unlink", t("sheet.unlink"), () => write(e.zone, (m, x) => passageEdits(slot, m, x, null, order), t("sheet.unlinked"))),
      !p.none && !p.ranges.length && !!slot.kinds[e.kind].passage.none && button("none", t("sheet.sayNone"), () => sayNone(e.zone, p.note)),
      p.none && button("back", t("sheet.takeBack"), () => write(e.zone, (m, x) => passageEdits(slot, m, x, null, order))),
    );
    // The words stay marked in the text while a button is pressed.
    tools.addEventListener("mousedown", (/** @type {MouseEvent} */ ev) => ev.preventDefault());
    return tools;
  }

  // What the sheet shows.

  /**
   * Draws a part again where what it shows changed, so a control keeps the
   * focus while another part changes.
   * @param {HTMLElement} box @param {unknown} key @param {() => (Node | null | false)[]} build
   */
  function draw(box, key, build) {
    const now = JSON.stringify(key);
    if (box.dataset.key === now) return;
    const focused = box.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement).dataset.focus : undefined;
    box.dataset.key = now;
    box.replaceChildren(.../** @type {Node[]} */ (build().filter(Boolean)));
    // Where the control is gone, as a link that was removed, the focus stays in the sheet.
    if (focused) /** @type {HTMLElement} */ (box.querySelector(`[data-focus="${CSS.escape(focused)}"]`) ?? box.querySelector("button") ?? heading).focus();
  }

  /** What names a region in a list. @param {Model | null} m @param {string} zone @param {number} kind */
  function nameOf(m, zone, kind) {
    const e = m && original(m, zone);
    return (e && m && titleOf(slot, m, e)) || t("sheet.noTitle", { kind: slot.kinds[kind].name });
  }
  /** @param {string} zone @param {string} name @param {string} [more] what stands below the name */
  function item(zone, name, more = "") {
    const button = make("button", { type: "button", className: "image-item", onclick: () => choose(zone, { focus: true }) }, make("span", { textContent: name }), more ? make("span", { className: "image-more", textContent: more }) : null);
    button.dataset.focus = zone;
    return button;
  }
  /** The kind of entry of a region: of its entry, else of its kind of zone. @param {Model | null} m @param {string} zone */
  const entryKind = (m, zone) => m?.byZone.get(zone)?.kind ?? kindOf.get(facsimile.regions().find((r) => r.id === zone)?.kind ?? -1) ?? 0;

  /** The regions of the page shown that can be chosen, from its top to its foot. */
  function onPage() {
    const top = (/** @type {string} */ points) => Math.min(...points.trim().split(/\s+/).map((p) => Number(p.split(",")[1]) || 0));
    return facsimile
      .regions()
      .filter((r) => kindOf.has(r.kind))
      .map((r) => ({ zone: r.id, top: top(r.points) }))
      .sort((a, b) => a.top - b.top)
      .map((r) => r.zone);
  }

  /** The list of the page, by kinds, with repeated figures as numbers beside the entry they share. @param {Model | null} m @returns {Node[]} */
  function pageList(m) {
    const zones = onPage();
    if (!zones.length) return [make("p", { className: "image-note", textContent: t("sheet.nonePage") })];
    return slot.kinds.flatMap((kind, k) => {
      const own = zones.filter((z) => entryKind(m, z) === k);
      if (!own.length) return [];
      /** The regions that show the same entry. @type {Map<string, string[]>} */
      const groups = new Map();
      for (const z of own) {
        const key = (m && original(m, z)?.zone) || z;
        groups.set(key, [...(groups.get(key) ?? []), z]);
      }
      const items = [...groups].map(([first, all]) => {
        const lead = all.includes(first) ? first : all[0];
        const e = m?.byZone.get(lead);
        const passage = m && e && !e.same ? passageOf(slot, m, e) : null;
        const more = m && !e ? t("sheet.noEntry") : !kind.passage.optional && passage && !passage.ranges.length && !passage.none ? t("sheet.noPassageShort") : "";
        const repeats = all.filter((z) => z !== lead).map((z, i) => {
          const b = make("button", { type: "button", className: "image-repeat", textContent: String(i + 2), onclick: () => choose(z, { focus: true }) });
          b.setAttribute("aria-label", t("sheet.repeat", { number: i + 2, title: nameOf(m, z, k) }));
          b.dataset.focus = z;
          return b;
        });
        return make("li", {}, item(lead, nameOf(m, lead, k), more), repeats.length ? make("div", { className: "image-repeats" }, make("span", { textContent: t("sheet.repeats") }), ...repeats) : null);
      });
      return [make("h3", { textContent: kind.label }), make("ul", { className: "image-list" }, ...items)];
    });
  }

  /** The sentences on one passage of an entry, and the way to it. @param {import("./attached.js").Range} range @param {ReturnType<typeof placeRange>} p @returns {Node[]} */
  function passageParts(range, p) {
    /** @type {Node[]} */
    const parts = [];
    if (p.from >= 0) {
      const go = make("button", { type: "button", className: "image-quote", onclick: () => editor.dispatch({ effects: EditorView.scrollIntoView(p.from, { y: "center" }) }) });
      const at = make("span", { className: "image-more" });
      go.append(make("span", { textContent: t("common.quoted", { text: excerpt(shown(editor.slice(p.from, p.to))) }) }), at);
      go.dataset.focus = "passage";
      go.dataset.tip = t("sheet.showPassage");
      const line = editor.state.doc.lineAt(p.from);
      const doc = editor.state.doc;
      places([{ line: line.number, column: p.from - line.from + 1 }]).then(([label]) => {
        if (doc === editor.state.doc) at.textContent = label ?? "";
      });
      parts.push(go);
    }
    if (p.reversed) parts.push(make("p", { className: "image-open", textContent: t("sheet.reversed") }));
    const ends = /** @type {const} */ ([["first", range.first, p.first], ["last", range.last, p.last]]);
    const gone = ends.filter(([, , state]) => state === "missing");
    for (const [, id] of gone) lookElsewhere(id);
    if (gone.length === 2 && gone.every(([, id]) => elsewhere.get(id) && elsewhere.get(id) === elsewhere.get(range.first))) {
      parts.push(make("p", { textContent: t("sheet.elsewhere", { title: elsewhere.get(range.first) ?? "" }) }));
      return parts;
    }
    for (const [end, id, state] of ends) {
      if (state === "found") continue;
      const other = state === "missing" ? elsewhere.get(id) : "";
      const key = end === "first" ? { empty: "sheet.firstEmpty", missing: "sheet.firstMissing", noWord: "sheet.firstNoWord", twice: "sheet.firstTwice" }[state] : { empty: "sheet.lastEmpty", missing: "sheet.lastMissing", noWord: "sheet.lastNoWord", twice: "sheet.lastTwice" }[state];
      parts.push(make("p", { className: "image-open", textContent: other ? t(end === "first" ? "sheet.firstElsewhere" : "sheet.lastElsewhere", { title: other }) : t(key, { id }) }));
    }
    return parts;
  }

  /** The passage of the chosen region. @param {Model} m @param {Entry} e @param {boolean} same @returns {(Node | null)[]} */
  function passageView(m, e, same) {
    const kind = slot.kinds[e.kind];
    const p = passageOf(slot, m, e);
    const placed = p.ranges.map((r) => placeRange(r, found?.places ?? new Map()));
    return [
      make("h3", { textContent: kind.passage.optional ? t("sheet.passageOptional") : t("sheet.passage") }),
      same ? make("p", { className: "image-note" }, `${t("sheet.same")} `, sameButton(e)) : null,
      ...p.ranges.flatMap((r, i) => passageParts(r, placed[i])),
      p.none ? make("p", { textContent: t("sheet.none") }) : null,
      !p.none && !p.rest && !p.ranges.length && !kind.passage.optional ? make("p", { className: "image-open", textContent: t("sheet.noPassage") }) : null,
      // A text that is a field as well is read there.
      p.note && !p.none && !fieldsOf(slot, m, e).some((f) => f.nodes.some((n) => n.from === p.node?.from)) ? make("p", { className: "image-note", textContent: t("common.quoted", { text: p.note }) }) : null,
      same ? null : passageTools(e, p, placed),
    ];
  }
  /** The way from a repeated figure to the entry it shares. @param {Entry} e */
  function sameButton(e) {
    const b = make("button", { type: "button", className: "link", textContent: t("sheet.toSame"), onclick: () => choose(e.zone, { focus: true }) });
    b.dataset.focus = "same";
    return b;
  }

  /** What a value is called. @param {import("./attached.js").FieldSlot} field @param {string} value */
  const labelOf = (field, value) => field.values?.find((v) => v.value === value)?.label ?? value;

  /** The fields of the chosen region; those of a repeated figure are only shown, as they are changed where they stand. @param {Entry} e @param {import("./attached.js").Field[]} fields @param {boolean} fixed @returns {Node[]} */
  function fieldsView(e, fields, fixed) {
    controls = [];
    return fields.map((f, i) => {
      const { slot: field } = f;
      const id = `image-field-${i}`;
      if (fixed || !f.editable) {
        const text = f.values.filter(Boolean).map((v) => labelOf(field, v)).join("; ");
        return make("div", { className: "image-field" }, make("h3", { textContent: field.label }), make("p", { textContent: text || t("sheet.empty") }), !fixed && make("p", { className: "image-note", textContent: t("sheet.fixed") }));
      }
      if (field.many && field.values) {
        // A value of the file the slot does not name stays among the choices.
        const all = [...field.values, ...f.values.filter((v) => v && !field.values?.some((x) => x.value === v)).map((value) => ({ value, label: value }))];
        const boxes = all.map(({ value, label }) => {
          const box = make("input", { type: "checkbox", value, checked: f.values.includes(value) });
          box.dataset.focus = `${id}-${value}`;
          box.addEventListener("change", () => write(e.zone, (m, x) => {
            const now = fieldsOf(slot, m, x).find((y) => y.slot === field)?.values.filter(Boolean) ?? [];
            return fieldEdits(slot, m, x, field, box.checked ? [...now, value] : now.filter((v) => v !== value), order, pageLabel());
          }));
          return make("label", { className: "image-choice" }, box, label);
        });
        return make("fieldset", { className: "image-field" }, make("legend", { textContent: field.label }), ...boxes);
      }
      const known = !f.value || field.values?.some((v) => v.value === f.value);
      const control = field.values
        ? make("select", {}, new Option(t("sheet.empty"), ""), ...field.values.map((v) => new Option(v.label, v.value)), known ? null : new Option(f.value, f.value))
        : field.long
          ? make("textarea", { rows: 3 })
          : make("input", { type: "text", autocomplete: "off" });
      control.id = id;
      control.dataset.focus = id;
      const lang = field.attributes?.["xml:lang"];
      if (lang) control.lang = lang;
      control.value = f.value;
      const c = { zone: e.zone, field, control, seen: f.value };
      controls.push(c);
      control.addEventListener("change", () => store(c));
      control.addEventListener("input", () => onTyped());
      return make("div", { className: "image-field" }, make("label", { htmlFor: id, textContent: field.label }), control);
    });
  }

  /** The regions the caret's passage belongs to, except the chosen one. @param {Model} m */
  function caretView(m) {
    const zones = atCaret().filter((z) => z !== chosen && z !== original(m, chosen)?.zone);
    draw(here, [zones, zones.map((z) => nameOf(m, z, entryKind(m, z)))], () => (zones.length ? [make("h3", { textContent: t("sheet.atCaret") }), make("ul", { className: "image-list" }, ...zones.map((z) => make("li", {}, item(z, nameOf(m, z, entryKind(m, z)), slot.kinds[entryKind(m, z)].name))))] : []));
  }

  /** Draws the sheet from the state. */
  function refresh() {
    if (!open) return;
    const m = model();
    const e = m && chosen ? (m.byZone.get(chosen) ?? null) : null;
    const o = m && e ? originalOf(m, e) : null;
    back.hidden = !chosen;
    heading.textContent = chosen ? slot.kinds[entryKind(m, chosen)].name : slot.label;
    sheet.toggleAttribute("data-chosen", !!chosen);
    if (!m) {
      draw(passageBox, "", () => []);
      draw(here, "", () => []);
      draw(body, ["closed", !!loading, trouble, isDocument()], () => [
        make("p", { className: trouble ? "image-open" : "image-note", textContent: isDocument() ? t("sheet.isDocument", { file: slot.file }) : loading ? t("sheet.loading") : trouble || t("sheet.notOpen", { file: slot.file }) }),
        !loading && !isDocument() && make("button", { type: "button", textContent: t("sheet.open"), onclick: () => load().then(refresh) }),
      ]);
      return;
    }
    caretView(m);
    if (!chosen) {
      draw(passageBox, "", () => []);
      const zones = onPage();
      draw(body, ["page", viewer.index, zones, zones.map((z) => nameOf(m, z, entryKind(m, z)) + JSON.stringify(m.byZone.get(z) && passageOf(slot, m, /** @type {Entry} */ (m.byZone.get(z))).ranges))], () => pageList(m));
    } else if (!e) {
      draw(passageBox, "", () => []);
      draw(body, ["noEntry", chosen], () => {
        const add = make("button", { type: "button", className: "primary", textContent: t("sheet.create"), onclick: () => create(chosen) });
        add.dataset.focus = "create";
        return [make("p", { className: "image-open", textContent: t("sheet.noEntryLong") }), make("div", { className: "image-tools" }, add)];
      });
    } else if (!o) {
      draw(passageBox, "", () => []);
      draw(body, ["noSame", chosen], () => [make("p", { className: "image-open", textContent: t("sheet.sameMissing", { id: e.same }) })]);
    } else {
      const passage = passageOf(slot, m, o);
      const placed = passage.ranges.map((r) => placeRange(r, found?.places ?? new Map()));
      draw(passageBox, [chosen, chosenPage < 0, passage.ranges, passage.none, passage.note, passage.rest, passage.several, placed, placed.map((p) => (p.from < 0 ? "" : editor.slice(p.from, p.to))), passage.ranges.flatMap((r) => [elsewhere.get(r.first), elsewhere.get(r.last)])], () => [chosenPage < 0 ? make("p", { className: "image-note", textContent: t("sheet.apart") }) : null, ...passageView(m, o, e !== o)]);
      const fields = fieldsOf(slot, m, o);
      const fixed = e !== o;
      // A field keeps its control while its value changes, so the focus and what is being typed stay.
      draw(body, ["entry", chosen, fixed, fields.map((f) => [f.slot.label, f.editable, fixed || !f.editable || f.slot.many ? f.values : f.slot.values && !f.slot.values.some((v) => v.value === f.value) ? f.value : ""])], () => fieldsView(o, fields, fixed));
      for (const c of controls) {
        const now = fields.find((f) => f.slot === c.field)?.value ?? "";
        // What was typed stays while the file says what it said before.
        if (now === c.seen && (typed(c) || c.control === document.activeElement)) continue;
        c.control.value = c.seen = now;
        c.control.removeAttribute("aria-invalid");
      }
    }
  }

  // What happens around the sheet.

  /** @param {boolean} on @param {boolean} [focus] */
  function setOpen(on, focus = false) {
    if (open === on || !commit()) return;
    open = on;
    prefs.set("images", on ? "open" : "closed");
    sheet.hidden = !on;
    workspace.toggleAttribute("data-images", on);
    toggle.setAttribute("aria-expanded", String(on));
    if (!on) choose("");
    locate();
    refresh();
    if (on) {
      ensure();
      if (focus) heading.focus();
    } else if (focus) toggle.focus();
  }
  toggle.addEventListener("click", () => setOpen(!open, true));
  close.addEventListener("click", () => setOpen(false, true));
  back.addEventListener("click", () => {
    const left = chosen;
    choose("", { focus: true });
    /** @type {HTMLElement | null} */ (body.querySelector(`[data-focus="${CSS.escape(left)}"]`))?.focus();
  });
  sheet.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    // The one history of the document takes back what the sheet wrote.
    const step = (e.ctrlKey || e.metaKey) && !e.altKey ? (/^z$/i.test(e.key) ? (e.shiftKey ? redo : undo) : e.key === "y" ? redo : null) : null;
    // A field with typed text takes that back first, on its own, and a save writes it.
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && !commit()) e.preventDefault();
    if (step && !controls.some((c) => c.control === e.target && c.control.value !== c.seen)) {
      e.preventDefault();
      step(editor.view);
      return;
    }
    if (e.key !== "Escape" || !chosen || e.defaultPrevented) return;
    e.preventDefault();
    back.click();
  });

  // A text still being typed is written before the page closes, and it asks as every unsaved change does.
  window.addEventListener("beforeunload", (e) => {
    if (!commit() || files.dataEdited(slot.file)) e.preventDefault();
  });

  let queued = false;
  return {
    under,
    /** Whether the image keeps its page, since a region of it is chosen. */
    get holds() {
      return !!chosen && chosenPage >= 0;
    },
    /** The page shows other regions, or its regions again. */
    regionsChanged() {
      const ids = facsimile.regions().map((r) => r.id);
      if (awaited && ids.includes(awaited)) choose(awaited, { focus: sheet.contains(document.activeElement) });
      else if (chosen && chosenPage < 0) {
        if (ids.includes(chosen)) choose(chosen);
        else refresh();
      } else if (chosen && (viewer.index !== chosenPage || (ids.length && !ids.includes(chosen)))) choose("");
      else refresh();
    },
    caretMoved() {
      const m = open ? model() : null;
      if (m) caretView(m);
    },
    /** The text changed: its passages follow at once and are read again when it rests. */
    textChanged() {
      if (!open) return;
      clearTimeout(timer);
      timer = /** @type {any} */ (setTimeout(() => {
        locate();
        refresh();
      }, REST_MS));
    },
    /** The attached document changed or was loaded, inside the update that did it. */
    changed() {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        locate();
        refresh();
      });
    },
    /** Another document opened. */
    opened() {
      // The file stays open, so what was typed still goes to its entry.
      commit();
      controls = [];
      chosen = awaited = "";
      clicked = null;
      found = null;
      elsewhere.clear();
      viewer.chooseRegion("");
      if (!open) return;
      locate();
      refresh();
      ensure();
    },
    /** A folder was opened, whose file takes the place of one that holds no work. */
    folderOpened() {
      searched.clear();
      elsewhere.clear();
      const chosenFolder = folder();
      commit();
      // Without the file open, the sheet reads it once it opens.
      if ((!open && files.dataText(slot.file) === null) || !chosenFolder?.top.includes(slot.file)) return;
      inTurn(async () => {
        // The sheet may have read it from this folder meanwhile, and work may already stand in it.
        if (source === chosenFolder && files.dataText(slot.file) !== null) return;
        if (files.dataEdited(slot.file)) return setStatus(status, "error", t("data.unsaved", { file: slot.file }));
        source = chosenFolder;
        const from = await chosenFolder.get(slot.file);
        if (from) await load(from);
      });
    },
    /** The file as it would be with what is still being typed, for a draft; empty where nothing is. @returns {Record<string, string>} */
    typing() {
      const text = textAhead();
      return text === null ? {} : { [slot.file]: text };
    },
    /** Reads the file also while the sheet is closed, resolved once it is open or cannot be. */
    read: ensure,
    /** Takes the file chosen together with a document. @param {{ file: () => Promise<File>, handle?: any }} from */
    take(from) {
      source = null;
      inTurn(() => load(from));
    },
    /** Opens the sheet where the person left it open. */
    start() {
      if (prefs.get("images") === "open") setOpen(true);
    },
  };
}
