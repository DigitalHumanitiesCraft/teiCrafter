// What the browser cases share: a static server of their own over the core
// under docs/ with the SZD edition of test/editions/szd (../serve.mjs), a
// Chromium page whose every request outside that server is aborted and
// recorded, and a stubbed File System Access handle whose disk is a byte
// array in the page. A case compares the bytes handed to the handle, not the
// editor state, and fails on a request to another host it did not expect.
// The cases written as single tests use this module; the files that record a
// scenario of checks use scenario.mjs, whose docStateText returns one string.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { afterEach } from "node:test";
import { join } from "node:path";
import { chromium } from "playwright";
import { serve, SZD } from "../serve.mjs";

/** The public letter the cases open, as bytes on disk. */
export const LETTER = await readFile(join(SZD, "data", "o_szd.1222.tei.xml"));
/** The IIIF manifest the letter asks for once it is open; aborted, since no case needs the images. */
export const LETTER_MANIFEST = "https://gams.uni-graz.at/o:szd.1222/sdef:IIIF/getManifest";

/**
 * Serves the core with an edition folder, by default the SZD edition, on a free port of this machine.
 * @param {string} [edition] @returns {Promise<{ origin: string, close: () => Promise<void> }>}
 */
export const startServer = (edition = SZD) => serve({ edition });

export const launch = () => chromium.launch();

/**
 * Waits until the editor has started after a navigation, or the edition was
 * refused: boot.js starts the editor once the edition has passed its check,
 * which can be after the load event that navigation waits for.
 * @param {import("playwright").Page} page
 */
export const started = (page) => page.waitForFunction(() => "started" in document.documentElement.dataset || !!document.querySelector(".edition-problems"), null, { timeout: 15000 });

/** The outside requests each editor a case opened did not expect, cleared after every case. @type {(() => string[])[]} */
const opened = [];
// Every case fails on an outside request it did not expect, whether or not it asks, as the scenario recorder does.
afterEach(() => {
  const urls = opened.splice(0).flatMap((unexpected) => unexpected());
  assert.deepEqual(urls, [], "requests outside the test server that the case did not expect");
});

/**
 * Opens the editor in a context whose every outside request is aborted and
 * recorded, with a stubbed handle on `bytes` behind the file pickers. The
 * disk in the page, `window.__disk`, keeps what a closed write left and has
 * switches for the failures a real disk shows: `corrupt` keeps one byte less,
 * `hang` never ends a write, `slow` delays it by that many milliseconds,
 * `hangClose` never ends a close and leaves the file as it was, `hangAbort`
 * never ends an abort, `hangBack` never ends the first read after a write,
 * `bump` lets another program write the file right after that read, `fail`
 * rejects the write, and `lost` ends a close without changing the file. The
 * save picker takes the focus from the editor and gives it back, as the
 * dialog of a real browser does.
 * @param {import("playwright").Browser} browser @param {string} origin
 * @param {{ bytes?: Uint8Array, name?: string, expected?: string[], code?: string, askCode?: boolean, device?: object, limit?: number, picker?: boolean, path?: string, limits?: { wellFormed?: number, patterns?: number, validation?: number, rules?: number }, prepare?: (context: import("playwright").BrowserContext) => Promise<void> }} [options]
 *   `expected` lists the outside addresses the case expects, `code` an initials
 *   code the browser remembers, without which the person has declined one for
 *   this session, so the first save does not ask, unless `askCode` says that
 *   the person has neither set nor declined one, `device` options of the
 *   browser context such as a phone's viewport and touch, `limit` the time limit of a step on the disk in
 *   milliseconds, `picker` false for a browser without File System Access,
 *   `path` the address opened, `limits` the time limits of the checks in the
 *   workers in milliseconds, and `prepare` a step on the context before the
 *   page loads, such as a route that answers a file of the editor differently
 */
