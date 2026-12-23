// Changes of a register entry that reach every document of the opened folder:
// another identifier or kind, which each link to the entry takes as well, two
// entries put together, which is another identifier that exists already, and
// taking an entry out that no link leads to. The documents are read anew for
// each change, only the pointer in the value of a link is written, and what
// would be written is read once more before the first byte goes to the disk.
// All files are written as one step (js/together.js), the documents first and
// the register last, so a step that the browser itself breaks off leaves the
// old entry and can be done again from it.
// A mark kept by the browser (js/unfinished.js) says at the next opening of
// the folder that this happened.
//
// The open document takes part with its file and with its state in the
// editor: both take the change, and work not yet saved stays unsaved. The undo
// history begins anew, since an earlier step would bring back a link that no
// longer stands in the other files. The attached document (js/attached.js)
// takes part in the same way where it is open beside the document. Open notes
// name words and no entry of a register, so their work files stay as they are.

import { decodeXml, encodeXml } from "./files.js";
import { list, t } from "./labels.js";
import { decodeValue, escapeAttribute, forbiddenCharacter } from "./lib/escape.js";
import { readAttribute } from "./lib/xmlscan.js";
import { linkElements } from "./linkhistory.js";
import { canonicalKind, entryKey, idOfRef, knownEntries, parseRegisterFile, referenceKeys, refOf, removeEntry, updateEntry } from "./register.js";
import { bytesOf, writeTogether } from "./together.js";
import { $, sameDoc } from "./ui.js";

/**
 * @typedef {import("./register.js").RegisterSource} RegisterSource
 * @typedef {import("./register.js").ReferenceForm} ReferenceForm
 * @typedef {import("./linkhistory.js").LinkElement} LinkElement
 * @typedef {{ kind: string | undefined, id: string }} Name an entry by its kind, undefined in a register without kinds, and its identifier
 * @typedef {{ from: number, to: number, insert: string }} Change
 */

/** The elements that name an entry. @param {LinkElement[]} elements @param {RegisterSource} r @param {ReferenceForm[]} forms @param {string} key */
export const linksTo = (elements, r, forms, key) => elements.filter((e) => referenceKeys(r, forms, e.name, (n) => e.values[n] ?? null).includes(key));

/**
 * The elements that name the identifier of an entry with a kind the register
 * does not know, or none. They may mean the entry, so nothing changes it
 * before they name a kind. A kind of another register is known.
 * @param {LinkElement[]} elements @param {RegisterSource} r @param {ReferenceForm[]} forms @param {string} id @param {RegisterSource[]} [registers] all of the edition
 */
export const linksWithoutKind = (elements, r, forms, id, registers = [r]) =>
  r.kinds ? elements.filter((e) => referenceKeys(r, forms, e.name, (n) => e.values[n] ?? null).some((key) => key.endsWith(`\n${id}`) && !registers.some((q) => q.kinds?.values.some((v) => key === entryKey(v.value, id))))) : [];

/** The entry of a list as the file holds it. @param {any[]} entries @param {RegisterSource} r @param {Name} name */
const entryIn = (entries, r, name) => entries.find((x) => x[r.fields?.id ?? "id"] === name.id && (!r.kinds || canonicalKind(r, x[r.kinds.field]) === name.kind));

/** The pointers of an attribute value as it is written, each with its range and what it reads. @param {string} raw @param {boolean} whole whether white space is part of the one identifier the value holds (referencesOf) */
function pointersOf(raw, whole) {
  /** @type {{ from: number, to: number, value: string }[]} */
  const out = [];
  let open = null;
  let space = "";
  for (const m of raw.matchAll(/&[^;]*;|[^]/g)) {
    const value = decodeValue(m[0]);
    if (/^\s$/.test(value)) {
      if (whole) space += value;
      else open = null;
    } else {
      if (!open) out.push((open = { from: m.index, to: m.index, value: "" }));
      else open.value += space;
      space = "";
      open.to = m.index + m[0].length;
      open.value += value;
    }
  }
  return out;
}

/**
 * What lets every link to one entry name another: the pointer in the value of
 * its attribute, and the attribute of the kind where the kind changes. Nothing
 * else of the tag changes. Where a value names both entries, the later pointer goes with the white space before it.
 * @param {string} text @param {LinkElement[]} elements of this text, as `linksTo` gives them @param {{ r: RegisterSource, forms: ReferenceForm[], from: Name, to: Name }} rename
 * @returns {Change[]}
 */
