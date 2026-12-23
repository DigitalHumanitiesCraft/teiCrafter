// Marks of any element under a registry that names only element and
// attributes (TC-EDT-06, TC-EDT-07, TC-FID-01): the kind and the values of an
// attribute come from TEI All where the registry leaves them out, a number is
// checked before it is written, a word wrapped without asking gets its lemma
// from the card, two entries for seg are told apart by their fixed value, a
// caret in nested marks opens the innermost with a way to the enclosing one,
// and an element and an attribute the registry does not name survive a save.
// The test edition is test/editions/marks.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { launch, openLetter, sameWrites, save, startServer } from "./harness.mjs";
import { editorText, selectText } from "./scenario.mjs";

const EDITION = fileURLToPath(new URL("../editions/marks/", import.meta.url));
const BYTES = await readFile(new URL("../editions/marks/data/marks.tei.xml", import.meta.url));
const TEXT = BYTES.toString("utf8");
const options = { bytes: BYTES, name: "marks.tei.xml", expected: [] };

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

/**
 * Chooses an action from the menu at a selection of the text view: the text
 * `passage`, or the part of it from `offset` of `length` characters.
 * @param {import("playwright").Page} page @param {string} passage @param {string} action @param {number} [offset] @param {number} [length]
 */
async function mark(page, passage, action, offset = 0, length = passage.length - offset) {
  // A card under the pointer would stay open over the menu.
  await page.mouse.move(0, 0);
  await selectText(page, passage, offset, length);
  await page.keyboard.press("Control+.");
  await page.click(`#actions button[data-action="${action}"]`);
}

/** Opens the card of the mark that shows this text. @param {import("playwright").Page} page @param {string} shown */
async function card(page, shown) {
  await page.mouse.move(0, 0);
  await page.locator(".cm-content .tv-mark", { hasText: shown }).last().hover();
  await page.waitForSelector("#mark-card:not([hidden])");
  return page.locator("#mark-card-title").innerText();
}

/** Opens the test document in the text view. */
async function opened() {
  const app = await openLetter(browser, server.origin, options);
  await app.page.click("#view-text");
  await app.page.waitForSelector(".cm-content .tv-mark");
  return app;
}

const dialogClosed = (/** @type {import("playwright").Page} */ page) => page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById("mark-dialog")).open));

