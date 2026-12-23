import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { serve } from "../serve.mjs";
import { launch } from "./harness.mjs";

test("Pages offers the guide prompt with or without clipboard access", async () => {
  const server = await serve({ pages: true });
  const browser = await launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(3000);
    const guide = await readFile(new URL("../../guide.md", import.meta.url), "utf8");
    const prompt = guide.replaceAll("\r\n", "\n").split("```text\n")[1].split("\n```")[0];
    await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async text => {
        if (innerWidth === 896) throw new Error("Permission denied");
        window.copied = text;
      },
    } }));
    for (const width of [320, 896, 1280, 3667]) {
      await page.setViewportSize({ width, height: 860 });
      await page.goto(server.origin);
      assert.equal(await page.textContent("#prompt"), prompt);
      assert.ok(await page.evaluate(() => [...document.images].every(img => img.naturalWidth)));
      await page.press("#copy", "Enter");
      if (width === 896) {
        assert.equal(await page.evaluate(() => getSelection().toString()), prompt);
        assert.match(await page.innerText('[role="status"]'), /selected/i);
      } else {
        assert.equal(await page.evaluate(() => window.copied), prompt);
        assert.match(await page.innerText('[role="status"]'), /copied/i);
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    }
    for (const path of ["/AGENTS.md", "/knowledge/project.md", "/.git/config"]) {
      assert.equal((await page.request.get(server.origin + path)).status(), 404);
    }
  } finally {
    await browser.close();
    await server.close();
  }
});
