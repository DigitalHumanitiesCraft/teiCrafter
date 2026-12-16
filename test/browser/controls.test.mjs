// The small controls around the editor: the search panel in the dark scheme,
// the font size behind one button, the button for another facsimile in the
// facsimile toolbar and the overview of the keyboard shortcuts.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { launch, openLetter, startServer } from "./harness.mjs";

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

test("the buttons of the search panel are readable in the dark scheme: no light gradient behind their light text", async () => {
  const app = await openLetter(browser, server.origin, { device: { colorScheme: "dark" } });
  try {
    const { page } = app;
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+f");
    await page.waitForSelector(".cm-panels .cm-search", { timeout: 3000 });
    const looks = await page.evaluate(() =>
      [...document.querySelectorAll(".cm-panels button")].map((b) => {
        const s = getComputedStyle(b);
        return { image: s.backgroundImage, color: s.color, back: s.backgroundColor };
      }),
    );
    assert.ok(looks.length > 0);
    for (const look of looks) assert.equal(look.image, "none", `a search button keeps the gradient ${look.image} behind ${look.color}`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the font size is one button in the toolbar whose panel holds smaller, reset and larger, below the button and inside the window, also at 360 px", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    assert.equal(await page.isVisible("#zoom-in"), false, "the size buttons stand in the toolbar");
    assert.equal(await page.locator(".pane-text > .toolbar > #size-button").count(), 1);
    for (const width of [1280, 360]) {
      await page.setViewportSize({ width, height: width === 360 ? 740 : 800 });
      await page.click("#size-button");
      for (const id of ["zoom-out", "zoom-reset", "zoom-in"]) assert.equal(await page.isVisible(`#${id}`), true, `${id} missing in the panel at ${width} px`);
      const [button, panel] = await Promise.all([page.locator("#size-button").boundingBox(), page.locator("#size-panel").boundingBox()]);
      assert.ok(panel && button && panel.y >= button.y + button.height - 1 && panel.y < button.y + button.height + 24, `the panel is not below its button at ${width} px`);
      assert.ok(panel.x >= 0 && panel.x + panel.width <= width, `the panel leaves the window at ${width} px`);
      await page.keyboard.press("Escape");
      assert.equal(await page.isVisible("#size-panel"), false, "Escape does not close the panel");
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    const size = () => page.evaluate(() => Number.parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector(".cm-editor"))).fontSize));
    const before = await size();
    await page.click("#size-button");
    await page.click("#zoom-in");
    assert.ok((await size()) > before, "larger did not enlarge the code");
    assert.equal(await page.locator("#zoom-reset").textContent(), "110 %");
    await page.click("#zoom-reset");
    assert.equal(await size(), before);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("without anchor positioning the font size panel is placed below its button by the script", async () => {
  const app = await openLetter(browser, server.origin, {
    prepare: (context) =>
      context.addInitScript(() => {
        const supports = CSS.supports.bind(CSS);
        CSS.supports = (/** @type {string} */ a, /** @type {string} */ b) => !String(a).startsWith("position-area") && supports(a, b);
        document.addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("style"), { textContent: ".size-panel { position-area: none !important; }" })));
      }),
  });
  try {
    const { page } = app;
    await page.click("#size-button");
    // The toggle event of a popover comes in a task after the click.
    await page.waitForFunction(() => document.getElementById("size-panel")?.style.top, null, { timeout: 2000 }).catch(() => {});
    const [button, panel] = await Promise.all([page.locator("#size-button").boundingBox(), page.locator("#size-panel").boundingBox()]);
    assert.ok(panel && button && panel.y >= button.y + button.height - 1 && panel.y < button.y + button.height + 24, `the panel stands at ${JSON.stringify(panel)}, its button at ${JSON.stringify(button)}`);
    assert.ok(panel.x + panel.width <= button.x + button.width + 1);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("another facsimile is an icon button in the facsimile toolbar, left of the hide button, that keeps its icon and says what it does", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    const order = await page.evaluate(() => [...document.querySelectorAll(".facs-bar > button")].map((b) => b.id));
    assert.deepEqual(order.slice(-2), ["source-toggle", "facs-hide"]);
    // The manifest of the letter is not served here, so the field may have opened on its own.
    if ((await page.getAttribute("#source-toggle", "aria-expanded")) === "true") await page.click("#source-toggle");
    assert.equal(await page.isVisible("#iiif-url"), false);
    assert.equal(await page.getAttribute("#source-toggle", "aria-label"), "Anderes Faksimile laden");
    await page.click("#source-toggle");
    assert.equal(await page.isVisible("#iiif-url"), true);
    assert.equal(await page.getAttribute("#source-toggle", "aria-expanded"), "true");
    assert.equal(await page.getAttribute("#source-toggle", "aria-label"), "Adressfeld schließen");
    assert.equal(await page.locator("#source-toggle svg use").count(), 1, "the icon was replaced by text");
    await page.keyboard.press("Escape");
    assert.equal(await page.isVisible("#iiif-url"), false);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "source-toggle");
    assert.equal(await page.locator("#source-toggle svg use").count(), 1);
    assert.equal(await page.getAttribute("#source-toggle", "aria-label"), "Anderes Faksimile laden");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
