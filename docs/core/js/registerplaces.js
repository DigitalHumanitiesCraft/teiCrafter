// Every place a register entry is linked from in the documents of the opened
// folder, shown in the register panel (js/registerpanel.js) in place of its
// list, and what may be done with the entry once all of them are shown: another
// identifier or kind, two entries put together, and taking an entry out that
// no place leads to (js/registerchange.js). The links are read as the reader
// of the link history reads them (js/linkhistory.js), from the open document
// as it stands in the editor and from the file of every other one.

import { createHitList } from "./hitlist.js";
import { list, t } from "./labels.js";
import { canonicalKind, entryKey, knownEntries, referenceKeys } from "./register.js";
import { identifierProblem, linksTo, linksWithoutKind } from "./registerchange.js";
import { $, ask } from "./ui.js";

/**
 * @typedef {import("./registerchange.js").Name} Name
 * @param {{
 *   registers: Record<string, import("./register.js").RegisterSource>,
 *   forms: (register: string) => import("./register.js").ReferenceForm[],
 *   reader: ReturnType<typeof import("./folderreader.js").createFolderReader>,
 *   counts: (register: string) => Map<string, number>,
 *   change: ReturnType<typeof import("./registerchange.js").createRegisterChange>,
 *   writable: (register: string) => boolean,
 *   unsaved: (register: string) => boolean,
 *   openPlace: (path: string, hit: import("./hitlist.js").Place) => Promise<"shown" | "kept" | "moved">,
 *   report: (state: "ok" | "error" | "", message: string) => void,
 * }} options `counts` gives the number of links of each entry in all documents
 *   as last read, by the key of the entry, and `writable` whether its file is open on the computer and `unsaved` whether it holds changes not yet saved
 */
