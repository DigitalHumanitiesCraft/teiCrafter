// TC-NFR-05 the working interface as a whole: one row of controls per pane
// and no page that scrolls sideways at the widths of a laptop, at 200 percent
// zoom and in both colour schemes, the line of the caret that stays in view
// when something takes room below the text, the action menu that ends with
// its selection and lies above the search, and the settings textView.first
// and readingVersion. The findings that fold are in manuscript-findings.test.mjs.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { caretAfter, launch, offered, openEditor, openLetter, press, save, startServer } from "./harness.mjs";
import { doubleClickWord } from "./scenario.mjs";

const editionOf = (/** @type {string} */ name) => join(import.meta.dirname, "..", "editions", name);
const DOC = "/?doc=data/o_szd.1222.tei.xml";
const SZD = await readFile(join(editionOf("szd"), "edition", "edition.js"), "utf8");
const BOOK = await readFile(join(editionOf("codex"), "data", "kodex-buch.xml"), "utf8");

/** @type {import("playwright").Browser} */
let browser;
/** @type {Awaited<ReturnType<typeof startServer>>} */
let szd;
/** @type {Awaited<ReturnType<typeof startServer>>} */
let codex;
before(async () => {
  browser = await launch();
  [szd, codex] = [await startServer(), await startServer(editionOf("codex"))];
});
after(async () => {
  await browser?.close();
  await szd?.close();
  await codex?.close();
});

/** Answers the SZD edition with further slots. @param {string} slots */
const withSlots = (slots) => async (/** @type {import("playwright").BrowserContext} */ context) => {
  const body = SZD.replace(/ {2}language: "de",\n/, (line) => `${line}${slots}`);
  assert.notEqual(body, SZD);
  await context.route(`${szd.origin}/edition/edition.js`, (route) => route.fulfill({ status: 200, contentType: "text/javascript", body }));
};

