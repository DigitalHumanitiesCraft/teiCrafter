// The documents of a folder the person opens, for an edition whose documents
// lie outside the site that serves the editor, as in a clone of a private
// repository. A document index in the folder (slot folder.index), in the form
// of the served one with its paths read from the folder as the served ones
// are read from the site, gives collections, order and titles; without it every
// XML file at the top of the folder is a document, except a companion file,
// whose first element is a role the edition names. The working state and the
// open spots of each document are read from its file as it is now, so the
// list speaks of the folder and not of a stale index. Where the browser
// offers File System Access the folder is opened with write permission and a
// document opens with the handles that save it and its companions in place;
// elsewhere the folder is read through a file input and saving goes by
// download.

import { decodeXml } from "./files.js";
import { includesOf, isBareName, rootOf } from "./includes.js";
import { t } from "./labels.js";
import { documentFacts, parseXml } from "./tei.js";
import { $ } from "./ui.js";

/**
 * @typedef {{ path: string, file: () => Promise<File>, handle?: any }} FolderFile
 *   `path` is relative to the folder, with "/" between its parts
 * @typedef {{
 *   top: string[], get: (path: string) => Promise<FolderFile | undefined>, make?: (path: string) => Promise<any>,
 *   xmlIn: (dirs: Set<string>) => Promise<string[]>, pathOf: (handle: any) => Promise<string | null>,
 * }} Folder
 *   the names of the files at the top of the folder, and a file by its path
 *   below the folder; a path that climbs out of it with ".." finds nothing.
 *   `make` gives the handle of a file and creates it where it is missing,
 *   absent where the folder cannot be written. `xmlIn` lists the XML files that
 *   stand now in parts of the folder, each named with its trailing "/", and
 *   `pathOf` gives the path of a file below the folder, null for one that lies elsewhere
 * @typedef {import("./docs.js").DocEntry} DocEntry
 */

/** Whether a relative path stays inside the folder it is read from. @param {string} path */
const inside = (path) => !!path && !path.split("/").some((part) => part === ".." || part === "." || part === "");

/** Whether the browser opens a folder with write permission. */
const canPickFolder = () => "showDirectoryPicker" in globalThis;

/**
 * A folder opened through File System Access: its files are found by path
 * when they are asked for, each with its handle.
 * @param {any} dir a directory handle
 * @returns {Promise<Folder>}
 */
export async function folderOfHandle(dir) {
  /** @type {string[]} */
  const top = [];
  for await (const entry of dir.values()) if (entry.kind === "file") top.push(entry.name);
  return {
    top,
    async get(path) {
      if (!inside(path)) return undefined;
      const parts = path.split("/");
      try {
        let here = dir;
        for (const part of parts.slice(0, -1)) here = await here.getDirectoryHandle(part);
        const handle = await here.getFileHandle(parts.at(-1));
        return { path, file: () => handle.getFile(), handle };
      } catch {
        return undefined;
      }
    },
    async make(path) {
      if (!inside(path)) throw new Error(t("folder.missing"));
      const parts = path.split("/");
      let here = dir;
      for (const part of parts.slice(0, -1)) here = await here.getDirectoryHandle(part);
      return here.getFileHandle(parts.at(-1), { create: true });
    },
    async xmlIn(dirs) {
      /** @type {string[]} */
      const found = [];
      for (const path of dirs) {
        let here = dir;
        for (const part of path.split("/").slice(0, -1)) here = await here.getDirectoryHandle(part);
        for await (const entry of here.values()) if (entry.kind === "file" && /\.xml$/i.test(entry.name)) found.push(path + entry.name);
      }
      return found.sort();
    },
    pathOf: async (handle) => (await dir.resolve(handle))?.join("/") ?? null,
  };
}

/**
 * A folder chosen through a file input that lists a directory: its files by
 * their path below the folder, without handles, as they were when chosen.
 * @param {File[]} list
 * @returns {Folder}
 */
