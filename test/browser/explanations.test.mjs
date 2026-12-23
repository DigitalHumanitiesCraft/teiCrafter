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
import { launch, openLetter, press, startServer } from "./harness.mjs";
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

test("TC-EDT-08 without a document date a day named alone takes month and year from the nearest date before it with @when, and the dialog names that date", async () => {
  const undated = LETTER.replace("vom 30. Juni 1934", "o. D.").replace("London, den 30.Juni 1934.", 'London, den <date when="1934-06-30">30.Juni 1934</date>, und am 12.');
  for (const [selected, day] of [["12", "12"], ["the 12th", "12"]]) {
    const bytes = Buffer.from(undated.replace("am 12.", `am ${selected}`), "utf8");
    const app = await openLetter(browser, server.origin, { bytes, name: "o_szd.1207.tei.xml", expected: MANIFEST });
    try {
      await selectText(app.page, `am ${selected}`, 3, selected.length);
      await app.page.keyboard.press("Control+.");
      await app.page.click("#actions [data-action='date']");
      await app.page.waitForSelector("#mark-dialog[open]");
      assert.equal(await app.page.inputValue("#mark-when"), `1934-06-${day}`, selected);
      assert.equal(await app.page.locator("#mark-date-note").innerText(), "Monat und Jahr stammen vom vorangehenden Datum „30.Juni 1934“ (1934-06-30). Bitte den Wert prüfen.", selected);
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  }
});

/** The open explanation text, or null. @param {import("playwright").Page} page */
const openText = (page) => page.evaluate(() => document.querySelector(".explain-text:popover-open")?.textContent ?? null);

test("TC-EXP-01 the (i) beside the date opens on Enter inside the dialog, closes on Escape without closing the dialog, and says from which rules the proposal comes", async () => {
  const app = await dateDialog("London, den 30.Juni 1934.", "30.Juni 1934");
  try {
    const { page } = app;
    const button = page.locator("#mark-dialog .explain-button").first();
    assert.equal(await button.getAttribute("aria-label"), "So kommt das zustande: Datum");
    await button.focus();
    await page.keyboard.press("Enter");
    const text = await openText(page);
    assert.match(String(text), /deutsche, englische und französische/);
    assert.match(String(text), /Datum des Dokuments ergänzt, und die Sicherheit steht dann auf „low“/, "SZD completes from the document date and records certainty");
    await page.keyboard.press("Escape");
    assert.equal(await openText(page), null);
    assert.ok(await page.locator("#mark-dialog").evaluate((d) => /** @type {HTMLDialogElement} */ (d).open), "Escape closed only the text");
    // A click elsewhere closes it too.
    await button.click();
    assert.notEqual(await openText(page), null);
    await page.locator("#mark-dialog h2").first().click();
    assert.equal(await openText(page), null);
  } finally {
    await app.close();
  }
});

test("TC-EXP-02 the register and authority search explains itself with the texts of the edition", async () => {
  const bytes = Buffer.from(LETTER, "utf8");
  const app = await openLetter(browser, server.origin, { bytes, name: "o_szd.1207.tei.xml", expected: MANIFEST });
  try {
    const { page } = app;
    await selectText(page, "Meingast");
    await page.keyboard.press("Control+.");
    await page.click("#actions [data-action='person']");
    await page.locator("#mark-dialog .explain-button").first().click();
    const text = String(await openText(page));
    assert.match(text, /SZD-Personenindex/);
    assert.match(text, /lobid\.org/);
  } finally {
    await app.close();
  }
});

test("TC-EXP-03 at 360 px the open spots, the check and the menu suggestion explain themselves inside the window, and the suggestion's (i) shows only with a suggestion", async () => {
  const bytes = Buffer.from(LETTER, "utf8");
  const app = await openLetter(browser, server.origin, { bytes, name: "o_szd.1207.tei.xml", expected: MANIFEST, device: { viewport: { width: 360, height: 740 } } });
  try {
    const { page } = app;
    const inside = () =>
      page.evaluate(() => {
        const r = /** @type {HTMLElement} */ (document.querySelector(".explain-text:popover-open")).getBoundingClientRect();
        return r.left >= 0 && r.right <= document.documentElement.clientWidth && r.top >= 0 && r.bottom <= window.innerHeight;
      });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "no width jump");
    await press(page, "button[aria-label='So kommt das zustande: offene Stellen']");
    assert.match(String(await openText(page)), /Regeln der Edition/);
    assert.ok(await inside());
    await page.keyboard.press("Escape");
    // The first Escape closed the text alone, so the menu still shows the other one.
    await page.click("button[aria-label='So kommt das zustande: Prüfen']");
    assert.match(String(await openText(page)), /dem TEI-Schema TEI All \(P5 4\.11\.0\) folgt, das fast alles erlaubt/);
    assert.ok(await inside());
    await page.keyboard.press("Escape");
    // No suggestion on a plain word: the (i) of the menu stays hidden.
    await selectText(page, "schulde");
    await page.keyboard.press("Control+.");
    await page.waitForSelector("#actions:not([hidden])");
    assert.ok(await page.locator("#actions-items .explain").isHidden());
    await page.keyboard.press("Escape");
    // A name is suggested as a person, and the (i) beside the menu opens the text.
    await selectText(page, "Meingast");
    await page.keyboard.press("Control+.");
    await page.waitForSelector("#actions-items [data-suggested]");
    await page.locator("#actions-items .explain-button").click();
    assert.match(String(await openText(page)), /kein Sprachmodell/);
    assert.ok(await inside());
    // Escape closes the text and leaves the menu open, the second one the menu.
    await page.keyboard.press("Escape");
    assert.equal(await openText(page), null);
    assert.ok(await page.isVisible("#actions"));
    await page.keyboard.press("Escape");
    assert.ok(await page.isHidden("#actions"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the action menu leaves the selected words free, also when the suggestion adds a row to a menu above them, and the tooltip shows the letter of the action", async () => {
  const bytes = Buffer.from(LETTER, "utf8");
  for (const viewport of [{ width: 1280, height: 800 }, { width: 360, height: 740 }]) {
    const app = await openLetter(browser, server.origin, { bytes, name: "o_szd.1207.tei.xml", expected: MANIFEST, device: { viewport } });
    const { page } = app;
    try {
      // A selection low in the editor leaves no room below, so the menu stands above it.
      await page.evaluate(async () => {
        const { EditorView } = await import(new URL("core/vendor/codemirror/codemirror.js", location.href).href);
        const view = EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor")));
        const at = view.state.doc.toString().indexOf("Meingast", view.state.doc.toString().indexOf("<body"));
        view.dispatch({ selection: { anchor: at, head: at + 8 }, effects: EditorView.scrollIntoView(at, { y: "end", yMargin: 4 }) });
        view.focus();
      });
      await page.waitForTimeout(300);
      await page.keyboard.press("Control+.");
      await page.waitForSelector("#actions-items [data-suggested]");
      // An arrow key makes the focus visible, and the tooltip follows it.
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction(() => document.querySelector("#tooltip:popover-open kbd")?.textContent);
      const seen = await page.evaluate(async () => {
        const { EditorView } = await import(new URL("core/vendor/codemirror/codemirror.js", location.href).href);
        const view = EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor")));
        const at = view.coordsAtPos(view.state.selection.main.from);
        const menu = /** @type {HTMLElement} */ (document.querySelector("#actions")).getBoundingClientRect();
        const key = /** @type {HTMLElement} */ (document.querySelector("#tooltip kbd"));
        const style = getComputedStyle(key);
        return { free: menu.bottom <= at.top || menu.top >= at.bottom, menu: [menu.top, menu.bottom], at: [at.top, at.bottom], key: key.textContent, same: style.color === style.backgroundColor };
      });
      assert.ok(seen.free, `the menu covers the selection: ${JSON.stringify(seen)}`);
      assert.ok(seen.key);
      assert.equal(seen.same, false, "the letter has the colour of its ground");
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  }
});
