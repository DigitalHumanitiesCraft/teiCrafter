// The work file of the open document in the folder the person opened: read
// when the document opens and written after every change of a note, not with
// the document, since a note stays outside it. A write reads the file again
// first and puts the own changes on top of what stands there now, so a note
// of somebody else is never overwritten. Where both changed the same note,
// both versions stay. What cannot be written stays in memory and is said.

import { decodeXml, guardedWrite, mayWrite, stateOnDisk } from "./files.js";
import { mergeWork, readWork, writeWork } from "./workfile.js";
import { t } from "./labels.js";

/**
 * @typedef {import("./workfile.js").Work} Work
 * @typedef {import("./comments.js").OpenNote} OpenNote
 * @typedef {Map<string, { done: boolean, seen: string }>} Finished
 * @typedef {{ id: string, words: string, by?: string, at?: string }} Seen the words a comment was written for or confirmed on, by the key of its entry
 */

/** The path of the work file of a document. @param {string} path */
export const workPath = (path) => `${path.replace(/\.xml$/i, "")}.work.json`;

/** How often a write starts again because the file changed while it ran. */
const ATTEMPTS = 5;

/** What the interface needs of the list of words comments were written for, a list of records this module adds to the work file. @param {Work} work @returns {Seen[]} */
export const seenOf = (work) => (Array.isArray(work.passages) ? work.passages.filter((/** @type {any} */ x) => typeof x?.id === "string" && typeof x.words === "string") : []);

/** What a person wrote into a note, to tell whether it is still the version somebody saw. @param {any} n */
export const content = (n) => JSON.stringify([n?.text ?? "", n?.type ?? "", n?.further ?? {}]);

/** The merged state, in which a note one side settled while the other wrote in it is open again, so what was written is seen. @param {Work} base @param {Work} mine @param {Work} latest @param {Work} merged @returns {Work} */
function reopened(base, mine, latest, merged) {
  const [was, own, now] = [base, mine, latest].map((w) => new Map(w.notes.map((n) => [n.id, n])));
  const again = (/** @type {any} */ n) => {
    const [x, y, z] = [was.get(n.id), own.get(n.id), now.get(n.id)];
    if (n.state !== "settled" || !x || !y || !z || x.state === "settled") return false;
    return (y.state === "settled" && z.state !== "settled" && content(z) !== content(x)) || (z.state === "settled" && y.state !== "settled" && content(y) !== content(x));
  };
  return { ...merged, notes: merged.notes.map((n) => (again(n) ? { ...n, state: "open" } : n)) };
}

/**
 * The own state on top of the newest one. A note both changed is kept twice,
 * the own version under a new identifier, and of two confirmations of the
 * same comment the one in the file stays. The editor deletes no note, so one
 * missing in the file was lost there, by an older version put back for
 * instance, and is written again.
 * @param {Work} base @param {Work} mine @param {Work} latest
 * @returns {Work}
 */
export function together(base, mine, latest) {
  const there = new Set(latest.notes.map((n) => n.id));
  latest = { ...latest, notes: [...latest.notes, ...base.notes.filter((n) => !there.has(n.id))] };
  for (;;) {
    const merged = mergeWork({ base, mine, latest });
    if (merged.ok) return reopened(base, mine, latest, merged.work);
    const [stop] = merged.stops;
    const record = (/** @type {Work} */ w) => (w[stop.list] ?? []).find((/** @type {any} */ r) => r.id === stop.id);
    const [own, now] = [mine, latest].map(record);
    const rest = (mine[stop.list] ?? []).filter((/** @type {any} */ r) => r.id !== stop.id);
    if (!stop.list) mine = { ...mine, [stop.field]: latest[stop.field] };
    else if (stop.list !== "notes") mine = { ...mine, [stop.list]: now ? [...rest, now] : rest };
    else {
      const copy = own && { ...own, id: `n_${crypto.randomUUID()}` };
      mine = { ...mine, notes: [...rest, ...(now ? [now] : []), ...(copy ? [copy] : [])] };
    }
  }
}

