// Letter parts in the SZD edition: a whole paragraph becomes the date line,
// salutation, greeting or signature in its <opener> or <closer>, written only
// where the schema allows it, as one undo step that changes only tags; a part
// becomes a paragraph again from the menu.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { SZD } from "../serve.mjs";
import { launch, openLetter, startServer } from "./harness.mjs";
import { caretAt, editorText, selectText } from "./scenario.mjs";

const LETTER = await readFile(join(SZD, "data", "korrespondenzen", "o_szd.1207.tei.xml"), "utf8");
const DATELINE = "11 Portland Place                                London, den 30.Juni 1934.";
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

/** @param {string} text @param {object} [more] */
const open = (text, more = {}) => openLetter(browser, server.origin, { bytes: Buffer.from(text, "utf8"), name: "o_szd.1207.tei.xml", expected: MANIFEST, ...more });

/** Selects a paragraph's text, opens the menu by keyboard and chooses a part. @param {import("playwright").Page} page @param {string} needle @param {string} label */
async function part(page, needle, label) {
  await selectText(page, needle);
  await page.keyboard.press("Control+.");
  // What the status says is kept, since a later report may replace it before it is read.
  await page.evaluate(() => {
    const area = /** @type {HTMLElement} */ (document.getElementById("xml-status"));
    const w = /** @type {any} */ (window);
    w.__said = "";
    w.__all = [];
    w.__watch?.disconnect();
    // The note that the schema check runs comes first and is kept apart from what the check found.
    w.__watch = new MutationObserver(() => {
      const text = area.textContent ?? "";
      if (text) w.__all.push(text);
      if (!/^Prüfe am Schema/.test(text)) w.__said ||= text;
    });
    w.__watch.observe(area, { childList: true, subtree: true, characterData: true });
  });
  await page.locator("#actions-items .actions-group button", { hasText: label }).click();
}

/** Everything the status said after the last part was chosen. @param {import("playwright").Page} page */
const allSaid = (page) => page.evaluate(() => /** @type {string[]} */ (/** @type {any} */ (window).__all ?? []));

/** What the status said first after the last part was chosen. @param {import("playwright").Page} page */
const said = (page) => page.evaluate(() => String(/** @type {any} */ (window).__said ?? ""));

/** Waits until the editor text differs from the given one or the status speaks, since the schema check answers in its own time. @param {import("playwright").Page} page @param {string} was */
async function settled(page, was) {
  for (let i = 0; i < 450; i++) {
    if ((await editorText(page)) !== was || /Nicht (ausgezeichnet|geändert)/.test(await said(page))) return;
    await page.waitForTimeout(200);
  }
  throw new Error(`neither written nor refused: ${await said(page)}`);
}

const dated = LETTER.replace(`<p>\n        <lb/>${DATELINE}\n      </p>`, `<opener><dateline>\n        <lb/>${DATELINE}\n      </dateline></opener>`);
const opened = dated.replace("</dateline></opener>\n      <p>\n        <lb/>Liebe Frau Meingast!\n      </p>", "</dateline>\n      <salute>\n        <lb/>Liebe Frau Meingast!\n      </salute></opener>");

test("TC-PRT-01 the date line and the salutation become one <opener>, each as one undo step, the counts of open work unchanged, and the salutation becomes a paragraph again", async () => {
  const app = await open(LETTER);
  try {
    const { page } = app;
    await page.click("#view-text");
    const work = await page.locator("#work-label").innerText();
    await part(page, DATELINE, "Ort und Datum");
    await settled(page, LETTER);
    assert.equal(await editorText(page), dated);
    // The check against the schema takes its time, and the status line names it while it runs.
    assert.match((await allSaid(page))[0] ?? "", /^Prüfe am Schema, ob <dateline> hier stehen darf/);
    await part(page, "Liebe Frau Meingast!", "Anrede");
    await settled(page, dated);
    assert.equal(await editorText(page), opened);
    assert.equal(await page.locator("#work-label").innerText(), work);
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), dated);
    await page.keyboard.press("Control+y");
    assert.equal(await editorText(page), opened);
    // Restoring from the caret in the salutation.
    await caretAt(page, "Liebe Frau", 2);
    await page.keyboard.press("Control+.");
    await page.locator("#actions-items [data-restore]").click();
    await settled(page, opened);
    assert.equal(await editorText(page), dated);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-PRT-02 the salutation before the date line is refused with the remedy, and a partial selection is refused with its reason", async () => {
  const app = await open(LETTER);
  try {
    const { page } = app;
    await part(page, "Liebe Frau Meingast!", "Anrede");
    await settled(page, LETTER);
    assert.match(await said(page), /Anrede darf hier nicht in <opener> stehen/);
    assert.match(await said(page), /Ort und Datum, dann Anrede/);
    assert.equal(await editorText(page), LETTER);
    // Part of a paragraph: the parts are not offered, and their key says why.
    await selectText(page, "Liebe Frau");
    await page.keyboard.press("Control+.");
    assert.ok(await page.locator("#actions-items .actions-group[aria-label='Ganzer Absatz']").isHidden());
    await page.keyboard.press("a");
    await page.waitForFunction(() => /ganzen Text des Absatzes/.test(document.getElementById("xml-status")?.textContent ?? ""));
    assert.equal(await editorText(page), LETTER);
  } finally {
    await app.close();
  }
});

