// UI polish regressions for 0.4.1-dev: initial loading indicator while booting
// and loading ?doc=, AI proposals button ellipsis and cancel feedback,
// validation tooltip staying clear of the header title button, and clearing a
// stale ?doc= query parameter when creating a new document or opening a local file.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { LETTER, LETTER_MANIFEST, launch, openEditor, openLetter, startServer, started, status } from "./harness.mjs";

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

test("opening the editor shows a visible loading indicator while booting and removes it once ready", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  /** @type {() => void} */
  let releaseShell = () => {};
  const shellHeld = new Promise((resolve) => (releaseShell = /** @type {() => void} */ (resolve)));
  await context.route(`${server.origin}/core/shell.html`, async (route) => {
    await shellHeld;
    await route.continue();
  });
  const page = await context.newPage();
  try {
    await page.goto(`${server.origin}/`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#boot-loading", { state: "visible", timeout: 3000 });
    const role = await page.getAttribute("#boot-loading", "role");
    const text = (await page.textContent("#boot-loading"))?.trim() ?? "";
    assert.equal(role, "status");
    assert.ok(text.length > 0, "loading indicator has text");
    releaseShell();
    await started(page);
    await page.waitForSelector("#start", { state: "visible", timeout: 5000 });
    assert.equal(await page.locator("#boot-loading").count(), 0, "loading indicator is removed once ready");
  } finally {
    releaseShell();
    await context.close();
  }
});

test("loading indicator stays visible while ?doc= fetches and disappears once the document opens", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.route("**/*", (route) => (route.request().url().startsWith(`${server.origin}/`) ? route.continue() : route.abort()));
  /** @type {() => void} */
  let releaseDoc = () => {};
  const docHeld = new Promise((resolve) => (releaseDoc = /** @type {() => void} */ (resolve)));
  await context.route(`${server.origin}/data/o_szd.1222.tei.xml`, async (route) => {
    await docHeld;
    await route.continue();
  });
  const page = await context.newPage();
  try {
    await page.goto(`${server.origin}/?doc=data/o_szd.1222.tei.xml`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".app-header", { state: "visible", timeout: 5000 });
    assert.equal(await page.isVisible("#boot-loading"), true, "loading indicator stays visible while ?doc= loads");
    releaseDoc();
    await page.waitForSelector(".cm-content", { state: "visible", timeout: 10000 });
    assert.equal(await page.locator("#boot-loading").count(), 0, "loading indicator is removed once the document opens");
  } finally {
    releaseDoc();
    await context.close();
  }
});

test("AI proposals button carries an ellipsis and cancelling file selection reports status", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    const label = (await page.locator("#proposals-button").textContent())?.trim() ?? "";
    assert.equal(label, "KI-Vorschläge …");
    await page.dispatchEvent("#proposals-file", "cancel");
    assert.equal(await status(page), "Keine KI-Vorschläge geladen: Die Dateiauswahl wurde abgebrochen.");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the validation button tooltip does not overlap the header or document title button", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await page.click("#check-button");
    await page.waitForFunction(() => document.getElementById("check-label")?.textContent === "Gültig", null, { timeout: 30000 });
    // The press hid the tooltip, and only a pointer that comes anew brings it back.
    await page.mouse.move(0, 0);
    await page.hover("#check-button");
    await page.waitForSelector("#tooltip:popover-open", { timeout: 3000 });
    const [tip, header, docsBtn, checkBtn] = await Promise.all([
      page.locator("#tooltip").boundingBox(),
      page.locator(".app-header").boundingBox(),
      page.locator("#docs-button").boundingBox(),
      page.locator("#check-button").boundingBox(),
    ]);
    assert.ok(tip && header && docsBtn && checkBtn);
    assert.ok(tip.y >= header.y + header.height - 0.5, `tooltip y=${tip.y} overlaps header bottom=${header.y + header.height}`);
    assert.ok(tip.y >= checkBtn.y + checkBtn.height - 0.5, `tooltip y=${tip.y} should sit below check button bottom=${checkBtn.y + checkBtn.height}`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("creating a new document or dropping a local file clears a stale ?doc= query parameter", async () => {
  const app = await openEditor(browser, server.origin, {
    path: "/?doc=data/o_szd.1222.tei.xml",
    expected: [LETTER_MANIFEST, "https://gams.uni-graz.at/o:szd.9999/sdef:IIIF/getManifest"],
  });
  try {
    const { page } = app;
    await page.waitForSelector(".cm-content", { state: "visible", timeout: 10000 });
    assert.equal(new URL(page.url()).searchParams.get("doc"), "data/o_szd.1222.tei.xml");

    // Creating a new document clears ?doc=.
    await page.click("#docs-button");
    await page.click("#new-doc");
    await page.waitForSelector("#new-dialog[open]");
    await page.fill("#new-field-title", "Testbrief");
    await page.fill("#new-field-objectId", "o_szd.9999");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("Testbrief.tei.xml"), null, { timeout: 8000 });
    assert.equal(new URL(page.url()).searchParams.has("doc"), false, "creating a new document clears ?doc=");

    // Opening a served document again, then dropping a local file clears ?doc=.
    await page.goto(`${server.origin}/?doc=data/o_szd.1222.tei.xml`);
    await page.waitForSelector(".cm-content", { state: "visible", timeout: 10000 });
    assert.equal(new URL(page.url()).searchParams.get("doc"), "data/o_szd.1222.tei.xml");
    const dataTransfer = await page.evaluateHandle((b64) => {
      const dt = new DataTransfer();
      dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "lokal.tei.xml", { type: "application/xml" }));
      return dt;
    }, LETTER.toString("base64"));
    for (const type of ["dragenter", "dragover", "drop"]) await page.dispatchEvent("body", type, { dataTransfer });
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("lokal.tei.xml"), null, { timeout: 8000 });
    assert.equal(new URL(page.url()).searchParams.has("doc"), false, "dropping a local file clears ?doc=");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
