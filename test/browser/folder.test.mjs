// The documents of an opened folder (slot folder) on the trial edition under
// test/editions/books. A stubbed directory picker hands over the edition
// folder, whose index data/index.json lists the codex and one book file and
// names a file the folder lacks: the list shows them with the state read from
// each file, a document opens from there, and a save writes its file in the
// folder. A browser without the directory picker reads a folder through a
// file input, where every XML file at the top is a document. The edition
// under test/editions/images, which leaves the slot out, offers no folder.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { filesOf, folderPicker, launch, openEditor, save, startServer } from "./harness.mjs";
import { validate } from "./scenario.mjs";

const BOOKS = join(import.meta.dirname, "..", "editions", "books");
const IMAGES = join(import.meta.dirname, "..", "editions", "images");

/** The entries of the list: title, meta line and state. @param {import("playwright").Page} page */
const entries = (page) =>
  page.$$eval("#docs-list .doc-item", (items) => items.map((b) => [b.querySelector("strong")?.textContent, b.querySelector(".doc-meta-line")?.textContent, b.querySelector(".doc-state-icon")?.getAttribute("data-state"), b.getAttribute("aria-current") === "true"]));

/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser?.close();
});

test("the documents of a folder index open from the list and save into the folder", async () => {
  const server = await startServer(BOOKS);
  const files = await filesOf(BOOKS);
  const app = await openEditor(browser, server.origin, { expected: [], prepare: (context) => folderPicker(context, files) });
  try {
    const { page, errors } = app;
    // Without a served index the start page offers the list for the folder.
    await page.click("#start-docs");
    await page.click("#docs-folder");
    await page.waitForFunction(() => document.querySelectorAll("#docs-list .doc-item").length === 2);
    assert.deepEqual(await entries(page), [
      ["Der ganze Kodex", "kodex", "draft", false],
      ["Das Buch der Anfänge aus dem erfundenen Kodex", "anfaenge", "draft", false],
    ]);
    assert.equal(await page.locator("#docs-folder-status").innerText(), "Nicht lesbar: data/fehlt.xml.");
    await page.click("#docs-list .doc-item >> nth=1");
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("anfaenge.xml"));
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent !== "Prüfe …");
    assert.equal(await validate(page), "TEI-konform");
    await page.waitForFunction(() => document.getElementById("doc-state-label")?.textContent === "Bereit zur Abnahme");
    await page.click("#accept");
    await page.waitForFunction(() => document.getElementById("doc-state-label")?.textContent === "Abgenommen");
    await save(page, /^Gespeichert in anfaenge\.xml/);
    const written = await page.evaluate(() => /** @type {any} */ (window).__folderWrites);
    assert.deepEqual(Object.keys(written), ["data/anfaenge.xml"], "the save writes the file of the folder in place");
    assert.match(written["data/anfaenge.xml"], /<change when="[^"]+" status="approved" target="#b_anf">/);
    // The list marks the open document and speaks of its saved state.
    await page.click("#docs-button");
    await page.waitForFunction(() => document.querySelector("#docs-list .doc-item[aria-current='true'] .doc-state-icon")?.getAttribute("data-state") === "approved");
    // The folder opened again is read anew: its entry of the saved file is accepted, and it is another entry than the open document.
    await page.click("#docs-folder");
    await page.waitForFunction(() => document.querySelectorAll("#docs-list .doc-item").length === 2 && !document.querySelector("#docs-list .doc-item[aria-current='true']"));
    assert.deepEqual((await entries(page)).map((e) => e[2]), ["draft", "approved"]);
    await page.click("#docs-list .doc-item >> nth=0");
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("kodex.xml"));
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});

