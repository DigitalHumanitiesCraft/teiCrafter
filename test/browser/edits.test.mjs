// Wrapping and unwrapping write their tags as point changes and leave every
// character between them as it is (TC-FID-06). The letter is opened with one
// line ending that deviates from the rest of the file, inside the selection,
// and the case compares the saved bytes.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { launch, LETTER, openLetter, press, sameWrites, save, startServer } from "./harness.mjs";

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

const utf8 = (/** @type {string} */ s) => Buffer.from(s, "utf8");
// The file uses LF; this one line ends in CRLF.
const MIXED = LETTER.toString("utf8").replace("mit dem Conte\n", "mit dem Conte\r\n");
assert.notEqual(MIXED, LETTER.toString("utf8"));

/**
 * Selects from the start of the line that ends in CRLF to the end of the next
 * line by keyboard and returns the selection in document positions, which in
 * a file with LF as separator are offsets of its text.
 * @param {import("playwright").Page} page
 */
async function selectAcrossTheDeviatingLineEnd(page) {
  // Without wrapping, a line of the file is one line on screen for the arrow keys.
  await press(page, "#wrap-toggle");
  const line = page.locator(".cm-line", { hasText: "Vor allem erinnere ich daran" }).first();
  await line.scrollIntoViewIfNeeded();
  await line.click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+End");
  return page.evaluate(async () => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    const { from, to } = EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))).state.selection.main;
    return { from, to };
  });
}

/** The file with an element written around [from, to), every character between left as it was. */
const wrapped = (/** @type {string} */ text, /** @type {number} */ from, /** @type {number} */ to, /** @type {string} */ open, /** @type {string} */ close) =>
  text.slice(0, from) + open + text.slice(from, to) + close + text.slice(to);

test("TC-FID-06 wrapping a selection from the action menu keeps a deviating line ending inside it", async () => {
  const app = await openLetter(browser, server.origin, { bytes: utf8(MIXED) });
  try {
    const { from, to } = await selectAcrossTheDeviatingLineEnd(app.page);
    assert.ok(MIXED.slice(from, to).includes("Conte\r\n"), "the selection does not hold the deviating line ending");
    await app.page.keyboard.press("Control+.");
    await app.page.waitForSelector("#actions:not([hidden])");
    await app.page.keyboard.press("s");
    await save(app.page, /Gespeichert in/);
    sameWrites(await app.writes(), [utf8(wrapped(MIXED, from, to, "<del>", "</del>"))]);
    assert.deepEqual(app.unexpected(), []);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-06 wrapping a selection through the person dialog keeps a deviating line ending inside it", async () => {
  const app = await openLetter(browser, server.origin, { bytes: utf8(MIXED) });
  try {
    const { from, to } = await selectAcrossTheDeviatingLineEnd(app.page);
    await app.page.keyboard.press("Control+.");
    await app.page.waitForSelector("#actions:not([hidden])");
    await app.page.keyboard.press("p");
    await app.page.waitForSelector("#mark-dialog[open]");
    await app.page.click("#mark-unlinked");
    await save(app.page, /Gespeichert in/);
    sameWrites(await app.writes(), [utf8(wrapped(MIXED, from, to, "<persName>", "</persName>"))]);
    assert.deepEqual(app.unexpected(), []);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-06 unwrapping a mark in the text view deletes its two tags and keeps a deviating line ending inside it", async () => {
  const marked = MIXED.replace("mit dem Conte\r\n", "mit dem <del>Conte\r\n").replace("<lb/>di Savoia", "<lb/>di Savoia</del>");
  const app = await openLetter(browser, server.origin, { bytes: utf8(marked) });
  try {
    await app.page.click("#view-text");
    const mark = app.page.locator(".tv-el-del").first();
    await mark.scrollIntoViewIfNeeded();
    await mark.hover();
    await app.page.waitForSelector("#mark-card:not([hidden])");
    await app.page.click("#mark-card-remove");
    await save(app.page, /Gespeichert in/);
    sameWrites(await app.writes(), [utf8(MIXED)]);
    assert.deepEqual(app.unexpected(), []);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
