// The view of the counted passages (slot numbering, TC-EDT-20) on the trial
// edition under test/editions/counted, worked as a person does: with clicks
// and keys on the words. The cases compare the whole text of the document,
// so a change beside a boundary fails them, and undo every step on its own.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { launch, openLetter, save, startServer, status } from "./harness.mjs";

const COUNTED = join(import.meta.dirname, "..", "editions", "counted");
const BACH = await readFile(join(COUNTED, "data", "bach.xml"));
const BERG = await readFile(join(COUNTED, "data", "berg.xml"));

/** @type {import("playwright").Browser} */
let browser;
/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;
before(async () => {
  browser = await launch();
  server = await startServer(COUNTED);
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/** Opens a document in the view of the counted passages. @param {Buffer} bytes @param {string} name */
async function openRows(bytes, name) {
  const app = await openLetter(browser, server.origin, { bytes, name, expected: [] });
  await app.page.click("#view-numbering");
  return app;
}
/** @param {import("playwright").Page} page @param {string} text */
const words = (page, text) => page.locator(".numbering-word", { hasText: new RegExp(`^${text}$`) });
const word = (/** @type {import("playwright").Page} */ page, /** @type {string} */ text) => words(page, text).first();
/** Presses a button of the view by its words. @param {import("playwright").Page} page @param {string} name */
const press = (page, name) => page.locator("#numbering").getByRole("button", { name, exact: true }).click();
/** The rows as number and text. @param {import("playwright").Page} page */
const rows = (page) => page.$$eval(".numbering-row", (all) => all.map((r) => [r.querySelector(".numbering-number")?.textContent ?? "", [...r.querySelectorAll(".numbering-word")].map((w) => w.textContent).join(" ")]));
const next = (/** @type {import("playwright").Page} */ page) => page.evaluate(() => {
  const [kind] = /** @type {HTMLSelectElement[]} */ ([...document.querySelectorAll(".numbering-next select")]);
  return `${kind.selectedOptions[0].textContent} ${/** @type {HTMLInputElement} */ (document.querySelector(".numbering-next input")).value}`;
});
/** What the rows say about their numbers. @param {import("playwright").Page} page */
const notes = (page) => page.locator(".numbering-rows .numbering-note").allTextContents();
const focused = (/** @type {import("playwright").Page} */ page) => page.evaluate(() => document.activeElement?.textContent);

test("a book without verses is counted with clicks and keys, each step undone on its own", async () => {
  const app = await openRows(BERG, "berg.xml");
  const { page, errors } = app;
  try {
    assert.equal(await page.isVisible("#editor"), false, "the rows take the place of the editor");
    assert.equal(await next(page), "Kapitel 1");
    await word(page, "Der").click();
    assert.equal(await status(page), "Kapitel 1 beginnt mit „Der“.");
    assert.equal(await next(page), "Vers 2", "the number moves on");
    await word(page, "Er").click();
    // From the word set last to the next with the keys.
    assert.equal(await focused(page), "Er");
    for (let i = 0; i < 40 && (await focused(page)) !== "Da"; i++) await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    assert.deepEqual((await rows(page)).map(([n, text]) => [n, text.split(" ")[0]]), [["1", "Der"], ["2", "Er"], ["3", "Da"]]);
    assert.equal(await next(page), "Kapitel 2", "the edition counts three verses in the first chapter");
    await words(page, "Berg").nth(1).click();
    assert.equal(await page.locator(".numbering-head select").evaluate((/** @type {HTMLSelectElement} */ s) => s.selectedOptions[0].textContent), "Kapitel 2", "the new chapter is shown");
    const done = await app.text();
    assert.equal((done?.match(/<l /g) ?? []).length, 4);
    // Four edits, four steps back, and the text is that of the file.
    for (let i = 0; i < 3; i++) await page.click(".numbering-undo");
    assert.equal(((await app.text())?.match(/<l /g) ?? []).length, 1);
    await page.keyboard.press("Control+z");
    assert.equal(await app.text(), BERG.toString("utf8"));
    for (let i = 0; i < 4; i++) await page.keyboard.press("Control+y");
    assert.equal(await app.text(), done);
    await save(page, /Gespeichert in/);
    assert.equal((await app.writes())[0].toString("utf8"), done);
    // The result is valid by the schema of the editor.
    await page.click("#check-button");
    await page.waitForFunction(() => !/Prüfe|Validieren/.test(document.getElementById("valid-label")?.textContent ?? "Prüfe"), null, { timeout: 60000 });
    assert.equal(await page.locator("#valid-label").textContent(), "TEI-konform");
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test("a missing and a transposed verse are named, and another number or a skipped one is set", async () => {
  const app = await openRows(BACH, "bach.xml");
  const { page } = app;
  try {
    assert.deepEqual(await notes(page), ["Es fehlt: 3"]);
    const lead = page.locator("#numbering-next-label");
    assert.equal(await lead.textContent(), "Vorhanden", "in the first verse the second is expected, which exists");
    await word(page, "Wer").hover();
    assert.deepEqual([await lead.textContent(), await next(page)], ["Als Nächstes", "Vers 3"], "the number shown is that of the word pointed at");
    await word(page, "Wer").click();
    assert.equal(await status(page), "Vers 3 beginnt mit „Wer“.", "the missing number is the expected one");
    assert.deepEqual(await notes(page), []);
    await words(page, "und").last().focus();
    await press(page, "Überspringen");
    // The chapter is full by the count, so the next chapter is expected; the person sets a verse beyond it.
    await page.selectOption(".numbering-next select", { label: "Vers" });
    assert.equal(await next(page), "Vers 6");
    await press(page, "Überspringen");
    assert.equal(await next(page), "Vers 7");
    await words(page, "und").last().click();
    assert.equal((await rows(page)).at(-1)?.join(" "), "7 und ging heim");
    assert.deepEqual(await notes(page), ["Es fehlt: 6. Die Zählung endet mit 5"]);
    await page.click(".numbering-undo");
    await page.selectOption(".numbering-head select", { label: "Kapitel 2" });
    assert.deepEqual(await notes(page), ["Steht nach 3"]);
    await word(page, "lag").focus();
    await page.fill(".numbering-next input", "3b");
    await word(page, "still").click();
    assert.deepEqual((await rows(page)).map(([n]) => n), ["1", "3", "3b", "2"]);
    assert.ok((await app.text())?.includes('<l xml:id="Bach.2.3b">'));
  } finally {
    await app.close();
  }
});

test("pointing at a word moves no word, whatever number is expected there", async () => {
  const app = await openRows(BACH, "bach.xml");
  const { page } = app;
  try {
    const seen = new Set();
    const place = () => page.locator(".numbering-rows").evaluate((e) => e.getBoundingClientRect().top);
    for (const width of [360, 1000, 1280, 1400]) {
      await page.setViewportSize({ width, height: 800 });
      const top = await place();
      for (const text of ["Anfang", "Wer", "heim"]) {
        await word(page, text).hover();
        seen.add((await next(page)).split(" ")[0]);
        assert.equal(await place(), top, `at ${width} pixels on ${text}`);
      }
    }
    assert.deepEqual([...seen].sort(), ["Kapitel", "Vers"], "both kinds were expected");
  } finally {
    await app.close();
  }
});

test("a beginning is moved and removed, and what cannot be done is said at the word", async () => {
  const app = await openRows(BACH, "bach.xml");
  const { page } = app;
  const original = BACH.toString("utf8");
  try {
    // The number is in use: its verse can come here.
    await word(page, "niemand").click();
    assert.equal(await page.locator(".numbering-card .mark-card-line").textContent(), "Vers 2 gibt es hier schon.");
    await press(page, "Vers 2 hierher versetzen");
    assert.equal((await rows(page))[1][1].split(" ")[0], "niemand");
    await page.click(".numbering-undo");
    assert.equal(await app.text(), original);
    // From the card of its number a verse moves to the next word chosen; Escape leaves it.
    await page.click('[aria-label="Vers 4 bearbeiten"]');
    await press(page, "Anfang versetzen");
    assert.match(await status(page), /Klicke auf das Wort, mit dem Vers 4 beginnen soll/);
    await page.keyboard.press("Escape");
    assert.equal(await app.text(), original);
    await page.click('[aria-label="Vers 4 bearbeiten"]');
    await press(page, "Anfang versetzen");
    await word(page, "Ich").click();
    assert.deepEqual((await rows(page)).filter(([n]) => n === "4"), [["4", "Ich bin das Was↵ser vom Berg ."]]);
    await page.click(".numbering-undo");
    // Delete on the first word takes the beginning away.
    await word(page, "Der").focus();
    await page.keyboard.press("Delete");
    assert.equal(await status(page), "Der Anfang von Vers 4 ist entfernt, der Text bleibt.");
    assert.equal((await app.text())?.includes("Bach.1.4"), false);
    await page.keyboard.press("Control+z");
    assert.equal(await app.text(), original);
    // A verse something points to stays, and a word inside a mark divides nothing.
    await page.click('[aria-label="Vers 2 bearbeiten"]');
    await press(page, "Anfang entfernen");
    assert.match((await page.locator(".numbering-card").textContent()) ?? "", /Auf Bach\.1\.2 verweist eine andere Stelle/);
    await page.keyboard.press("Escape");
    await word(page, "bist").click();
    assert.match((await page.locator(".numbering-card").textContent()) ?? "", /mitten in der Auszeichnung „Wer bist du , Bach“/);
    await page.keyboard.press("Escape");
    assert.equal(await focused(page), "bist", "the focus is back at the word");
    // Another number, with those after it.
    await page.click('[aria-label="Vers 4 bearbeiten"]');
    await page.fill(".numbering-card input[type=text]", "3");
    await page.check(".numbering-card input[type=checkbox]");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => !document.querySelector(".numbering-card:popover-open"));
    assert.deepEqual((await rows(page)).map(([n]) => n), ["1", "2", "", "3", "4"]);
  } finally {
    await app.close();
  }
});

test("the view keeps one row of controls above the rows and one line below them, with what applies there", async () => {
  const own = await readFile(join(COUNTED, "edition", "edition.js"), "utf8");
  const body = own.replace('words: { element: "w",', 'words: { element: "w", field: { attribute: "lemma", label: "Lemma" },');
  assert.notEqual(body, own);
  const prepare = (/** @type {import("playwright").BrowserContext} */ context) => context.route(`${server.origin}/edition/edition.js`, (route) => route.fulfill({ status: 200, contentType: "text/javascript", body }));
  const app = await openLetter(browser, server.origin, { bytes: BACH, name: "bach.xml", expected: [], prepare });
  const { page } = app;
  try {
    assert.equal(await page.isVisible("#word-line"), true);
    await page.click("#view-numbering");
    assert.equal(await page.isVisible("#word-line"), false, "the line about the word stands beside the line of the counted view");
    assert.deepEqual(await page.locator("#view-switch button").allInnerTexts(), ["Text", "Verse", "XML"]);
    await page.setViewportSize({ width: 1366, height: 768 });
    const box = async (/** @type {string} */ selector) => {
      const at = await page.locator(selector).boundingBox();
      assert.ok(at, `${selector} does not show`);
      return at;
    };
    const [bar, text, line] = [await box(".pane-text > .toolbar"), await box(".numbering-rows"), await box(".numbering-line")];
    assert.ok(bar.height < 45 && line.height < 45, `the bar is ${bar.height} px high and the line ${line.height} px`);
    assert.ok(bar.y + bar.height <= text.y && text.y + text.height <= line.y, "the rows stand between the two");
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `the page scrolls ${wide} px sideways`);
    // The menu View holds what changes the rows, and is empty on no window.
    const entries = () => page.evaluate(() => ["zoom-in", "layout-switch", "wrap-toggle", "ids-toggle", "facs-hide"].filter((id) => document.getElementById(id)?.checkVisibility()));
    await page.click("#view-button");
    assert.deepEqual(await entries(), ["zoom-in", "facs-hide"]);
    const size = () => page.evaluate(() => parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector(".numbering-text"))).fontSize));
    const before = await size();
    await page.click("#zoom-in");
    assert.ok((await size()) > before, "the size of the text leaves the rows as they are");
    await page.setViewportSize({ width: 360, height: 740 });
    assert.deepEqual(await entries(), ["zoom-in"]);
    // Back in the text the line and its entries stand as before.
    await page.keyboard.press("Escape");
    await page.click("#view-text");
    await page.waitForFunction(() => document.getElementById("view-text")?.getAttribute("aria-pressed") === "true");
    assert.equal(await page.isVisible(".numbering-line"), false);
    assert.equal(await page.isVisible("#word-line"), true);
  } finally {
    await app.close();
  }
});