function folderOfInput(list) {
  /** @type {Map<string, FolderFile>} */
  const files = new Map();
  for (const file of list) {
    const path = (file.webkitRelativePath || file.name).split("/").slice(1).join("/") || file.name;
    files.set(path, { path, file: async () => file });
  }
  return {
    top: [...files.keys()].filter((path) => !path.includes("/")),
    get: async (path) => (inside(path) ? files.get(path) : undefined),
    xmlIn: async (dirs) => [...files.keys()].filter((path) => /\.xml$/i.test(path) && dirs.has(folderOf(path))).sort(),
    pathOf: async () => null,
  };
}

/** The folder part of a path, with its trailing "/", "" at the top. @param {string} path */
const folderOf = (path) => path.slice(0, path.lastIndexOf("/") + 1);

/**
 * The entries of the document list for the files of a folder: from the index
 * where the folder holds it, else from its XML files. Each entry is read from
 * its file. A file that cannot be read is named and left out.
 * @param {Folder} folder
 * @param {{
 *   label: string,
 *   index: string | null,
 *   collections: { key: string, label: string, description: string }[],
 *   roles: string[], attached?: string,
 *   status: (text: string) => string,
 *   countOpen: (text: string) => Promise<number | null>,
 *   onRead?: (path: string, title: string, text: string) => void,
 *   key: string,
 * }} options `label` names the folder, `index` the path of its document
 *   index, `roles` the root elements of companion files, `attached` the file
 *   that stays open beside every document and is none of the list, `status`
 *   reads the stored state in the scope of the edition, and `countOpen` counts
 *   the open spots of a text in a worker, null without an answer; `onRead`
 *   receives the text of each entry with its path in the list and its title; `key` begins the
 *   path of each entry, so entries of two folders opened one after the other
 *   never share one
 * @returns {Promise<{ collections: { key: string, label: string, description: string, documents: DocEntry[] }[], unread: string[], problem: string }>}
 */
export async function folderDocuments(folder, { label, index, collections: configured, roles, attached = "", status, countOpen, onRead, key }) {
  /** @type {{ key: string, label: string, description: string, documents: DocEntry[] }[]} */
  let collections = [];
  /** @type {{ collection: number, path: string, title?: string, objectId?: string, shelfmark?: string }[]} */
  let wanted = [];
  const indexFile = index ? await folder.get(index) : undefined;
  if (indexFile) {
    let data;
    try {
      data = JSON.parse(await (await indexFile.file()).text());
    } catch (err) {
      return { collections: [], unread: [], problem: t("folder.indexUnreadable", { name: index ?? "", reason: err instanceof Error ? err.message : String(err) }) };
    }
    // The configuration names and explains the collections, as for the served index; the index fills them.
    collections = (Array.isArray(data?.collections) ? data.collections : []).map((/** @type {any} */ c) => {
      const known = configured.find((k) => k.key === c?.key);
      return { key: String(c?.key ?? ""), label: known?.label ?? String(c?.label ?? c?.key ?? ""), description: known?.description ?? "", documents: [] };
    });
    wanted = (Array.isArray(data?.collections) ? data.collections : []).flatMap((/** @type {any} */ c, /** @type {number} */ i) =>
      (Array.isArray(c?.documents) ? c.documents : []).filter((/** @type {any} */ d) => typeof d?.path === "string" && /\.xml$/i.test(d.path)).map((/** @type {any} */ d) => ({ collection: i, path: d.path, title: typeof d.title === "string" ? d.title : undefined, objectId: typeof d.objectId === "string" ? d.objectId : undefined, shelfmark: typeof d.shelfmark === "string" ? d.shelfmark : undefined })),
    );
  } else {
    collections = [{ key: "folder", label, description: "", documents: [] }];
    wanted = folder.top.filter((path) => /\.xml$/i.test(path) && path !== attached).sort().map((path) => ({ collection: 0, path }));
  }
  /** @type {string[]} */
  const unread = [];
  for (const want of wanted) {
    const found = await folder.get(want.path);
    let text;
    try {
      if (!found) throw new Error(t("folder.missing"));
      const file = await found.file();
      text = decodeXml(await file.arrayBuffer(), file.name).text;
    } catch {
      unread.push(want.path);
      continue;
    }
    // A companion file opens with its document and is no entry of its own.
    if (!indexFile && roles.includes(rootOf(text))) continue;
    const { doc } = parseXml(text);
    const facts = doc ? documentFacts(doc) : null;
    const name = want.path.split("/").pop() ?? want.path;
    const title = want.title ?? (facts?.title || name);
    onRead?.(key + want.path, title, text);
    collections[want.collection].documents.push({
      path: key + want.path,
      objectId: want.objectId ?? name,
      shelfmark: want.shelfmark,
      title,
      pages: facts?.pageCount ?? 0,
      open: await countOpen(text),
      status: status(text) || "draft",
    });
  }
  const listed = collections.filter((c) => c.documents.length);
  return { collections: listed, unread, problem: listed.length || unread.length ? "" : t(indexFile ? "folder.indexEmpty" : "folder.empty") };
}