test("TC-PRT-03 with CRLF line breaks the part changes only the tags and keeps every separator", async () => {
  const crlf = LETTER.replace(/\n/g, "\r\n");
  const app = await open(crlf);
  try {
    const { page } = app;
    await part(page, DATELINE, "Ort und Datum");
    await settled(page, crlf);
    assert.equal(await editorText(page), dated.replace(/\n/g, "\r\n"));
  } finally {
    await app.close();
  }
});

test("TC-PRT-04 o_szd.1222: date line and salutation become its <opener>, and a greeting followed by postscript paragraphs is refused", async () => {
  const text = await readFile(join(SZD, "data", "o_szd.1222.tei.xml"), "utf8");
  const line = /<lb\/>(Hotel Westminster\s+Nizza, den 4\.Januar 1935\.)/.exec(text)?.[1] ?? "";
  const app = await openLetter(browser, server.origin, { bytes: Buffer.from(text, "utf8"), name: "o_szd.1222.tei.xml", expected: ["https://gams.uni-graz.at/o:szd.1222/sdef:IIIF/getManifest"] });
  try {
    const { page } = app;
    await part(page, line, "Ort und Datum");
    await settled(page, text);
    const dated = await editorText(page);
    await part(page, "Liebe Frau Meingast!", "Anrede");
    await settled(page, dated);
    const both = await editorText(page);
    assert.match(both, /<opener><dateline>\n\s+<lb\/>Hotel Westminster[^<]+<\/dateline>\n\s+<salute>\n\s+<lb\/>Liebe Frau Meingast!\n\s+<\/salute><\/opener>/);
    assert.equal(both.replace(/<[^>]*>/g, ""), text.replace(/<[^>]*>/g, ""));
    await part(page, "Mit besten Grüssen Ihr", "Gruß");
    await settled(page, both);
    assert.match(await said(page), /Gruß darf hier nicht in <closer> stehen/);
    assert.equal(await editorText(page), both);
  } finally {
    await app.close();
  }
});

test("the arrow keys of the menu move over its enabled entries only, also when the actions of the registry before them are disabled", async () => {
  // A mark in the salutation refuses every passage over the whole paragraph, while the parts stay offered.
  const marked = LETTER.replace("<lb/>Liebe Frau Meingast!", "<lb/>Liebe Frau <persName>Meingast</persName>!");
  const app = await open(marked);
  try {
    const { page } = app;
    await selectText(page, "Liebe Frau <persName>Meingast</persName>!");
    await page.keyboard.press("Control+.");
    await page.waitForFunction(() => !document.getElementById("actions")?.hidden);
    // The entries alone: the (i) of a suggestion is reached by Tab, not by the arrow keys.
    const enabled = await page.locator("#actions-items button[role='menuitem']:not([disabled]):visible").allInnerTexts();
    assert.ok(await page.locator("#actions-items button[disabled]").count(), "no action of the registry is disabled");
    assert.ok(enabled.length > 1, enabled.join(" | "));
    const focused = () => page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");
    const seen = [];
    for (let i = 0; i < enabled.length; i++) {
      await page.keyboard.press("ArrowDown");
      seen.push(await focused());
    }
    assert.deepEqual(seen.map((t) => enabled.findIndex((e) => e.trim() === t)).sort(), enabled.map((_, i) => i));
    await page.keyboard.press("ArrowUp");
    assert.equal(await focused(), seen.at(-2));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