export async function openEditor(browser, origin, { bytes = LETTER, name = "o_szd.1222.tei.xml", expected = [LETTER_MANIFEST], code = "", askCode = false, device = {}, limit = 0, picker = true, path = "/", limits, prepare } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, ...device });
  /** @type {string[]} */
  const outside = [];
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(`${origin}/`)) return route.continue();
    outside.push(url);
    return route.abort();
  });
  await context.addInitScript(
    ({ b64, name, limit, picker, limits, code, askCode }) => {
      const w = /** @type {any} */ (window);
      if (code) localStorage.setItem("teicrafter-szd:pseudonym", code);
      else if (!askCode) sessionStorage.setItem("teicrafter-szd:pseudonym-declined", "1");
      if (limit) w.__teiCrafterSaveLimit = limit;
      if (limits) w.__teiCrafterCheckLimits = limits;
      if (!picker) {
        delete w.showOpenFilePicker;
        delete w.showSaveFilePicker;
        return;
      }
      const never = () => new Promise(() => {});
      const disk = { bytes: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), mtime: 1761800000000, writes: /** @type {Uint8Array[]} */ ([]), corrupt: false, hang: false, slow: 0, hangClose: false, hangAbort: false, hangBack: false, bump: false, fail: false, lost: false, closed: false, aborts: 0 };
      w.__disk = disk;
      // A real stream encodes a string as UTF-8, which replaces a lone surrogate.
      const toBytes = async (/** @type {any} */ data) =>
        typeof data === "string" ? new TextEncoder().encode(data) : data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : new Uint8Array(ArrayBuffer.isView(data) ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data);
      const handle = {
        kind: "file",
        name,
        getFile: async () => {
          if (disk.closed && disk.hangBack) await never();
          const file = new File([disk.bytes], name, { lastModified: disk.mtime });
          if (disk.closed && disk.bump) {
            disk.bump = false;
            disk.mtime += 7000;
          }
          disk.closed = false;
          return file;
        },
        createWritable: async () => {
          let pending = new Uint8Array();
          return {
            write: async (/** @type {any} */ data) => {
              if (disk.fail) throw new DOMException("The disk refused the write.", "NoModificationAllowedError");
              if (disk.hang) await never();
              if (disk.slow) await new Promise((resolve) => setTimeout(resolve, disk.slow));
              pending = await toBytes(data);
            },
            close: async () => {
              if (disk.hangClose) await never();
              disk.writes.push(pending);
              disk.closed = true;
              if (disk.lost) return;
              disk.bytes = disk.corrupt ? pending.slice(0, -1) : pending;
              disk.mtime += 1000;
            },
            abort: async () => {
              disk.aborts++;
              if (disk.hangAbort) await never();
            },
          };
        },
      };
      w.showOpenFilePicker = async () => [handle];
      w.showSaveFilePicker = async () => {
        // A native dialog takes the focus and gives it back when it closes.
        const had = /** @type {HTMLElement | null} */ (document.activeElement);
        had?.blur();
        await new Promise((resolve) => setTimeout(resolve, 50));
        had?.focus();
        await new Promise((resolve) => setTimeout(resolve, 50));
        return handle;
      };
    },
    { b64: Buffer.from(bytes).toString("base64"), name, limit, picker, limits, code, askCode },
  );
  await prepare?.(context);
  const page = await context.newPage();
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const unexpected = () => outside.filter((url) => !expected.includes(url));
  opened.push(unexpected);
  await page.goto(`${origin}${path}`);
  await started(page);
  return {
    page,
    errors,
    /** The bytes handed to the handle, one entry per closed write. */
    writes: async () => (await page.evaluate(() => /** @type {any} */ (window).__disk.writes.map((/** @type {Uint8Array} */ w) => btoa(Array.from(w, (b) => String.fromCharCode(b)).join(""))))).map((/** @type {string} */ b) => Buffer.from(b, "base64")),
    /** The text in the editor as saving would write it, read from the CodeMirror view. */
    text: () =>
      page.evaluate(async () => {
        const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
        return /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))))?.state.sliceDoc();
      }),
    /** Outside requests the case did not expect. */
    unexpected,
    close: () => context.close(),
  };
}

/**
 * Opens the editor with a stubbed handle on `bytes` and opens that file
 * through the open button, as a person would.
 * @param {import("playwright").Browser} browser @param {string} origin
 * @param {Parameters<typeof openEditor>[2]} [options]
 */
export async function openLetter(browser, origin, options = {}) {
  const app = await openEditor(browser, origin, options);
  const name = options.name ?? "o_szd.1222.tei.xml";
  await app.page.click("#start-open");
  await app.page.waitForFunction((n) => document.getElementById("doc-meta")?.textContent?.startsWith(n), name);
  // The document is named at once; a case starts once the check of the opened text has answered, as it did when the name waited for it.
  await app.page.waitForFunction(() => document.getElementById("wf-label")?.textContent !== "Prüfe …");
  return app;
}

/** Presses the button that opens a file of the computer, which the document switcher in the title holds. @param {import("playwright").Page} page */
export async function openFromDisk(page) {
  await page.click("#docs-button");
  await page.click("#tei-open");
}

/** The state of the document as the bar shows it, as the pair [label, detail]. @param {import("playwright").Page} page */
export const docState = (page) => page.evaluate(() => [document.getElementById("doc-state-label")?.textContent ?? "", document.getElementById("doc-state-detail")?.textContent ?? ""]);

/**
 * Asserts that the bytes handed to the handle are the expected ones, showing
 * a difference as text first, since a list of bytes is hard to read.
 * @param {Buffer[]} writes @param {Buffer[]} expected
 */
export function sameWrites(writes, expected) {
  assert.deepEqual(
    writes.map((w) => w.toString("utf8")),
    expected.map((w) => w.toString("utf8")),
  );
  assert.ok(writes.every((w, i) => w.equals(expected[i])), "the text agrees but the bytes differ");
}

/** The text of the status area below the editor. @param {import("playwright").Page} page */
export const status = (page) => page.locator("#xml-status").innerText();
/** Whether the document is marked as unsaved. @param {import("playwright").Page} page */
export const saveState = (page) => page.locator("#save-state").textContent();

/**
 * Clicks save and waits until the status area matches `pattern`, and after a
 * confirmation until the state of the saved text follows it, unless the case
 * says it expects none. Fails with what the status area read instead.
 * @param {import("playwright").Page} page @param {RegExp} pattern @param {{ state?: boolean }} [options]
 */
export async function save(page, pattern, { state = true } = {}) {
  const read = () => page.evaluate(() => document.getElementById("xml-status")?.innerText ?? "");
  await page.click("#tei-save");
  try {
    await page.waitForFunction((p) => new RegExp(p).test(document.getElementById("xml-status")?.innerText ?? ""), pattern.source, { timeout: 15000 });
  } catch {
    throw new Error(`The status area never showed ${pattern} after saving; it read: ${JSON.stringify(await read())}`);
  }
  if (!state || !/^(Gespeichert in|Saved to)/.test(await read())) return;
  // The confirmation is shown once the bytes are confirmed; the state of the saved text follows when its checks have answered.
  try {
    await page.waitForFunction(() => /(Stand|State): /.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 10000 });
  } catch {
    throw new Error(`No state followed the confirmation of the save; the status area read: ${JSON.stringify(await read())}`);
  }
}

/** Puts the caret at a text of the document, after it, through a click and the arrow keys. @param {import("playwright").Page} page @param {string} text */
export async function caretAfter(page, text) {
  const line = page.locator(".cm-line", { hasText: text }).first();
  await line.scrollIntoViewIfNeeded();
  await line.click();
  await page.keyboard.press("End");
}
