// The proposed value of the word field (words.normalised, TC-EDT-18) in
// the text view: an untouched word shows none, a changed one shows it in the
// line about the word while the field is closed and without moving the text, its key and a click take it over in one undo step, and a value
// typed by the person stays without a proposal.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { launch, openLetter, startServer, status } from "./harness.mjs";
import { caretAt, editorText, lf } from "./scenario.mjs";

const WORDS = join(import.meta.dirname, "..", "editions", "words");
const EDITION = await readFile(join(WORDS, "edition", "edition.js"), "utf8");
const DOC = lf(await readFile(join(WORDS, "data", "words.tei.xml"), "utf8"));

/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser?.close();
});

test("a changed word shows the proposed value in the line below the text while the field is closed, Alt+Enter or a click takes it over in one undo step, and a value of the person stays", { timeout: 60000 }, async () => {
  const server = await startServer(WORDS);
  const body = EDITION.replace('readings: ["lemma"],', 'readings: [],\n    field: { attribute: "lemma", label: "Lesung" },\n    normalised: { attribute: "lemma", letters: { "ſ": "s" } },');
  assert.notEqual(body, EDITION);
  const app = await openLetter(browser, server.origin, {
    bytes: Buffer.from(DOC),
    name: "words.tei.xml",
    expected: [],
    prepare: (context) => context.route(`${server.origin}/edition/edition.js`, (route) => route.fulfill({ status: 200, contentType: "text/javascript", body })),
  });
  try {
    const { page } = app;
    await page.click("#view-text");
    const shown = page.locator("#word-proposal");
    const height = () => page.evaluate(() => ["editor", "word-line"].map((id) => document.getElementById(id)?.getBoundingClientRect().height));
    await caretAt(page, ">ſprach<", 7);
    assert.equal(await shown.isVisible(), false, "an untouched word");
    const still = await height();

    await page.keyboard.type("e");
    const typed = DOC.replace(">ſprach<", ">ſprache<");
    assert.equal(await editorText(page), typed, "typing writes no value");
    assert.equal(await shown.innerText(), "Vorschlag: sprache");
    assert.equal(await page.locator("#word-reading").innerText(), "Lesung: sprechen");
    assert.equal(await page.isVisible("#word-field"), false, "the proposal shows without the field");
    assert.deepEqual(await height(), still, "the proposal moves the text");
    // A long comment on the word gives way before the word, its value and the proposal do. A part of a pixel less already cuts them with an ellipsis.
    const widths = () => page.evaluate(() => ["word-now", "word-reading", "word-proposal"].map((id) => document.getElementById(id)?.getBoundingClientRect().width));
    const roomy = await widths();
    await page.evaluate(() => {
      const comment = /** @type {HTMLElement} */ (document.getElementById("word-comment"));
      comment.textContent = "Kommentar: " + "ein langer Text ".repeat(60);
      comment.hidden = false;
    });
    assert.deepEqual(await widths(), roomy, "the comment squeezes the line about the word");
    await page.evaluate(() => {
      const comment = /** @type {HTMLElement} */ (document.getElementById("word-comment"));
      comment.textContent = "";
      comment.hidden = true;
    });
    // It stays beside the open field, whose key takes it over as well.
    await page.keyboard.press("F2");
    assert.equal(await shown.isVisible(), true);
    assert.deepEqual(await height(), still, "the proposal beside the field moves the text");
    await page.keyboard.press("Alt+Enter");
    assert.equal(await editorText(page), typed.replace('lemma="sprechen"', 'lemma="sprache"'));
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), typed);

    await page.keyboard.press("Alt+Enter");
    const taken = typed.replace('lemma="sprechen"', 'lemma="sprache"');
    assert.equal(await editorText(page), taken);
    assert.equal(await shown.isVisible(), false);
    assert.match(await status(page), /Lesung auf „sprache“ gesetzt/);
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), typed, "one undo step apart from the typing");
    await shown.click();
    assert.equal(await editorText(page), taken);
    assert.equal(await page.evaluate(() => !!document.activeElement?.closest(".cm-editor")), true);

    await page.keyboard.press("Alt+Enter");
    assert.equal(await editorText(page), taken, "Alt+Enter without a proposal breaks no line");
    assert.match(await status(page), /keinen Vorschlag/);

    // The value of the person counts, until the word changes again.
    await caretAt(page, ">ſeinem<", 7);
    await page.keyboard.press("Backspace");
    assert.equal(await shown.innerText(), "Vorschlag: seine");
    await page.keyboard.press("F2");
    await page.fill("#word-field-input", "sein (Pron.)");
    await page.press("#word-field-input", "Enter");
    assert.equal(await shown.isVisible(), false);
    await caretAt(page, ">karl<", 3);
    await caretAt(page, ">ſeine<", 3);
    assert.equal(await shown.isVisible(), false);
    assert.equal(await editorText(page), taken.replace('lemma="sein">ſeinem<', 'lemma="sein (Pron.)">ſeine<'));

    await caretAt(page, ">hoͤrte<", 3);
    await page.keyboard.type("r");
    assert.equal(await shown.isVisible(), false, "a letter the table does not know");
    if (process.env.SHOTS) {
      await caretAt(page, ">ſeine<", 6);
      await page.keyboard.type("r");
      for (const width of [1366, 1280, 900, 360]) {
        await page.setViewportSize({ width, height: 740 });
        await page.screenshot({ path: join(process.env.SHOTS, `proposal-${width}.png`) });
      }
    }
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});