test("TC-EDT-06 @quantity of measure is a number by the schema: a word is refused at the field and nothing is written, a number is written", async () => {
  const app = await opened();
  try {
    const { page } = app;
    await mark(page, "drei Fässer", "measure");
    await page.fill("#mark-quantity", "drei");
    await page.click("#mark-apply");
    assert.match(await page.locator("#mark-quantity-message").innerText(), /keine Zahl/);
    assert.ok(await page.locator("#mark-dialog").evaluate((d) => /** @type {HTMLDialogElement} */ (d).open), "the dialog stays open");
    assert.equal(await editorText(page), TEXT);
    await page.fill("#mark-quantity", "3");
    await page.click("#mark-apply");
    await dialogClosed(page);
    assert.equal(await editorText(page), TEXT.replace("drei Fässer", '<measure quantity="3">drei Fässer</measure>'));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-06 the values of @unit and their meanings come from the schema, since the registry names none", async () => {
  const app = await opened();
  try {
    const { page } = app;
    assert.equal(await card(page, "zwölf Liter"), "Menge");
    await page.click("#mark-card-change");
    assert.equal(await page.inputValue("#mark-unit"), "l");
    const offered = await page.locator("#mark-unit-values option").evaluateAll((os) => os.map((o) => /** @type {HTMLOptionElement} */ (o).value));
    for (const unit of ["m", "kg", "s"]) assert.ok(offered.includes(unit), `${unit} is offered`);
    await page.fill("#mark-unit", "kg");
    assert.match(await page.locator("#mark-unit-meaning").innerText(), /kilogram/);
    await page.click("#mark-apply");
    await dialogClosed(page);
    assert.equal(await editorText(page), TEXT.replace('unit="l"', 'unit="kg"'));
  } finally {
    await app.close();
  }
});

test("TC-EDT-07 a word wrapped without asking gets its lemma through the card, and the lemma of a word in the file is changed there", async () => {
  const app = await opened();
  try {
    const { page } = app;
    await mark(page, "sie lief", "word", 4);
    assert.equal(await editorText(page), TEXT.replace("sie lief.", "sie <w>lief</w>."), "the action wraps without a dialog");
    assert.equal(await card(page, "lief"), "Wort");
    await page.click("#mark-card-change");
    await page.fill("#mark-lemma", "laufen");
    await page.click("#mark-apply");
    await dialogClosed(page);
    assert.equal(await card(page, "ging"), "Wort");
    await page.click("#mark-card-change");
    assert.equal(await page.inputValue("#mark-lemma"), "gehen");
    await page.fill("#mark-lemma", "gehn");
    await page.click("#mark-apply");
    await dialogClosed(page);
    assert.equal(await editorText(page), TEXT.replace("sie lief.", 'sie <w lemma="laufen">lief</w>.').replace('lemma="gehen"', 'lemma="gehn"'));
  } finally {
    await app.close();
  }
});

test("TC-EDT-07 two entries for seg are told apart by their fixed value, on marks of the file and on a new mark", async () => {
  const app = await opened();
  try {
    const { page } = app;
    assert.equal(await card(page, "Lieber Freund"), "Anrede");
    assert.equal(await card(page, "herzlich"), "Gruß");
    await mark(page, "schreibt sie", "greeting");
    assert.equal(await editorText(page), TEXT.replace("schreibt sie", '<seg type="greeting">schreibt sie</seg>'));
    assert.equal(await card(page, "schreibt sie"), "Gruß");
  } finally {
    await app.close();
  }
});

test("TC-EDT-07 inside nested marks the caret opens the innermost card, which leads to the enclosing one", async () => {
  const app = await opened();
  try {
    const { page } = app;
    assert.equal(await card(page, "Anna"), "Person");
    assert.match(await page.locator("#mark-card-detail").innerText(), /anna/);
    await page.waitForSelector("#mark-card-outer:not([hidden])");
    await page.click("#mark-card-outer");
    assert.equal(await page.locator("#mark-card-title").innerText(), "Hervorhebung");
    assert.match(await page.locator("#mark-card-detail").innerText(), /italic/);
  } finally {
    await app.close();
  }
});

test("TC-FID-01 an element and an attribute the registry does not name are shown, left as they are and saved byte for byte", async () => {
  const app = await opened();
  try {
    const { page } = app;
    assert.equal(await card(page, "Schiff"), "name");
    assert.ok(await page.isHidden("#mark-card-change"), "an element without an entry is not changed through the card");
    // Changing the attribute the registry names keeps the one it does not name, with its quotes and spaces.
    assert.equal(await card(page, "Kati"), "Person");
    await page.click("#mark-card-change");
    await page.fill("#mark-key", "katharina");
    await page.click("#mark-apply");
    await dialogClosed(page);
    const changed = TEXT.replace(`<persName cert='low'  key="kati">`, `<persName cert='low'  key="katharina">`);
    assert.equal(await editorText(page), changed);
    await save(page, /^Gespeichert in/);
    sameWrites(await app.writes(), [Buffer.from(changed, "utf8")]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-06 the card opened by the pointer leaves the line of the mark under the pointer free, also on the last line of a long mark", async () => {
  const text = BYTES.toString("utf8");
  const long = text.replace("</body>", `<p><persName key="long">${"Anna von der langen Zeile ".repeat(24).trim()}</persName></p></body>`);
  const app = await openLetter(browser, server.origin, { ...options, bytes: Buffer.from(long, "utf8") });
  try {
    const { page } = app;
    await page.click("#view-text");
    const mark = page.locator(".cm-content .tv-mark", { hasText: "langen Zeile" }).last();
    await mark.scrollIntoViewIfNeeded();
    const rects = await mark.evaluate((el) => [...el.getClientRects()].map((r) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom })));
    assert.ok(rects.length > 3, `the mark runs over ${rects.length} lines`);
    for (const line of [rects[rects.length - 1], rects[1]]) {
      await page.mouse.move(0, 0);
      await page.waitForSelector("#mark-card", { state: "hidden" });
      await page.mouse.move(line.left + 20, (line.top + line.bottom) / 2);
      await page.waitForSelector("#mark-card:not([hidden])");
      const box = /** @type {{ y: number, height: number }} */ (await page.locator("#mark-card").boundingBox());
      assert.ok(box.y >= line.bottom - 1 || box.y + box.height <= line.top + 1, JSON.stringify({ box, line }));
      const gap = Math.min(Math.abs(box.y - line.bottom), Math.abs(line.top - box.y - box.height));
      assert.ok(gap < 30, `the card stands ${gap} px from the line`);
    }
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