/**
 * The files to open for a document of the folder: the document and, where
 * the edition names roles of companions, each file its includes name by a
 * bare file name beside it that the folder holds, and the side file the
 * edition names (words.reserved) where the folder holds it beside the document.
 * @param {Folder} folder @param {string} path @param {boolean} companions @param {string} [side] the bare name of the side file
 * @returns {Promise<{ file: File, handle?: any }[]>}
 */
export async function filesToOpen(folder, path, companions, side = "") {
  const main = await folder.get(path);
  if (!main) throw new Error(t("folder.missing"));
  const file = await main.file();
  const picked = [{ file, handle: main.handle }];
  const sideEntry = side ? await folder.get(folderOf(path) + side) : undefined;
  // The side file is read, never written, so it goes without its handle.
  if (sideEntry) picked.push({ file: await sideEntry.file() });
  if (!companions) return picked;
  const text = decodeXml(await file.arrayBuffer(), file.name).text;
  for (const href of new Set(includesOf(text).includes.map((i) => i.href))) {
    const beside = isBareName(href) ? await folder.get(folderOf(path) + href) : undefined;
    if (beside) picked.push({ file: await beside.file(), handle: beside.handle });
  }
  return picked;
}

/**
 * The text of a document of the folder with the companion that holds its
 * comments, and what tells a later reading that neither file changed.
 * @param {Folder} folder @param {string} path @param {string} role the root of that companion, "" where the comments stand in the document
 * @returns {Promise<{ text: string, entries: string | null, stamp: string } | null>} `entries` is null where no companion has that root
 */
export async function commentFiles(folder, path, role) {
  const picked = await filesToOpen(folder, path, !!role);
  const [text, ...others] = await Promise.all(picked.map(async ({ file }) => decodeXml(await file.arrayBuffer(), file.name).text));
  const stamp = picked.map(({ file }) => `${file.name} ${file.lastModified} ${file.size}`).join("\n");
  return { text, entries: role ? (others.find((other) => rootOf(other) === role) ?? null) : text, stamp };
}

/**
 * The button of the document list that opens a folder, and the reading of
 * the folder it opens.
 * @param {{ onFolder: (folder: Folder, label: string) => void, report: (message: string) => void }} options
 *   `onFolder` receives the opened folder with its name
 */
export function createFolderPicker({ onFolder, report }) {
  const button = $("docs-folder");
  const input = /** @type {HTMLInputElement} */ ($("docs-folder-input"));
  button.hidden = false;
  button.addEventListener("click", async () => {
    if (!canPickFolder()) {
      input.click();
      return;
    }
    try {
      const dir = await /** @type {any} */ (window).showDirectoryPicker({ mode: "readwrite" });
      onFolder(await folderOfHandle(dir), dir.name);
    } catch (err) {
      if (/** @type {any} */ (err)?.name !== "AbortError") report(t("folder.refused", { reason: err instanceof Error ? err.message : String(err) }));
    }
  });
  input.addEventListener("change", () => {
    const list = [...(input.files ?? [])];
    input.value = "";
    if (!list.length) return;
    onFolder(folderOfInput(list), list[0].webkitRelativePath.split("/")[0] || "");
  });
}
