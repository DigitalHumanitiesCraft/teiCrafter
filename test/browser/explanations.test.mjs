// How the editor explains what it proposes or computes: the reading of a date
// says from which words it was read where some stayed unread, and an (i)
// beside the reading of a date, the search of a reference, the suggestion of
// the menu, the open spots, the check and the proposals opens a short text on
// click, Enter or touch, closed by Escape, a click elsewhere or leaving it.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { SZD } from "../serve.mjs";
import { launch, openLetter, startServer } from "./harness.mjs";
import { selectText } from "./scenario.mjs";

const LETTER = (await readFile(join(SZD, "data", "korrespondenzen", "o_szd.1207.tei.xml"), "utf8"));
const MANIFEST = ["https://gams.uni-graz.at/o:szd.1207/sdef:IIIF/getManifest"];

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

/**
 * Opens the letter with its date line replaced and opens the date dialog on a selection.
 * @param {string} dateline @param {string} selected
 */
async function dateDialog(dateline, selected) {
  const bytes = Buffer.from(LETTER.replace("London, den 30.Juni 1934.", dateline), "utf8");
  const app = await openLetter(browser, server.origin, { bytes, name: "o_szd.1207.tei.xml", expected: MANIFEST });
  await selectText(app.page, selected);
  await app.page.keyboard.press("Control+.");
  await app.page.click("#actions [data-action='date']");
  await app.page.waitForSelector("#mark-dialog[open]");
  return app;
}

test("TC-EDT-08 a date read from part of the selection keeps its proposal and says which words it was read from", async () => {
  const app = await dateDialog("London, um Pfingsten 1934.", "um Pfingsten 1934");
  try {
    assert.equal(await app.page.inputValue("#mark-when"), "1934");
    assert.equal(await app.page.locator("#mark-date-note").innerText(), "Nur „1934“ wurde als Datum erkannt. Bitte den Wert prüfen.");
  } finally {
    await app.close();
  }
});

test("TC-EDT-08 a month range with one year is proposed as a range, with no note", async () => {
  const app = await dateDialog("London, Mai bis Juli 1934.", "Mai bis Juli 1934");
  try {
    assert.equal(await app.page.inputValue("#mark-from"), "1934-05");
    assert.equal(await app.page.inputValue("#mark-to"), "1934-07");
    assert.equal(await app.page.locator("#mark-date-note").innerText(), "");
  } finally {
    await app.close();
  }
});