test("each pane has one row of controls and the page scrolls to no side at 1366 and 1024 px, at 200 percent zoom and in both schemes, and no more than half of the controls stand open", { timeout: 60000 }, async () => {
  for (const { name, width, height, scale, scheme } of [
    { name: "1366", width: 1366, height: 768, scale: 1, scheme: "light" },
    { name: "1024", width: 1024, height: 768, scale: 1, scheme: "dark" },
    // The browser zoom gives the page half the pixels, each drawn by four.
    { name: "1366 at 200 percent", width: 683, height: 384, scale: 2, scheme: "light" },
  ]) {
    const app = await openEditor(browser, szd.origin, { path: DOC, device: { viewport: { width, height }, deviceScaleFactor: scale, colorScheme: /** @type {"light" | "dark"} */ (scheme) } });
    try {
      const { page } = app;
      await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
      for (const view of ["#view-text", "#view-xml"]) {
        await page.click(view);
        await page.waitForTimeout(200);
        const seen = await page.evaluate(() => {
          const controls = [...document.querySelectorAll("button, input, select, a[href]")].filter((e) => !e.closest(".cm-editor, #xml-status"));
          return {
            rows: [...document.querySelectorAll(".pane > .toolbar")].map((b) => Math.round(b.getBoundingClientRect().height)),
            sideways: document.documentElement.scrollWidth - innerWidth,
            open: controls.filter((e) => e.checkVisibility({ visibilityProperty: true })).length,
            menus: [...document.querySelectorAll(".menu-panel")].flatMap((p) => [...p.querySelectorAll("button:not([hidden]), input")]).length,
          };
        });
        assert.ok(seen.rows.every((h) => h < 50), `${name}, ${view}: rows of ${seen.rows} px`);
        assert.equal(seen.sideways, 0, `${name}, ${view}`);
        assert.ok(seen.open <= 22 && seen.menus > 10, `${name}, ${view}: ${seen.open} controls open, ${seen.menus} in menus`);
      }
      // Every menu opens inside the window.
      for (const id of ["more", "diff", "view", "image"]) {
        await page.locator(`#${id}-button`).scrollIntoViewIfNeeded();
        await page.click(`#${id}-button`);
        const box = await page.locator(`#${id}-panel`).boundingBox();
        assert.ok(box && box.x >= 0 && box.x + box.width <= width + 0.5 && box.y + box.height <= height + 0.5, `${name}: ${id} at ${JSON.stringify(box)}`);
        await page.keyboard.press("Escape");
      }
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  }
});

test("the menu Changes says the unsaved work beside the save button in words, and the start page keeps the footer while a document moves its links into the menu More", async () => {
  const app = await openEditor(browser, szd.origin);
  try {
    const { page } = app;
    assert.equal(await page.isVisible("#footer-links"), true);
    await page.goto(`${szd.origin}${DOC}`);
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    assert.equal(await page.isVisible(".app-footer"), false);
    assert.equal(await offered(page, "#footer-links a"), true);
    await caretAfter(page, "Vor allem erinnere");
    await page.keyboard.type("x");
    await page.waitForFunction(() => document.getElementById("save-state")?.textContent === "Ungespeicherte Änderungen");
    const shown = await page.locator("#save-state").boundingBox();
    assert.ok(shown && shown.width > 100, `the words are cut to ${shown?.width} px`);
    // The menu that names the changes has the room a line of the source needs.
    await page.click("#diff-button");
    const changes = await page.locator("#diff-panel").boundingBox();
    assert.ok(changes && changes.width > 600 && changes.x >= 0, `the changes stand in ${JSON.stringify(changes)}`);
  } finally {
    await app.close();
  }
});

test("the action menu ends with its selection: a press in the text, a dialog, an inserted element and a save close it, and it lies above the open search", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, szd.origin);
  try {
    const { page } = app;
    const menu = page.locator("#actions");
    const select = async () => {
      await doubleClickWord(page, "Herr Reichner", "Reichner");
      await menu.waitFor({ state: "visible" });
    };
    // After a selection by pointer a letter goes to the text, and the menu says so and how to get into it.
    await select();
    assert.match(await page.locator("#actions-keys").innerText(), /Tippen ersetzt den markierten Text\. Strg\+\. /);
    await page.keyboard.press("Control+.");
    assert.match(await page.locator("#actions-keys").innerText(), /Buchstaben wählen hier eine Aktion/);
    await page.keyboard.press("Escape");

    // A press at the left edge of a line, where nothing is selected and the menu does not stand.
    await select();
    const line = await page.locator("#editor .cm-line").nth(2).boundingBox();
    assert.ok(line);
    await page.mouse.move(line.x + 4, line.y + 6);
    await page.mouse.down();
    assert.equal(await menu.isVisible(), false, "the menu stays under the pressed pointer");
    await page.mouse.up();

    // Saving, by shortcut and with the selection still there.
    await select();
    await save(page, /gespeichert/i, { state: false }).catch(() => {});
    assert.equal(await menu.isVisible(), false, "the menu stays after saving");

    // An element inserted: the caret stands behind it and nothing waits for the next click.
    await doubleClickWord(page, "Liebe Frau Meingast!", "Liebe");
    await menu.waitFor({ state: "visible" });
    await menu.locator("button", { hasText: "Streichung" }).click();
    await page.waitForFunction(() => /<del>Liebe<\/del>/.test(document.querySelector("#editor .cm-content")?.textContent ?? ""));
    await page.waitForTimeout(300);
    assert.equal(await menu.isVisible(), false, "the menu stays after an insertion");

    // A dialog opened and cancelled.
    await select();
    await press(page, "#keys-button");
    await page.keyboard.press("Escape");
    assert.equal(await page.isVisible("#keys-dialog"), false);
    assert.equal(await menu.isVisible(), false, "the menu comes back after a dialog");

    // Above the search, where a click has to reach it.
    await page.keyboard.press("Control+f");
    await page.waitForSelector(".cm-panels .cm-search");
    const covered = await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
      const panel = /** @type {HTMLElement} */ (document.querySelector(".cm-panels:has(.cm-search)"));
      const box = panel.getBoundingClientRect();
      const menu = /** @type {HTMLElement} */ (document.getElementById("actions"));
      menu.hidden = false;
      Object.assign(menu.style, { left: `${box.left + 20}px`, top: `${box.top + 4}px` });
      const { left, top, width } = menu.getBoundingClientRect();
      const hit = menu.contains(document.elementFromPoint(left + width / 2, top + 8));
      menu.hidden = true;
      view.focus();
      return !hit;
    });
    assert.equal(covered, false, "the search panel lies over the action menu");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the line of the caret stays in view when a message takes room below the text, and a caret out of view is left there", async () => {
  const app = await openLetter(browser, szd.origin, { device: { viewport: { width: 1366, height: 500 } } });
  try {
    const { page } = app;
    // The caret on the last whole line in view.
    const box = await page.locator("#editor .cm-scroller").boundingBox();
    assert.ok(box);
    await page.mouse.click(box.x + 200, box.y + box.height - 30);
    const place = () =>
      page.evaluate(() => {
        const line = /** @type {Element} */ (document.querySelector("#editor .cm-activeLine")).getBoundingClientRect();
        const scroller = /** @type {Element} */ (document.querySelector("#editor .cm-scroller")).getBoundingClientRect();
        return { bottom: line.bottom - scroller.bottom, height: scroller.height };
      });
    const before = await place();
    const tall = (/** @type {boolean} */ on) => page.evaluate((on) => (/** @type {HTMLElement} */ (document.getElementById("xml-status")).style.minBlockSize = on ? "8rem" : ""), on);
    await tall(true);
    await page.waitForTimeout(300);
    const after = await place();
    assert.ok(after.height < before.height - 60, "nothing took room from the text");
    assert.ok(after.bottom <= 1, `the line of the caret ends ${after.bottom} px below the text`);
    await tall(false);
    await page.waitForTimeout(200);
    // A caret the person scrolled away from does not pull the text back.
    // It stands below the view here, on a line further down than the view reaches from the top.
    const scrolled = (by = 0) => page.evaluate((by) => (/** @type {Element} */ (document.querySelector("#editor .cm-scroller")).scrollTop += by), by);
    await scrolled(900);
    await page.waitForTimeout(300);
    await page.mouse.click(box.x + 200, box.y + box.height / 2);
    await scrolled(-1e6);
    await page.waitForTimeout(500);
    const top = await scrolled();
    await tall(true);
    await page.waitForTimeout(300);
    assert.equal(await scrolled(), top);
  } finally {
    await app.close();
  }
});