export function relinkChanges(text, elements, { r, forms, from, to }) {
  const key = entryKey(from.kind, from.id);
  /** @type {Change[]} */
  const changes = [];
  for (const e of elements) {
    const value = (/** @type {string} */ n) => e.values[n] ?? null;
    const names = new Set(forms.filter((f) => referenceKeys(r, [f], e.name, value).includes(key)).map((f) => f.attribute));
    for (const name of names) {
      const { attribute: a } = readAttribute(text, e.at, name);
      if (!a) continue;
      const raw = text.slice(a.valueFrom, a.valueTo);
      const written = escapeAttribute(refOf(r, to.id), a.quote);
      const whole = forms.some((f) => f.element === e.name && f.attribute === name && [r, ...(f.registers ?? [])].some((q) => q?.spacedIds));
      let end = 0;
      let named = false;
      for (const p of from.id === to.id ? [] : pointersOf(raw, whole)) {
        const id = idOfRef(r, p.value);
        const is = id === from.id || id === to.id;
        if (is && named) changes.push({ from: a.valueFrom + end, to: a.valueFrom + p.to, insert: "" });
        else if (id === from.id) changes.push({ from: a.valueFrom + p.from, to: a.valueFrom + p.to, insert: written });
        named ||= is;
        end = p.to;
      }
    }
    if (r.kinds && to.kind !== from.kind) {
      const { attribute: a } = readAttribute(text, e.at, r.kinds.attribute);
      if (a) changes.push({ from: a.valueFrom, to: a.valueTo, insert: escapeAttribute(to.kind ?? "", a.quote) });
    }
  }
  return changes.sort((a, b) => a.from - b.from);
}

/** A text with changes in its order, each counted in the text before. @param {string} text @param {Change[]} changes */
export function changed(text, changes) {
  let out = "";
  let at = 0;
  for (const c of changes) {
    out += text.slice(at, c.from) + c.insert;
    at = c.to;
  }
  return out + text.slice(at);
}

/**
 * Whether a text read again names what it should: every element the entries
 * it named, with the new name for the old, and in every other register the
 * same entries as before. A link of two registers or of several entries whose
 * kind changes would name something else and fails here.
 * @param {LinkElement[]} before @param {LinkElement[]} after
 * @param {{ register: string, registers: Record<string, RegisterSource>, forms: (register: string) => ReferenceForm[], from: Name, to: Name }} rename
 */
export function namesTheSame(before, after, { register, registers, forms, from, to }) {
  if (before.length !== after.length) return false;
  const [old, next] = [from, to].map((n) => entryKey(n.kind, n.id));
  const all = Object.entries(registers).map(([key, r]) => {
    const known = key === register ? null : new Set((knownEntries(r) ?? []).map((e) => entryKey(canonicalKind(r, e.kind), e.id)));
    return { own: key === register, keys: (/** @type {LinkElement} */ e) => referenceKeys(r, forms(key), e.name, (n) => e.values[n] ?? null).filter((k) => !known || known.has(k)) };
  });
  return before.every((e, i) =>
    all.every(({ own, keys }) => {
      const wanted = new Set(keys(e).map((k) => (own && k === old ? next : k)));
      const found = new Set(keys(after[i]));
      return e.text === after[i].text && wanted.size === found.size && [...wanted].every((k) => found.has(k));
    }),
  );
}

/**
 * Why an identifier cannot be that of an entry, or "": what a reference could
 * not be written with or would read as something else.
 * @param {RegisterSource} r @param {string} id
 */
export function identifierProblem(r, id) {
  if (!id) return t("register.fieldRequired", { label: t("places.id") });
  if (!r.spacedIds && /\s/.test(id)) return t("register.idSpace", { id });
  if (/[^\S ]/.test(id)) return t("register.idOtherSpace", { id });
  if (forbiddenCharacter(id) || (r.isId && !r.isId(id)) || idOfRef(r, refOf(r, id)) !== id) return t("places.idForm", { id });
  return "";
}

