// A further element beside the actions of the registry: the last entry of the
// action menu opens the dialog with a search over the elements of the schema,
// and the element is written only where the schema allows it at that place,
// which the validation worker decides before anything is written. Such a mark
// is drawn, has its card, and is changed and removed like every mark. An
// edition switches the entry off with the slot otherElements.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { SZD } from "../serve.mjs";
import { launch, openLetter, startServer } from "./harness.mjs";
import { editorText, selectText } from "./scenario.mjs";

const LETTER = await readFile(join(SZD, "data", "korrespondenzen", "o_szd.1207.tei.xml"));
const TEXT = LETTER.toString("utf8");
const options = { bytes: LETTER, name: "o_szd.1207.tei.xml", expected: ["https://gams.uni-graz.at/o:szd.1207/sdef:IIIF/getManifest"] };

/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;
/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  server = await startServer();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/** Opens the dialog for another element on the salutation of the letter in the text view and chooses an element. @param {import("playwright").Page} page @param {string} element */
async function choose(page, element) {
  await page.click("#view-text");
  await page.waitForSelector(".cm-content .tv-block-start, .cm-content");
  await selectText(page, "Liebe Frau Meingast!");
  await page.keyboard.press("Control+.");
  await page.click("#actions [data-other]");
  await page.fill("#mark-element-query", element);
  await page.locator(`#mark-element-results .result[data-id="${element}"]`).click();
}

test("Further element: <salute> inside a paragraph is refused before anything is written, naming the paragraph and places where TEI allows it", async () => {
  const app = await openLetter(browser, server.origin, options);
  try {
    const { page } = app;
    await choose(page, "salute");
    await page.click("#mark-apply");
    await page.waitForFunction(() => document.getElementById("mark-status")?.dataset.state === "error", null, { timeout: 90000 });
    const said = await page.locator("#mark-status").innerText();
    assert.match(said, /TEI erlaubt <salute> an dieser Stelle nicht, hier in <p>\./);
    assert.match(said, /<closer>/);
    assert.ok(await page.locator("#mark-dialog").evaluate((d) => /** @type {HTMLDialogElement} */ (d).open), "the dialog stays open");
    assert.equal(await editorText(page), TEXT, "nothing is written");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("Further element: <seg type=\"salutation\"> is written as one undo step, drawn as a mark, and its card changes and removes it", async () => {
  const app = await openLetter(browser, server.origin, options);
  try {
    const { page } = app;
    await choose(page, "seg");
    await page.selectOption("#mark-attribute", "type");
    await page.fill("#mark-type", "salutation");
    await page.click("#mark-apply");
    await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById("mark-dialog")).open), null, { timeout: 90000 });
    const marked = TEXT.replace("Liebe Frau Meingast!", '<seg type="salutation">Liebe Frau Meingast!</seg>');
    assert.equal(await editorText(page), marked);
    // Drawn as a mark of its own and opened by its card.
    const seg = page.locator(".cm-content .tv-mark.tv-other.tv-el-seg");
    assert.equal(await seg.count(), 1);
    await seg.hover();
    await page.waitForSelector("#mark-card:not([hidden])");
    assert.equal(await page.locator("#mark-card-title").innerText(), "seg");
    assert.ok(await page.isVisible("#mark-card-change"));
    // Change: the dialog shows the attribute it has, and a new value is written into the tag.
    await page.click("#mark-card-change");
    assert.equal(await page.inputValue("#mark-type"), "salutation");
    await page.fill("#mark-type", "greeting");
    await page.click("#mark-apply");
    assert.equal(await editorText(page), TEXT.replace("Liebe Frau Meingast!", '<seg type="greeting">Liebe Frau Meingast!</seg>'));
    // Remove: both tags go in one step.
    await seg.hover();
    await page.waitForSelector("#mark-card:not([hidden])");
    await page.click("#mark-card-remove");
    assert.equal(await editorText(page), TEXT);
    // Undo brings back the changed mark, then the first one, then the text as it was.
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), marked);
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), TEXT);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("Further element: when the schema check does not answer in time, the dialog says so and writes only on the person's choice", async () => {
  const app = await openLetter(browser, server.origin, { ...options, limits: { validation: 5 } });
  try {
    const { page } = app;
    await choose(page, "seg");
    await page.click("#mark-apply");
    await page.waitForFunction(() => document.getElementById("mark-status")?.dataset.state === "error", null, { timeout: 30000 });
    assert.match(await page.locator("#mark-status").innerText(), /nicht innerhalb von .* geantwortet.*nicht geprüft/s);
    assert.equal(await page.locator("#mark-apply").innerText(), "Ohne Prüfung schreiben");
    assert.equal(await editorText(page), TEXT);
    await page.click("#mark-apply");
    await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById("mark-dialog")).open));
    assert.equal(await editorText(page), TEXT.replace("Liebe Frau Meingast!", "<seg>Liebe Frau Meingast!</seg>"));
  } finally {
    await app.close();
  }
});

test("Further element: an edition that sets otherElements to false offers no such entry", async () => {
  const app = await openLetter(browser, server.origin, {
    ...options,
    prepare: (context) =>
      context.route(`${server.origin}/edition/edition.js`, (route) =>
        route.fulfill({ status: 200, contentType: "text/javascript", body: 'import e from "./edition.js?own";\nexport default { ...e, otherElements: false };\n' }),
      ),
  });
  try {
    const { page } = app;
    await selectText(page, "Liebe Frau Meingast!");
    await page.keyboard.press("Control+.");
    await page.waitForSelector("#actions:not([hidden])");
    assert.equal(await page.locator("#actions [data-other]").count(), 0);
    assert.ok((await page.locator("#actions-items button").count()) > 0, "the actions of the registry stay");
  } finally {
    await app.close();
  }
});