test("textView.first opens a document in the text view, says that it loads, and gives way to the view the person chose", { timeout: 60000 }, async () => {
  const slot = /textView: \{/.test(SZD);
  const app = await openEditor(browser, szd.origin, {
    path: DOC,
    prepare: async (context) => {
      if (!slot) return withSlots('  textView: { first: "text" },\n')(context);
      await context.route(`${szd.origin}/edition/edition.js`, (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: SZD.replace("textView: {", 'textView: { first: "text",') }));
    },
  });
  try {
    const { page } = app;
    const view = () => page.getAttribute("#workspace", "data-view");
    await page.waitForFunction(() => document.getElementById("workspace")?.dataset.view === "text", null, { timeout: 15000 });
    assert.equal(await page.evaluate(() => document.getElementById("workspace")?.hasAttribute("data-opening")), false);
    await page.click("#view-xml");
    await page.reload();
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    await page.waitForTimeout(500);
    assert.notEqual(await view(), "text", "the slot overrules the choice of the person");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("readingVersion touch gives a tablet the text and the page beside each other to read, which without it is a full editor", { timeout: 60000 }, async () => {
  const device = { viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true };
  for (const touch of [true, false]) {
    const app = await openEditor(browser, szd.origin, { path: DOC, device, prepare: touch ? withSlots('  readingVersion: "touch",\n') : undefined });
    try {
      const { page } = app;
      await page.waitForFunction(() => document.querySelector(".cm-content"), null, { timeout: 15000 });
      await page.waitForTimeout(1000);
      assert.equal(await page.evaluate(() => "reading" in document.documentElement.dataset), touch);
      assert.equal(await offered(page, "#tei-save"), !touch);
      const sides = await page.evaluate(() => [".pane-text", ".pane-image"].map((s) => {
        const pane = /** @type {Element} */ (document.querySelector(s));
        const { left, top, width } = pane.getBoundingClientRect();
        return { seen: pane.checkVisibility({ visibilityProperty: true }), left, top, width };
      }));
      assert.ok(sides[0].seen && sides[1].seen && sides[1].left >= sides[0].left + sides[0].width - 1 && Math.abs(sides[0].top - sides[1].top) < 2, JSON.stringify(sides));
      if (touch) assert.equal(await page.isVisible("#reading-switch"), false, "both panes show and the switch stands there as well");
    } finally {
      await app.close();
    }
  }
});

test("without a facsimile the right pane says that there is none", async () => {
  const app = await openEditor(browser, codex.origin, {
    path: "/?doc=data/kodex-buch.xml",
    expected: [],
    prepare: async (context) => {
      await context.route(`${codex.origin}/data/kodex-buch.xml`, (route) => route.fulfill({ status: 200, contentType: "application/xml", body: BOOK.replace(/<xi:include[^>]*\/>/g, "").replace(/<pb[^>]*\/>/g, "") }));
    },
  });
  try {
    await app.page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    const said = await app.page.evaluate(() => getComputedStyle(/** @type {Element} */ (document.getElementById("viewer")), "::after").content);
    assert.match(said, /Zu diesem Dokument ist kein Bild geladen\./);
  } finally {
    await app.close();
  }
});
