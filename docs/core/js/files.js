// Opening and saving. Where the File System Access API exists, a file opened
// from a local clone of the data repository is saved back in place, ready to
// commit; elsewhere the input element opens and a download saves. The text as
// last opened or saved is kept, so any difference counts as unsaved work.
// Files are read as UTF-8 only and a byte order mark is kept, so saving
// changes no byte the user did not edit.

import { derivedNames, includesOf, isBareName, renamedIncludes, rootOf } from "./includes.js";
import { $, ask, sameDoc } from "./ui.js";
import { list, t } from "./labels.js";

const XML_TYPES = [{ description: "TEI/XML", accept: { "application/xml": [".xml"] } }];
/** What the dialogs offer for a data file beside the documents, such as a register file. */
const DATA_TYPES = [{ description: "JSON", accept: { "application/json": [".json"] } }];
/** What the dialogs offer for a file of this name. @param {string} name */
const typesFor = (name) => (/\.json$/i.test(name) ? DATA_TYPES : XML_TYPES);
/** What the open picker offers: a TEI file, or a plain text from which a new document is made. */
const OPEN_TYPES = () => [{ description: t("files.xmlOrText"), accept: { "application/xml": [".xml"], "text/plain": [".txt"] } }];
/** Whether a file is a plain text, which never opens itself but becomes a new document. @param {string} name */
const isText = (name) => /\.txt$/i.test(name);
/** Whether a text begins as an HTML page, as a server may answer for a path it does not find. @param {string} text */
const isWebPage = (text) => /^\s*(?:(?:<\?[^>]*>|<!--(?:(?!-->)[\s\S])*-->)\s*)*(?:<!doctype\s+html|<html)(?=[\s>])/i.test(text);
const BOM = "﻿";

/**
 * The endings an accept list names, such as ".xml". A dropped file opens only
 * by its ending, in any letter case: its media type is the guess of the
 * system that dragged it, and the file picker lets a person choose any file.
 * @param {string} accept the accept attribute of a file input
 */
export const endingsOf = (accept) =>
  accept
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.startsWith("."));

/** Whether a file name ends with one of the endings. @param {string[]} endings @param {string} name */
export const hasEnding = (endings, name) => endings.some((e) => name.toLowerCase().endsWith(e));

/** Whether files can be written in place; checked per call, so Node can import this module. */
export const canWriteInPlace = () => "showOpenFilePicker" in globalThis;

/**
 * The encoding of a file in UTF-16 or UTF-32, as its byte order mark or the
 * zero bytes of its first character show it, or null. An XML file begins
 * with an ASCII character or a byte order mark, so its first code unit has
 * one byte that is not zero and in UTF-8 none that is. The marks of UTF-32
 * are asked first, since the UTF-32LE mark begins with the UTF-16LE one.
 * @param {Uint8Array} bytes
 * @returns {{ encoding: string, bom: boolean } | null}
 */
function wideEncoding(bytes) {
  const [a, b, c, d] = bytes;
  if (a === 0xff && b === 0xfe && c === 0 && d === 0) return { encoding: "UTF-32LE", bom: true };
  if (a === 0 && b === 0 && c === 0xfe && d === 0xff) return { encoding: "UTF-32BE", bom: true };
  if (a === 0xff && b === 0xfe) return { encoding: "UTF-16LE", bom: true };
  if (a === 0xfe && b === 0xff) return { encoding: "UTF-16BE", bom: true };
  if (bytes.length < 2) return null;
  if (bytes.length >= 4 && a !== 0 && b === 0 && c === 0 && d === 0) return { encoding: "UTF-32LE", bom: false };
  if (bytes.length >= 4 && a === 0 && b === 0 && c === 0 && d !== 0) return { encoding: "UTF-32BE", bom: false };
  if (a !== 0 && b === 0) return { encoding: "UTF-16LE", bom: false };
  if (a === 0 && b !== 0) return { encoding: "UTF-16BE", bom: false };
  return null;
}

/**
 * Decodes the bytes of an XML file. Only UTF-8 is accepted, with or without a
 * byte order mark, because another encoding would be rewritten as UTF-8 on
 * saving, and invalid bytes would be replaced; both change the file silently.
 * @param {ArrayBuffer | Uint8Array} buffer @param {string} name for messages
 * @returns {{ text: string, bom: boolean }}
 * @throws {Error} with a message naming why the file is not opened
 */
export function decodeXml(buffer, name) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const only = t("files.onlyUtf8");
  const wide = wideEncoding(bytes);
  if (wide) {
    throw new Error(
      wide.bom
        ? `${t("files.wideWithBom", { name, encoding: wide.encoding })} ${only}`
        : `${t("files.wideWithoutBom", { name, encoding: wide.encoding })} ${only}`,
    );
  }
  // XML forbids the character U+0000, so the UTF-8 bytes of an XML file hold no zero byte. One that does is another encoding or no text.
  const nul = bytes.indexOf(0);
  if (nul >= 0) {
    let line = 1;
    for (let i = bytes.indexOf(0x0a); i >= 0 && i < nul; i = bytes.indexOf(0x0a, i + 1)) line++;
    throw new Error(`${t("files.nullByte", { name, line })} ${only}`);
  }
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bom ? bytes.subarray(3) : bytes);
  } catch {
    throw new Error(`${t("files.notUtf8", { name })} ${only}`);
  }
  const declared = /^<\?xml\s[^>]*?\bencoding\s*=\s*["']([^"']*)["']/.exec(text)?.[1];
  if (declared && !/^utf-?8$/i.test(declared)) {
    throw new Error(`${t("files.declares", { name, encoding: declared })} ${only}`);
  }
  return { text, bom };
}

/**
 * Write permission is requested before the file on disk is compared, so the
 * permission prompt, which may stay open for a while, cannot fall between
 * the comparison and the writing. Handles without the permission methods
 * (older implementations, test stubs) are taken as writable.
 * @param {any} target
 */
export async function mayWrite(target) {
  if (typeof target.queryPermission !== "function") return true;
  if ((await target.queryPermission({ mode: "readwrite" })) === "granted") return true;
  return (await target.requestPermission({ mode: "readwrite" })) === "granted";
}

/**
 * What identifies the state of a file on disk: its modification time and a
 * digest of its bytes. The time alone misses a write elsewhere that keeps it,
 * such as a copy that keeps timestamps or a second write within the tick of a
 * file system with a coarse clock.
 * @param {number} modified @param {Uint8Array} bytes
 * @returns {Promise<string>}
 */
