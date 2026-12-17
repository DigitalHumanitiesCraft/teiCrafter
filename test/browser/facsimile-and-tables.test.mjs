// TC-FAC-01, TC-FAC-02 and TC-EDT-05 in the page: a document that names its
// page images in its own facsimile shows them beside a document of the list
// and from a folder the person opens for a file of the computer, says which
// page has no image and why, and its tables show in the text view as rows
// of cells that no edit crosses. The edition fills nothing but its name.

import assert from "node:assert/strict";
import { mkdtemp, mkdir, copyFile, readFile, writeFile } from "node:fs/promises";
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
    // A file of the folder that is there but is no image is named as such, not as an address that is missing.
    const broken = await mkdtemp(join(tmpdir(), "tc-images-"));
    await mkdir(join(broken, "bilder"));
    await copyFile(join(IMAGES, "seite-1.jpg"), join(broken, "bilder", "seite-1.jpg"));
    await writeFile(join(broken, "bilder", "seite-2.jpg"), "kein Bild");
    await page.setInputFiles("#image-folder", join(broken, "bilder"));
    await viewerNamed(page, /Seite 1, Bild seite-1\.jpg/);
    await page.click("#page-next");
    await page.waitForFunction(() => /^Seite 2: Die Datei bilder\/seite-2\.jpg im geöffneten Ordner ließ sich nicht als Bild lesen\./.test(document.getElementById("iiif-status")?.textContent ?? ""), null, { timeout: 10000 });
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
    // Beside a cell written as an empty element the refusal names that element, not a border between cells.
    await caretAt(page, "<cell/>");
    await page.keyboard.type("Q");
    assert.match(/** @type {string} */ (await page.textContent("#xml-status")), /Diese leere Zelle steht als leeres Element <cell\/> im Quelltext/);
    assert.equal(await app.text(), HEFT.toString("utf8").replace("Holz für", "BrennHolz für"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-05 a selection over two cells, made with the pointer or the keyboard, in the text and the XML view, says why it cannot be marked and that each cell is marked on its own", { timeout: 60000 }, async () => {
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/heft.tei.xml", expected: [] });
  const { page } = app;
  const said = /Die Auswahl reicht über mehrere Tabellenzellen, und eine Auszeichnung steht immer ganz in einer Zelle\. Bitte jede Zelle für sich markieren und auszeichnen\./;
  /** Drags the pointer from the start of `a` to the end of `b`, as a person selects. @param {string} a @param {string} b */
  const drag = async (a, b) => {
    const [from, to] = await page.evaluate(async ([x, y]) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const text = view.state.doc.toString();
      const start = text.indexOf(x);
      const end = text.indexOf(y, start) + y.length;
      return [view.coordsAtPos(start), view.coordsAtPos(end)];
    }, [a, b]);
    await page.mouse.move(from.left + 1, (from.top + from.bottom) / 2);
    await page.mouse.down();
    await page.mouse.move(to.left - 1, (to.top + to.bottom) / 2, { steps: 4 });
    await page.mouse.up();
  };
  try {
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt");
    for (const view of ["#view-text", "#view-xml"]) {
      await page.click(view);
      await page.evaluate(() => { const s = document.getElementById("xml-status"); if (s) s.textContent = ""; });
      await drag("Ofen", "12");
      await page.waitForFunction((source) => new RegExp(source).test(document.getElementById("xml-status")?.textContent ?? ""), said.source, { timeout: 5000 });
      assert.ok(await page.locator("#actions").isHidden(), `${view}: the menu stays closed after the pointer`);
      await page.evaluate(() => { const s = document.getElementById("xml-status"); if (s) s.textContent = ""; });
      await page.keyboard.press("Control+.");
      await page.waitForFunction((source) => new RegExp(source).test(document.getElementById("xml-status")?.textContent ?? ""), said.source, { timeout: 5000 });
      await page.keyboard.press("Escape");
    }
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

/** The test document with other text, served under data/ as `name`. @param {string} name @param {(text: string) => string} change */
const servedAs = (name, change) => async (/** @type {import("playwright").BrowserContext} */ context) => {
  await context.route(`${server.origin}/data/${name}`, (route) => route.fulfill({ status: 200, contentType: "application/xml", body: change(HEFT.toString("utf8")) }));
};

test("TC-FAC-02 a page label of the document that is not the position of the page names both, and the short form counts positions", { timeout: 60000 }, async () => {
  const shifted = servedAs("versatz.tei.xml", (t) => t.replace('n="3"', 'n="5"').replace('n="2"', 'n="4"').replace('n="1"', 'n="3"'));
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/versatz.tei.xml", expected: [], prepare: shifted });
  const { page } = app;
  try {
    await viewerNamed(page, /Seite 3, Bild seite-1\.jpg/);
    assert.deepEqual([await page.textContent("#page-label .page-long"), await page.textContent("#page-label .page-short")], ["Seite 3 (1 von 3)", "1/3"]);
    await page.click("#page-next");
    await viewerNamed(page, /Seite 4, Bild seite-2\.jpg/);
    assert.deepEqual([await page.textContent("#page-label .page-long"), await page.textContent("#page-label .page-short")], ["Seite 4 (2 von 3)", "2/3"]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FAC-01 the first image that fails once is asked for once more by itself and shows without a message", { timeout: 60000 }, async () => {
  let asked = 0;
  const flaky = async (/** @type {import("playwright").BrowserContext} */ context) => {
    await context.route(`${server.origin}/data/bilder/seite-1.jpg`, (route) => (asked++ ? route.continue() : route.fulfill({ status: 503, body: "" })));
  };
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/heft.tei.xml", expected: [], prepare: flaky });
  const { page } = app;
  try {
    for (let waited = 0; asked < 2 && waited < 15000; waited += 100) await page.waitForTimeout(100);
    assert.equal(asked, 2, "the image was asked for a second time");
    // The failure blanked the viewer; the second answer opens the image again.
    await page.waitForFunction(() => !document.getElementById("viewer")?.hasAttribute("data-blank"), null, { timeout: 15000 });
    await viewerNamed(page, /Seite 1, Bild seite-1\.jpg/);
    assert.equal(await facsStatus(page), "");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FAC-02 while the document is not well-formed the facsimile says when its images come, and they come once it is repaired", { timeout: 60000 }, async () => {
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/kaputt.tei.xml", expected: [], prepare: servedAs("kaputt.tei.xml", (t) => t.replace("</table>", "</tabel>")) });
  const { page } = app;
  try {
    await page.waitForFunction(() => document.getElementById("iiif-status")?.textContent === "Das Faksimile erscheint, sobald die Prüfung das Dokument als wohlgeformt bestätigt.", null, { timeout: 15000 });
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const at = view.state.sliceDoc().indexOf("</tabel>");
      view.dispatch({ changes: { from: at, to: at + "</tabel>".length, insert: "</table>" } });
    });
    await viewerNamed(page, /Seite 1, Bild seite-1\.jpg/);
    assert.equal(await facsStatus(page), "", "the sentence goes once the images stand");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("at 360 px and 200 percent zoom the facsimile bar stays on the screen, and without a document no lone switcher stands beside the wordmark", { timeout: 60000 }, async () => {
  const device = { viewport: { width: 180, height: 370 }, deviceScaleFactor: 2 };
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/heft.tei.xml", expected: [], device });
  const { page } = app;
  try {
    await viewerNamed(page, /Seite 1, Bild seite-1\.jpg/);
    const right = await page.evaluate(() => Math.max(...[...document.querySelectorAll(".facs-bar button")].filter((b) => /** @type {HTMLElement} */ (b).checkVisibility()).map((b) => b.getBoundingClientRect().right)));
    assert.ok(right <= (await page.evaluate(() => document.documentElement.clientWidth)), `a button of the facsimile bar ends at ${right}`);
    await page.goto(`${server.origin}/`);
    await page.waitForSelector("#start-open");
    // The name of the editor repeats the wordmark beside it and is only read out, so its switch shows no arrow alone; the start page offers the list.
    const title = await page.evaluate(() => ({ button: document.getElementById("docs-button")?.getBoundingClientRect().width ?? 0, text: document.getElementById("doc-title")?.getBoundingClientRect().width ?? 0 }));
    assert.ok(title.text <= 1 && title.button <= 1, JSON.stringify(title));
    assert.equal((await page.locator("#docs-button").innerText()).trim(), "teiCrafter");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