test("likely beginnings are marked on request only, and never set", async () => {
  const app = await openRows(BERG, "berg.xml");
  const { page } = app;
  try {
    const underlined = () => page.$$eval(".numbering-word", (all) => all.filter((w) => getComputedStyle(w).textDecorationLine === "underline").map((w) => w.textContent));
    assert.deepEqual(await underlined(), []);
    await press(page, "Vorschläge");
    assert.deepEqual(await underlined(), ["Er", "Da", "Wach", "Der", "Im", "Das"]);
    assert.equal(await focused(page), "Er");
    await page.keyboard.press("n");
    assert.equal(await focused(page), "Da");
    assert.equal(await app.text(), BERG.toString("utf8"));
  } finally {
    await app.close();
  }
});

test("the caret follows between the views, and an edit keeps the line ends of the file", async () => {
  const crlf = Buffer.from(BACH.toString("utf8").replaceAll("\n", "\r\n"));
  const app = await openRows(crlf, "bach.xml");
  const { page } = app;
  try {
    await word(page, "niemand").click();
    await page.keyboard.press("Escape");
    await word(page, "Wer").click();
    const text = (await app.text()) ?? "";
    assert.equal(text.replaceAll("\r\n", "").includes("\n"), false, "no bare line break");
    await save(page, /Gespeichert in/);
    assert.equal((await app.writes())[0].toString("utf8"), text);
    await page.click("#view-text");
    await page.waitForFunction(() => document.getElementById("view-text")?.getAttribute("aria-pressed") === "true");
    assert.equal(await page.isVisible("#editor"), true);
    assert.equal(await page.isVisible("#numbering"), false);
    assert.equal(await page.getAttribute("#view-numbering", "aria-pressed"), "false");
    // Back in the rows, over the text view, an edit works as over the XML view.
    await page.click("#view-numbering");
    assert.equal(await page.getAttribute("#view-text", "aria-pressed"), "false");
    assert.equal(await focused(page), "Wer");
    await page.keyboard.press("Delete");
    assert.equal(await app.text(), crlf.toString("utf8"));
  } finally {
    await app.close();
  }
});