export function createRegisterPlaces({ registers, forms, reader, counts, change, writable, unsaved, openPlace, report }) {
  const panel = $("register-panel");
  const view = $("register-places");
  const status = $("places-status");
  const tools = $("places-tools");
  const form = /** @type {HTMLFormElement} */ ($("places-form"));
  const id = /** @type {HTMLInputElement} */ ($("places-id"));
  const kind = /** @type {HTMLSelectElement} */ ($("places-kind"));
  const message = $("places-message");
  /** The entry shown, how often each document links to it, how often every key of the register is linked, and whether every document was read. @type {{ register: string, name: Name, links: Map<string, number>, every: Map<string, number>, complete: boolean } | null} */
  let shown = null;
  /** Counts the readings, so a later one ends an earlier one. */
  let running = 0;
  let closed = () => {};

  const hits = createHitList($("places-list"), {
    async open(path, hit) {
      if ((await openPlace(path, hit)) !== "moved") return;
      report("error", t("places.moved"));
      if (shown) read(shown.register, shown.name);
    },
  });

  /** An entry of the register file, or undefined. @param {string} register @param {Name} name */
  const entryOf = (register, name) => knownEntries(registers[register])?.find((e) => e.id === name.id && canonicalKind(registers[register], e.kind) === name.kind);
  /** @param {string} register @param {string | undefined} value */
  const kindLabel = (register, value) => registers[register].kinds?.values.find((v) => v.value === value)?.label ?? value ?? "";
  const total = () => [...(shown?.links.values() ?? [])].reduce((a, b) => a + b, 0);

  /** Reads the places of an entry in one document after the other. @param {string} register @param {Name} name @param {string} [said] what a change before this reading did */
  async function read(register, name, said = "") {
    const mine = ++running;
    const r = registers[register];
    const entry = entryOf(register, name);
    const key = entryKey(name.kind, name.id);
    $("places-title").textContent = entry?.name ?? name.id;
    $("places-meta").textContent = [kindLabel(register, name.kind), name.id, entry ? "" : t("registerPanel.noEntry")].filter(Boolean).join(", ");
    form.hidden = tools.hidden = true;
    hits.clear();
    shown = { register, name, links: new Map(), every: new Map(), complete: false };
    const at = shown;
    /** @param {import("./linkhistory.js").LinkElement[]} elements */
    const linksIn = (elements) => {
      for (const e of elements) for (const k of referenceKeys(r, forms(register), e.name, (n) => e.values[n] ?? null)) at.every.set(k, (at.every.get(k) ?? 0) + 1);
      const loose = linksWithoutKind(elements, r, forms(register), name.id, Object.values(registers));
      withoutKind += loose.length;
      return [...new Set([...linksTo(elements, r, forms(register), key), ...loose])].sort((a, b) => a.from - b.from);
    };
    let withoutKind = 0;
    /** @type {Awaited<ReturnType<typeof reader.everything>>} */
    let all;
    try {
      all = await reader.everything();
    } catch (err) {
      if (mine === running) status.textContent = `${err instanceof Error ? err.message : String(err)} ${t("places.incomplete")}`;
      return;
    }
    if (mine !== running) return;
    const { documents, unread } = all;
    const failed = [...unread];
    /** What to do about each file that is damaged. @type {string[]} */
    const broken = [];
    /** What was read or stands in the list itself, since several documents may name one file. */
    const listed = reader.documents().documents.length;
    const seen = new Set(documents.slice(0, listed).map((d) => d.path));
    for (const [i, { path, title }] of documents.entries()) {
      if (i >= listed && seen.has(path)) continue;
      seen.add(path);
      status.textContent = t("search.running", { done: i + 1, all: documents.length });
      try {
        const { elements, includes } = await reader.linksOf(path, reader.nameOf(path));
        if (mine !== running) return;
        const links = linksIn(elements);
        /** @type {import("./hitlist.js").Place[]} */
        const places = links.length ? await reader.places(path, links) : [];
        for (const file of includes) {
          const besidePath = path.slice(0, path.lastIndexOf("/") + 1) + file;
          if (seen.has(besidePath)) continue;
          seen.add(besidePath);
          // A file the document names and the folder lacks holds no link; opening the document says that it is missing.
          if (!(await reader.beside(besidePath))) continue;
          for (const e of linksIn((await reader.linksOf(besidePath, file)).elements)) places.push({ from: e.from, to: e.to, place: "", line: 0, before: "", word: e.text, after: "", reading: "", raw: "", beside: file });
        }
        if (mine !== running) return;
        if (!places.length) continue;
        at.links.set(path, places.length);
        hits.add({ path, title, count: places.length, hits: places.sort((a, b) => Number(!!a.beside) - Number(!!b.beside) || a.from - b.from) });
      } catch (err) {
        if (mine !== running) return;
        if (/** @type {any} */ (err)?.broken) broken.push(/** @type {Error} */ (err).message);
        else failed.push(`${title} (${err instanceof Error ? err.message : String(err)})`);
      }
    }
    at.complete = documents.length > 0 && !failed.length && !broken.length && !withoutKind;
    const count = total();
    status.textContent = [said, count ? t("places.found", { count, documents: t("search.documents", { count: at.links.size }) }) : t("places.none"), withoutKind ? t("places.withoutKind", { count: withoutKind }) : "", ...broken, failed.length ? t("folder.unread", { names: list(failed) }) : "", failed.length ? t("places.incomplete") : ""].filter(Boolean).join(" ");
    // Nothing is offered for an entry of which a place may be missing from the list.
    tools.hidden = !entry || !at.complete || !writable(register);
    $("places-delete").hidden = count > 0;
  }

  /** @param {Name | null} to @param {string} done */
  async function apply(to, done) {
    const at = shown;
    if (!at) return;
    message.textContent = "";
    try {
      const said = await change.apply(at.register, at.name, to, at.links);
      report("ok", `${done} ${said}`);
      if (to) await read(at.register, to, done);
      else close(done);
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      report("error", why);
      if (shown !== at) return;
      if (form.hidden) status.textContent = why;
      else message.textContent = why;
    }
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!shown) return;
    const { register, name } = shown;
    const r = registers[register];
    const to = { kind: r.kinds ? kind.value : undefined, id: id.value.trim() };
    message.textContent = identifierProblem(r, to.id);
    if (message.textContent) return;
    if (to.id === name.id && to.kind === name.kind) return edit(false);
    const entry = /** @type {any} */ (entryOf(register, name));
    const other = entryOf(register, to);
    const count = total();
    const gone = other ? change.lost(register, name, to) : [];
    // Links that name the new identifier already, though the register lacks it, would become links to this entry.
    const taken = other ? 0 : (shown.every.get(entryKey(to.kind, to.id)) ?? 0);
    const more = [taken ? t("places.taken", { count: taken, id: to.id }) : "", unsaved(register) ? t("places.unsaved") : "", t("places.atOnce")];
    const answer = await ask(
      other
        ? {
            title: t("places.mergeTitle"),
            text: [t("places.merge", { count, name: entry.name, id: name.id, other: other.name, otherId: to.id }), gone.length ? t("places.mergeLost", { fields: list(gone) }) : "", ...more].filter(Boolean).join(" "),
            choices: [{ value: "", label: t("common.cancel") }, { value: "yes", label: t("places.mergeYes"), primary: true }],
          }
        : {
            title: t("places.changeTitle"),
            text: [t("places.change", { count, name: entry.name, what: list([to.id !== name.id ? t("places.whatId", { id: to.id }) : "", to.kind !== name.kind ? t("places.whatKind", { kind: kindLabel(register, to.kind) }) : ""].filter(Boolean)) }), ...more].filter(Boolean).join(" "),
            choices: [{ value: "", label: t("common.cancel") }, { value: "yes", label: t("places.changeYes"), primary: true }],
          },
    );
    if (answer) await apply(to, t(other ? "places.merged" : "places.changed", { name: entry.name, other: other?.name ?? "" }));
  });

  /** Shows or hides the fields of the identifier and the kind. @param {boolean} on */
  function edit(on) {
    if (!shown) return;
    const r = registers[shown.register];
    form.hidden = !on;
    tools.hidden = on;
    message.textContent = "";
    if (!on) return $("places-change").focus();
    id.value = shown.name.id;
    kind.replaceChildren(...(r.kinds?.values ?? []).map((v) => Object.assign(document.createElement("option"), { value: v.value, textContent: v.label })));
    kind.value = shown.name.kind ?? "";
    $("places-kind-field").hidden = !r.kinds;
    id.focus();
    id.select();
  }
  $("places-change").addEventListener("click", () => edit(true));
  $("places-cancel").addEventListener("click", () => edit(false));
  form.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    edit(false);
  });
  $("places-delete").addEventListener("click", async () => {
    if (!shown) return;
    const name = entryOf(shown.register, shown.name)?.name ?? shown.name.id;
    const answer = await ask({ title: t("places.deleteTitle"), text: [t("places.deleteText", { name, id: shown.name.id }), unsaved(shown.register) ? t("places.unsaved") : "", t("places.atOnce")].filter(Boolean).join(" "), choices: [{ value: "", label: t("common.cancel") }, { value: "yes", label: t("places.deleteYes") }] });
    if (answer) await apply(null, t("places.deleted", { name }));
  });

  /** Back to the list of the register. @param {string} [said] */
  function close(said = "") {
    running++;
    shown = null;
    view.hidden = true;
    delete panel.dataset.places;
    closed();
    if (said) report("ok", said);
  }
  $("places-back").addEventListener("click", () => close());

  return {
    /** Whether a folder is open whose documents can be asked. */
    available: () => reader.documents().documents.length > 0,
    counts,
    /**
     * Shows the places of an entry, or of an identifier the register lacks.
     * @param {string} register @param {Name} name @param {() => void} back called when the list of the register returns
     */
    show(register, name, back) {
      closed = back;
      panel.dataset.places = "";
      view.hidden = false;
      $("places-back").focus();
      read(register, name);
    },
    /** Another folder was opened, so the places shown are no longer those of the documents. */
    refresh() {
      if (shown) read(shown.register, shown.name);
    },
    /** @param {string} path @param {any} changes */
    changed: (path, changes) => hits.moved(path, changes),
  };
}
