// TC-FAC-01, TC-FAC-02 and TC-EDT-05 in the page: a document that names its
// page images in its own facsimile shows them beside a document of the list
// and from a folder the person opens for a file of the computer, says which
// page has no image and why, and its tables show in the text view as rows
// of cells that no edit crosses. The edition fills nothing but its name.

import assert from "node:assert/strict";
import { mkdtemp, mkdir, copyFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { launch, openEditor, openLetter, startServer } from "./harness.mjs";

const EDITION = join(import.meta.dirname, "..", "editions", "images");
const HEFT = await readFile(join(EDITION, "data", "heft.tei.xml"));
const IMAGES = join(EDITION, "data", "bilder");

/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;
/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  server = await startServer(EDITION);
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/** @param {import("playwright").Page} page @param {RegExp} name */
const viewerNamed = (page, name) => page.waitForFunction((source) => new RegExp(source).test(document.getElementById("viewer")?.getAttribute("aria-label") ?? ""), name.source, { timeout: 10000 });
const facsStatus = (/** @type {import("playwright").Page} */ page) => page.textContent("#iiif-status");

/** Puts the caret at the first occurrence of `text` in the document. @param {import("playwright").Page} page @param {string} text */
const caretAt = (page, text) =>
  page.evaluate(async (needle) => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
    const at = view.state.sliceDoc().indexOf(needle);
    view.dispatch({ selection: { anchor: at } });
    view.focus();
  }, text);

test("TC-FAC-02 a document of the list shows the images it names beside itself: the caret and the buttons turn the pages, and a missing image is said for its page", { timeout: 60000 }, async () => {
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/heft.tei.xml", expected: [] });
  const { page } = app;
  /** @type {string[]} */
  const images = [];
  page.on("response", (r) => {
    if (r.url().includes("/data/bilder/")) images.push(`${r.status()} ${r.url().slice(server.origin.length)}`);
  });
  try {
    await viewerNamed(page, /Seite 1, Bild seite-1\.jpg/);
    assert.equal(await page.textContent("#page-label .page-long"), "Seite 1 von 3");
    assert.ok(await page.isHidden("#iiif-form"), "the field for another facsimile stays closed");
    assert.ok(await page.isHidden("#image-folder-open"), "a document of the list needs no folder");
    await caretAt(page, "Übertrag");
    await viewerNamed(page, /Seite 2, Bild seite-2\.jpg/);
    await page.click("#page-next");
    await viewerNamed(page, /Seite 3/);
    await page.waitForFunction(() => /Seite 3: Das Bild bilder\/seite-3\.jpg ließ sich nicht laden/.test(document.getElementById("iiif-status")?.textContent ?? ""), null, { timeout: 10000 });
    await page.click("#page-prev");
    await viewerNamed(page, /Seite 2, Bild seite-2\.jpg/);
    assert.equal(await facsStatus(page), "", "a page whose image loads says nothing");
    assert.deepEqual(images.sort(), ["200 /data/bilder/seite-1.jpg", "200 /data/bilder/seite-2.jpg", "404 /data/bilder/seite-3.jpg"]);
    // Text and annotation stay usable beside a missing image.
    await caretAt(page, "Summe");
    await page.keyboard.type("Die ");
    assert.match(/** @type {string} */ (await app.text()), /<p>Die Summe des Monats<\/p>/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FAC-02 a file of the computer shows its images from the folder the person opens, by the longest ending of the path, and says when one is missing or ambiguous", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, server.origin, { bytes: HEFT, name: "heft.tei.xml", expected: [] });
  const { page } = app;
  try {
    await page.waitForSelector("#image-folder-open", { state: "visible" });
    await page.waitForFunction(() => /Bildordner öffnen/.test(document.getElementById("iiif-status")?.textContent ?? ""));
    assert.match(/** @type {string} */ (await page.getAttribute("#viewer", "aria-label")), /Seite 1, ohne Bild/);
    // The folder chosen is bilder itself, so the path bilder/seite-1.jpg ends in it.
    await page.setInputFiles("#image-folder", IMAGES);
    await viewerNamed(page, /Seite 1, Bild seite-1\.jpg/);
    assert.equal(await facsStatus(page), "1 von 3 Seiten ohne Bild. Die Seite selbst nennt den Grund.");
    await page.click("#page-next");
    await viewerNamed(page, /Seite 2, Bild seite-2\.jpg/);
    await page.click("#page-next");
    assert.equal(await facsStatus(page), "Seite 3: Das Bild bilder/seite-3.jpg liegt nicht im geöffneten Ordner bilder.");
    // Two files with the same ending of the path are named and neither is shown.
    const root = await mkdtemp(join(tmpdir(), "tc-images-"));
    for (const dir of ["a", "b"]) {
      await mkdir(join(root, "scans", dir, "bilder"), { recursive: true });
      await copyFile(join(IMAGES, "seite-1.jpg"), join(root, "scans", dir, "bilder", "seite-1.jpg"));
    }
    await page.setInputFiles("#image-folder", join(root, "scans"));
    await page.click("#page-prev");
    await page.click("#page-prev");
    await viewerNamed(page, /Seite 1, ohne Bild/);
    assert.equal(await facsStatus(page), "Seite 1: Das Bild bilder/seite-1.jpg ist nicht eindeutig, es passt auf scans/a/bilder/seite-1.jpg, scans/b/bilder/seite-1.jpg. Ein längerer Pfad in @url entscheidet.");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-05 in the text view each row is a line, its cells stand apart by a border, empty cells are seen, and typing goes into a cell but not across its border", { timeout: 60000 }, async () => {
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/heft.tei.xml", expected: [] });
  const { page } = app;
  try {
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt");
    await page.click("#view-text");
    await page.waitForSelector(".cm-textview .tv-cell");
    assert.equal(await page.locator(".cm-textview .tv-cell").count(), 6);
    assert.equal(await page.locator(".cm-textview .tv-cell-empty").count(), 2);
    // The border is a box with a background colour and no visible glyph, which would show coloured fringes at a pixel ratio of 1.
    const border = await page.locator(".cm-textview .tv-cell").first().evaluate((el) => {
      const style = getComputedStyle(el);
      return { glyph: style.color, fill: style.backgroundColor, width: el.getBoundingClientRect().width };
    });
    assert.deepEqual([border.glyph, border.fill !== "rgba(0, 0, 0, 0)", border.width], ["rgba(0, 0, 0, 0)", true, 1], JSON.stringify(border));
    const row = await page.locator(".cm-line", { hasText: "Holz für den Ofen" }).innerText();
    assert.equal(row.trim(), "3. Mai│Holz für den Ofen│12");
    await caretAt(page, "Holz");
    await page.keyboard.press("Backspace");
    assert.match(/** @type {string} */ (await page.textContent("#xml-status")), /Hier grenzen zwei Zellen einer Tabellenzeile aneinander/);
    assert.equal(await app.text(), HEFT.toString("utf8"));
    await page.keyboard.type("Brenn");
    assert.equal(await app.text(), HEFT.toString("utf8").replace("Holz für", "BrennHolz für"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
