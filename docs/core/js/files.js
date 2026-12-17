// Opening and saving. Where the File System Access API exists, a file opened
// from a local clone of the data repository is saved back in place, ready to
// commit; elsewhere the input element opens and a download saves. The text as
// last opened or saved is kept, so any difference counts as unsaved work.
// Files are read as UTF-8 only and a byte order mark is kept, so saving
// changes no byte the user did not edit.

import { $, ask } from "./ui.js";
import { list, t } from "./labels.js";

const XML_TYPES = [{ description: "TEI/XML", accept: { "application/xml": [".xml"] } }];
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
 * file is read, inside the time limit of the step that calls this.
 * @param {any} target
 * @returns {Promise<string | number>}
 */
export async function stateOnDisk(target) {
  try {
    const file = await target.getFile();
    return await diskState(file.lastModified, new Uint8Array(await file.arrayBuffer()));
  } catch {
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
function within(step, ms, what) {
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

/** @param {unknown} err */
const messageOf = (err) => (err instanceof Error ? err.message : String(err));

/**
 * The time limit of a step on the disk, read once when this module loads. A
 * browser case may shorten it by a script that runs before the page loads,
 * so a hanging disk is tested in a fraction of a second; a script running
 * later cannot change it, no interface sets it, and it is never lengthened.
 */
const SAVE_LIMIT = (() => {
  const set = /** @type {any} */ (globalThis).__teiCrafterSaveLimit;
  return Number.isInteger(set) && set > 0 && set < 30000 ? set : 30000;
})();

/** @param {Uint8Array} a @param {Uint8Array} b */
function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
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
 * @template T
 * @param {any} target
 * @param {Uint8Array} bytes from encodeXml
 * @param {{ expected: T | null, stamp: (target: any) => Promise<T>, confirm: (target: any, current: T) => Promise<any>, limit?: number }} guard
 * @returns {Promise<{ handle: any, modified: number } | null>} the handle written to
 *   with the modification time of what was read back, or null when nothing was written
 * @throws {Error} with a German reason when a step fails or the bytes read back
 *   differ, marked `unconfirmed` when the bytes may be on disk
 */
export async function guardedWrite(target, bytes, { expected, stamp, confirm, limit = 30000 }) {
  for (;;) {
    let seen = expected;
    if (expected !== null) {
      const current = await within(stamp(target), limit, t("files.stepRead"));
      if (!Object.is(current, expected)) {
        const next = await confirm(target, current);
        if (!next) return null;
        if (next !== target) {
          target = next;
          expected = null;
        }
        seen = expected === null ? null : current;
      }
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
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   fallbackName: string,
 *   report: (state: "ok" | "error" | "", message: string) => void,
 *   readOnly?: boolean,
 *   confirmSave?: (edited: boolean) => Promise<boolean>,
 *   onOpened: (notice: string, level?: "ok" | "error") => void,
 *   planSave: (edited: boolean) => { text: string, note: string, complete: boolean, notice: boolean, commit: () => string },
 *   stateNote: (saved: string) => Promise<string>,
 *   onSaved: (overwrote: string) => void,
 *   holdStatus: (text: string) => string,
 *   statusMark: () => number,
 *   onText?: (text: string, name: string) => void,
 *   madeNote?: string,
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
 *   `onSaved` gets the repository path of the document of the list whose
 *   file the save may have overwritten, or "".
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
 */
export function createFiles({ editor, fallbackName, report, readOnly = false, confirmSave = async () => true, onOpened, planSave, stateNote, onSaved, holdStatus, statusMark, onText, madeNote = "" }) {
  let name = fallbackName;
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
  /** The notes of the last confirmed save, with the text and the document they hold for, so saving the same text again repeats them. */
  let lastSave = { generation: -1, text: "", level: /** @type {"ok" | "error" | ""} */ ("ok"), notes: "" };
  /** Repository path of a document loaded from the server, "" for a file from disk and once the document is saved into one. */
  let path = "";
  /** File handle when the document was opened through the File System Access API. */
  let handle = /** @type {any} */ (null);
  /** diskState of the opened file at open or last save, null without a handle, UNSEEN when a confirmed save could not take it. */
  let diskSeen = /** @type {string | symbol | null} */ (null);
  /** Whether the opened file began with a UTF-8 byte order mark. */
  let bom = false;
  let savedText = "";
  /** Whether savedText comes from opening, creating or saving, for titles and questions. @type {"opening" | "creating" | "saving"} */
  let savedBy = "opening";
  /**
   * The text of a new document as it was made, which savedText holds as
   * well, until its first save writes a file, else null. Such a document
   * stands in no file, so it counts as unsaved and is never discarded without
   * the question, while its first save without an edit writes no editor record.
   */
  let made = /** @type {string | null} */ (null);
  /** The text last handed to the browser as a download, which may never have arrived. */
  let handedOver = /** @type {string | null} */ (null);
  /** Counts opened documents, so a save that finishes later can tell whether its document is still open. */
  let generation = 0;
  /** Counts document requests from the list, so a slower earlier one cannot open after a later one. */
  let loading = 0;
  /** Whether a save runs up to the confirmation of its bytes. */
  let saving = false;
  /** Whether a save waits for the answer to its question, so a second request does not ask again. */
  let confirming = false;
  /** Counts started saves, so an earlier save cannot end a later one. */
  let serial = 0;
  /**
   * The file of the last write that may have reached the disk without being
   * confirmed, or null. While it is set, every save asks its question naming
   * that cause; only a confirmed write or opening a document clears it.
   */
  let unconfirmedWrite = /** @type {any} */ (null);

  /** Whether the text was edited since opening, the last save or, for a new document, since it was made. */
  const edited = () => editor.text !== savedText;
  const unsaved = () => made !== null || edited();
  /** A document from the list or a new one has no file until it is saved; one opened from disk has one, even where it is saved as a download. */
  const hasFile = () => handle !== null || (!path && made === null);

  /** Shows whether the text differs from what was last opened or saved. */
  function updateMark() {
    const dirty = unsaved() || unconfirmedWrite !== null;
    const downloaded = unsaved() && editor.text === handedOver;
    $("save-state").textContent = downloaded
      ? t("save.handedOver")
      : made !== null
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
      : `${t("save.button")}\n${t(dirty ? "save.fileChanged" : "save.fileUnchanged", { name })}`;
  }

  /** While a save runs, another document must not replace the one being saved. */
  function refuseWhileSaving() {
    if (!saving) return false;
    report("error", t("save.busyOpen", { name }));
    return true;
  }

  /**
   * @param {ArrayBuffer} bytes
   * @param {{ name: string, path?: string, handle?: any, seen?: string | null }} from
   * @returns {string} why nothing was opened, "" otherwise
   */
  function open(bytes, from) {
    if (refuseWhileSaving()) return "";
    let decoded;
    try {
      decoded = decodeXml(bytes, from.name);
      if (!(onText && isText(from.name)) && isWebPage(decoded.text)) throw new Error(t("files.webPage", { name: from.name }));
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
    generation++;
    // A list request still in flight must not replace this document.
    loading++;
    name = from.name;
    path = from.path ?? "";
    handle = from.handle ?? null;
    diskSeen = from.seen ?? null;
    bom = decoded.bom;
    handedOver = null;
    unconfirmedWrite = null;
    made = null;
    const endings = editor.setText(decoded.text);
    savedText = editor.text;
    savedBy = "opening";
    updateMark();
    const kinds = [
      endings.crlf && t("files.endingsWith", { count: endings.crlf, kind: "CRLF" }),
      endings.lf && t("files.endingsWith", { count: endings.lf, kind: "LF" }),
      endings.cr && t("files.endingsWith", { count: endings.cr, kind: "CR" }),
    ].filter(Boolean);
    const notice = endings.mixed
      ? t("files.mixedEndings", { name, kinds: kinds.join(", "), kind: { "\r\n": "CRLF", "\r": "CR", "\n": "LF" }[endings.separator] ?? "" })
      : "";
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
    handle = null;
    diskSeen = null;
    bom = false;
    handedOver = null;
    unconfirmedWrite = null;
    editor.setText(text);
    made = editor.text;
    savedText = editor.text;
    savedBy = "creating";
    updateMark();
    onOpened(notice, "ok");
    report("ok", notice);
    return true;
  }

  /** Asks before replacing unsaved work with another document. */
  async function mayDiscard() {
    if (refuseWhileSaving()) return false;
    if (!unsaved()) return true;
    const downloaded = editor.text === handedOver;
    const fresh = made !== null && !downloaded;
    const choice = await ask({
      title: t("save.unsaved"),
      text: t(downloaded ? "files.discardDownloaded" : fresh ? "files.discardNew" : "files.discardChanged", { name }),
      choices: [
        { value: "", label: t("common.cancel") },
        { value: "discard", label: t("files.discard") },
      ],
    });
    // The question may have been open while a save started.
    return choice === "discard" && !refuseWhileSaving();
  }

  /**
   * @param {string} url a document of the repository
   * @returns {Promise<string>} why the document did not load, "" otherwise
   */
  async function load(url) {
    // Only the latest request opens, and text typed while it loads is not
    // replaced without asking again.
    const request = ++loading;
    const before = editor.text;
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(t("common.status", { status: String(r.status) }));
      const bytes = await r.arrayBuffer();
      if (request !== loading) return "";
      if (editor.text !== before && !(await mayDiscard())) return "";
      if (request !== loading) return "";
      return open(bytes, { name: url.split("/").pop() ?? name, path: url });
    } catch (err) {
      const why = t("files.notLoaded", { reason: String(err instanceof Error ? err.message : err) });
      report("error", why);
      return why;
    }
  }

  /**
   * Asks what to do with a file changed on disk since opening or last saving,
   * as after a pull. Resolves to the handle to write to, or null when the user
   * keeps the file.
   * @param {any} target @param {string | number} current its disk state, NaN when unreadable
   */
  async function confirmChanged(target, current) {
    const changed = typeof current !== "string"
      ? t("files.unreadable", { name: target.name })
      : unconfirmedWrite === target
        ? t("files.lastSaveUnconfirmed", { name: target.name, date: new Date(timeOf(current)) })
        : diskSeen === UNSEEN && target === handle
          ? t("files.stateNotKept", { name: target.name, date: new Date(timeOf(current)) })
          : t("files.changedOnDisk", { name: target.name, since: t(`since.${savedBy}`), date: new Date(timeOf(current)) });
    const choice = await ask({
      title: t("files.changedTitle"),
      text: `${changed} ${t("files.overwriteNote")}`,
      choices: [
        { value: "", label: t("common.cancel") },
        { value: "copy", label: t("files.saveAsNew") },
        { value: "overwrite", label: t("files.overwrite"), primary: true },
      ],
    });
    if (choice === "overwrite") return target;
    if (choice === "copy") return /** @type {any} */ (window).showSaveFilePicker({ suggestedName: target.name, types: XML_TYPES });
    return null;
  }

  /** @param {string} text */
  function markSaved(text) {
    savedText = text;
    savedBy = "saving";
    made = null;
    handedOver = null;
    updateMark();
  }

  /**
   * Hands bytes to the browser as a download, which may ask where to put them
   * or be cancelled; the editor learns neither. The text therefore stays
   * unsaved, and leaving the page still asks.
   * @param {Uint8Array} bytes
   */
  function download(bytes) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([bytes], { type: "application/xml" }));
    a.download = name;
    a.click();
    // Revoked later, since some browsers still read the URL after the click.
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  /**
   * @param {() => void} release ends the save for the editor, once its bytes are confirmed
   */
  async function saveNow(release) {
    const changed = edited();
    // The editor record is written only together with a change of the text,
    // so an unchanged text never reaches the step before saving. A document
    // from the list has no file yet, so saving it unchanged writes one.
    if (!changed && hasFile() && !unconfirmedWrite) {
      // What the last save of this text left out still holds, so it is said again rather than replaced.
      const earlier = lastSave.generation === generation && lastSave.text === editor.text && lastSave.notes ? lastSave : null;
      reportSave(earlier ? earlier.level : "ok", [t("save.nothing", { name, since: t(`since.${savedBy}`) }), earlier?.notes].filter(Boolean).join(" "));
      return;
    }
    // Refused before the programmatic edits are planned on a text that cannot be written.
    const problem = encodingProblem(editor.text);
    if (problem) throw new Error(problem);
    // The edits a save adds are planned on a copy and enter the editor only
    // once the file holds them, so a save that writes nothing leaves the
    // editor, its undo history and its memory of the acceptance as they were.
    const plan = planSave(changed);
    // Text and document are fixed before the first wait: what is written is
    // what the user saved, and the state below is only updated for that document.
    const { text, note } = plan;
    const bytes = encodeXml(text, bom);
    const opened = generation;
    if (!canWriteInPlace()) {
      download(bytes);
      // Handing the download over is all the writing there is in this browser.
      const late = plan.commit();
      handedOver = text;
      updateMark();
      reportSave(
        levelOf(plan, late),
        [note, late, t("save.downloaded", { name })].filter(Boolean).join(" "),
      );
      return;
    }
    // After an unconfirmed write the file it went to is written again, so the question names it.
    const target = unconfirmedWrite ?? handle ?? (await /** @type {any} */ (window).showSaveFilePicker({ suggestedName: name, types: XML_TYPES }));
    if (!(await mayWrite(target))) {
      reportSave("error", t("save.notAllowed", { name: target.name }));
      return;
    }
    let written;
    try {
      // Only the opened file is compared; a newly chosen one has no earlier state.
      written = await guardedWrite(target, bytes, {
        // An unconfirmed write is a state on disk nobody has seen, so it is never taken as the one expected.
        expected: target === unconfirmedWrite ? UNSEEN : diskSeen !== null && target === handle ? diskSeen : null,
        stamp: stateOnDisk,
        confirm: confirmChanged,
        limit: SAVE_LIMIT,
      });
    } catch (err) {
      if (/** @type {any} */ (err)?.unconfirmed && opened === generation) unconfirmedWrite = target;
      throw err;
    }
    if (!written) {
      reportSave("error", t("save.notSaved"));
      return;
    }
    // The bytes read back equal the bytes written, so their digest is the one
    // of the file. They are on disk, so a digest that fails does not undo the
    // save; the next save of this file then asks before it overwrites.
    /** @type {string | symbol} */
    let seen = UNSEEN;
    try {
      seen = await diskState(written.modified, bytes);
    } catch {}
    // Opening is refused while a save runs, so the document is still the one saved; should it not be, nothing is said about it.
    if (opened !== generation) return;
    const late = plan.commit();
    const wasMade = made !== null;
    // A document of the list is never written in place: the editor works on
    // the file the picker returned, no longer on the document of the list. That
    // file may be the repository file itself, which the editor cannot tell, so
    // what is known about the text that file held lasts only where the names differ.
    const overwrote = handle === null && written.handle.name === path.split("/").pop() ? path : "";
    if (handle === null) path = "";
    handle = written.handle;
    name = written.handle.name;
    diskSeen = seen;
    unconfirmedWrite = null;
    markSaved(text);
    onSaved(overwrote);
    // The confirmation says at once everything known now: the file and what the save wrote or left out.
    const level = levelOf(plan, late);
    const unseen = seen === UNSEEN ? t("save.stateNotKept", { name }) : "";
    const confirmation = [t("save.saved", { name }), note, late, unseen, wasMade && madeNote].filter(Boolean).join(" ");
    lastSave = { generation, text, level, notes: [note, late].filter(Boolean).join(" ") };
    const shown = reportSave(level, confirmation, text);
    // The bytes are confirmed, so the next save may start while the state of this one is determined.
    release();
    // The state is known once the checks of the saved text have answered, each within its own time limit.
    const state = await stateNote(text);
    // It is added to this confirmation only while the document and the saved text are still open and nothing has replaced the confirmation since.
    if (state && opened === generation && editor.text === text && statusMark() === shown) reportSave(level, `${confirmation} ${state}`, text);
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
      goOn = await confirmSave(edited());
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
      else reportSave("error", t("save.failed", { reason: messageOf(err) }));
    } finally {
      release();
    }
  }

  $("tei-open").addEventListener("click", async () => {
    if (readOnly || !(await mayDiscard())) return;
    if (!canWriteInPlace()) {
      $("tei-file").click();
      return;
    }
    try {
      const [picked] = await /** @type {any} */ (window).showOpenFilePicker({ types: onText ? OPEN_TYPES() : XML_TYPES });
      const file = await picked.getFile();
      const bytes = await file.arrayBuffer();
      open(bytes, onText && isText(file.name) ? { name: file.name } : { name: file.name, handle: picked, seen: await diskState(file.lastModified, new Uint8Array(bytes)) });
    } catch (err) {
      if (/** @type {any} */ (err)?.name !== "AbortError") report("error", t("files.openFailed", { reason: String(err) }));
    }
  });
  $("tei-file").addEventListener("change", async (/** @type {Event} */ e) => {
    const input = /** @type {HTMLInputElement} */ (e.target);
    const file = input.files?.[0];
    // Cleared, so choosing the same file again fires change again.
    input.value = "";
    if (file) open(await file.arrayBuffer(), { name: file.name });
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
        if (dropped.length !== 1) {
          report("error", dropped.length ? t("files.droppedMany", { count: dropped.length }) : t("files.droppedNone"));
          return;
        }
        // A dialog works on the open document and would write into the one that replaced it.
        if (document.querySelector("dialog:modal")) {
          report("error", t("files.dialogOpen"));
          return;
        }
        const [file] = dropped;
        const endings = endingsOf(/** @type {HTMLInputElement} */ ($("tei-file")).accept);
        if (!hasEnding(endings, file.name)) {
          report("error", t("files.droppedEnding", { name: file.name, endings: list(endings, "disjunction") }));
          return;
        }
        if (!(await mayDiscard())) return;
        open(await file.arrayBuffer(), { name: file.name });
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
  // The browser asks before a tab with unsaved work is closed or reloaded.
  window.addEventListener("beforeunload", (e) => {
    if (unsaved() || unconfirmedWrite) e.preventDefault();
  });

  return {
    get name() {
      return name;
    },
    get path() {
      return path;
    },
    /** The text as opened, last saved or, for a new document, made. */
    get savedText() {
      return savedText;
    },
    get savedBy() {
      return savedBy;
    },
    create,
    load,
    mayDiscard,
    save,
    updateMark,
  };
}
