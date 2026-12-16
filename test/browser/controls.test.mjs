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