test("a document of the served index that the folder holds stands once, as the entry of the folder", async () => {
  const server = await startServer(BOOKS);
  const files = await filesOf(BOOKS);
  const edition = await readFile(join(BOOKS, "edition", "edition.js"), "utf8");
  // The site serves the same index as the folder holds.
  const served = (/** @type {import("playwright").BrowserContext} */ context) =>
    context.route("**/edition/edition.js", (route) => route.fulfill({ contentType: "text/javascript", body: edition.replace('storageKey: "teicrafter-books",', 'storageKey: "teicrafter-books",\n  documents: "data/index.json",') }));
  const app = await openEditor(browser, server.origin, { expected: [], prepare: async (context) => (await served(context), await folderPicker(context, files)) });
  try {
    const { page, errors } = app;
    await page.click("#start-docs");
    await page.waitForFunction(() => document.querySelectorAll("#docs-list .doc-item").length === 3);
    await page.click("#docs-folder");
    await page.waitForFunction(() => !!document.querySelector("#docs-folder-status")?.textContent?.startsWith("Nicht lesbar"));
    // The codex and the book file stand once, from the folder; the file the folder lacks stays as the site lists it.
    assert.deepEqual((await entries(page)).map((e) => e[0]), ["Der ganze Kodex", "Das Buch der Anfänge aus dem erfundenen Kodex", "Eine Datei, die fehlt"]);
    await page.click("#docs-list .doc-item >> nth=1");
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("anfaenge.xml"));
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).__folderWrites && Object.keys(/** @type {any} */ (window).__folderWrites).length), 0);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});

test("without a directory picker a folder is read through a file input, without an index from its XML files", async () => {
  const server = await startServer(BOOKS);
  const app = await openEditor(browser, server.origin, { expected: [], picker: false, prepare: (context) => context.addInitScript(() => delete (/** @type {any} */ (window)).showDirectoryPicker) });
  try {
    const { page, errors } = app;
    await page.click("#start-docs");
    await page.setInputFiles("#docs-folder-input", join(BOOKS, "data"));
    await page.waitForFunction(() => document.querySelectorAll("#docs-list .doc-item").length === 3);
    assert.deepEqual(
      (await entries(page)).map((e) => e[0]),
      ["Das Buch der Anfänge aus dem erfundenen Kodex", "Ein Kodex aus zwei Büchern, erfunden für die Tests", "Das Buch der Wege aus dem erfundenen Kodex"],
    );
    await page.click("#docs-list .doc-item >> nth=2");
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("wege.xml"));
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});

test("an edition without the slot offers no folder", async () => {
  const server = await startServer(IMAGES);
  const app = await openEditor(browser, server.origin, { expected: [] });
  try {
    assert.equal(await app.page.isHidden("#docs-folder"), true);
  } finally {
    await app.close();
    await server.close();
  }
});

test("a program that gives the folder needs no choice of the person, writes in place without file dialogs and gets the unfinished work (slot folder.open)", async () => {
  const server = await startServer(BOOKS);
  const files = await filesOf(BOOKS);
  const edition = await readFile(join(BOOKS, "edition", "edition.js"), "utf8");
  const slot = /folder: \{ index: "data\/index\.json" \}/;
  assert.match(edition, slot);
  const given = (/** @type {import("playwright").BrowserContext} */ context) =>
    context.route("**/edition/edition.js", (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: edition.replace(slot, `folder: { index: "data/index.json", open: async (work) => {
          globalThis.__work = work;
          globalThis.__changed = 0;
          work.onChange = () => globalThis.__changed++;
          const dir = await showDirectoryPicker();
          delete globalThis.showDirectoryPicker;
          delete globalThis.showOpenFilePicker;
          return dir;
        } }`),
      }),
    );
  const app = await openEditor(browser, server.origin, { expected: [], picker: false, prepare: async (context) => (await given(context), await folderPicker(context, files)) });
  try {
    const { page, errors } = app;
    // No list is awaited: the document opens by its path.
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).__work.open("data/anfaenge.xml")), true);
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent !== "Prüfe …");
    assert.equal(await validate(page), "TEI-konform");
    await page.waitForFunction(() => document.getElementById("doc-state-label")?.textContent === "Bereit zur Abnahme");
    assert.equal(await page.isHidden("#docs-folder"), true);
    await page.click("#accept");
    await page.waitForFunction(() => document.getElementById("doc-state-label")?.textContent === "Abgenommen");
    await save(page, /^Gespeichert in anfaenge\.xml/);
    assert.deepEqual(await page.evaluate(() => Object.keys(/** @type {any} */ (window).__folderWrites)), ["data/anfaenge.xml"]);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});
