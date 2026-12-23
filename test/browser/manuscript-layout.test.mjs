// The manuscript layout of the text view in a trial edition of a codex in
// columns: line numbers in the margin that restart at every page and column
// break, the label of a header line, column dividers and place labels from
// attributes; none of it in the flowing layout or in an edition without the
// keys. Typing at the start of a numbered line writes before its text.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { launch, openLetter, press, startServer } from "./harness.mjs";
import { caretAt } from "./scenario.mjs";

const EDITION = join(import.meta.dirname, "..", "editions", "manuscript");
const KODEX = await readFile(join(EDITION, "data", "kodex.tei.xml"));

/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;
/** @type {Awaited<ReturnType<typeof startServer>>} */
let szd;
/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  server = await startServer(EDITION);
  szd = await startServer();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await szd?.close();
  await server?.close();
});

/** Each margin label with the text of its drawn line, and whether it stands left of that text on the same row. @param {import("playwright").Page} page */
const margin = (page) =>
  page.$$eval(".cm-textview .tv-line", (els) =>
    els.map((el) => {
      const line = /** @type {HTMLElement} */ (el.closest(".cm-line"));
      const number = el.getBoundingClientRect();
      const row = line.getBoundingClientRect();
      const text = (line.textContent ?? "").slice((el.textContent ?? "").length).trim();
      return { label: el.textContent, text, left: number.right <= row.left + 1 && number.left >= 0, row: number.top >= row.top - 1 && number.top < row.top + 24 };
    }),
  );

test("the lines layout numbers the manuscript lines in the margin, labels the header line and names pages and columns as places", async () => {
  const app = await openLetter(browser, server.origin, { bytes: KODEX, name: "kodex.tei.xml", expected: [] });
  try {
    const { page } = app;
    await page.click("#view-text");
    await page.waitForSelector(".cm-textview-numbered .tv-line");
    const lines = await margin(page);
    assert.deepEqual(
      lines.map((l) => `${l.label}|${l.text}`),
      [
        "Kopfzeile|VORREDE",
        "1|Hier hebt die erste Zeile an",
        "2|und hier steht die zweite",
        "3|bis zum Ende der Spalte",
        "1|wo die zweite Spalte beginnt",
        "2|und neu gezählt wird.",
        "1|Auf der Rückseite zählt",
        "2|es wieder von eins.",
      ],
    );
    assert.ok(lines.every((l) => l.left && l.row), JSON.stringify(lines));
    assert.deepEqual(await page.$$eval(".cm-textview .tv-page, .cm-textview .tv-column", (els) => els.map((el) => el.textContent)), ["fol. 1r", "fol. 1r a", "fol. 1r b", "fol. 1v", "fol. 1v a"]);
    assert.equal(await page.getAttribute(".tv-line", "aria-hidden"), "true");

    // A click on the start of a numbered line and a typed letter write before its text, not into the number.
    const target = page.locator(".cm-line", { hasText: "und hier steht die zweite" });
    const box = /** @type {{ x: number, y: number, height: number }} */ (await target.boundingBox());
    await page.mouse.click(box.x + 1, box.y + box.height / 2);
    await page.keyboard.type("X");
    assert.ok((await app.text()).includes("<lb/>Xund hier steht die zweite"));
    assert.ok((await margin(page)).some((l) => l.label === "2" && l.text === "Xund hier steht die zweite"));

    // The flowing layout draws no numbers and keeps the dividers.
    await press(page, "#layout-flow");
    await page.waitForSelector(".cm-textview-flow");
    assert.equal(await page.locator(".cm-textview .tv-line").count(), 0);
    assert.equal(await page.locator(".cm-textview-numbered").count(), 0);
    assert.equal(await page.locator(".cm-textview .tv-column").count(), 3);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("an edition without the keys draws the text view without numbers and column labels", async () => {
  const app = await openLetter(browser, szd.origin);
  try {
    const { page } = app;
    await page.click("#view-text");
    await page.waitForSelector(".cm-textview-lines .tv-page");
    assert.equal(await page.locator(".cm-textview .tv-line, .cm-textview .tv-column, .cm-textview-numbered").count(), 0);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-18 a click on a line number, and Shift+Home or Shift+End inside a line, select that line of the manuscript, from its line break to the next", async () => {
  const app = await openLetter(browser, server.origin, { bytes: KODEX, name: "kodex.tei.xml", expected: [] });
  try {
    const { page } = app;
    await page.click("#view-text");
    await page.waitForSelector(".cm-textview-numbered .tv-line");
    await page.locator(".cm-textview .tv-line", { hasText: /^2$/ }).first().click();
    const selected = await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const { state } = EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor")));
      return state.sliceDoc(state.selection.main.from, state.selection.main.to);
    });
    assert.equal(selected, "und hier steht die zweite");
    // Shift+End and Shift+Home from inside a line select the same line of the manuscript, also the last of a column.
    /** The selected text, and whether the head stands at its end. @param {import("playwright").Page} page */
    const chosen = (page) =>
      page.evaluate(async () => {
        const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
        const { state } = EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor")));
        const { from, to, head } = state.selection.main;
        return [state.sliceDoc(from, to), head === to];
      });
    for (const [line, key, offset, atEnd] of /** @type {[string, string, number, boolean][]} */ ([
      ["und hier steht die zweite", "Shift+End", 8, true],
      ["und hier steht die zweite", "Shift+Home", 14, false],
      ["bis zum Ende der Spalte", "Shift+End", 3, true],
    ])) {
      await caretAt(page, line, offset);
      await page.keyboard.press(key);
      assert.deepEqual(await chosen(page), [line, atEnd], key);
    }
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