/**
 * @param {{
 *   registers: Record<string, RegisterSource>,
 *   forms: (register: string) => ReferenceForm[],
 *   reader: ReturnType<typeof import("./folderreader.js").createFolderReader>,
 *   files: ReturnType<typeof import("./files.js").createFiles>,
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   companionTexts: () => Map<string, string>,
 *   attached: { name: string, text: () => string } | null,
 *   unfinished: ReturnType<typeof import("./unfinished.js").createUnfinished>,
 *   before?: (handles: any[]) => void | Promise<void>,
 *   apply: (changes: Change[], attached: Change[]) => void,
 *   afterwards: (documents: { path: string, elements: LinkElement[] }[]) => void,
 * }} options `companionTexts` gives the companions of the open document by
 *   their names, `attached` the attached document by the name the edition gives it with its text as the editor counts it,
 *   `apply` makes changes in the document and in the attached one and lets their undo history begin anew,
 *   and `afterwards` hears of the documents written, with their links as read again
 */
export function createRegisterChange({ registers, forms, reader, files, editor, companionTexts, attached, unfinished, before = () => {}, apply, afterwards }) {
  /**
   * @param {string} register @param {Name} from the entry
   * @param {Name | null} to the name it takes, one of another entry to put both together, null to take it out
   * @param {Map<string, number>} shown how many links the person was shown in each document
   * @returns {Promise<string>} what was written @throws {Error} with the reason nothing changed, or the files that did
   */
  async function run(register, from, to, shown) {
    const r = registers[register];
    const where = forms(register);
    const key = entryKey(from.kind, from.id);
    const local = r.local ?? "";
    if (!files.settleData()) throw new Error(t("change.typing", { file: attached?.name ?? "" }));
    const text = files.dataText(local);
    const data = files.stand(local);
    if (text === null) throw new Error(t("data.notOpen", { name: local }));
    if (!data.handle || !data.seen) throw new Error(t("change.registerPlace", { file: local }));
    const { documents, unread } = await reader.everything();
    if (!documents.length || unread.length) throw new Error(unread.length ? t("change.unread", { names: list(unread) }) : t("change.noFolder"));

    // The register of another folder would no longer fit the documents of either.
    const registerPath = await reader.pathOf(data.handle);
    if (!registerPath) throw new Error(t("change.otherRegister", { file: local }));

    // The register first, since it says whether the change is one.
    const { list: entries } = parseRegisterFile(text, r);
    const f = { id: r.fields?.id ?? "id", name: r.fields?.name ?? "name", kind: r.kinds?.field ?? "" };
    const entry = entryIn(entries, r, from);
    if (!entry) throw new Error(t("register.notFound", { id: from.id }));
    let registerText;
    if (!to || entryIn(entries, r, to)) registerText = removeEntry(text, r, from.kind, from.id);
    else {
      const problem = identifierProblem(r, to.id);
      if (problem) throw new Error(problem);
      registerText = updateEntry(text, r, from.kind, from.id, entry[f.name], { ...(to.id === from.id ? {} : { [f.id]: to.id }), ...(r.kinds && to.kind !== from.kind ? { [f.kind]: to.kind ?? "" } : {}) }).text;
      parseRegisterFile(registerText, r);
    }

    const rename = { register, registers, forms, from, to: to ?? from };
    const own = reader.own();
    /** @type {import("./together.js").Rewrite[]} */
    const jobs = [];
    /** @type {{ path: string, elements: LinkElement[] }[]} */
    const written = [];
    /** Links of a text with what it becomes, or null without a link. @param {string} source @param {string} name */
    const relinked = async (source, name) => {
      const { elements: all, includes } = await reader.links(source, name);
      const links = linksTo(all, r, where, key);
      if (linksWithoutKind(all, r, where, from.id, Object.values(registers)).length) throw new Error(t("change.withoutKind", { name, id: from.id }));
      // Another register read from the same file would lose the entry its own links name.
      for (const [other, q] of Object.entries(registers)) {
        if (other === register || q.local !== local) continue;
        const means = (/** @type {string} */ k) => (q.kinds && r.kinds ? k === key : k.endsWith(`\n${from.id}`));
        if (all.some((e) => !links.includes(e) && referenceKeys(q, forms(other), e.name, (n) => e.values[n] ?? null).some(means))) throw new Error(t("change.ambiguous", { name }));
      }
      if (!links.length || !to) return { links: links.length, changes: /** @type {Change[]} */ ([]), text: source, elements: all, includes };
      const changes = relinkChanges(source, links, { r, forms: where, from, to });
      const next = changed(source, changes);
      const { elements: again } = await reader.links(next, name);
      if (!namesTheSame(all, again, rename)) throw new Error(t("change.ambiguous", { name }));
      return { links: links.length, changes, text: next, elements: again, includes };
    };
    /** The attached document where it is open: its file, its links as the editor holds them, whether the folder holds that file, and what its saved text becomes. */
    const sheet = attached && files.dataText(attached.name) !== null ? { ...files.stand(attached.name), ...(await relinked(attached.text(), attached.name)), met: false, saved: /** @type {string | undefined} */ (undefined) } : null;
    const isSheet = async (/** @type {any} */ handle) => !!sheet?.handle && !!handle && (handle === sheet.handle || !!(await handle.isSameEntry?.(sheet.handle)));
    /** @param {import("./folder.js").FolderFile} file @param {string} name @param {string} path of the document, "" for a file beside one */
    const take = async (file, name, path) => {
      const { bytes: before, seen } = await bytesOf(file.file);
      const { text: source, bom } = decodeXml(before, name);
      const found = await relinked(source, name);
      const beside = (await isSheet(file.handle)) ? sheet : null;
      if (beside) beside.met = true;
      if (found.links) {
        if (!file.handle) throw new Error(t("change.readOnly"));
        const isOwn = !!path && path === own;
        if (isOwn && files.stand().seen !== seen) throw new Error(t("together.changed", { names: name }));
        if (beside && beside.seen !== seen) throw new Error(t("together.changed", { names: name }));
        if (beside) beside.saved = found.text;
        jobs.push({ name, handle: isOwn ? files.handle : (beside?.handle ?? file.handle), seen, before, after: encodeXml(found.text, bom) });
      }
      return { source, ...found };
    };

    /** The change of the open document in the editor and in its text as last saved. */
    let inEditor = { doc: /** @type {any} */ (null), changes: /** @type {Change[]} */ ([]), saved: /** @type {Change[]} */ ([]) };
    const openDoc = editor.state.doc;
    if (openDoc.length) {
      const found = await relinked(editor.docText(), files.name);
      for (const [name, source] of companionTexts()) if ((await relinked(source, name)).links) throw new Error(t("change.ownCompanion", { name }));
      // A document that is none of the folder would keep its links, since it has no place among the files written here.
      if (found.links && !own) throw new Error(t("change.otherDocument", { name: files.name }));
      if (own && found.links !== (shown.get(own) ?? 0)) throw new Error(t("change.moved"));
      inEditor = { doc: openDoc, changes: found.changes, saved: [] };
    }
    /** What was read or stands in the list itself, since several documents may name one file. */
    const read = new Set(documents.slice(0, reader.documents().documents.length).map((d) => d.path));
    for (const [i, { path }] of documents.entries()) {
      if (i >= reader.documents().documents.length && read.has(path)) continue;
      read.add(path);
      const file = await reader.file(path);
      const name = reader.nameOf(path);
      const found = await take(file, name, path);
      let links = found.links;
      const folder = path.slice(0, path.lastIndexOf("/") + 1);
      for (const href of found.includes) {
        const at = folder + href;
        if (read.has(at)) continue;
        read.add(at);
        const companion = await reader.beside(at);
        if (!companion) continue;
        const more = await take(companion, reader.nameOf(at), "");
        // A file the open document holds beside it is written by the save of that document alone.
        if (more.links && own && (path === own || (companionTexts().has(href) && own.startsWith(folder) && !own.slice(folder.length).includes("/")))) throw new Error(t("change.ownCompanion", { name: href }));
        links += more.links;
      }
      if (path === own) {
        if (found.links) {
          if (!files.savedDoc || files.savedText !== found.source) throw new Error(t("together.changed", { names: name }));
          // Counted in the saved text as the editor holds it.
          const plain = files.savedDoc.toString();
          inEditor.saved = relinkChanges(plain, linksTo(linkElements(plain, reader.question()), r, where, key), { r, forms: where, from, to: to ?? from });
          if (!to) throw new Error(t("change.saveFirst", { name }));
        }
      } else if (links !== (shown.get(path) ?? 0)) throw new Error(t("change.moved"));
      if (found.links) written.push({ path, elements: found.elements });
    }
    // Its next save would bring the old name back, or write it where the register does not know it.
    if (sheet?.links && !sheet.met) throw new Error(t("change.attachedElsewhere", { file: attached?.name ?? "" }));
    if (sheet?.links && !to) throw new Error(t("change.hasLinks", { count: sheet.links }));
    const count = [...shown.values()].reduce((a, b) => a + b, 0);
    if (!to && count) throw new Error(t("change.hasLinks", { count }));

    const { bytes: registerBefore, seen: registerSeen } = await bytesOf(() => data.handle.getFile());
    if (registerSeen !== data.seen) throw new Error(t("together.changed", { names: local }));
    jobs.push({ name: registerPath, handle: data.handle, seen: data.seen, before: registerBefore, after: encodeXml(registerText, decodeXml(registerBefore, local).bom) });

    await before(jobs.map((j) => j.handle));
    const mark = await unfinished.begin({ register, name: String(entry[f.name] ?? from.id), from, to }, jobs);
    if (!mark) throw new Error(t("change.noMark"));
    const result = await writeTogether(jobs);
    // Files left in another state keep the mark, since the next opening then has to say so.
    if (result.ok || !result.left.length) unfinished.end(mark);
    const [ownState, dataState, sheetState] = [files.handle, data.handle, sheet?.handle].map((h) => result.states.get(h));
    if (!result.ok) {
      if (ownState) files.documentWritten(ownState);
      if (dataState) files.dataWritten(local, dataState);
      if (sheetState && attached) files.dataWritten(attached.name, sheetState);
      for (const f of result.left) files.uncertain(f.handle);
      throw new Error(result.left.length ? t("together.left", { reason: result.reason, names: list(result.left.map((f) => f.name)) }) : t("together.nothing", { reason: result.reason }));
    }
    files.dataWritten(local, dataState ?? "", registerText);
    if (sheetState && attached) files.dataWritten(attached.name, sheetState, sheet?.saved);
    if (inEditor.doc && to) {
      const clean = !files.edited();
      const savedDoc = files.savedDoc;
      // The editor is locked by the dialog; should it have changed all the same, the links are read from what it holds now.
      const now = sameDoc(editor.state.doc, inEditor.doc) ? inEditor.changes : relinkChanges(editor.docText(), linksTo(linkElements(editor.docText(), reader.question()), r, where, key), { r, forms: where, from, to });
      apply(now, sheet?.changes ?? []);
      if (ownState) files.documentWritten(ownState, clean ? editor.state.doc : editor.changedDoc(savedDoc, inEditor.saved));
    }
    else apply([], sheet?.changes ?? []);
    files.updateMark();
    afterwards(written);
    return t("change.done", { count, files: list(jobs.map((j) => j.name)) });
  }

  return {
    /**
     * What an entry says beside its name, kind and identifier and the other one does not, which goes when both are put together.
     * @param {string} register @param {Name} from @param {Name} to
     */
    lost(register, from, to) {
      const r = registers[register];
      const { list: entries } = parseRegisterFile(files.dataText(r.local ?? "") ?? "", r);
      const [entry, other] = [from, to].map((n) => entryIn(entries, r, n) ?? {});
      const own = [r.fields?.id ?? "id", r.fields?.name ?? "name", r.kinds?.field];
      return Object.entries(entry)
        .filter(([field, value]) => !own.includes(field) && value !== "" && value !== null && JSON.stringify(value) !== JSON.stringify(other[field]))
        .map(([field, value]) => `${r.newEntry?.find((f) => f.field === field)?.label ?? field} ${typeof value === "string" ? value : JSON.stringify(value)}`);
    },
    /**
     * What the person has to know of changes the browser was closed in, for a folder just opened, "" where there is none.
     * @param {import("./folder.js").Folder} folder
     */
    async halfDone(folder) {
      return (await unfinished.left(folder)).filter((s) => registers[s.register]).map(({ register, name, from, to, done, all, last }) => {
        const { kinds } = registers[register];
        const what = list([to && to.id !== from.id ? t("places.whatId", { id: to.id }) : "", to && to.kind !== from.kind ? t("places.whatKind", { kind: kinds?.values.find((v) => v.value === to.kind)?.label ?? to.kind ?? "" }) : ""].filter(Boolean));
        // The register is written last. Changed before the others, as by a write that ended late, it lacks the entry the change starts from.
        return t(last ? "change.halfDoneRegister" : "change.halfDone", { name, id: from.id, done, all, what });
      }).join(" ");
    },
    /** Does the change while a dialog says so and keeps everything else still. @param {Parameters<typeof run>} args */
    async apply(...args) {
      const dialog = /** @type {HTMLDialogElement} */ ($("busy-dialog"));
      const stay = (/** @type {Event} */ e) => e.preventDefault();
      dialog.addEventListener("cancel", stay);
      if (!dialog.open) dialog.showModal();
      try {
        return await files.alone(() => run(...args));
      } finally {
        dialog.removeEventListener("cancel", stay);
        dialog.close();
      }
    },
  };
}
