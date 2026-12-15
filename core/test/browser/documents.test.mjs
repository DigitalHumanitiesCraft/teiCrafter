// The documents dialog (counts, state icons, collection setup, the search
// selected on reopening) and every document of the working set loaded from the
// list. Ported from the single script that held the browser checks before; each check keeps its name from there.

import { after, before, test } from "node:test";
import { readFileSync } from "node:fs";
import { launch, startServer } from "./harness.mjs";
import { ALL_DOCS, INDEX, chooseDocument, label, scenario } from "./scenario.mjs";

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

test("the documents dialog: counts per collection, state icons, the collection setup, the search selected on reopening", async (t) => {
  await scenario(t, { browser, origin: server.origin }, async ({ check, open }) => {
    const { page, errors } = await open({ colorScheme: "light" });
    await page.click("#docs-button");
    const heading = await label(page, "#docs-list h3 .docs-progress");
    const first = INDEX.collections[0].documents;
    check(
      "each collection names its documents, accepted and open ones",
      heading === `${first.length} Dokumente | ${first.filter((d) => d.status === "approved").length} abgenommen | ${first.filter((d) => d.open > 0).length} mit offenen Stellen`,
      heading,
    );
    const openDoc = ALL_DOCS.find((d) => d.open > 0);
    check(
      "a document with open spots shows them as a named icon",
      (await page.locator(".doc-item", { hasText: openDoc.objectId }).locator(`svg[aria-label='${openDoc.open === 1 ? "1 offene Stelle" : `${openDoc.open} offene Stellen`}']`).count()) === 1,
    );
    check("the add chip defines a collection", (await page.getAttribute("#docs-add", "data-tip")).startsWith("Collection: "));
    await page.click("#docs-add");
    check("it explains how a collection is set up", (await page.isVisible("#docs-setup")) && (await label(page, "#docs-setup")).includes("node tools/build-document-index.mjs"));
    await page.fill("#docs-query", "Brief");
    await page.keyboard.press("Escape");
    check("Escape closes the list", !(await page.isVisible("#docs-dialog")));
    await page.click("#docs-button");
    check(
      "reopening selects the last search",
      await page.evaluate(() => {
        const q = document.getElementById("docs-query");
        return document.activeElement === q && q.selectionStart === 0 && q.selectionEnd === q.value.length && q.value === "Brief";
      }),
    );
    await page.keyboard.press("Escape");
    check("the badge and counter explain their terms", (await page.getAttribute("#doc-state", "data-tip")).startsWith("Arbeitsstand: ") && (await page.getAttribute("#work-button", "data-tip")).startsWith("F8 springt zur nächsten offenen Stelle."));
    check("no console errors (documents dialog run)", errors.length === 0, errors.slice(0, 3).join(" | "));
  });
});

test("every document of the working set loads from the list, well-formed and without console errors", async (t) => {
  await scenario(t, { browser, origin: server.origin }, async ({ check, open }) => {
  const timings = [];
    const { page, errors } = await open({ colorScheme: "light" });
    const frame = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
    const problems = [];
    // The open document cannot be chosen again, so the default comes last.
    for (const d of [...ALL_DOCS.slice(1), ALL_DOCS[0]]) {
      const before = errors.length;
      const file = d.path.split("/").pop();
      const started = Date.now();
      await chooseDocument(page, d.objectId);
      await page.waitForFunction((meta) => document.getElementById("doc-meta").textContent.startsWith(meta), `${file} |`, { timeout: 30000 });
      await frame();
      const load = Date.now() - started;
      const typed = Date.now();
      await page.keyboard.type("abcdefghij");
      await frame();
      const typing = Date.now() - typed;
      for (let i = 0; i < 5 && (await label(page, "#save-state")); i++) await page.keyboard.press("Control+z");
      await page.waitForTimeout(350);
      const wf = await label(page, "#wf-label");
      const title = (await label(page, "#doc-title")).replace(/\s+/g, " ");
      timings.push({ id: d.objectId, kb: Math.round(Buffer.byteLength(readFileSync(new URL(`../../docs/${d.path}`, import.meta.url))) / 1024), load, typing });
      if (wf !== "Wohlgeformt" || errors.length > before || (await label(page, "#save-state")) || title !== d.title) {
        problems.push(`${d.objectId}: ${wf}, ${errors.slice(before).join(" ") || "no errors"}, title "${title}"`);
      }
    }
    check(`all ${ALL_DOCS.length} documents load well-formed without console errors`, problems.length === 0, problems.slice(0, 4).join(" | "));
    const slow = timings.filter((t) => t.load > 3000);
    check("no document takes more than 3 s to load", slow.length === 0, slow.map((t) => `${t.id} ${t.load} ms`).join(", "));
  t.diagnostic(`Load and typing times, largest documents: ${[...timings].sort((a, b) => b.kb - a.kb).slice(0, 5).map((x) => `${x.id} ${x.kb} KB ${x.load}/${x.typing} ms`).join(", ")}`);
  });
});
