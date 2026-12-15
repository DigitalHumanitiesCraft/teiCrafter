// Opening and saving. Where the File System Access API exists, a file opened
// from a local clone of the data repository is saved back in place, ready to
// commit; elsewhere the input element opens and a download saves. The text as
// last opened or saved is kept, so any difference counts as unsaved work.
// Files are read as UTF-8 only and a byte order mark is kept, so saving
// changes no byte the user did not edit.

import { $, ask } from "./ui.js";

const XML_TYPES = [{ description: "TEI/XML", accept: { "application/xml": [".xml"] } }];
const BOM = "﻿";

/** Whether files can be written in place; checked per call, so Node can import this module. */
const canWriteInPlace = () => "showOpenFilePicker" in globalThis;

/**
 * Decodes the bytes of an XML file. Only UTF-8 is accepted, with or without a
 * byte order mark, because another encoding would be rewritten as UTF-8 on
 * saving, and invalid bytes would be replaced; both change the file silently.
 * @param {ArrayBuffer | Uint8Array} buffer @param {string} name for messages
 * @returns {{ text: string, bom: boolean }}
 * @throws {Error} with a German message naming why the file is not opened
 */
export function decodeXml(buffer, name) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if ((bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0xff && bytes[1] === 0xfe)) {
    throw new Error(`${name} ist in UTF-16 kodiert. Der Editor öffnet nur UTF-8, damit beim Speichern kein Zeichen verändert wird.`);
  }
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bom ? bytes.subarray(3) : bytes);
  } catch {
    throw new Error(`${name} ist kein gültiges UTF-8, vielleicht Latin-1 oder Windows-1252. Der Editor öffnet nur UTF-8, damit beim Speichern kein Zeichen verändert wird.`);
  }
  const declared = /^<\?xml\s[^>]*?\bencoding\s*=\s*["']([^"']*)["']/.exec(text)?.[1];
  if (declared && !/^utf-?8$/i.test(declared)) {
    throw new Error(`${name} erklärt die Kodierung ${declared}. Der Editor öffnet nur UTF-8, damit beim Speichern kein Zeichen verändert wird.`);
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
 * Rejects with a German reason when a step on the disk does not end within
 * `ms`, so a hanging file system cannot keep the save path open for ever.
 * The step itself may still finish later; its result is then ignored.
 * @template T @param {Promise<T>} step @param {number} ms @param {string} what
 * @returns {Promise<T>}
 */
function within(step, ms, what) {
  let timer = 0;
  const late = new Promise((_, reject) => {
    timer = /** @type {any} */ (setTimeout(() => reject(Object.assign(new Error(`${what} hat nicht innerhalb von ${(ms / 1000).toLocaleString("de-AT")} s geantwortet`), { timedOut: true })), ms));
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
 * @param {string} reason in German
 */
const unconfirmed = (reason) => Object.assign(new Error(`${reason}. Die Datei wurde vielleicht geschrieben, ihr Stand auf der Festplatte ist unbekannt`), { unconfirmed: true });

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
      const current = await within(stamp(target), limit, "Das Lesen der Datei auf der Festplatte");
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
    const writable = await within(target.createWritable(), limit, "Das Öffnen der Datei zum Schreiben");
    const abort = () => within(writable.abort?.() ?? Promise.resolve(), Math.min(limit, ABORT_LIMIT), "Das Abbrechen des Schreibens");
    if (seen !== null && !Object.is(await within(stamp(target), limit, "Das Lesen der Datei auf der Festplatte"), seen)) {
      // Nothing was written into this stream, so a failed abort leaves the file as it was, and the comparison repeats.
      await abort().catch(() => {});
      continue;
    }
    try {
      await within(writable.write(bytes), limit, "Das Schreiben");
    } catch (err) {
      await abort().catch(() => {});
      throw err;
    }
    try {
      await within(writable.close(), limit, "Das Abschließen des Schreibens");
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
        "Das Zurücklesen der Datei",
      );
    } catch (err) {
      throw unconfirmed(messageOf(err));
    }
    if (!sameBytes(read.back, bytes)) throw unconfirmed(`Die zurückgelesenen ${read.back.length} Bytes weichen von den ${bytes.length} geschriebenen ab`);
    return { handle: target, modified: read.file.lastModified };
  }
}

/**
 * Why a text cannot be encoded, in German, or "". A lone surrogate has no
 * UTF-8 form, and the encoder would replace it silently.
 * @param {string} text
 */
export function encodingProblem(text) {
  if (text.isWellFormed()) return "";
  const at = text.search(/\p{Cs}/u);
  const line = (text.slice(0, at).match(/\r\n|\r|\n/g)?.length ?? 0) + 1;
  const code = text.charCodeAt(at).toString(16).toUpperCase();
  return `Zeile ${line} enthält ein einzelnes Surrogat U+${code}, die Hälfte eines Zeichenpaars ohne die andere, das sich nicht als UTF-8 schreiben lässt. Bitte das Zeichen löschen`;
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
 *   onOpened: () => void,
 *   planSave: (edited: boolean) => { text: string, note: string, complete: boolean, notice: boolean, commit: () => string },
 *   stateNote: () => string,
 *   onSaved: () => void,
 * }} options `planSave` gives the text to write, the editor's text with the
 *   programmatic edits a save adds when it was `edited`, a note for the
 *   confirmation and whether all edits it had to add passed their check, else
 *   the note names what is missing, and `notice` when what is missing
 *   follows later without the person's doing; `commit` enters those edits into the
 *   editor once the file holds them and returns what it could not enter, or "".
 *   `stateNote` names the working state of the saved text.
 */
