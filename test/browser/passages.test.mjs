// Passages of complete elements (TC-EDT-03) and the switch for completed end
// tags (TC-FID-04) in the trial edition test/editions/words, whose every word
// is a w element, beside the SZD edition, which restricts passages to its
// line-break element and keeps the completion on.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { launch, openLetter, sameWrites, save, startServer, status } from "./harness.mjs";
import { editorText, selectText, selection } from "./scenario.mjs";

const EDITION = fileURLToPath(new URL("../editions/words/", import.meta.url));
const BYTES = await readFile(new URL("../editions/words/data/words.tei.xml", import.meta.url));
const TEXT = BYTES.toString("utf8");
const LABELS = JSON.parse(await readFile(new URL("../../docs/core/labels/de.json", import.meta.url), "utf8"));
const options = { bytes: BYTES, name: "words.tei.xml", expected: [] };
const TWO = '<w xml:id="w3" lemma="Karl">karl</w> <w xml:id="w4" lemma="der">der</w>';

/** @type {Awaited<ReturnType<typeof startServer>>} */
let words;
/** @type {Awaited<ReturnType<typeof startServer>>} */
let szd;
/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  words = await startServer(EDITION);
  szd = await startServer();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await words?.close();
  await szd?.close();
});

/** Waits until the editor holds `expected`, since a passage with markup is written once the schema has answered. @param {import("playwright").Page} page @param {string} expected */
async function holds(page, expected) {
  for (const started = Date.now(); Date.now() - started < 30000 && (await editorText(page)) !== expected; ) await page.waitForTimeout(100);
  assert.equal(await editorText(page), expected, await status(page));
}

/** Drags the pointer from the first character of the word element `a` to the last of `b`, as a person selects in the text view. @param {import("playwright").Page} page @param {string} a @param {string} b */
async function drag(page, a, b) {
  const [from, to] = await page.evaluate(
    async ([x, y]) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const text = view.state.doc.toString();
      const start = text.indexOf(`>${x}<`) + 1;
      const end = text.indexOf(`>${y}<`, start) + 1 + y.length;
      const left = view.coordsAtPos(start, 1);
      const right = view.coordsAtPos(end, -1);
      return [{ x: left.left + 1, y: (left.top + left.bottom) / 2 }, { x: right.right - 1, y: (right.top + right.bottom) / 2 }];
    },
    [a, b],
  );
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
}