export async function diskState(modified, bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return `${modified} ${Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** The modification time a disk state names. @param {string} state */
const timeOf = (state) => Number(state.split(" ")[0]);

/**
 * The disk state of the file behind a handle, or NaN when it cannot be read:
 * moved or deleted on disk. NaN equals no state, so asking follows. The whole
 * file is read, inside the time limit of the step that calls this. A place that
 * does not answer at all (NetworkError, a folder a program gives) says nothing
 * about the file, so that error stops the save with its reason.
 * @param {any} target
 * @returns {Promise<string | number>}
 */
export async function stateOnDisk(target) {
  try {
    const file = await target.getFile();
    return await diskState(file.lastModified, new Uint8Array(await file.arrayBuffer()));
  } catch (err) {
    if (/** @type {any} */ (err)?.name === "NetworkError") throw err;
    return Number.NaN;
  }
}

/**
 * Rejects with a German reason when a step on the disk does not end within
 * `ms`, so a hanging file system cannot keep the save path open for ever.
 * The step itself may still finish later; its result is then ignored.
 * @template T @param {Promise<T>} step @param {number} ms @param {string} what
 * @returns {Promise<T>}
 */
export function within(step, ms, what) {
  let timer = 0;
  const late = new Promise((_, reject) => {
    timer = /** @type {any} */ (setTimeout(() => reject(Object.assign(new Error(t("files.timeout", { what, seconds: ms / 1000 })), { timedOut: true })), ms));
  });
  return /** @type {Promise<T>} */ (Promise.race([step, late]).finally(() => clearTimeout(timer)));
}

/** A state on disk no comparison can match, for a file whose last write is unconfirmed. */
const UNSEEN = Symbol("unseen");

/** Discarding an unfinished stream changes nothing on disk, so it is not awaited long. */
const ABORT_LIMIT = 1000;

/**
 * The error of a step after which the bytes may be on disk: a close that did
 * not answer, or a read-back that failed or differs. Marked, so the caller
 * can remember that the state on disk is unknown.
 * @param {string} reason
 */
const unconfirmed = (reason) => Object.assign(new Error(t("files.unconfirmed", { reason })), { unconfirmed: true });

/**
 * How a save confirmation reads: an error when an entry failed or could not
 * enter the editor, a plain notice when one only waits for a later save.
 * @param {{ complete: boolean, notice: boolean }} plan @param {string} late
 * @returns {"ok" | "" | "error"}
 */
const levelOf = (plan, late) => (!plan.complete || late ? "error" : plan.notice ? "" : "ok");

/** Whether a handle is one of the browser and none a program around the editor made. @param {any} handle */
const isNative = (handle) => typeof FileSystemHandle !== "undefined" && handle instanceof FileSystemHandle;

/**
 * Whether what a text was opened from is still as it was read, for a text without a handle. The browser no longer
 * reads a file the person gave it once that changed on the disk, and a document of the site is read again. Where the
 * site does not answer, nothing is known against it.
 * @param {{ file?: File, path?: string }} from @param {ArrayBuffer} bytes @returns {(() => Promise<boolean>) | null}
 */
function stillAsRead({ file, path }, bytes) {
  if (file) return () => file.slice(0, 1).arrayBuffer().then(() => true, () => false);
  if (!path) return null;
  const read = new Uint8Array(bytes);
  return async () => {
    try {
      const r = await fetch(path, { cache: "no-store" });
      return !r.ok || sameBytes(new Uint8Array(await r.arrayBuffer()), read);
    } catch {
      return true;
    }
  };
}

/** A checksum of bytes, to tell states of a file apart. @param {Uint8Array} bytes */
function checksum(bytes) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (const byte of bytes) {
    a = Math.imul(a ^ byte, 2654435761);
    b = Math.imul(b ^ byte, 1597334677);
  }
  return `${bytes.length}.${(a >>> 0).toString(16)}.${(b >>> 0).toString(16)}`;
}

/**
 * What this browser saved of a text opened without a handle: a checksum of the last state and the names of the files,
 * the last one first, never the text. A document of the site is known by its address, a given file by its name and the
 * checksum of what it held. A reload or the old copy brings the older text back, and only this says that it is older.
 * It is read again at each question, since another window may have saved meanwhile.
 * @param {{ get: (key: string) => string | null, set: (key: string, value: string) => boolean | void } | null} prefs
 * @param {string} path the address on the site, "" for a given file @param {ArrayBuffer} bytes as opened @param {string} given its name
 */
function savedCopy(prefs, path, bytes, given) {
  const opened = checksum(new Uint8Array(bytes));
  const key = `saved:${path ? new URL(path, location.href).pathname : `${opened} ${given}`}`;
  const kept = () => {
    const [sum = "", ...rest] = (prefs?.get(key) ?? "").split(" ");
    // No file name holds a slash.
    return { sum, names: rest.join(" ").split("/").filter(Boolean) };
  };
  const put = (/** @type {string} */ sum, /** @type {string[]} */ names) => prefs?.set(key, `${sum} ${names.join("/")}`) !== false;
  // The site shows what was saved, so whatever it shows later is no older. The names stay, since the files do.
  if (kept().sum === opened) put("", kept().names);
  return {
    /** Whether a reload opens the text again. */
    ofSite: !!path,
    /** False where the browser keeps nothing. @param {string} name @param {Uint8Array} saved */
    keep: (name, saved) => put(checksum(saved), [name, ...kept().names.filter((n) => n !== name)]),
    /** The file that holds work the opened text lacks, "" where none is known or the text has it by now. */
    ahead() {
      const { sum, names } = kept();
      if (!sum || sum === opened) return "";
      // A given file saved under other names only is a template, whose copies replace nothing.
      return path ? names[0] : names.includes(given) ? given : "";
    },
    names: () => kept().names,
  };
}

/** The name proposed where the file of that name holds a text that would be lost, other than those of files saved before. @param {string} name @param {string[]} [taken] */
function otherName(name, taken = []) {
  for (let n = 1; ; n++) {
    const other = name.replace(/(\.tei)?(\.[^.]*)?$/i, (end) => `-${t("files.otherName")}${n > 1 ? `-${n}` : ""}${end}`);
    if (!taken.includes(other)) return other;
  }
}

/** @param {unknown} err */
const messageOf = (err) => (err instanceof Error ? err.message : String(err));

/**
 * The time limit of a step on the disk, read once when this module loads. A
 * browser case may shorten it by a script that runs before the page loads,
 * so a hanging disk is tested in a fraction of a second; a script running
 * later cannot change it, no interface sets it, and it is never lengthened.
 */
export const SAVE_LIMIT = (() => {
  const set = /** @type {any} */ (globalThis).__teiCrafterSaveLimit;
  return Number.isInteger(set) && set > 0 && set < 30000 ? set : 30000;
})();

/** @param {Uint8Array} a @param {Uint8Array} b */
export function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Settles where bytes go before anything is written: compares the state of
 * the file on disk with `expected` and asks `confirm` where it differs, which
 * resolves to the handle to write to or null to keep the file. Returns the
 * handle, the state expected of it from now on (null for a newly chosen
 * file) and the state just seen, which the write compares once more right
 * before it writes; null when the person keeps the file.
 * @template T
 * @param {any} target
 * @param {{ expected: T | null, stamp: (target: any) => Promise<T>, confirm: (target: any, current: T) => Promise<any>, limit?: number }} guard
 * @returns {Promise<{ target: any, expected: T | null, seen: T | null } | null>}
 */
export async function settleTarget(target, { expected, stamp, confirm, limit = 30000 }) {
  if (expected === null) return { target, expected, seen: null };
  const current = await within(stamp(target), limit, t("files.stepRead"));
  if (Object.is(current, expected)) return { target, expected, seen: expected };
  const next = await confirm(target, current);
  if (!next) return null;
  if (next !== target) return { target: next, expected: null, seen: null };
  return { target, expected, seen: current };
}

/**
 * Writes bytes into a file handle without overwriting a version the user has
 * not seen, and reads them back. `stamp` reads what identifies the file's
 * state on disk (a modification time, the content), `expected` is that state
 * as last seen, or null to skip the comparison. A differing state goes to
 * `confirm`, which resolves to the handle to write to or null to keep the
 * file. The state is read again once the stream is open, since another
 * program may write in between; then nothing is written and the comparison
 * repeats. A failed write aborts the stream, so the file on disk stays as it
 * was. Write permission is the caller's, before this, so a permission prompt
 * cannot fall between the comparison and the writing. Every step on the disk
 * ends within `limit` milliseconds, an abort within a short limit of its own;
 * the questions to the person have none. The modification time is the one of
 * the file read back, so a write by another program after it is not taken as
 * the editor's own.
 * `settled` says that the caller compared the state on disk just before
 * (settleTarget), so the first comparison is not repeated.
 * @template T
 * @param {any} target
 * @param {Uint8Array} bytes from encodeXml
 * @param {{ expected: T | null, stamp: (target: any) => Promise<T>, confirm: (target: any, current: T) => Promise<any>, limit?: number, settled?: boolean }} guard
 * @returns {Promise<{ handle: any, modified: number } | null>} the handle written to
 *   with the modification time of what was read back, or null when nothing was written
 * @throws {Error} with a German reason when a step fails or the bytes read back
 *   differ, marked `unconfirmed` when the bytes may be on disk
 */
export async function guardedWrite(target, bytes, { expected, stamp, confirm, limit = 30000, settled = false }) {
  for (let first = true; ; first = false) {
    let seen = expected;
    if (!(first && settled)) {
      const place = await settleTarget(target, { expected, stamp, confirm, limit });
      if (!place) return null;
      ({ target, expected, seen } = place);
    }
    const opening = target.createWritable();
    let writable;
    try {
      writable = await within(opening, limit, t("files.stepOpen"));
    } catch (err) {
      // A stream that opens after its limit is discarded, so no swap file of the browser stays beside the file.
      opening.then((/** @type {any} */ late) => late?.abort?.()).catch(() => {});
      throw err;
    }
    const abort = () => within(writable.abort?.() ?? Promise.resolve(), Math.min(limit, ABORT_LIMIT), t("files.stepAbort"));
    if (seen !== null) {
      // Read again just before the write, so the time in which another program's write goes unnoticed stays short.
      let now;
      try {
        now = await within(stamp(target), limit, t("files.stepRead"));
      } catch (err) {
        await abort().catch(() => {});
        throw err;
      }
      if (!Object.is(now, seen)) {
        // Nothing was written into this stream, so a failed abort leaves the file as it was, and the comparison repeats.
        await abort().catch(() => {});
        continue;
      }
    }
    try {
      await within(writable.write(bytes), limit, t("files.stepWrite"));
    } catch (err) {
      await abort().catch(() => {});
      throw err;
    }
    try {
      await within(writable.close(), limit, t("files.stepClose"));
    } catch (err) {
      await abort().catch(() => {});
      // A close that did not answer may still move the bytes into place; one that failed did not.
      throw /** @type {any} */ (err)?.timedOut ? unconfirmed(messageOf(err)) : err;
    }
    /** @type {{ file: File, back: Uint8Array }} */
    let read;
    try {
      read = await within(
        target.getFile().then(async (/** @type {File} */ file) => ({ file, back: new Uint8Array(await file.arrayBuffer()) })),
        limit,
        t("files.stepReadBack"),
      );
    } catch (err) {
      throw unconfirmed(messageOf(err));
    }
    if (!sameBytes(read.back, bytes)) throw unconfirmed(t("files.readBackDiffers", { read: read.back.length, written: bytes.length }));
    return { handle: target, modified: read.file.lastModified };
  }
}

/**
 * Why a text cannot be encoded, or "". A lone surrogate has no
 * UTF-8 form, and the encoder would replace it silently.
 * @param {string} text
 */
export function encodingProblem(text) {
  if (text.isWellFormed()) return "";
  const at = text.search(/\p{Cs}/u);
  const line = (text.slice(0, at).match(/\r\n|\r|\n/g)?.length ?? 0) + 1;
  const code = text.charCodeAt(at).toString(16).toUpperCase();
  return t("files.loneSurrogate", { line, code });
}

/**
 * The bytes written to disk, with the byte order mark the file had.
 * @param {string} text @param {boolean} bom
 * @returns {Uint8Array}
 * @throws {Error} with the German reason of encodingProblem
 */
export function encodeXml(text, bom) {
  const problem = encodingProblem(text);
  if (problem) throw new Error(problem);
  return new TextEncoder().encode(bom ? BOM + text : text);
}

/**
 * Which of several files chosen together is the document: the one whose
 * includes name another of them and that none of them names. -1 where no
 * file or more than one is such a document.
 * @param {{ name: string, text: string }[]} files
 */
export function mainOf(files) {
  if (files.length === 1) return 0;
  const names = new Set(files.map((f) => f.name));
  const hrefs = files.map((f) => includesOf(f.text).includes.map((i) => i.href));
  const named = new Set(hrefs.flat());
  const found = files.flatMap((f, i) => (hrefs[i].some((h) => h !== f.name && names.has(h)) && !named.has(f.name) ? [i] : []));
  return found.length === 1 ? found[0] : -1;
}

/**
 * @typedef {{ name: string, text?: string, bom?: boolean, error?: string }} ReadFile
 *   a file read beside the document: its decoded text, or why it was not read
 */

/** A text with edits applied, each counted in the text before all of them. @param {string} text @param {{ from: number, to: number, insert: string }[]} edits */
const applied = (text, edits) => [...edits].sort((a, b) => b.from - a.from).reduce((out, e) => out.slice(0, e.from) + e.insert + out.slice(e.to), text);

/**
 * The companions of a document among the files read beside it, one for each
 * file its includes name, in the order of the includes, and a sentence for
 * every include or file that does not become one: an include that names no
 * file beside the document, a file that was not read, one whose first element
 * is no companion the edition knows, and a file the document does not name.
 * @param {string} text the document
 * @param {ReadFile[]} others
 * @param {Record<string, string>} roles the role of a companion by the local name of its first element
 * @returns {{ found: { file: ReadFile, role: string }[], notes: string[] }}
 */
export function matchCompanions(text, others, roles) {
  const { includes, refused } = includesOf(text);
  /** @type {{ file: ReadFile, role: string }[]} */
  const found = [];
  const notes = refused.map((href) => t("companions.refusedInclude", { href }));
  const hrefs = [...new Set(includes.map((i) => i.href))];
  for (const href of hrefs) {
    const file = others.find((f) => f.name === href);
    if (!file) notes.push(t("companions.missing", { name: href }));
    else if (file.error !== undefined || file.text === undefined) notes.push(t("companions.notRead", { name: href, reason: file.error ?? "" }));
    else {
      const root = rootOf(file.text);
      if (Object.hasOwn(roles, root)) found.push({ file, role: roles[root] });
      else notes.push(t("companions.unknownRoot", { name: href, root, roots: list(Object.keys(roles).map((r) => `<${r}>`), "disjunction") }));
    }
  }
  for (const f of others) if (!hrefs.includes(f.name)) notes.push(t("companions.notNamed", { name: f.name }));
  return { found, notes };
}

/**
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   fallbackName: string,
 *   report: (state: "ok" | "error" | "", message: string) => void,
 *   readOnly?: boolean,
 *   confirmSave?: (edited: boolean) => Promise<boolean>,
 *   onOpened: (notice: string, level?: "ok" | "error") => void,
 *   planSave: (edited: boolean) => { text: string, note: string, complete: boolean, notice: boolean, commit: () => string },
 *   stateNote: (saved: string) => Promise<string>,
 *   onSaved: (overwrote: string, written: import("../vendor/codemirror/codemirror.js").EditorState) => void,
 *   alsoUnsaved?: () => string, alsoTyped?: () => string,
 *   prefs?: { get: (key: string) => string | null, set: (key: string, value: string) => void } | null,
 *   settled?: () => Promise<void>,
 *   holdStatus: (text: string) => string,
 *   statusMark: () => number,
 *   onText?: (text: string, name: string) => void,
 *   madeNote?: string,
 *   companions?: { roles: Record<string, string>, load: (files: { name: string, role: string, text: string }[]) => void, texts: () => Map<string, string>, docs?: () => Map<string, any>, rename: (names: Map<string, string>) => void } | null,
 *   attached?: { name: string, take: (from: { file: () => Promise<File>, handle?: any }) => void } | null,
 *   sideFile?: { name: string, limit: number, take: (found: { text: string } | { why: string } | null) => void } | null,
 * }} options `readOnly` leaves out saving, opening from the disk and
 *   dropping a file, for the reading version. `confirmSave` may ask a question
 *   before a save starts and resolves to whether it goes on; it learns whether
 *   the text was edited. `planSave` gives the text to write, the editor's text with the
 *   programmatic edits a save adds when it was `edited`, a note for the
 *   confirmation and whether all edits it had to add passed their check, else
 *   the note names what is missing, and `notice` when what is missing
 *   follows later without the person's doing; `commit` enters those edits into the
 *   editor once the file holds them and returns what it could not enter, or "".
 *   `stateNote` names the working state of the saved text, or "" when the
 *   editor holds another text by now.
 *   `alsoTyped` changes with every letter of what `alsoUnsaved` speaks of.
 *   `alsoUnsaved` says in a sentence what else would be lost with the document,
 *   "" for nothing, and `settled` waits for a write of it that runs.
 *   `onSaved` gets the repository path of the document of the list whose
 *   file the save may have overwritten, or "", and the state that was written.
 *   `holdStatus` keeps what a save reports in the status area while the
 *   editor holds the given text and until it changes, so a check of that
 *   text answering later does not replace it, and returns what the report
 *   must say besides about that text, or "".
 *   `statusMark` counts what the status area was given to show, so a report
 *   can tell whether it is still the one shown.
 *   `onText` receives the decoded text of a plain text file chosen or dropped
 *   instead of a TEI file, after the question about unsaved work; it makes a
 *   new document with `create`, and the text file is never written to.
 *   Without it a plain text is not offered and opens as any other file.
 *   `madeNote` is added to the confirmation of the first save of a new
 *   document, such as where it will be listed.
 *   `companions` opens the companion files a document names through its
 *   includes with it, by the roles of the edition, `load` puts them into the
 *   editor state and `texts` gives their current texts by file name; null
 *   opens and saves one file.
 *   `attached` names the attached document of the edition: chosen or dropped
 *   together with a document it is no companion of it and goes to `take` once
 *   the document is open, unless the copy that is open holds unsaved work.
 *   `sideFile` names a file beside the document that is read with it and
 *   never written, such as the indices other files reserve: a document of the
 *   site fetches it from its folder, a document chosen or dropped reads it
 *   when it is chosen with it. A file above `limit` bytes is not read. `take`
 *   receives its text, why it was not read, or null where it was not chosen,
 *   each time a document opens or is made.
 */
export function createFiles({ editor, fallbackName, report, readOnly = false, confirmSave = async () => true, onOpened, planSave, stateNote, onSaved, holdStatus, statusMark, onText, madeNote = "", companions = null, attached = null, sideFile = null, alsoUnsaved = () => "", alsoTyped = alsoUnsaved, prefs = null, settled = async () => {}, kept = async () => false, onData = () => {}, onMark = () => {} }) {
  let name = fallbackName;
  /**
   * A companion file of the open document, as the save path treats each file
   * besides the document: its handle or the address it was loaded from, its
   * byte order mark, its text as opened or last saved, its state on disk and
   * the file of a write that was not confirmed.
   * @typedef {{ name: string, handle: any, path: string, bom: boolean, savedText: string, savedDoc?: any, diskSeen: string | symbol | null, unconfirmed: any, handedOver: string | null, handedOverDoc?: any }} CompanionFile
   * @type {CompanionFile[]}
   */
  let companionFiles = [];
  /**
   * The files of the data beside the documents that a module of the editor
   * changes, as a register file the person opened on the computer: each a
   * record as a companion has, with its text now. They stay open when another
   * document opens, and a save writes the changed ones with the document. The
   * text of one that the editor state holds, as the attached document, is read
   * from there (`held`), and is put into the fresh state of each document.
   * The modules know it by the name the edition gives it (`wanted`), also
   * after a save under another name.
   * @typedef {{ text: () => string, load: (text: string) => void, settle: () => boolean }} Held `settle` writes what is still being typed, and is false where that cannot be written
   * @typedef {CompanionFile & { text: string, wanted: string, held?: Held | null, stillAsRead?: (() => Promise<boolean>) | null, copy?: ReturnType<typeof savedCopy> | null }} DataFile
   * @type {DataFile[]}
   */
  let dataFiles = [];
  /** The current text of a companion or a data file. @param {CompanionFile | DataFile} f */
  const textOf = (f) => ("text" in f ? f.text : companions?.texts().get(f.name) ?? f.savedText);
  /** Whether a file of the save is a data file, which keeps its place in every save. @param {CompanionFile | DataFile | null} f */
  const isData = (f) => !!f && "text" in f;
  /** The files written beside the document, companions and data files. */
  const besides = () => [...companionFiles, ...dataFiles];
  /** Whether a companion differs from its file as opened or last saved; O(1) via Text.eq() when companion docs are available. @param {CompanionFile} f */
  const companionEdited = (f) => {
    if (!("text" in f) && companions?.docs && f.savedDoc) {
      const current = companions.docs().get(f.name);
      if (current) return !sameDoc(current, f.savedDoc);
    }
    return textOf(f) !== f.savedText;
  };
  /** Whether a data file holds work that opening it again would lose; the person keeps one handed over as a download. @param {DataFile} f */
  const unsettled = (f) => (companionEdited(f) && f.text !== f.handedOver) || f.unconfirmed !== null;
  /** Whether a companion holds the exact text last handed over as a download. @param {CompanionFile} f */
  const companionHandedOver = (f) => {
    if (!("text" in f) && companions?.docs && f.handedOverDoc) {
      const current = companions.docs().get(f.name);
      if (current) return sameDoc(current, f.handedOverDoc);
    }
    return f.handedOver !== null && textOf(f) === f.handedOver;
  };
  /**
   * What the save path reports, held against the outcome of a check that
   * answers later, while the editor holds the text it is about. Returns the
   * mark of this report in the status area.
   * @param {"ok" | "error" | ""} state @param {string} message @param {string} [about] the text the report is about
   */
  const reportSave = (state, message, about = editor.text) => {
    const note = holdStatus(about);
    report(state, note ? `${message} ${note}` : message);
    return statusMark();
  };
  /** The notes of the last confirmed save, with the doc/text and the document they hold for, so saving the same text again repeats them. */
  let lastSave = { generation: -1, doc: /** @type {any} */ (null), text: "", level: /** @type {"ok" | "error" | ""} */ ("ok"), notes: "" };
  /** Repository path of a document loaded from the server, "" for a file from disk and once the document is saved into one. */
  let path = "";
  /** File handle when the document was opened through the File System Access API. */
  let handle = /** @type {any} */ (null);
  /** diskState of the opened file at open or last save, null without a handle, UNSEEN when a confirmed save could not take it. */
  let diskSeen = /** @type {string | symbol | null} */ (null);
  /** What was saved of a document opened without a handle, also after its first save; null for any other. @type {ReturnType<typeof savedCopy> | null} */
  let copy = null;
  /** Whether the source of a document without a handle is unchanged, null for one with a handle and for a new one. */
  let unchangedSource = /** @type {(() => Promise<boolean>) | null} */ (null);
  /** Whether the opened file began with a UTF-8 byte order mark. */
  let bom = false;
  /** Persistent CodeMirror Text reference as opened, created or saved, for O(1) dirty checks. @type {any} */
  let savedDoc = null;
  let savedSep = "\n";
  /** Fallback string when the saved bytes do not match a CodeMirror Text reference (e.g. commit failed). */
  let savedText = "";
  /** Whether savedDoc/savedText comes from opening, creating or saving, for titles and questions. @type {"opening" | "creating" | "saving"} */
  let savedBy = "opening";
  /**
   * Whether the open document is a newly created one that stands in no file
   * yet, until its first save writes a file.
   */
  let made = false;
  /** The doc (or fallback text) last handed to the browser as a download, which may never have arrived. */
  let handedOverDoc = /** @type {any} */ (null);
  let handedOver = /** @type {string | null} */ (null);
  /** Counts opened documents, so a save that finishes later can tell whether its document is still open. */
  let generation = 0;
  /** Counts document requests from the list, so a slower earlier one cannot open after a later one. */
  let loading = 0;
  /** Whether a save runs up to the confirmation of its bytes. */
  let saving = false;
  /** Whether a save waits for the answer to its question, so a second request does not ask again. */
  let confirming = false;
  /** Whether a step writes several files beside the save path, during which closing the page would leave some of them unwritten. */
  let stepping = false;
  /** Counts started saves, so an earlier save cannot end a later one. */
  let serial = 0;
  /**
   * The file of the last write that may have reached the disk without being
   * confirmed, or null. While it is set, every save asks its question naming
   * that cause; only a confirmed write or opening a document clears it.
   */
  let unconfirmedWrite = /** @type {any} */ (null);

  /** Whether the text was edited since opening, the last save or, for a new document, since it was made; O(1) via cached Text.eq(). */
  const edited = () => (savedDoc ? !sameDoc(editor.state.doc, savedDoc) : editor.text !== savedText);
  /** Whether the open document equals the last downloaded version; O(1) via cached Text.eq(). */
  const isHandedOver = () => (handedOverDoc ? sameDoc(editor.state.doc, handedOverDoc) : handedOver !== null && editor.text === handedOver);
  /** Whether a companion was edited since opening or the last save. */
  const companionsEdited = () => companionFiles.some(companionEdited);
  /** Whether the document or a companion holds work that opening another document would discard; a data file stays open. */
  const documentUnsaved = () => made || edited() || companionsEdited();
  const unsaved = () => documentUnsaved() || dataFiles.some(companionEdited);
  /** Whether a write of the document, a companion or a data file may have reached the disk without being confirmed. */
  const unconfirmedAny = () => unconfirmedWrite !== null || besides().some((f) => f.unconfirmed !== null);
  /** A document from the list or a new one has no file until it is saved; one opened from disk has one, even where it is saved as a download. */
  const hasFile = () => handle !== null || (!path && !made);

  /** Shows whether the text differs from what was last opened or saved. */
  function updateMark() {
    const dirty = unsaved() || unconfirmedAny();
    const downloaded = unsaved() && (isHandedOver() || !documentUnsaved()) && besides().every((f) => !companionEdited(f) || companionHandedOver(f));
    $("save-state").textContent = downloaded
      ? t("save.handedOver")
      : made
        ? t("save.newUnsaved")
        : unsaved()
        ? t("save.unsaved")
        : dirty
          ? t("save.notConfirmed")
          : "";
    $("tei-save").toggleAttribute("data-unsaved", dirty);
    // The file is named where its bytes go.
    $("tei-save").dataset.tip = downloaded
      ? t("save.downloadAgainTip")
      : `${t("save.button")}\n${t(dirty ? "save.fileChanged" : "save.fileUnchanged", { name: dirty && !documentUnsaved() && unconfirmedWrite === null ? list(besides().filter((f) => companionEdited(f) || f.unconfirmed !== null).map((f) => f.name)) : name })}`;
    onMark();
  }

  /** Runs a step that gives the editor a fresh state, and puts the texts of the data files the state held into it. @template T @param {() => T} step @returns {T} */
  function withHeld(step) {
    const kept = dataFiles.flatMap((f) => (f.held ? [{ held: f.held, text: f.text }] : []));
    const result = step();
    for (const { held, text } of kept) held.load(text);
    return result;
  }

  /** While a save runs, another document must not replace the one being saved. */
  function refuseWhileSaving() {
    if (!saving) return false;
    report("error", t("save.busyOpen", { name }));
    return true;
  }

  /**
   * Decodes a file read beside the document, or says why it is not read.
   * @param {{ name: string, bytes: ArrayBuffer | null, why?: string }} file
   * @returns {ReadFile & { decoded?: { text: string, bom: boolean } }}
   */
  function readBeside(file) {
    if (!file.bytes) return { name: file.name, error: file.why ?? "" };
    try {
      const decoded = decodeXml(file.bytes, file.name);
      if (isWebPage(decoded.text)) throw new Error(t("files.webPage", { name: file.name }));
      return { name: file.name, text: decoded.text, bom: decoded.bom };
    } catch (err) {
      return { name: file.name, error: messageOf(err) };
    }
  }

  /** Clears a stale ?doc= query parameter when opening a local file or creating a new document. */
  function clearDocParam() {
    if (typeof location === "undefined" || typeof history === "undefined" || typeof history.replaceState !== "function") return;
    try {
      const url = new URL(location.href);
      if (!url.searchParams.has("doc")) return;
      url.searchParams.delete("doc");
      history.replaceState(history.state, "", url);
    } catch {
      // Ignore restricted or opaque origins where history.replaceState throws.
    }
  }

  /**
   * @param {ArrayBuffer} bytes
   * @param {{ name: string, path?: string, file?: File, handle?: any, seen?: string | null }} from
   * @param {{ name: string, bytes: ArrayBuffer | null, why?: string, path?: string, handle?: any, seen?: string | null }[]} [beside]
   *   the files read beside the document, of which those its includes name open with it as its companions
   * @param {{ text: string } | { why: string } | null} [side] the side file as read with the document
   * @param {string} [note] what else is to be said once the document is open
   * @returns {string} why nothing was opened, "" otherwise
   */
  function open(bytes, from, beside = [], side = null, note = "") {
    if (refuseWhileSaving()) return "";
    let decoded;
    try {
      decoded = decodeXml(bytes, from.name);
      if (!(onText && isText(from.name)) && isWebPage(decoded.text)) throw new Error(t("files.webPage", { name: from.name }));
      // Two copies of one file would overwrite each other's edits, so a data file with unsaved work opens as no document.
      const twice = [from, ...beside].find(({ name }) => dataFiles.some((f) => (f.name === name || f.wanted === name) && (f.held?.settle() === false || unsettled(f))));
      if (twice) throw new Error(t("files.openBeside", { file: twice.name }));
    } catch (err) {
      const why = t("files.notOpened", { reason: String(err instanceof Error ? err.message : err) });
      report("error", why);
      return why;
    }
    // A text file becomes a new document; its handle is dropped, so nothing is ever written to it.
    if (onText && isText(from.name)) {
      onText(decoded.text, from.name);
      return "";
    }
    // Its copy without unsaved work is dropped, since it would be older than what is saved of the document.
    dataFiles = dataFiles.filter((f) => !(f.held && (f.name === from.name || f.wanted === from.name)));
    generation++;
    // A list request still in flight must not replace this document.
    loading++;
    name = from.name;
    path = from.path ?? "";
    if (!path) clearDocParam();
    handle = from.handle ?? null;
    diskSeen = from.seen ?? null;
    unchangedSource = handle ? null : stillAsRead(from, bytes);
    copy = handle ? null : savedCopy(prefs, path, bytes, name);
    const savedAs = copy?.ahead();
    bom = decoded.bom;
    handedOverDoc = null;
    handedOver = null;
    unconfirmedWrite = null;
    made = false;
    const endings = withHeld(() => editor.setText(decoded.text));
    savedDoc = editor.state.doc;
    savedSep = endings.separator;
    savedText = "";
    savedBy = "opening";
    // The companions enter the fresh state of the document, outside its undo history.
    const read = beside.map(readBeside);
    const matched = companions ? matchCompanions(editor.docText(), read, companions.roles) : { found: [], notes: [] };
    companionFiles = matched.found.map(({ file }) => {
      const source = /** @type {(typeof beside)[number]} */ (beside.find((b) => b.name === file.name));
      return { name: file.name, handle: source.handle ?? null, path: source.path ?? "", bom: !!file.bom, savedText: /** @type {string} */ (file.text), savedDoc: null, diskSeen: source.seen ?? null, unconfirmed: null, handedOver: null, handedOverDoc: null };
    });
    companions?.load(matched.found.map(({ file, role }) => ({ name: file.name, role, text: /** @type {string} */ (file.text) })));
    // The doc/text of a companion is the one the state holds, so a later comparison sees no change where there is none.
    const companionDocs = companions?.docs?.();
    for (const f of companionFiles) {
      f.savedDoc = companionDocs?.get(f.name) ?? null;
      if (!f.savedDoc) f.savedText = textOf(f);
    }
    sideFile?.take(side);
    updateMark();
    const kinds = [
      endings.crlf && t("files.endingsWith", { count: endings.crlf, kind: "CRLF" }),
      endings.lf && t("files.endingsWith", { count: endings.lf, kind: "LF" }),
      endings.cr && t("files.endingsWith", { count: endings.cr, kind: "CR" }),
    ].filter(Boolean);
    const notice = [
      endings.mixed ? t("files.mixedEndings", { name, kinds: kinds.join(", "), kind: { "\r\n": "CRLF", "\r": "CR", "\n": "LF" }[endings.separator] ?? "" }) : "",
      savedAs && t("files.savedAhead", { name, file: savedAs }),
      ...matched.notes,
      note,
    ].filter(Boolean).join(" ");
    // The checks of the opened text answer later and list their findings in
    // the same place, so the notice is handed over to stay above them.
    onOpened(notice);
    if (notice) report("error", notice);
    return "";
  }

  /**
   * Shows a new document that stands in no file yet. Nothing is written
   * before its first save, which asks for the place. The question about
   * unsaved work of the open document is the caller's, before this.
   * @param {string} text with LF line breaks and without byte order mark
   * @param {string} fileName proposed to the save picker and the download
   * @param {string} notice what making it found, shown until the text changes
   * @returns {boolean} whether the document replaced the open one
   */
  function create(text, fileName, notice) {
    if (refuseWhileSaving()) return false;
    generation++;
    loading++;
    name = fileName;
    path = "";
    clearDocParam();
    handle = null;
    diskSeen = null;
    copy = null;
    unchangedSource = null;
    bom = false;
    handedOverDoc = null;
    handedOver = null;
    unconfirmedWrite = null;
    withHeld(() => editor.setText(text));
    companionFiles = [];
    companions?.load([]);
    sideFile?.take(null);
    made = true;
    savedDoc = editor.state.doc;
    savedSep = editor.state.lineBreak;
    savedText = "";
    savedBy = "creating";
    updateMark();
    onOpened(notice, "ok");
    report("ok", notice);
    return true;
  }

  /** Asks before replacing unsaved work with another document. */
  async function mayDiscard() {
    if (refuseWhileSaving()) return false;
    await settled();
    const also = alsoUnsaved();
    if ((!documentUnsaved() && !also) || (await kept())) return true;
    const downloaded = isHandedOver();
    const fresh = made && !downloaded;
    const choice = await ask({
      title: t("save.unsaved"),
      text: [documentUnsaved() && t(downloaded ? "files.discardDownloaded" : fresh ? "files.discardNew" : "files.discardChanged", { name }), also].filter(Boolean).join(" "),
      choices: [
        { value: "", label: t("common.cancel") },
        { value: "discard", label: t("files.discard") },
      ],
    });
    // The question may have been open while a save started.
    return choice === "discard" && !refuseWhileSaving();
  }

  /**
   * The files the includes of a document of the site name, loaded from its
   * folder; one that does not load carries the reason. Bytes that are no
   * UTF-8 name no include, which opening the document then says.
   * @param {string} url @param {ArrayBuffer} bytes
   */
  async function besideAt(url, bytes) {
    let text;
    try {
      text = decodeXml(bytes, url).text;
    } catch {
      return [];
    }
    const hrefs = [...new Set(includesOf(text).includes.map((i) => i.href))];
    return Promise.all(
      hrefs.map(async (href) => {
        const path = new URL(href, new URL(url, location.href)).href;
        try {
          const r = await fetch(path);
          if (!r.ok) throw new Error(t("common.status", { status: String(r.status) }));
          return { name: href, bytes: await r.arrayBuffer(), path };
        } catch (err) {
          return { name: href, bytes: null, why: messageOf(err), path };
        }
      }),
    );
  }

  /**
   * The side file in the folder of a document of the site, or why it did not load.
   * @param {string} url @returns {Promise<{ text: string } | { why: string }>}
   */
  async function sideAt(url) {
    if (!sideFile) return { why: "" };
    try {
      const r = await fetch(new URL(sideFile.name, new URL(url, location.href)).href, { cache: "no-cache" });
      if (!r.ok) throw new Error(t("common.status", { status: String(r.status) }));
      // A file the server announces above the limit is not downloaded.
      if (Number(r.headers.get("content-length") ?? 0) > sideFile.limit) {
        await r.body?.cancel();
        return sideText(null);
      }
      return sideText(await r.arrayBuffer());
    } catch (err) {
      return { why: messageOf(err) };
    }
  }

  /** The text of a side file, which must be UTF-8 and within its limit; null stands for a file above it. @param {ArrayBuffer | null} bytes @returns {{ text: string } | { why: string }} */
  function sideText(bytes) {
    const limit = sideFile?.limit ?? 0;
    if (!bytes || bytes.byteLength > limit) return { why: t("files.sideLarge", { limit: String(Math.round(limit / 1024 / 1024)) }) };
    try {
      return { text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes) };
    } catch (err) {
      return { why: messageOf(err) };
    }
  }

  /**
   * Opens several files chosen or dropped together: the one whose includes
   * name the others is the document, and the others are read beside it. The
   * side file chosen with them is read with the document and is none of them,
   * and neither is the attached document, which stays open beside it. Only
   * where every other file is one its own includes name, or the side file, is
   * the attached document the one to open.
   * @param {{ name: string, bytes: ArrayBuffer, file: File, handle?: any, seen?: string | null }[]} all
   * @param {string} [note] what else is to be said once the document is open
   * @returns {string} why nothing was opened, "" otherwise
   */
  function openChosen(all, note = "") {
    const textIn = (/** @type {{ name: string, bytes: ArrayBuffer }} */ c) => {
      try {
        return decodeXml(c.bytes, c.name).text;
      } catch {
        return "";
      }
    };
    const beside = all.find((c) => c.name === attached?.name);
    const others = all.filter((c) => c !== beside && c.name !== sideFile?.name);
    if (attached && beside && others.length) {
      const own = new Set(companions ? includesOf(textIn(beside)).includes.map((i) => i.href) : []);
      if (!others.every((c) => own.has(c.name))) {
        // The copy that is open stays while it holds work not yet saved, which is said with the document.
        const stays = dataFiles.some((f) => f.wanted === attached.name && (f.held?.settle() === false || companionEdited(f) || f.unconfirmed !== null));
        const before = generation;
        const why = openChosen(all.filter((c) => c !== beside), stays ? t("data.unsaved", { file: attached.name }) : "");
        // A save that began meanwhile leaves the document as it was, without a reason of its own.
        if (!why && !stays && generation !== before) attached.take({ file: async () => beside.file, handle: beside.handle });
        return why;
      }
    }
    const sidePick = sideFile ? all.find((c) => c.name === sideFile.name) : undefined;
    const side = sidePick ? sideText(sidePick.bytes) : null;
    const chosen = all.filter((c) => c !== sidePick);
    if (sidePick && !chosen.length) {
      const why = t("files.notOpened", { reason: t("files.sideAlone", { name: sidePick.name }) });
      report("error", why);
      return why;
    }
    // Several documents open together only as a document with its companions.
    if (!companions && chosen.length > 1) {
      const why = t("files.droppedMany", { count: chosen.length });
      report("error", why);
      return why;
    }
    if (chosen.length === 1) return open(chosen[0].bytes, chosen[0], [], side, note);
    const main = mainOf(chosen.map((c) => ({ name: c.name, text: textIn(c) })));
    if (main < 0) {
      const why = t("files.notOpened", { reason: t("companions.noMain", { names: list(chosen.map((c) => c.name)) }) });
      report("error", why);
      return why;
    }
    return open(chosen[main].bytes, chosen[main], chosen.filter((_, i) => i !== main), side, note);
  }

  /**
   * @param {string} url a document of the repository
   * @returns {Promise<string>} why the document did not load, "" otherwise
   */
  async function load(url) {
    // Only the latest request opens, and text typed while it loads is not
    // replaced without asking again.
    const request = ++loading;
    const beforeDoc = editor.state.doc;
    const alsoBefore = alsoUnsaved();
    const beforeCompanionDocs = companions?.docs ? companionFiles.map((f) => companions.docs().get(f.name) ?? null) : null;
    const companionsBefore = beforeCompanionDocs ? null : companionFiles.map(textOf).join("\0");
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(t("common.status", { status: String(r.status) }));
      const bytes = await r.arrayBuffer();
      // The companions are loaded from the folder of the document, by the bare file names its includes give.
      const beside = companions ? await besideAt(url, bytes) : [];
      const side = sideFile ? await sideAt(url) : null;
      if (request !== loading) return "";
      const companionsChanged = beforeCompanionDocs
        ? companionFiles.some((f, i) => {
            const cur = companions?.docs?.().get(f.name) ?? null;
            return cur && beforeCompanionDocs[i] ? !sameDoc(cur, beforeCompanionDocs[i]) : cur !== beforeCompanionDocs[i];
          })
        : companionFiles.map(textOf).join("\0") !== companionsBefore;
      if ((!sameDoc(editor.state.doc, beforeDoc) || companionsChanged || (alsoUnsaved() || alsoBefore) !== alsoBefore) && !(await mayDiscard())) return "";
      if (request !== loading) return "";
      return open(bytes, { name: url.split("/").pop() ?? name, path: url }, beside, side);
    } catch (err) {
      const why = t("files.notLoaded", { reason: String(err instanceof Error ? err.message : err) });
      report("error", why);
      return why;
    }
  }

  /** Files that a folder chosen for a save already holds under the name to be written; the question about them says so. */
  const inFolder = new WeakSet();
  /** Handles a save dialog returned that nothing was written to yet. The browser has emptied these files (mayChoosePlace). */
  const justChosen = new WeakSet();
  /** @param {any} target */
  const chosenNow = (target) => (justChosen.add(target), target);
  /** @param {any} target */
  const emptiedNote = (target) => (target && justChosen.has(target) ? t("save.emptied", { name: target.name }) : "");
  /** What was saved before of the document or of a data file. @param {CompanionFile | DataFile | null} f */
  const copyOf = (f) => (f ? /** @type {DataFile} */ (f).copy : copy);

  /**
   * Asks what to do with a file changed on disk since opening or last saving,
   * as after a pull, or with a file of a chosen folder that holds the name to
   * be written. Resolves to the handle to write to, or null when the user
   * keeps the file. A document with companions is saved under a new name
   * together with them (chooseNew), since its includes name the files beside it.
   * @param {any} target @param {string | number} current its disk state, NaN when unreadable
   */
  async function confirmChanged(target, current) {
    const unconfirmed = unconfirmedWrite === target || besides().some((f) => f.unconfirmed === target);
    const notKept = (diskSeen === UNSEEN && target === handle) || besides().some((f) => f.diskSeen === UNSEEN && f.handle === target);
    // A file of a chosen folder is named as such until the editor has written it and knows it.
    const known = target === handle || besides().some((f) => f.handle === target);
    const changed = typeof current !== "string"
      ? t("files.unreadable", { name: target.name })
      : unconfirmed
        ? t("files.lastSaveUnconfirmed", { name: target.name, date: new Date(timeOf(current)) })
        : inFolder.has(target) && !known
          ? t("files.existsInFolder", { name: target.name, date: new Date(timeOf(current)) })
          : notKept
            ? t("files.stateNotKept", { name: target.name, date: new Date(timeOf(current)) })
            : t("files.changedOnDisk", { name: target.name, since: t(`since.${savedBy}`), date: new Date(timeOf(current)) });
    // A data file has one place, which every document saved writes to, so it is never saved as a new file.
    const data = dataFiles.some((f) => f.handle === target || f.unconfirmed === target);
    const choice = await ask({
      title: t("files.changedTitle"),
      text: `${changed} ${t("files.overwriteNote")}`,
      choices: [
        { value: "", label: t("common.cancel") },
        // With companions only before the first write: a save as new files starts the save again (saveNow).
        ...(data || !canWriteInPlace() || inFolder.has(target) || (companionFiles.length && !offerNew) ? [] : [{ value: "copy", label: t("files.saveAsNew") }]),
        { value: "overwrite", label: t("files.overwrite"), primary: true },
      ],
    });
    if (choice === "overwrite") return target;
    // A document with companions is saved as new with them, which the save starts again for (saveNow).
    if (choice === "copy" && companionFiles.length) {
      asNewWanted = true;
      return null;
    }
    if (choice === "copy") return /** @type {any} */ (window).showSaveFilePicker({ suggestedName: otherName(target.name, copy?.names()), types: XML_TYPES }).then(chosenNow);
    return null;
  }

  /** Whether the question of a save asked for a new file for a document with companions. */
  let asNewWanted = false;
  /** Whether the question about a file may offer new files to a document with companions: while a save settles its targets, before it writes. */
  let offerNew = false;

  /** Why a name does not do for the document saved as new files, "" when it does. @param {string} to */
  function newNameProblem(to) {
    const names = [to, ...derivedNames(name, to, companionFiles.map((f) => f.name)).values()];
    const unfit = names.find((n) => !isBareName(n));
    if (unfit !== undefined) return t("asNew.notBare", { name: unfit || "\"\"" });
    const twice = names.find((n, i) => names.findIndex((m) => m.toLowerCase() === n.toLowerCase()) !== i);
    return twice ? t("asNew.clash", { name: twice }) : "";
  }

  // The dialog stays open on a name that cannot be written; Enter takes the name, as the first button, Cancel, would.
  $("asnew-name").addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    /** @type {HTMLFormElement} */ ($("asnew-form")).requestSubmit($("asnew-choose"));
  });
  $("asnew-form").addEventListener("submit", (/** @type {SubmitEvent} */ e) => {
    if (/** @type {HTMLButtonElement | null} */ (e.submitter)?.value !== "choose") return;
    const problem = newNameProblem($("asnew-name").value.trim());
    if (!problem) return;
    e.preventDefault();
    $("asnew-error").textContent = problem;
  });

  /**
   * Where a document with companions is saved as new files: the person names
   * the new document in a dialog of the editor and then chooses its folder,
   * whose dialog the click on the name opens, and the companions take names
   * derived from it (derivedNames). No file is made before the save writes,
   * and none of the opened document is written (saveNow).
   * @returns {Promise<{ name: string, folder: any, names: Map<string, string> } | null>} null when cancelled
   */
  async function chooseNew() {
    const dialog = /** @type {HTMLDialogElement} */ ($("asnew-dialog"));
    if (dialog.open) return null;
    $("asnew-name").value = name;
    $("asnew-error").textContent = "";
    dialog.returnValue = "";
    dialog.showModal();
    await new Promise((resolve) => dialog.addEventListener("close", resolve, { once: true }));
    if (dialog.returnValue !== "choose") return null;
    const to = $("asnew-name").value.trim();
    const folder = await /** @type {any} */ (window).showDirectoryPicker({ mode: "readwrite", ...(isNative(handle) ? { startIn: handle } : {}) });
    return { name: to, folder, names: derivedNames(name, to, companionFiles.map((f) => f.name)) };
  }

  /** Whether a handle is one of the files of the opened document, which a save as new never writes. @param {any} target */
  async function isOpenedFile(target) {
    for (const open of [handle, ...companionFiles.map((f) => f.handle)]) {
      // A handle of the browser compares itself with its own kind only.
      if (open && (open === target || (typeof target.isSameEntry === "function" && (isNative(open) || !isNative(target)) && (await target.isSameEntry(open))))) return true;
    }
    return false;
  }

  /** @param {string} text @param {any} [doc] @param {string} [sep] */
  function markSaved(text, doc = null, sep = editor.state.lineBreak) {
    savedDoc = doc;
    savedSep = sep;
    savedText = doc ? "" : text;
    savedBy = "saving";
    made = false;
    handedOverDoc = null;
    handedOver = null;
    updateMark();
  }

  /**
   * Hands bytes to the browser as a download, which may ask where to put them
   * or be cancelled; the editor learns neither. The text therefore stays
   * unsaved, and leaving the page still asks.
   * @param {Uint8Array} bytes @param {string} [fileName]
   */
  function download(bytes, fileName = name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([bytes], { type: /\.json$/i.test(fileName) ? "application/json" : "application/xml" }));
    a.download = fileName;
    a.click();
    // Revoked later, since some browsers still read the URL after the click.
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  /** The state on disk a file of the open document is expected to have, by the handle it is written to. @param {any} target @param {CompanionFile | null} f */
  function expectedOf(target, f) {
    const [own, seen, open] = f ? [f.unconfirmed, f.diskSeen, f.handle] : [unconfirmedWrite, diskSeen, handle];
    // An unconfirmed write is a state on disk nobody has seen, so it is never taken as the one expected.
    if (target === own) return UNSEEN;
    // Only the opened file is compared; a newly chosen one has no earlier state.
    return seen !== null && target === open ? seen : null;
  }

  /**
   * Asks before the save dialog opens where the file a text came from has changed since, such as after a pull. The
   * dialog empties a file chosen in it before the editor gets it, so afterwards nothing is left to compare.
   * Asks as well where this browser saved the text before and the opened text lacks that state.
   * A data file is read under the name the edition gives alone, so another folder is asked for and the name stays.
   * @param {(typeof unchangedSource) | undefined} unchanged @param {string} name @param {ReturnType<typeof savedCopy> | null | undefined} copy what was saved of it before
   * @param {boolean} data
   * @returns {Promise<string>} the name to propose, "" where the person cancels
   */
  async function mayChoosePlace(unchanged, name, copy, data) {
    const before = copy?.ahead() ?? "";
    // Three seconds, since the dialog opens only shortly after a click. The answer to the question is a new one.
    const same = before ? false : !unchanged || (await within(unchanged(), 3000, t("files.stepRead")).catch(() => null));
    if (same) return name;
    const answer = await ask({
      title: t("files.changedTitle"),
      text: t(before ? "files.savedAheadSave" : same === null ? "files.sourceUnknown" : "files.sourceChanged", { name, file: before, place: t(data ? "files.otherFolder" : "files.giveName") }),
      choices: [
        { value: "", label: t("common.cancel") },
        { value: "choose", label: t("files.choosePlace"), primary: true },
      ],
    });
    return !answer ? "" : data ? name : otherName(name, copy?.names());
  }

  /**
   * @param {() => void} release ends the save for the editor, once its bytes are confirmed
   * @param {{ name: string, folder: any, names: Map<string, string> } | null} [asNew] a save of the document and its companions as new files (chooseNew)
   */
  async function saveNow(release, asNew = null) {
    const changed = edited();
    // A document without a place on disk, new, from the list or dropped,
    // takes its companions along wherever it is written, so its includes go
    // on naming files beside it.
    const edits = companionFiles.filter((f) => companionEdited(f) || f.unconfirmed !== null);
    // A changed data file is all there is to write where the document has no file yet and holds no work.
    const dataEdits = dataFiles.filter((f) => companionEdited(f) || f.unconfirmed !== null);
    const onlyData = dataEdits.length > 0 && !changed && !made && !asNew && !unconfirmedWrite && !edits.length;
    const together = !onlyData && companionFiles.length > 0 && (!hasFile() || (canWriteInPlace() && handle === null && (changed || edits.length > 0)));
    const writing = together || asNew ? companionFiles : edits;
    // The editor record is written only together with a change of the text,
    // so an unchanged text never reaches the step before saving. A document
    // from the list has no file yet, so saving it unchanged writes one.
    if (!asNew && !changed && hasFile() && !unconfirmedWrite && !writing.length && !dataEdits.length) {
      // What the last save of this text left out still holds, so it is said again rather than replaced.
      const earlier = lastSave.generation === generation && (lastSave.doc ? sameDoc(editor.state.doc, lastSave.doc) : lastSave.text === editor.text) && lastSave.notes ? lastSave : null;
      const nothing = companionFiles.length
        ? t("save.nothingSet", { names: list([name, ...companionFiles.map((f) => f.name)]), since: t(`since.${savedBy}`) })
        : t("save.nothing", { name, since: t(`since.${savedBy}`) });
      reportSave(earlier ? earlier.level : "ok", [nothing, earlier?.notes].filter(Boolean).join(" "));
      return;
    }
    const stateBeforeWrite = editor.state;
    const docBeforeWrite = editor.state.doc;
    // Refused before the programmatic edits are planned on a text that cannot be written.
    const problem = encodingProblem(editor.text) || [...dataEdits, ...writing].map((f) => encodingProblem(textOf(f)) && t("companions.inFile", { name: f.name, problem: encodingProblem(textOf(f)) })).find(Boolean);
    if (problem) throw new Error(problem);
    // The edits a save adds are planned on a copy and enter the editor only
    // once the file holds them, so a save that writes nothing leaves the
    // editor, its undo history and its memory of the acceptance as they were.
    // An edited companion is a change of the document, whose record it receives.
    const plan = planSave(changed || writing.some(companionEdited));
    // Texts and document are fixed before the first wait: what is written is
    // what the user saved, and the state below is only updated for that document.
    const { note } = plan;
    // Saved as new, the includes of the document name the companions by their new names.
    const text = asNew ? applied(plan.text, renamedIncludes(plan.text, asNew.names)) : plan.text;
    const bytes = encodeXml(text, bom);
    const opened = generation;
    // A save writes only the files whose text changed, and the document
    // last, since it names the others: a save that stops between files leaves
    // the document as it was on disk.
    const currentSavedText = savedDoc ? savedDoc.sliceString(0, savedDoc.length, savedSep) : savedText;
    // A changed data file is written with every save, in its own place, and is no change of the document.
    const writeMain = !onlyData && (changed || together || !!asNew || !hasFile() || unconfirmedWrite !== null || text !== currentSavedText);
    const companionDocsAtSave = companions?.docs?.();
    const jobs = [
      ...dataEdits.map((f) => ({ file: /** @type {CompanionFile | DataFile | null} */ (f), name: f.name, text: textOf(f), doc: null, bytes: encodeXml(textOf(f), f.bom) })),
      ...writing.map((f) => ({ file: /** @type {CompanionFile | DataFile | null} */ (f), name: asNew?.names.get(f.name) ?? f.name, text: textOf(f), doc: companionDocsAtSave?.get(f.name) ?? null, bytes: encodeXml(textOf(f), f.bom) })),
      ...(writeMain ? [{ file: null, name: asNew ? asNew.name : name, text, doc: null, bytes }] : []),
    ];
    const names = list(jobs.map((j) => j.name));
    // A file with a handle is written in place also where the browser offers no dialog for one.
    const placed = (/** @type {CompanionFile | DataFile | null} */ f) => (f ? f.unconfirmed ?? f.handle : unconfirmedWrite ?? handle) !== null;
    if (!canWriteInPlace() && (asNew || !jobs.every((j) => placed(j.file)))) {
      for (const job of jobs) download(job.bytes, job.name);
      // Handing the download over is all the writing there is in this browser.
      const late = writeMain ? plan.commit() : "";
      handedOverDoc = !late ? editor.state.doc : null;
      handedOver = late ? text : null;
      for (const job of jobs) {
        if (job.file) {
          job.file.handedOverDoc = job.doc;
          job.file.handedOver = job.doc ? null : job.text;
        }
      }
      updateMark();
      reportSave(
        levelOf(plan, late),
        [note, late, t(jobs.length > 1 ? "save.downloadedSet" : "save.downloaded", { name: names })].filter(Boolean).join(" "),
      );
      return;
    }
    // Every file is settled before the first byte is written: its place, the
    // permission to write it and a comparison with the disk. A file without
    // a place goes, for a document alone, where the save dialog says, and for
    // a document with companions into one folder the person chooses, under
    // the names the includes give. So do several files without a place, since
    // the click of the save opens one dialog only.
    const placeOf = (/** @type {CompanionFile | DataFile | null} */ f) => (isData(f) ? /** @type {DataFile} */ (f).unconfirmed ?? /** @type {DataFile} */ (f).handle : asNew ? null : f ? f.unconfirmed ?? f.handle : unconfirmedWrite ?? handle);
    const folder = asNew ? asNew.folder : (companionFiles.length && jobs.some((j) => !isData(j.file) && !placeOf(j.file))) || jobs.filter((j) => !placeOf(j.file)).length > 1 ? await /** @type {any} */ (window).showDirectoryPicker({ mode: "readwrite" }) : null;
    /** @type {{ job: (typeof jobs)[number], target: any, expected: any }[]} */
    const settled = [];
    for (const job of jobs) {
      // After an unconfirmed write the file it went to is written again, so the question names it.
      let target = placeOf(job.file);
      let expected = target ? expectedOf(target, job.file) : null;
      if (!target && folder) {
        try {
          target = await folder.getFileHandle(job.name);
          inFolder.add(target);
          expected = UNSEEN;
          if (asNew && (await isOpenedFile(target))) {
            reportSave("error", t("save.asNewSame", { name: job.name }));
            return;
          }
        } catch (err) {
          if (/** @type {any} */ (err)?.name !== "NotFoundError") throw err;
          // Made only once every file is settled, so a save that stops before leaves the folder as it was.
          settled.push({ job, target: null, expected: null });
          continue;
        }
      }
      if (!target) {
        const suggestedName = await mayChoosePlace(job.file ? /** @type {DataFile} */ (job.file).stillAsRead : unchangedSource, isData(job.file) ? /** @type {DataFile} */ (job.file).wanted : job.name, copyOf(job.file), isData(job.file));
        if (!suggestedName) {
          reportSave("error", t(jobs.length > 1 ? "save.notSavedSet" : "save.notSaved", { name: job.name }));
          return;
        }
        target = chosenNow(await /** @type {any} */ (window).showSaveFilePicker({ suggestedName, types: typesFor(job.name) }));
      }
      if (!(await mayWrite(target))) {
        reportSave("error", [t("save.notAllowed", { name: target.name }), emptiedNote(target)].filter(Boolean).join(" "));
        return;
      }
      asNewWanted = false;
      offerNew = !asNew;
      let place;
      try {
        place = await settleTarget(target, { expected, stamp: stateOnDisk, confirm: confirmChanged, limit: SAVE_LIMIT });
      } finally {
        offerNew = false;
      }
      // The person asked for new files: nothing is written here, and the save starts again for them.
      if (!place && asNewWanted) {
        asNewWanted = false;
        const chosen = await chooseNew();
        if (!chosen) {
          reportSave("error", t("save.notSavedSet", { name: job.name }));
          return;
        }
        return saveNow(release, chosen);
      }
      if (!place) {
        reportSave("error", t(jobs.length > 1 ? "save.notSavedSet" : "save.notSaved", { name: job.name }));
        return;
      }
      settled.push({ job, target: place.target, expected: place.seen });
    }
    /** The names written so far, for a save that stops between files. @type {string[]} */
    const done = [];
    /** What is said where the browser refused to keep what the first save of a text without a file left. */
    let forgets = "";
    /** @type {{ handle: any, modified: number } | null} */
    let mainWritten = null;
    /** @type {string | symbol} */
    let mainSeen = UNSEEN;
    /** The companions written as new files, with what they become once the document is written too. @type {[CompanionFile, Partial<CompanionFile>][]} */
    const renamed = [];
    for (const { job, target: place, expected } of settled) {
      let target = place;
      let written;
      try {
        target ??= await folder.getFileHandle(job.name, { create: true });
        written = await guardedWrite(target, job.bytes, { expected, stamp: stateOnDisk, confirm: confirmChanged, limit: SAVE_LIMIT, settled: true });
      } catch (err) {
        const unsure = !!(/** @type {any} */ (err)?.unconfirmed);
        const emptied = unsure ? "" : emptiedNote(target);
        // A new file of a save as new is not yet a file of the document, so only an opened file is marked.
        if (unsure && opened === generation && target && (!asNew || isData(job.file))) {
          if (job.file) job.file.unconfirmed = target;
          else unconfirmedWrite = target;
        }
        // A save of a document with companions names the file it stopped at, also the first.
        if (!done.length) throw Object.assign(companionFiles.length || isData(job.file) ? new Error(t("companions.inFile", { name: job.name, problem: messageOf(err) })) : Object(err), { unconfirmed: unsure, note: emptied });
        updateMark();
        reportSave("error", [t(unsure ? "save.partlyUnconfirmed" : "save.partly", { written: list(done), name: job.name, reason: messageOf(err) }), emptied].filter(Boolean).join(" "));
        return;
      }
      if (!written) {
        updateMark();
        reportSave("error", done.length ? t("save.partlyKept", { written: list(done), name: job.name }) : t(jobs.length > 1 ? "save.notSavedSet" : "save.notSaved", { name: job.name }));
        return;
      }
      // The bytes read back equal the bytes written, so their digest is the one
      // of the file. They are on disk, so a digest that fails does not undo the
      // save; the next save of this file then asks before it overwrites.
      /** @type {string | symbol} */
      let seen = UNSEEN;
      try {
        seen = await diskState(written.modified, job.bytes);
      } catch {}
      done.push(written.handle.name);
      // Saved as new, the companions become the new files only together with the document.
      const record = { name: written.handle.name, handle: written.handle, path: "", diskSeen: seen, savedText: job.text, savedDoc: job.doc, unconfirmed: null, handedOver: null, handedOverDoc: null };
      justChosen.delete(written.handle);
      const of = copyOf(job.file);
      if (of?.keep(record.name, job.bytes) === false && !placeOf(job.file)) forgets ||= t(of.ofSite ? "save.forgets" : "save.forgetsGiven");
      if (job.file && asNew && !isData(job.file)) renamed.push([job.file, record]);
      else if (job.file) Object.assign(job.file, record);
      else {
        mainWritten = written;
        mainSeen = seen;
      }
    }
    // Opening is refused while a save runs, so the document is still the one saved; should it not be, nothing is said about it.
    if (opened !== generation) return;
    if (!mainWritten) {
      updateMark();
      onSaved("", stateBeforeWrite);
      const level = levelOf(plan, "");
      const confirmation = [t("save.saved", { name: list(done) }), note, forgets].filter(Boolean).join(" ");
      reportSave(level, confirmation);
      return;
    }
    const written = mainWritten;
    const seen = mainSeen;
    const unchangedDuringWrite = sameDoc(editor.state.doc, docBeforeWrite);
    const late = plan.commit();
    const wasMade = made;
    // A document of the list is never written in place: the editor works on
    // the file the picker returned, no longer on the document of the list. That
    // file may be the repository file itself, which the editor cannot tell, so
    // what is known about the text that file held lasts only where the names differ.
    const overwrote = handle === null && written.handle.name === path.split("/").pop() ? path : "";
    if (handle === null) path = "";
    handle = written.handle;
    name = written.handle.name;
    // The document and its companions are the new files now: the includes in the editor name them, outside the undo history.
    if (asNew) {
      for (const [file, record] of renamed) Object.assign(file, record);
      companions?.rename(asNew.names);
    }
    diskSeen = seen;
    unchangedSource = null;
    unconfirmedWrite = null;
    const savedNowDoc = !late && unchangedDuringWrite ? editor.state.doc : !late && !asNew && text === docBeforeWrite.sliceString(0, docBeforeWrite.length, editor.state.lineBreak) ? docBeforeWrite : null;
    markSaved(text, savedNowDoc, editor.state.lineBreak);
    onSaved(overwrote, stateBeforeWrite);
    // The confirmation says at once everything known now: the files and what the save wrote or left out.
    const level = levelOf(plan, late);
    const unseen = seen === UNSEEN ? t("save.stateNotKept", { name }) : "";
    const confirmation = [t("save.saved", { name: list(done) }), note, late, unseen, forgets, wasMade && madeNote].filter(Boolean).join(" ");
    lastSave = { generation, doc: savedNowDoc, text: savedNowDoc ? "" : text, level, notes: [note, late].filter(Boolean).join(" ") };
    const shown = reportSave(level, confirmation, text);
    // The bytes are confirmed, so the next save may start while the state of this one is determined.
    release();
    // The state is known once the checks of the saved text have answered, each within its own time limit.
    const state = await stateNote(text);
    // It is added to this confirmation only while the document and the saved text are still open and nothing has replaced the confirmation since.
    if (state && opened === generation && (savedNowDoc ? sameDoc(editor.state.doc, savedNowDoc) : editor.text === text) && statusMark() === shown) reportSave(level, `${confirmation} ${state}`, text);
  }

  async function save() {
    // Nothing is open before the first document, so there is nothing to save.
    if (generation === 0 || readOnly || confirming) return;
    // A second Ctrl+S while the question is open or the bytes are written must not ask or write twice.
    if (saving) {
      reportSave("error", t("save.busySave", { name }));
      return;
    }
    // The question comes before the save starts; the click that answers it is the gesture the file picker needs.
    confirming = true;
    let goOn = false;
    try {
      // An edited companion is a change of the document, which asks for the editor as its own edit does.
      goOn = await confirmSave(edited() || companionsEdited());
    } finally {
      confirming = false;
    }
    if (!goOn) {
      reportSave("", t("save.declined"));
      return;
    }
    if (saving) return;
    saving = true;
    const started = ++serial;
    const release = () => {
      if (serial !== started || !saving) return;
      saving = false;
      updateMark();
    };
    // Every step of the save path runs inside this handler, the step before saving included.
    try {
      await saveNow(release);
    } catch (err) {
      if (/** @type {any} */ (err)?.name === "AbortError") reportSave("", t("save.pickerCancelled"));
      else if (/** @type {any} */ (err)?.unconfirmed) reportSave("error", t("save.unconfirmed", { reason: messageOf(err) }));
      else reportSave("error", [t("save.failed", { reason: messageOf(err) }), /** @type {any} */ (err)?.note].filter(Boolean).join(" "));
    } finally {
      release();
    }
  }

  /** Asks about unsaved work again where the person worked on after the first question, while the files were read. */
  function askedAgain() {
    const now = () => [editor.state.doc, companionFiles.map(textOf).join("\0"), alsoTyped()];
    const [doc, texts, also] = now();
    return async () => {
      const [newDoc, newTexts, newAlso] = now();
      return (sameDoc(newDoc, doc) && newTexts === texts && newAlso === also) || mayDiscard();
    };
  }

  /**
   * Opens files chosen together, each with the handle that saves it in place
   * where the browser gave one, as the open dialog and a folder the person
   * opened give them. The caller asks first about unsaved work.
   * @param {{ file: File, handle?: any }[]} picked
   * @param {() => Promise<boolean>} [ready] asked once the files are read, false leaves the open document; otherwise the question about unsaved work comes again where the person worked on meanwhile
   * @returns {Promise<string>} why nothing was opened, "" otherwise
   */
  async function openPicked(picked, ready = askedAgain()) {
    const chosen = [];
    for (const { file, handle } of picked) {
      const bytes = await file.arrayBuffer();
      chosen.push((onText && isText(file.name)) || !handle ? { name: file.name, bytes, file } : { name: file.name, bytes, file, handle, seen: await diskState(file.lastModified, new Uint8Array(bytes)) });
    }
    // Nothing waits between this answer and the new text, so nothing typed meanwhile goes unseen.
    if (!(await ready())) return "";
    // A plain text makes a new document by itself and never stands beside a TEI file.
    const text = chosen.find((c) => onText && isText(c.name));
    return text ? open(text.bytes, { name: text.name }) : openChosen(chosen);
  }

  $("tei-open").addEventListener("click", async () => {
    if (readOnly || !(await mayDiscard())) return;
    if (!canWriteInPlace()) {
      $("tei-file").click();
      return;
    }
    try {
      // A document with companions is opened with them, chosen together in its folder.
      const [offered] = onText ? OPEN_TYPES() : XML_TYPES;
      // The side file is chosen with the document, so the picker offers JSON beside it.
      const types = [sideFile ? { ...offered, accept: { ...offered.accept, "application/json": [".json"] } } : offered];
      const picks = await /** @type {any} */ (window).showOpenFilePicker({ types, multiple: !!companions || !!attached || !!sideFile });
      await openPicked(await Promise.all(picks.map(async (/** @type {any} */ picked) => ({ file: await picked.getFile(), handle: picked }))));
    } catch (err) {
      if (/** @type {any} */ (err)?.name !== "AbortError") report("error", t("files.openFailed", { reason: String(err) }));
    }
  });
  $("tei-file").addEventListener("change", async (/** @type {Event} */ e) => {
    const input = /** @type {HTMLInputElement} */ (e.target);
    const picked = [...(input.files ?? [])];
    // Cleared, so choosing the same file again fires change again.
    input.value = "";
    const ready = askedAgain();
    const chosen = await Promise.all(picked.map(async (file) => ({ name: file.name, bytes: await file.arrayBuffer(), file })));
    if (!(await ready())) return;
    const text = chosen.find((c) => onText && isText(c.name));
    if (text) open(text.bytes, { name: text.name });
    else if (chosen.length) openChosen(chosen);
  });
  // A file dropped anywhere on the window takes the opening path of the picker
  // without a handle. The listeners run in the capture phase and stop the
  // event, because the editor component would insert the file's text into
  // the open document. A drag that carries no file, such as text, is left alone.
  const carriesFiles = (/** @type {DragEvent} */ e) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  for (const type of ["dragenter", "dragover"]) {
    window.addEventListener(
      type,
      (/** @type {any} */ e) => {
        if (!carriesFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "copy";
      },
      true,
    );
  }
  window.addEventListener(
    "drop",
    async (/** @type {DragEvent} */ e) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      // The reading version opens documents from the list only.
      if (readOnly) return;
      // Read now: the list of a DataTransfer is empty once its event has ended.
      const dropped = [.../** @type {DataTransfer} */ (e.dataTransfer).files];
      try {
        // Several files open together only as a document with its companions, the attached document or its side file, which openChosen tells apart.
        if (dropped.length !== 1 && !((companions || attached || sideFile) && dropped.length > 1)) {
          report("error", dropped.length ? t("files.droppedMany", { count: dropped.length }) : t("files.droppedNone"));
          return;
        }
        // A dialog works on the open document and would write into the one that replaced it.
        if (document.querySelector("dialog:modal")) {
          report("error", t("files.dialogOpen"));
          return;
        }
        const endings = endingsOf(/** @type {HTMLInputElement} */ ($("tei-file")).accept);
        // The side file comes only beside a document, and no other JSON file opens as one.
        const foreign = dropped.find((file) => (file.name === sideFile?.name ? dropped.length === 1 : !hasEnding(endings, file.name) || /\.json$/i.test(file.name) || (dropped.length > 1 && isText(file.name))));
        if (foreign) {
          report("error", t("files.droppedEnding", { name: foreign.name, endings: list(dropped.length > 1 ? endings.filter((e) => !isText(`x${e}`)) : endings, "disjunction") }));
          return;
        }
        if (!(await mayDiscard())) return;
        const ready = askedAgain();
        const chosen = await Promise.all(dropped.map(async (file) => ({ name: file.name, bytes: await file.arrayBuffer(), file })));
        if (!(await ready())) return;
        if (chosen.length === 1) open(chosen[0].bytes, chosen[0]);
        else openChosen(chosen);
      } catch (err) {
        report("error", t("files.openFailed", { reason: messageOf(err) }));
      }
    },
    true,
  );
  $("tei-save").addEventListener("click", save);
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && !e.defaultPrevented) {
      e.preventDefault();
      save();
    }
  });
  /**
   * Opens a data file the edition names by its file name from the computer,
   * as a register file of the clone, through the open dialog where the
   * browser writes in place and through a file input elsewhere, where a save
   * hands it over as a download. A file of another name is refused, and so
   * is opening again while the file open holds changes not yet saved.
   * Called from a click, which the dialog needs, or with the file of a folder
   * the person opened, which needs no dialog.
   * @param {string} wanted the file name
   * @param {(text: string) => void} check throws where the text is no file of its kind
   * @param {{ file: () => Promise<File>, handle?: any, url?: string }} [from] the file in the opened folder or, with its address, of the site
   * @param {Held | null} [held] where the editor state holds the text of the file
   * @returns {Promise<string | null>} the text, null when the person cancelled
   */
  async function openData(wanted, check, from, held = null) {
    const open = dataFiles.find((f) => f.wanted === wanted);
    if (open && unsettled(open)) throw new Error(t("data.unsaved", { file: wanted }));
    /** @type {{ name: string, bytes: ArrayBuffer, handle: any, seen: string | null }} */
    let picked;
    /** @type {File | undefined} */
    let read;
    if (from) {
      const file = (read = await from.file());
      const bytes = await file.arrayBuffer();
      picked = { name: file.name, bytes, handle: from.handle ?? null, seen: from.handle ? await diskState(file.lastModified, new Uint8Array(bytes)) : null };
    } else if (canWriteInPlace()) {
      let picks;
      try {
        picks = await /** @type {any} */ (window).showOpenFilePicker({ types: typesFor(wanted) });
      } catch (err) {
        if (/** @type {any} */ (err)?.name === "AbortError") return null;
        throw err;
      }
      const file = await picks[0].getFile();
      const bytes = await file.arrayBuffer();
      picked = { name: file.name, bytes, handle: picks[0], seen: await diskState(file.lastModified, new Uint8Array(bytes)) };
    } else {
      const input = Object.assign(document.createElement("input"), { type: "file", accept: /\.[^.]+$/.exec(wanted)?.[0] ?? "" });
      const file = await new Promise((resolve) => {
        input.addEventListener("change", () => resolve(input.files?.[0] ?? null), { once: true });
        input.addEventListener("cancel", () => resolve(null), { once: true });
        input.click();
      });
      if (!file) return null;
      read = file;
      picked = { name: file.name, bytes: await file.arrayBuffer(), handle: null, seen: null };
    }
    if (picked.name !== wanted) throw new Error(t("data.otherName", { name: picked.name, wanted }));
    // A file read while a step writes would enter with the state before it.
    if (stepping) throw new Error(t("save.busyOpen", { name }));
    const { text, bom } = decodeXml(picked.bytes, picked.name);
    check(text);
    // Work may have come in while the file was read.
    const now = dataFiles.find((f) => f.wanted === wanted);
    if (now && unsettled(now)) throw new Error(t("data.unsaved", { file: wanted }));
    const record = { name: picked.name, wanted, handle: picked.handle, path: "", bom, savedText: text, text, diskSeen: picked.seen, stillAsRead: picked.handle ? null : stillAsRead(from?.url ? { path: from.url } : { file: read }, picked.bytes), copy: picked.handle ? null : savedCopy(prefs, from?.url ?? "", picked.bytes, picked.name), unconfirmed: null, handedOver: null };
    if (held) {
      held.load(text);
      // The text as the state gives it back, so a later comparison sees no change where there is none.
      record.savedText = held.text();
      Object.defineProperty(record, "text", { get: held.text });
      Object.assign(record, { held });
    }
    dataFiles = [...dataFiles.filter((f) => f.wanted !== wanted), record];
    updateMark();
    onData(wanted, text, read);
    return text;
  }

  // The browser asks before a tab with unsaved work is closed or reloaded.
  window.addEventListener("beforeunload", (e) => {
    if (stepping || unsaved() || unconfirmedAny() || alsoUnsaved()) e.preventDefault();
  });

  return {
    get name() {
      return name;
    },
    get path() {
      return path;
    },
    /** The Text reference as opened, last saved or, for a new document, made. */
    get savedDoc() {
      return savedDoc;
    },
    /** The text as opened, last saved or, for a new document, made. */
    get savedText() {
      return savedDoc ? savedDoc.sliceString(0, savedDoc.length, savedSep) : savedText;
    },
    edited,
    /** The handle a save writes the document to, null for a download; compared by identity only. */
    get handle() {
      return handle;
    },
    get savedBy() {
      return savedBy;
    },
    companionsEdited,
    create,
    openData,
    /** The text of a data file now, null while none of that name is open. @param {string} fileName */
    dataText: (fileName) => dataFiles.find((f) => f.wanted === fileName)?.text ?? null,
    /** The texts of the data files that hold changes, by name. @returns {Record<string, string>} */
    editedData: () => Object.fromEntries(dataFiles.filter(companionEdited).map((f) => [f.wanted, f.text])),
    /** Whether a data file holds changes the next save writes. @param {string} fileName */
    dataEdited: (fileName) => dataFiles.some((f) => f.wanted === fileName && (companionEdited(f) || f.unconfirmed !== null)),
    /**
     * Changes the text of an open data file, which the next save writes.
     * @param {string} fileName @param {string} text
     */
    setData(fileName, text) {
      const f = dataFiles.find((x) => x.name === fileName);
      if (!f) throw new Error(t("data.notOpen", { name: fileName }));
      if (f.held) f.held.load(text);
      else f.text = text;
      updateMark();
    },
    /**
     * Runs a step that writes several files in one go beside the save path
     * (js/together.js), during which nothing is saved or opened.
     * @template T @param {() => Promise<T>} step @returns {Promise<T>}
     */
    async alone(step) {
      if (saving || confirming) throw new Error(t("save.busySave", { name }));
      saving = stepping = true;
      serial++;
      try {
        return await step();
      } finally {
        saving = stepping = false;
        updateMark();
      }
    },
    /** The file of the document or, by its name, of a data file as such a step meets it: its handle and its state on disk, "" where that is not certain. @param {string} [fileName] */
    stand(fileName) {
      const f = fileName === undefined ? { handle, diskSeen, unconfirmed: unconfirmedWrite } : dataFiles.find((x) => x.wanted === fileName);
      return { handle: f?.handle ?? null, seen: typeof f?.diskSeen === "string" && f.unconfirmed === null ? f.diskSeen : "" };
    },
    /** Takes what such a step left in the file of the document: its state on disk and, where its text changed, the text. @param {string} seen @param {any} [doc] */
    documentWritten(seen, doc) {
      diskSeen = seen;
      if (!doc) return;
      savedDoc = doc;
      savedText = "";
      handedOverDoc = handedOver = null;
    },
    /** Such a step could not say what it left in one of the files, so the next save asks before it writes there. @param {any} target */
    uncertain(target) {
      if (target === handle) unconfirmedWrite = target;
      for (const f of dataFiles) if (f.handle === target) f.unconfirmed = target;
    },
    /** Takes what such a step left in a data file; one the editor state holds keeps its text there. @param {string} fileName @param {string} seen @param {string} [text] the text written */
    dataWritten(fileName, seen, text) {
      const f = dataFiles.find((x) => x.wanted === fileName);
      if (f) Object.assign(f, { diskSeen: seen }, text === undefined ? {} : { savedText: text, handedOver: null }, text === undefined || f.held ? {} : { text });
    },
    /** Takes what is still being typed for a data file into its text; false where that cannot be written. */
    settleData: () => dataFiles.every((f) => f.held?.settle() !== false),
    load,
    mayDiscard,
    askedAgain,
    openPicked,
    save,
    updateMark,
  };
}
