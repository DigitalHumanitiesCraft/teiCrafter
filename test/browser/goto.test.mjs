// Going to a passage by its identifier (slot goTo) on the trial edition under
// test/editions/books: a citation typed in the field of the text pane puts the
// caret at the start of the text of that line, in the XML view and in the
// text view, a value the document does not hold is named, and nothing is
// written. The edition under test/editions/images, which leaves the slot
// out, shows no field.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { launch, openLetter, startServer } from "./harness.mjs";

const BOOKS = join(import.meta.dirname, "..", "editions", "books");
const IMAGES = join(import.meta.dirname, "..", "editions", "images");
const CODEX = await readFile(join(BOOKS, "data", "kodex.xml"));

/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser?.close();
});

/** The text from the caret on, as far as the end of its line of the source. @param {import("playwright").Page} page */
const atCaret = (page) =>
  page.evaluate(async () => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    const { state } = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
    const head = state.selection.main.head;
    return state.sliceDoc(head, state.doc.lineAt(head).to);
  });

/** Types into the field and presses Enter. @param {import("playwright").Page} page @param {string} typed */
async function goTo(page, typed) {
  await page.fill("#goto-input", typed);
  await page.press("#goto-input", "Enter");
}

test("a cited line is gone to in both views, and a missing one is named", async () => {
  const server = await startServer(BOOKS);
  const app = await openLetter(browser, server.origin, { bytes: CODEX, name: "kodex.xml", expected: [] });
  try {
    const { page, errors } = app;
    assert.equal(await page.isVisible("#goto-input"), true);
    assert.equal(await page.getAttribute("#goto-input", "aria-label"), "Vers aufrufen");
    // The field offers the identifiers the document holds.
    await page.focus("#goto-input");
    assert.deepEqual(await page.$$eval("#goto-list option", (options) => options.map((o) => /** @type {HTMLOptionElement} */ (o).value)), ["Anf.1.1", "Anf.1.2", "Anf.2.1", "Weg.1.1", "Weg.1.2"]);
    const before = await app.text();
    await goTo(page, "Anf 2,1");
    assert.ok((await atCaret(page)).startsWith("Mit der dritten Zeile"), await atCaret(page));
    assert.equal(await page.locator("#xml-status").innerText(), "Vers Anf.2.1, Zeile 22.");
    assert.equal(await page.evaluate(() => document.activeElement?.closest(".cm-editor") !== null), true, "the focus goes to the text");
    // An identifier typed as it stands is found as well, in the text view too.
    await page.click("#view-text");
    await page.waitForFunction(() => document.getElementById("view-text")?.getAttribute("aria-pressed") === "true");
    await goTo(page, "Weg.1.2");
    assert.ok((await atCaret(page)).startsWith("Es endet mit dieser Zeile."), await atCaret(page));
    await goTo(page, "Anf 9,9");
    assert.equal(await page.locator("#xml-status").innerText(), "Vers Anf.9.9 steht nicht im Dokument.");
    assert.equal(await app.text(), before, "going to a passage writes nothing");
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});

test("an edition without the slot shows no field", async () => {
  const server = await startServer(IMAGES);
  const app = await openLetter(browser, server.origin, { bytes: CODEX, name: "kodex.xml", expected: [] });
  try {
    assert.equal(await app.page.isHidden("#goto"), true);
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-EDT-16 the field is empty after another document is opened and offers the passages of that one, a passage without identifier by its line", { timeout: 60000 }, async () => {
  const server = await startServer(BOOKS);
  const app = await openLetter(browser, server.origin, {
    bytes: CODEX,
    name: "kodex.xml",
    expected: [],
    prepare: (context) =>
      context.route("**/edition/edition.js", async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, body: (await response.text()).replace("goTo: {", "goTo: {\n    includeUnidentified: true,") });
      }),
  });
  try {
    const { page } = app;
    await goTo(page, "Anf 2,1");
    assert.equal(await page.inputValue("#goto-input"), "Anf 2,1");
    const other = CODEX.toString("utf8").replace(' xml:id="Weg.1.2"', "");
    await page.setInputFiles("#tei-file", { name: "anderer.xml", mimeType: "application/xml", buffer: Buffer.from(other) });
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("anderer.xml"));
    assert.equal(await page.inputValue("#goto-input"), "", "an entry for the document before names nothing here");
    await page.focus("#goto-input");
    const offered = await page.$$eval("#goto-list option", (options) => options.map((o) => /** @type {HTMLOptionElement} */ (o).value));
    const line = offered.at(-1) ?? "";
    assert.match(line, /^Zeile \d+$/);
    await goTo(page, line);
    assert.ok((await atCaret(page)).startsWith("Es endet mit dieser Zeile."), await atCaret(page));
  } finally {
    await app.close();
    await server.close();
  }
});
