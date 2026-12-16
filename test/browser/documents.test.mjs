// The documents dialog (counts, state icons, collection setup, the search
// selected on reopening) and every document of the working set loaded from the
// list. Ported from the single script that held the browser checks before; each check keeps its name from there.

import { after, before, test } from "node:test";
import { readFileSync } from "node:fs";
import { launch, startServer } from "./harness.mjs";
import { ALL_DOCS, INDEX, chooseDocument, label, scenario } from "./scenario.mjs";

/** The title as the header shows it: without the shelfmark the converter appends to some. @param {string} title */
const shownTitle = (title) => title.replace(/, SZ-\S+$/, "");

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
      "each collection names its documents and those with open spots, and no accepted ones where there are none",
      heading === `${first.length} Dokumente, ${first.filter((d) => d.open > 0).length} mit offenen Stellen` && first.every((d) => d.status !== "approved"),
      heading,
    );
    const openDoc = ALL_DOCS.find((d) => d.open > 0);
    check(
      "a document with open spots shows them as a named icon",
      (await page.locator(`.doc-item[data-object="${openDoc.objectId}"]`).locator(`svg[aria-label='${openDoc.open === 1 ? "1 offene Stelle" : `${openDoc.open} offene Stellen`}']`).count()) === 1,
    );
    check("the list also opens a file of the computer", await page.isVisible("#tei-open"));
    const tagebuch = ALL_DOCS.find((d) => d.title === "Tagebuch 1918");
    await page.fill("#docs-query", tagebuch.shelfmark);
    check("the search finds a document by its shelfmark", (await page.locator(".doc-item").count()) === 1 && (await page.locator(`.doc-item[data-object="${tagebuch.objectId}"]`).count()) === 1);
    await page.fill("#docs-query", "Lebensdokumente");
    check("the search finds the documents of a collection by its name", (await page.locator(".doc-item").count()) === INDEX.collections.find((c) => c.key === "lebensdokumente").documents.length);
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
    // The document is the working letter; its title takes the shelfmark off, which the list shows.
    await chooseDocument(page, "o_szd.1222");
    await page.waitForFunction(() => document.getElementById("work-label")?.textContent === "7 offene Stellen");
    check("the header shows the title alone", (await label(page, "#doc-title")) === "Brief an Anna Meingast vom 4. Januar 1935", await label(page, "#doc-title"));
    // The shelfmark the title gave up stands in the description of the title and in its tooltip.
    check("the description of the title names the shelfmark", (await label(page, "#doc-meta")) === "o_szd.1222.tei.xml | Signatur SZ-SAM/B7.52 | Stefan Zweig Digital", await label(page, "#doc-meta"));
    await page.hover("#docs-button");
    await page.waitForSelector("#tooltip:popover-open");
    const titleTip = await page.locator("#tooltip").innerText();
    check("the tooltip of the title names the shelfmark below its action", /^Dokument wechseln\s+Signatur SZ-SAM\/B7\.52$/.test(titleTip), titleTip);
    await page.mouse.move(640, 700);
    await page.hover("#work-button");
    await page.waitForSelector("#tooltip:popover-open");
    const tip = await page.locator("#tooltip").innerText();
    check("the tooltip of the open spots names the step, its key and the kinds", /^Nächste offene Stelle\s+F8\s+Streichung 1, Unsicher 3, Ergänzung 3$/.test(tip), tip);
    check("the tooltip describes its control while it shows", (await page.getAttribute("#work-button", "aria-describedby")) === "tooltip");
    await page.keyboard.press("Escape");
    check("Escape takes the tooltip away", (await page.locator("#tooltip:popover-open").count()) === 0 && (await page.getAttribute("#work-button", "aria-describedby")) === null);
    await page.mouse.move(5, 500);
    await page.focus("#view-text");
    await page.keyboard.press("Shift+Tab");
    check("the keyboard shows a tooltip too", (await page.locator("#tooltip:popover-open").innerText()) === "TEI-Quelltext");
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
      timings.push({ id: d.objectId, kb: Math.round(Buffer.byteLength(readFileSync(new URL(`../editions/szd/${d.path}`, import.meta.url))) / 1024), load, typing });
      if (wf !== "Wohlgeformt" || errors.length > before || (await label(page, "#save-state")) || title !== shownTitle(d.title)) {
        problems.push(`${d.objectId}: ${wf}, ${errors.slice(before).join(" ") || "no errors"}, title "${title}"`);
      }
    }
    check(`all ${ALL_DOCS.length} documents load well-formed without console errors`, problems.length === 0, problems.slice(0, 4).join(" | "));
    const slow = timings.filter((t) => t.load > 3000);
    check("no document takes more than 3 s to load", slow.length === 0, slow.map((t) => `${t.id} ${t.load} ms`).join(", "));
  t.diagnostic(`Load and typing times, largest documents: ${[...timings].sort((a, b) => b.kb - a.kb).slice(0, 5).map((x) => `${x.id} ${x.kb} KB ${x.load}/${x.typing} ms`).join(", ")}`);
  });
});