/** A work file as text, null where there is none or it is empty. @param {any} handle */
async function textOf(handle) {
  const file = await handle.getFile();
  const text = decodeXml(await file.arrayBuffer(), file.name).text;
  return text.trim() ? text : null;
}

/** The open notes of a document of the folder that is not open, none where its work file cannot be read. @param {import("./folder.js").Folder} folder @param {string} path @returns {Promise<OpenNote[]>} */
export async function notesOf(folder, path) {
  try {
    const at = workPath(path);
    const file = await (await folder.get(at))?.file();
    if (!file) return [];
    const { work } = readWork(decodeXml(await file.arrayBuffer(), at).text, path.split("/").pop() ?? path);
    return (work?.notes ?? []).filter((n) => n.state !== "settled");
  } catch {
    return [];
  }
}

/** @param {string} problem @param {string} name */
const unreadable = (problem, name) => new Error(t(problem === "readOnly" ? "comments.workNewer" : "comments.workUnreadable", { name }));

/**
 * The work file of one document.
 * @param {{ folder: import("./folder.js").Folder, path: string, onChange: () => void, locks?: any }} options
 *   `path` is that of the document in the folder, and `onChange` is called when the notes or the state of the file change
 */
export function createWorkNotes({ folder, path, onChange, locks = globalThis.navigator?.locks }) {
  const at = workPath(path);
  const name = at.split("/").pop() ?? at;
  const document = path.split("/").pop() ?? path;
  const empty = /** @type {Work} */ (readWork(null, document).work);
  /** The state of the file as last read or written. */
  let base = empty;
  /** The notes as the person sees them. */
  let work = empty;
  let problem = "";
  let loaded = false;
  /** Whether the state in memory waits to be written, and the write that runs. */
  let waiting = false;
  /** @type {Promise<void> | null} */
  let running = null;
  /** What the text says about notes that became comments: whether the comment stands in it, and which version of the note it was made from. @type {Finished} */
  let told = new Map();
  /** What the text had said when the person changed the note by hand, which counts more. @type {Map<string, { done: boolean, seen: string } | undefined>} */
  const passed = new Map();
  /** The notes this window settled in the file, which an undo opens again. @type {Set<string>} */
  const ours = new Set();

  /** The state of a note by what a text says about it. A version written after the comment was made is not in it and stays open. @param {OpenNote} n @param {Finished} says */
  function stateBy(n, says) {
    const said = says.get(n.id);
    if (!said || said === passed.get(n.id)) return n.state;
    if (said.done) return content(n) === said.seen ? "settled" : n.state;
    return ours.has(n.id) ? "open" : n.state;
  }
  /** The notes with what the text says about them. @returns {OpenNote[]} */
  const notes = () => work.notes.map((n) => ({ ...n, state: stateBy(n, told) }));

  /** One write of the state as it is now. */
  async function write() {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const mine = work;
      const handle = (await folder.get(at))?.handle ?? (await folder.make?.(at));
      if (!handle || !(await mayWrite(handle))) throw new Error(t("comments.workNotAllowed", { name }));
      const seen = await stateOnDisk(handle);
      const text = await textOf(handle);
      // A file that is gone or empty says nothing about what it held.
      const now = text === null ? { work: base, readOnly: false, problem: "" } : readWork(text, document);
      if (!now.work || now.readOnly) throw unreadable(now.work ? "readOnly" : now.problem, name);
      const merged = together(base, mine, now.work);
      const next = writeWork(merged);
      if (next !== text) {
        // The state may have changed between the two reads above, so it is compared again right before the write.
        const written = await guardedWrite(handle, new TextEncoder().encode(next), { expected: seen, stamp: stateOnDisk, confirm: async () => null });
        if (!written) continue;
      }
      // What the person changed while the file was written goes on top of what now stands in it.
      work = together(mine, work, merged);
      base = merged;
      return;
    }
    throw new Error(t("comments.workBusy", { name }));
  }

  /** Writes until the file holds what memory holds. */
  function store() {
    waiting = true;
    running ??= (async () => {
      const job = async () => {
        while (waiting) {
          waiting = false;
          try {
            await write();
            problem = "";
          } catch (err) {
            problem = t("comments.workNotSaved", { reason: err instanceof Error ? err.message : String(err) });
            unsaved = true;
            return;
          }
          unsaved = false;
        }
      };
      // Two windows of this browser take turns, so neither writes over the other between its reading and its writing.
      try {
        await (locks ? locks.request(`teicrafter-work:${at}`, job) : job());
      } finally {
        running = null;
        onChange();
        // A change may have come after the last write and before the turn was given back.
        if (waiting) await store();
      }
    })();
    return running;
  }
  let unsaved = false;

  /** @param {Work} next */
  function change(next) {
    work = next;
    onChange();
    return store();
  }

  return {
    name,
    /** Reads the file; until it has, no note is written. */
    async load() {
      try {
        const found = await folder.get(at);
        const text = found ? decodeXml(await (await found.file()).arrayBuffer(), name).text : null;
        const read = readWork(text?.trim() ? text : null, document);
        if (!read.work) throw unreadable(read.problem, name);
        base = work = read.work;
        if (read.readOnly) problem = unreadable("readOnly", name).message;
        loaded = !read.readOnly;
      } catch (err) {
        problem = err instanceof Error ? err.message : String(err);
      }
      onChange();
    },
    /** Why notes cannot be kept, or "". */
    get refusal() {
      if (!folder.make) return t("comments.folderReadOnly");
      return loaded ? "" : problem || t("comments.workLoading");
    },
    /** What went wrong with the file, or "". */
    get problem() {
      return problem;
    },
    /** Whether a change of a note is in no file yet. */
    get unsaved() {
      return unsaved || waiting || running !== null;
    },
    settled: () => running ?? Promise.resolve(),
    notes,
    seen: () => seenOf(work),
    /**
     * Adds a note or replaces the one with its identifier. Where that one is
     * no longer the version `from` the person worked on, both are kept.
     * @param {OpenNote} note @param {OpenNote | null} [from]
     */
    put(note, from = null) {
      const now = work.notes.find((n) => n.id === note.id);
      if (now && from && content(now) !== content(from)) note = { ...note, id: `n_${crypto.randomUUID()}` };
      else passed.set(note.id, told.get(note.id));
      return change({ ...work, notes: work.notes.some((n) => n.id === note.id) ? work.notes.map((n) => (n.id === note.id ? note : n)) : [...work.notes, note] });
    },
    /** Keeps the words of comments, those known already only with `again`. @param {Seen[]} records @param {boolean} [again] */
    see(records, again = false) {
      const known = new Set(seenOf(work).map((x) => x.id));
      const fresh = records.filter((r) => again || !known.has(r.id));
      if (!fresh.length) return Promise.resolve();
      const ids = new Set(fresh.map((r) => r.id));
      return change({ ...work, passages: [...(work.passages ?? []).filter((/** @type {any} */ x) => !ids.has(x?.id)), ...fresh] });
    },
    /** What the text says about notes that became comments. @param {Finished} next */
    follow(next) {
      told = next;
      onChange();
    },
    /** The document was saved: the notes whose comments stand in its file are settled in the work file too, not before, so neither is lost if it never is saved. @param {Finished} [says] what the saved text says */
    documentSaved(says = told) {
      if (!says.size || !loaded || !folder.make) return Promise.resolve();
      const next = work.notes.map((n) => ({ ...n, state: stateBy(n, says) }));
      for (const [id, { done }] of says) {
        if (!done) ours.delete(id);
        else if (next.some((n, i) => n.id === id && n.state === "settled" && work.notes[i].state !== "settled")) ours.add(id);
      }
      if (next.every((n, i) => n.state === work.notes[i].state)) return Promise.resolve();
      return change({ ...work, notes: next });
    },
    retry: store,
  };
}