test("TC-EDT-03 two words selected with the pointer in the text view are wrapped whole as one name, and the file saved keeps every other byte", async () => {
  const app = await openLetter(browser, words.origin, options);
  try {
    const { page } = app;
    await page.click("#view-text");
    await page.waitForSelector(".cm-content .tv-mark");
    await drag(page, "karl", "der");
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="person"]');
    const expected = TEXT.replace(TWO, `<persName>${TWO}</persName>`);
    await holds(page, expected);
    await save(page, /Gespeichert in/);
    sameWrites(await app.writes(), [Buffer.from(expected, "utf8")]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-03 a passage over words, an anchor, a broken word, punctuation and a whole mark is wrapped in the XML view, and a selection that cuts a word is refused with its name", async () => {
  const app = await openLetter(browser, words.origin, options);
  try {
    const { page } = app;
    const from = TEXT.indexOf('<w xml:id="w4"');
    const to = TEXT.indexOf("</hi>") + 5;
    const passage = TEXT.slice(from, to);
    await selectText(page, passage);
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="person"]');
    const written = TEXT.replace(passage, `<persName>${passage}</persName>`);
    await holds(page, written);
    const after = written.indexOf("</persName>") + "</persName>".length;
    assert.deepEqual(await selection(page), { from: after, to: after }, "the caret stands after the new element, as after every edit of an action");
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), TEXT);
    // From inside the text of „karl“ to the end of „der“: the word karl is cut.
    await selectText(page, "arl</w> <w xml:id=\"w4\" lemma=\"der\">der");
    await page.keyboard.press("Control+.");
    assert.equal(await status(page), LABELS["menu.passageCuts"].replace("{element}", "w"));
    assert.ok(await page.locator('#actions button[data-action="person"]').isDisabled());
    await page.keyboard.press("Escape");
    assert.equal(await editorText(page), TEXT);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-03 the date part of a passage over words, which the date editor offers on its own, is wrapped with its word elements whole", async () => {
  const app = await openLetter(browser, words.origin, options);
  try {
    const { page } = app;
    const from = TEXT.indexOf('<w xml:id="w13"');
    const to = TEXT.indexOf("1935</w>") + 8;
    await selectText(page, TEXT.slice(from, to));
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="date"]');
    await page.waitForSelector("#mark-dialog[open]");
    assert.ok(await page.isChecked("#mark-date-trim"), "the words around the date stay outside by default");
    assert.equal(await page.textContent("#mark-date-part"), "4. Januar 1935", "the date part is named as the view draws it, without its markup");
    await page.click("#mark-apply");
    await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById("mark-dialog")).open));
    const days = '<w xml:id="w15" lemma="4.">4.</w> <w xml:id="w16" lemma="Januar">Januar</w> <w xml:id="w17" lemma="1935">1935</w>';
    await holds(page, TEXT.replace(days, `<date when="1935-01-04">${days}</date>`));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-03 the SZD edition, which admits only its line-break element in a passage, refuses the same two words", async () => {
  const app = await openLetter(browser, szd.origin, options);
  try {
    const { page } = app;
    await selectText(page, TWO);
    await page.keyboard.press("Control+.");
    assert.equal(await status(page), LABELS["menu.passageRestricted"].replace("{elements}", "<lb>"));
    await page.keyboard.press("Escape");
    assert.equal(await editorText(page), TEXT);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-03 a passage over a page break is refused as a block, and one whose new element the schema does not allow around its markup is not written", { timeout: 60000 }, async () => {
  const paged = TEXT.replace('<w xml:id="w11"', '<pb n="2"/><w xml:id="w11"');
  const app = await openLetter(browser, words.origin, { ...options, bytes: Buffer.from(paged, "utf8") });
  try {
    const { page } = app;
    await selectText(page, paged.slice(paged.indexOf('<w xml:id="w10"'), paged.indexOf("hoͤrte</w>") + 10));
    await page.keyboard.press("Control+.");
    assert.equal(await status(page), LABELS["menu.passageBlock"].replace("{element}", "pb"));
    await page.keyboard.press("Escape");
    // pc holds text only, so TEI refuses words inside it.
    await selectText(page, TWO);
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="punctuation"]');
    const refused = LABELS["placement.refused"].replace("{element}", "pc").split(",")[0];
    await page.waitForFunction((x) => (document.getElementById("xml-status")?.textContent ?? "").startsWith(x), refused, { timeout: 30000 });
    assert.equal(await editorText(page), paged);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-03 after a check of the schema without an answer the dialog names the reason, writes without the check at once and keeps only the text the marker leaves", { timeout: 60000 }, async () => {
  const marked = TEXT.replace(TWO, `{${TWO}}`);
  const app = await openLetter(browser, words.origin, { ...options, bytes: Buffer.from(marked, "utf8"), limits: { validation: 1 } });
  try {
    const { page } = app;
    await selectText(page, `{${TWO}}`);
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="unclear"]');
    await page.waitForSelector("#mark-dialog[open]", { timeout: 30000 });
    assert.equal(await page.textContent("#mark-apply"), LABELS["placement.writeUnchecked"]);
    assert.ok((await page.textContent("#mark-status"))?.startsWith(LABELS["placement.timeout"].split("{schema}")[0]), await page.textContent("#mark-status"));
    assert.ok(!(await status(page)).startsWith(LABELS["placement.checking"].split("<")[0]), await status(page));
    await page.click("#mark-apply");
    await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById("mark-dialog")).open), null, { timeout: 5000 });
    assert.equal(await editorText(page), TEXT.replace(TWO, `<unclear>${TWO}</unclear>`));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-03 an edit while the schema checks a passage with markup leaves the wrap unwritten and says so", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, words.origin, options);
  try {
    const { page } = app;
    await selectText(page, TWO);
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="person"]');
    await page.keyboard.press("End");
    await page.keyboard.type("x");
    const changed = LABELS["mark.changedWhileChecked"];
    for (const started = Date.now(); Date.now() - started < 30000 && (await status(page)) !== changed; ) await page.waitForTimeout(100);
    assert.equal(await status(page), changed);
    const now = await editorText(page);
    assert.ok(!now.includes("<persName>") && now.length === TEXT.length + 1, now);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-04 under xmlView.completeEndTags false a start tag and a „</“ typed where no text follows write exactly the typed characters", async () => {
  const app = await openLetter(browser, words.origin, options);
  try {
    const { page } = app;
    const end = 'lemma="ihn">in</w><pc>.</pc></p>';
    await selectText(page, end, end.length, 0);
    await page.keyboard.press("Enter");
    const before = await editorText(page);
    await page.keyboard.type("<p>", { delay: 5 });
    await page.keyboard.type("</", { delay: 5 });
    const now = await editorText(page);
    assert.equal(now.length - before.length, 5, "something besides the typed characters was written");
    assert.ok(now.includes("<p></"), now);
    assert.ok(!now.includes("<p></p>"), "an end tag was completed");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
