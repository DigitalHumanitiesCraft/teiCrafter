// TC-FAC-03 and TC-VAL-07 in the page: the trial edition under
// test/editions/codex names an image service for graphic/@url and places the
// line zones of its book in another document. The book shows the image of the
// surface each page break names through that service, and its pointers into
// the other document are said as not checked and count as no open work. The
// edition under test/editions/images, which fills neither slot, loads the
// image from the address the document writes and reports the pointers as
// missing. The image service is a stand-in on the browser context.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { docState, launch, openEditor, startServer } from "./harness.mjs";

const CODEX = join(import.meta.dirname, "..", "editions", "codex");
const IMAGES = join(import.meta.dirname, "..", "editions", "images");
const BOOK = await readFile(join(CODEX, "data", "buch.tei.xml"), "utf8");
/** The only image the stand-in serves, for every request of an image. */
const PAGE_IMAGE = await readFile(new URL("../../docs/core/vendor/openseadragon/images/home_rest.png", import.meta.url));
const SERVICE = /^https:\/\/iiif\.example\.org\/images\/(\d{8})\.jp2\/info\.json$/;

/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser?.close();
});

/**
 * A stand-in of an IIIF Image API service of level 0 with one size, which is
 * not a recorded answer of any real service: info.json for every image, and
 * the same small picture for every image request. It records what was asked.
 * @param {string[]} asked
 */
const imageService = (asked) => async (/** @type {import("playwright").BrowserContext} */ context) => {
  await context.route("https://iiif.example.org/**", (route) => {
    const url = route.request().url();
    asked.push(url);
    const id = url.replace(/\/info\.json$/, "");
    if (SERVICE.test(url)) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({ "@context": "http://iiif.io/api/image/2/context.json", "@id": id, protocol: "http://iiif.io/api/image", width: 64, height: 64, sizes: [{ width: 64, height: 64 }], profile: ["http://iiif.io/api/image/2/level0.json"] }),
      });
    }
    return route.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: PAGE_IMAGE });
  });
};

/** Waits until the stand-in was asked for an address. @param {import("playwright").Page} page @param {string[]} asked @param {(url: string) => boolean} wanted */
async function askedFor(page, asked, wanted) {
  for (let i = 0; i < 150 && !asked.some(wanted); i++) await page.waitForTimeout(100);
  assert.ok(asked.some(wanted), `the stand-in was asked only for ${asked.join(", ")}`);
}

/** @param {import("playwright").Page} page @param {RegExp} name */
const viewerNamed = (page, name) => page.waitForFunction((source) => new RegExp(source).test(document.getElementById("viewer")?.getAttribute("aria-label") ?? ""), name.source, { timeout: 15000 });
/** @param {import("playwright").Page} page @param {RegExp} pattern */
const statusShows = (page, pattern) => page.waitForFunction((source) => new RegExp(source).test(document.getElementById("xml-status")?.textContent ?? ""), pattern.source, { timeout: 15000 });

test("TC-FAC-03 TC-VAL-07 a book cut from a codex shows the surface its page break names through the image service, and its pointers into another document are not checked and no open work", { timeout: 60000 }, async () => {
  const server = await startServer(CODEX);
  /** @type {string[]} */
  const asked = [];
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/buch.tei.xml", expected: [], prepare: imageService(asked) });
  const { page } = app;
  try {
    await viewerNamed(page, /Seite 1v, Bild 00000010\.jpg/);
    // The viewer asks the service for a picture once it has read the description.
    await askedFor(page, asked, (url) => url.startsWith("https://iiif.example.org/images/00000010.jp2/full/"));
    assert.equal(asked[0], "https://iiif.example.org/images/00000010.jp2/info.json", "the first page shows the second surface, which its page break names");
    assert.ok(!asked.some((url) => url.includes("00000009")), "the first surface, which no page break names, is not asked");
    await page.click("#page-next");
    await viewerNamed(page, /Seite 2r, Bild 00000011\.jpg/);
    await askedFor(page, asked, (url) => url === "https://iiif.example.org/images/00000011.jp2/info.json");
    await statusShows(page, /3 Verweise führen in Dateien, die nicht mit geöffnet sind\. Das ist kein Fehler\./);
    assert.doesNotMatch(/** @type {string} */ (await page.textContent("#xml-status")), /Zone für/, "no pointer is reported as missing");
    const [, detail] = await docState(page);
    assert.doesNotMatch(detail, /offene Stelle/, "the pointers not checked count as no open work");
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-FAC-03 TC-VAL-07 an edition without the two slots loads the image from the address the document writes and names the pointers without a target as faults of the opened file, beside no open place", { timeout: 60000 }, async () => {
  const server = await startServer(IMAGES);
  /** @type {string[]} */
  const images = [];
  const app = await openEditor(browser, server.origin, {
    path: "/?doc=data/buch.tei.xml",
    expected: [],
    prepare: async (context) => {
      await context.route(`${server.origin}/data/buch.tei.xml`, (route) => route.fulfill({ status: 200, contentType: "application/xml", body: BOOK }));
      await context.route(`${server.origin}/data/*.jpg`, (route) => {
        images.push(route.request().url().slice(server.origin.length));
        return route.continue();
      });
    },
  });
  const { page } = app;
  try {
    await statusShows(page, /Keine eindeutige Faksimilefläche oder Zone für #line_10_1/);
    assert.doesNotMatch(/** @type {string} */ (await page.textContent("#xml-status")), /nicht geprüft/);
    await statusShows(page, /#line_10_1[^#]*Beim Öffnen vorhanden/);
    await page.waitForFunction(() => document.getElementById("work-label")?.textContent === "Keine offenen Stellen", null, { timeout: 15000 });
    await page.waitForFunction(() => /Seite 1v: Das Bild 00000010\.jpg ließ sich nicht laden/.test(document.getElementById("iiif-status")?.textContent ?? ""), null, { timeout: 15000 });
    assert.equal(images[0], "/data/00000010.jpg");
  } finally {
    await app.close();
    await server.close();
  }
});