export function createFiles({ editor, fallbackName, report, onOpened, planSave, stateNote, onSaved }) {
  let name = fallbackName;
  /** Repository path of a document loaded from the server, "" for a file from disk. */
  let path = "";
  /** File handle when the document was opened through the File System Access API. */
  let handle = /** @type {any} */ (null);
  /** lastModified of the opened file on disk at open or last save, null without a handle. */
  let diskModified = /** @type {number | null} */ (null);
  /** Whether the opened file began with a UTF-8 byte order mark. */
  let bom = false;
  let savedText = "";
  /** Whether savedText comes from opening or from saving, for titles and questions. */
  let savedBy = "Öffnen";
  /** The text last handed to the browser as a download, which may never have arrived. */
  let handedOver = /** @type {string | null} */ (null);
  /** Counts opened documents, so a save that finishes later can tell whether its document is still open. */
  let generation = 0;
  /** Counts document requests from the list, so a slower earlier one cannot open after a later one. */
  let loading = 0;
  let saving = false;
  /**
   * The file of the last write that may have reached the disk without being
   * confirmed, or null. While it is set, every save asks its question naming
   * that cause; only a confirmed write or opening a document clears it.
   */
  let unconfirmedWrite = /** @type {any} */ (null);

  const unsaved = () => editor.text !== savedText;
  /** A document from the list has no file until it is saved; one opened from disk has one, even where it is saved as a download. */
  const hasFile = () => handle !== null || !path;

  /** Shows whether the text differs from what was last opened or saved. */
  function updateMark() {
    const dirty = unsaved() || unconfirmedWrite !== null;
    const downloaded = unsaved() && editor.text === handedOver;
    $("save-state").textContent = downloaded
      ? "Als Download übergeben, Ankunft nicht bestätigt"
      : unsaved()
        ? "Ungespeicherte Änderungen"
        : dirty
          ? "Speichern nicht bestätigt"
          : "";
    $("tei-save").toggleAttribute("data-unsaved", dirty);
    $("tei-save").dataset.tip = downloaded
      ? "Als Download übergeben, ob er ankam, ist nicht bestätigt. Erneut herunterladen (Strg+S)"
      : dirty
        ? "Ungespeicherte Änderungen speichern (Strg+S)"
        : "TEI speichern (Strg+S)";
  }

  /** While a save runs, another document must not replace the one being saved. */
  function refuseWhileSaving() {
    if (!saving) return false;
    report("error", `${name} wird gerade gespeichert. Erst danach lässt sich ein anderes Dokument öffnen.`);
    return true;
  }

  /**
   * @param {ArrayBuffer} bytes
   * @param {{ name: string, path?: string, handle?: any, modified?: number | null }} from
   */
  function open(bytes, from) {
    if (refuseWhileSaving()) return;
    let decoded;
    try {
      decoded = decodeXml(bytes, from.name);
    } catch (err) {
      report("error", `Nicht geöffnet: ${err instanceof Error ? err.message : err}`);
      return;
    }
    generation++;
    // A list request still in flight must not replace this document.
    loading++;
    name = from.name;
    path = from.path ?? "";
    handle = from.handle ?? null;
    diskModified = from.modified ?? null;
    bom = decoded.bom;
    handedOver = null;
    unconfirmedWrite = null;
    const endings = editor.setText(decoded.text);
    savedText = editor.text;
    savedBy = "Öffnen";
    updateMark();
    onOpened();
    if (endings.mixed) {
      const kinds = [
        endings.crlf && `${endings.crlf} mit CRLF`,
        endings.lf && `${endings.lf} mit LF`,
        endings.cr && `${endings.cr} mit CR`,
      ].filter(Boolean);
      report(
        "error",
        `${name} mischt Zeilenenden: ${kinds.join(", ")}. Sie bleiben beim Speichern, wie sie sind; neue Zeilen erhalten ${endings.separator === "\r\n" ? "CRLF" : "LF"}, und abweichende Zeilenenden sind im Text markiert.`,
      );
    }
  }

  /** Asks before replacing unsaved work with another document. */
  async function mayDiscard() {
    if (refuseWhileSaving()) return false;
    if (!unsaved()) return true;
    const downloaded = editor.text === handedOver;
    const choice = await ask({
      title: "Ungespeicherte Änderungen",
      text: downloaded
        ? `${name} wurde als Download übergeben, aber der Editor kann nicht prüfen, ob die Datei angekommen ist. Beim Öffnen einer anderen Datei geht der Text im Editor verloren.`
        : `${name} enthält Änderungen, die noch nicht gespeichert sind. Beim Öffnen einer anderen Datei gehen sie verloren.`,
      choices: [
        { value: "", label: "Abbrechen" },
        { value: "discard", label: "Verwerfen und öffnen" },
      ],
    });
    // The question may have been open while a save started.
    return choice === "discard" && !refuseWhileSaving();
  }

  /** @param {string} url a document of the repository */
  async function load(url) {
    // Only the latest request opens, and text typed while it loads is not
    // replaced without asking again.
    const request = ++loading;
    const before = editor.text;
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`Status ${r.status}`);
      const bytes = await r.arrayBuffer();
      if (request !== loading) return;
      if (editor.text !== before && !(await mayDiscard())) return;
      if (request !== loading) return;
      open(bytes, { name: url.split("/").pop() ?? name, path: url });
    } catch (err) {
      report("error", `Dokument nicht geladen: ${err instanceof Error ? err.message : err}`);
    }
  }

  /** @param {any} target */
  async function modifiedOf(target) {
    try {
      return (await target.getFile()).lastModified;
    } catch {
      // Moved or deleted on disk; NaN never equals a time, so asking follows.
      return Number.NaN;
    }
  }

  /**
   * Asks what to do with a file changed on disk since opening or last saving,
   * as after a pull. Resolves to the handle to write to, or null when the user
   * keeps the file.
   * @param {any} target @param {number} current its modification time, NaN when unreadable
   */
  async function confirmChanged(target, current) {
    const changed = Number.isNaN(current)
      ? `${target.name} ist auf der Festplatte nicht mehr lesbar, vielleicht verschoben oder gelöscht.`
      : unconfirmedWrite === target
        ? `Der letzte Speichervorgang in ${target.name} wurde nicht bestätigt: Die Datei wurde vielleicht geschrieben, zuletzt geändert am ${new Date(current).toLocaleString("de-AT")}, ihr Stand ist unbekannt.`
        : `${target.name} wurde seit dem ${savedBy} auf der Festplatte geändert, zuletzt am ${new Date(current).toLocaleString("de-AT")}, etwa durch einen Git-Pull.`;
    const choice = await ask({
      title: "Datei auf der Festplatte geändert",
      text: `${changed} Überschreiben ersetzt diese Fassung durch den Text im Editor. Der Text im Editor bleibt in jedem Fall erhalten.`,
      choices: [
        { value: "", label: "Abbrechen" },
        { value: "copy", label: "Als neue Datei speichern" },
        { value: "overwrite", label: "Überschreiben", primary: true },
      ],
    });
    if (choice === "overwrite") return target;
    if (choice === "copy") return /** @type {any} */ (window).showSaveFilePicker({ suggestedName: target.name, types: XML_TYPES });
    return null;
  }

  /** @param {string} text */
  function markSaved(text) {
    savedText = text;
    savedBy = "Speichern";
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

  async function saveNow() {
    const edited = unsaved();
    // The editor record is written only together with a change of the text,
    // so an unchanged text never reaches the step before saving. A document
    // from the list has no file yet, so saving it unchanged writes one.
    if (!edited && hasFile() && !unconfirmedWrite) {
      report("ok", `Nichts gespeichert: ${name} ist seit dem ${savedBy} unverändert.`);
      return;
    }
    // Refused before the programmatic edits are planned on a text that cannot be written.
    const problem = encodingProblem(editor.text);
    if (problem) throw new Error(problem);
    // The edits a save adds are planned on a copy and enter the editor only
    // once the file holds them, so a save that writes nothing leaves the
    // editor, its undo history and its memory of the acceptance as they were.
    const plan = planSave(edited);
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
      report(
        levelOf(plan, late),
        `${[note, late].filter(Boolean).join(" ")}${note || late ? " " : ""}${name} wurde dem Browser als Download übergeben. Ob die Datei ankam, kann der Editor nicht prüfen, daher gilt der Text weiter als ungespeichert.`,
      );
      return;
    }
    // After an unconfirmed write the file it went to is written again, so the question names it.
    const target = unconfirmedWrite ?? handle ?? (await /** @type {any} */ (window).showSaveFilePicker({ suggestedName: name, types: XML_TYPES }));
    if (!(await mayWrite(target))) {
      report("error", `Nicht gespeichert: Der Browser hat das Schreiben in ${target.name} nicht erlaubt. Der Text im Editor ist erhalten und gilt als ungespeichert.`);
      return;
    }
    let written;
    try {
      // Only the opened file is compared; a newly chosen one has no earlier state.
      written = await guardedWrite(target, bytes, {
        // An unconfirmed write is a state on disk nobody has seen, so it is never taken as the one expected.
        expected: target === unconfirmedWrite ? UNSEEN : diskModified !== null && target === handle ? diskModified : null,
        stamp: modifiedOf,
        confirm: confirmChanged,
        limit: SAVE_LIMIT,
      });
    } catch (err) {
      if (/** @type {any} */ (err)?.unconfirmed && opened === generation) unconfirmedWrite = target;
      throw err;
    }
    if (!written) {
      report("error", "Nicht gespeichert. Der Text im Editor ist erhalten und gilt als ungespeichert.");
      return;
    }
    if (opened === generation) {
      const late = plan.commit();
      handle = written.handle;
      name = written.handle.name;
      diskModified = written.modified;
      unconfirmedWrite = null;
      markSaved(text);
      report(levelOf(plan, late), [`Gespeichert in ${name}.`, note, late, stateNote()].filter(Boolean).join(" "));
      onSaved();
      return;
    }
    report("ok", `${written.handle.name} wurde gespeichert. Inzwischen ist ein anderes Dokument geöffnet, das davon unberührt bleibt.`);
  }

  async function save() {
    // Nothing is open before the first document, so there is nothing to save.
    if (generation === 0) return;
    // A second Ctrl+S while the question is open must not ask twice.
    if (saving) return;
    saving = true;
    // Every step of the save path runs inside this handler, the step before saving included.
    try {
      await saveNow();
    } catch (err) {
      if (/** @type {any} */ (err)?.name === "AbortError") report("", "Nicht gespeichert: Die Dateiauswahl wurde abgebrochen.");
      else if (/** @type {any} */ (err)?.unconfirmed) report("error", `Speichern nicht bestätigt: ${messageOf(err)}. Der Text im Editor ist erhalten und gilt als ungespeichert.`);
      else report("error", `Nicht gespeichert: ${messageOf(err)}. Der Text im Editor ist erhalten und gilt als ungespeichert.`);
    } finally {
      saving = false;
      updateMark();
    }
  }

  $("tei-open").addEventListener("click", async () => {
    if (!(await mayDiscard())) return;
    if (!canWriteInPlace()) {
      $("tei-file").click();
      return;
    }
    try {
      const [picked] = await /** @type {any} */ (window).showOpenFilePicker({ types: XML_TYPES });
      const file = await picked.getFile();
      open(await file.arrayBuffer(), { name: file.name, handle: picked, modified: file.lastModified });
    } catch (err) {
      if (/** @type {any} */ (err)?.name !== "AbortError") report("error", `Öffnen fehlgeschlagen: ${err}`);
    }
  });
  $("tei-file").addEventListener("change", async (/** @type {Event} */ e) => {
    const input = /** @type {HTMLInputElement} */ (e.target);
    const file = input.files?.[0];
    // Cleared, so choosing the same file again fires change again.
    input.value = "";
    if (file) open(await file.arrayBuffer(), { name: file.name });
  });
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
    get savedText() {
      return savedText;
    },
    get savedBy() {
      return savedBy;
    },
    load,
    mayDiscard,
    save,
    updateMark,
  };
}
