// The documents of the opened folder for whoever asks about all of them: the
// search (js/foldersearch.js), the places of a register entry
// (js/registerplaces.js) and the changes that reach every document
// (js/registerchange.js). A worker of its own reads them
// (js/folder-worker.js), so neither the checks of the open document nor
// typing waits for it. The open document is read as the editor holds it, every
// other one from its file as it is on disk at the moment of the question.

import { SAVE_LIMIT, within } from "./files.js";
import { t } from "./labels.js";
import { createWorkerClient } from "./lib/worker-client.js";

/** How long the worker may take for one document, in milliseconds. */
const LIMIT = 60000;

/**
 * @typedef {{ key: string, files: import("./folder.js").Folder, documents: { path: string, title: string }[], unread: string[] }} OpenFolder
 *   the folder the person opened: the start of the path of its documents, its files,
 *   its documents with their titles, and the names of those that could not be read
 */

/**
 * @param {{
 *   spawn: () => Worker,
 *   reading: import("./foldertext.js").Reading,
 *   folder: () => OpenFolder | null,
 *   own: () => string,
 *   doc: () => { toString: () => string },
 *   question: () => import("./linkhistory.js").Question | null,
 * }} options `own` gives the path of the open document where it is one of the
 *   folder, else "", `doc` its text, a new object after each change, and
 *   `question` what may be a link into a register
 */
export function createFolderReader({ spawn, reading, folder, own, doc, question }) {
  const client = createWorkerClient(spawn);
  /** The text last given a number, and the number, which says whether the worker has read this state. */
  let numbered = { doc: /** @type {any} */ (null), number: 0 };
  const stampOf = (/** @type {any} */ now) => {
    if (numbered.doc !== now) numbered = { doc: now, number: numbered.number + 1 };
    return `open ${numbered.number}`;
  };
  const isOwn = (/** @type {string} */ path) => !!path && path === own();

  /** A file of the folder by the path of its entry. @param {string} path @returns {Promise<import("./folder.js").FolderFile>} */
  async function file(path) {
    const from = folder();
    const found = from && path.startsWith(from.key) ? await within(from.files.get(path.slice(from.key.length)), SAVE_LIMIT, t("files.stepRead")) : undefined;
    if (!found) throw new Error(t("folder.missing"));
    return found;
  }

  /** @param {object} message @returns {Promise<any>} */
  async function answer(message) {
    const r = await client.request(message, { limit: LIMIT });
    if (r.ok) return r.value;
    throw new Error(r.cause === "timeout" ? t("folderreader.late", { seconds: r.limit / 1000 }) : r.detail || t("folderreader.failed"));
  }

  /** Asks about one document, handing its text over where the worker does not hold it. @param {string} path @param {object} message */
  async function ask(path, message) {
    const about = { ...message, path, reading, only: folder()?.key ?? "" };
    if (!isOwn(path)) {
      const source = await (await file(path)).file();
      return answer({ ...about, source, stamp: `${source.lastModified} ${source.size}` });
    }
    const now = doc();
    const stamp = stampOf(now);
    const value = await answer({ ...about, stamp });
    return value?.need ? answer({ ...about, stamp, source: now.toString() }) : value;
  }

  /**
   * The elements that may be links of a source and the files it names beside
   * itself, read anew. Offsets count in a text as given and in a File as the
   * editor counts them.
   * @param {File | string} source @param {string} name for the message
   * @returns {Promise<{ elements: import("./linkhistory.js").LinkElement[], includes: string[] }>}
   * @throws {Error} where the text is not well-formed and may hold more links than can be read
   */
  async function links(source, name) {
    const asked = question();
    if (!asked) return { elements: [], includes: [] };
    const { elements, includes, broken } = await answer({ kind: "links", source, question: asked });
    if (broken) throw Object.assign(new Error(t("folderreader.broken", { name })), { broken: true });
    return { elements, includes };
  }

  /**
   * The documents of the folder and, after them, the XML files that stand
   * beside them without being listed, such as one saved there since the folder
   * was opened, which may hold links as well.
   * @returns {Promise<{ documents: { path: string, title: string }[], unread: string[] }>}
   */
  async function everything() {
    const from = folder();
    // Without the list, as after an index that cannot be read, the files at the top are not all the documents.
    if (!from?.documents.length) return { documents: [], unread: from?.unread ?? [] };
    const listed = new Set(from.documents.map((d) => d.path));
    const dirs = new Set(["", ...from.documents.map((d) => d.path.slice(from.key.length, d.path.lastIndexOf("/") + 1))]);
    const now = await within(from.files.xmlIn(dirs), SAVE_LIMIT, t("files.stepRead"));
    return { documents: [...from.documents, ...now.filter((path) => !listed.has(from.key + path)).map((path) => ({ path: from.key + path, title: path }))], unread: from.unread };
  }

  /** A file that a document names beside itself, or null where the folder lacks it; a disk that does not answer is no missing file. @param {string} path */
  const beside = (path) =>
    file(path).catch((err) => {
      if (err?.timedOut) throw err;
      return null;
    });

  return {
    file,
    beside,
    everything,
    /** A path of the list as the person knows it, below the folder. @param {string} path */
    nameOf: (path) => path.slice(folder()?.key.length ?? 0),
    /** The path of a file below the folder, null for one that lies elsewhere. @param {any} handle @returns {Promise<string | null>} */
    pathOf: (handle) => within(folder()?.files.pathOf(handle) ?? Promise.resolve(null), SAVE_LIMIT, t("files.stepRead")),
    links,
    own,
    question: () => question() ?? { names: [], attributes: [] },
    /** The documents of the folder and the names of those that could not be read. */
    documents: () => ({ documents: folder()?.documents ?? [], unread: folder()?.unread ?? [] }),
    /** The hits of a query in one document. @param {string} path @param {{ query: string, exact: boolean, skip: number, limit: number }} query @returns {Promise<{ count: number, hits: import("./foldertext.js").Hit[] }>} */
    search: (path, query) => ask(path, { kind: "search", ...query }),
    /** The places of stretches of one document. @param {string} path @param {{ from: number, to: number }[]} stretches @returns {Promise<import("./foldertext.js").Hit[]>} */
    places: (path, stretches) => ask(path, { kind: "places", stretches }),
    /** The links of one document, the open one as the editor holds it. @param {string} path @param {string} name */
    linksOf: async (path, name) => links(isOwn(path) ? doc().toString() : await (await file(path)).file(), name),
  };
}
