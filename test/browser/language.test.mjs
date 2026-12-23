// The language of the interface (edition slots language and labels): without
// the slot the editor speaks English, with "de" German, also in the texts a
// worker writes, a text the edition overrides shows as the edition wrote it,
// and an unknown language refuses the edition in English.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { launch, openEditor, openLetter, startServer } from "./harness.mjs";
import { validate } from "./scenario.mjs";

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

const SZD = readFileSync(new URL("../editions/szd/edition/edition.js", import.meta.url), "utf8");

/**
 * Serves the SZD edition with its slot language replaced by `slots`, the text of further slots, or without it.
 * @param {string} slots
 */
const edition = (slots) => (/** @type {import("playwright").BrowserContext} */ context) =>
  context.route(`${server.origin}/edition/edition.js`, (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: SZD.replace(/ {2}language: "de",\n/, slots) }));

/** What a person reads and hears of the language: a check the worker answers, the page language, a button, a shortcut and an accessible name. @param {import("playwright").Page} page */
const spoken = async (page) => ({
  valid: await validate(page),
  lang: await page.evaluate(() => document.documentElement.lang),
  view: (await page.locator("#view-text").textContent())?.trim(),
  key: await page.getAttribute("#tei-save", "data-key"),
  actions: (await page.locator("#actions-button").textContent())?.trim(),
});

test("without the slot language the editor speaks English, also in a check a worker answers", async () => {
  const app = await openLetter(browser, server.origin, { prepare: edition("") });
  try {
    assert.deepEqual(await spoken(app.page), { valid: "TEI conformant", lang: "en", view: "Text", key: "Ctrl+S", actions: "Annotation actions" });
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("with the slot language de the editor speaks German, and a text in the slot labels replaces its text of the core", async () => {
  const app = await openLetter(browser, server.origin, { prepare: edition('  language: "de",\n  labels: { "view.text": "Lesetext" },\n') });
  try {
    assert.deepEqual(await spoken(app.page), { valid: "TEI-konform", lang: "de", view: "Lesetext", key: "Strg+S", actions: "Annotationsaktionen" });
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("an unknown language refuses the edition, in English, with the slot and the languages there are", async () => {
  const app = await openEditor(browser, server.origin, { prepare: edition('  language: "fr",\n'), expected: [] });
  try {
    const { page } = app;
    await page.waitForSelector(".edition-problems");
    const shown = await page.locator(".edition-problems").innerText();
    assert.match(shown, /language/);
    assert.match(shown, /Expected is en or de\./);
    assert.equal(await page.evaluate(() => document.documentElement.lang), "en");
    assert.equal(await page.locator("#check-button").count(), 0, "the editor does not start");
  } finally {
    await app.close();
  }
});
