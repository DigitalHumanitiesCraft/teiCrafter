// TC-FAC-04 in the page: the trial edition under test/editions/codex names
// facsimileZones, so the book file kodex-buch.xml shows the line zones of its
// facsimile companion over the image of the page shown, marks the zones of
// the lines the selection covers, and a zone clicked in the image puts the
// caret on its line, or says that several lines name it. A list of types
// filters the zones, an image of another aspect ratio draws none, and the
// same edition without the slot draws no zone. The image service is a
// stand-in on the browser context, which answers every image with one small
// picture of the size its description states. Variants of the edition and
// its files are answered by routes.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { caretAfter, launch, openEditor, startServer } from "./harness.mjs";
import { selectText } from "./scenario.mjs";

const CODEX = join(import.meta.dirname, "..", "editions", "codex");
const EDITION = await readFile(join(CODEX, "edition", "edition.js"), "utf8");
const BOOK = await readFile(join(CODEX, "data", "kodex-buch.xml"), "utf8");
const FACS = await readFile(join(CODEX, "data", "kodex-buch.facs.xml"), "utf8");
const PAGE_IMAGE = await readFile(new URL("../../docs/core/vendor/openseadragon/images/home_rest.png", import.meta.url));

/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser?.close();
});

/**
 * A stand-in of an IIIF Image API service of level 0 whose images are square,
 * as the surfaces of the fixture are, or of the height given.
 * @param {import("playwright").BrowserContext} context @param {number} [height]
 */
async function imageService(context, height = 64) {
  await context.route("https://iiif.example.org/**", (route) => {
    const url = route.request().url();
    if (url.endsWith("/info.json")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({ "@context": "http://iiif.io/api/image/2/context.json", "@id": url.replace(/\/info\.json$/, ""), protocol: "http://iiif.io/api/image", width: 64, height, sizes: [{ width: 64, height }], profile: ["http://iiif.io/api/image/2/level0.json"] }),
      });
    }
    return route.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: PAGE_IMAGE });
  });
}

/** The zones drawn over the image, each with whether it is marked. @param {import("playwright").Page} page */
const drawn = (page) =>
  page.evaluate(() => [...document.querySelectorAll("#viewer .zones polygon")].map((p) => `${/** @type {SVGElement} */ (p).dataset.zone}${/** @type {SVGElement} */ (p).dataset.current === undefined ? "" : "*"}`));

/** Waits until the zones drawn are the expected ones. @param {import("playwright").Page} page @param {string[]} expected */
async function zonesAre(page, expected) {
  await page.waitForFunction(
    (want) => JSON.stringify([...document.querySelectorAll("#viewer .zones polygon")].map((p) => `${/** @type {SVGElement} */ (p).dataset.zone}${/** @type {SVGElement} */ (p).dataset.current === undefined ? "" : "*"}`)) === JSON.stringify(want),
    expected,
    { timeout: 15000 },
  ).catch(async () => assert.deepEqual(await drawn(page), expected));
}

test("TC-FAC-04 the zones of the page shown are drawn over its image, the zone of the caret's line is marked, and a zone clicked in the image puts the caret on its line", { timeout: 60000 }, async () => {
  const server = await startServer(CODEX);
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/kodex-buch.xml", expected: [], prepare: imageService });
  const { page } = app;
  try {
    await page.waitForFunction(() => /Seite 1v, Bild 00000010\.jpg/.test(document.getElementById("viewer")?.getAttribute("aria-label") ?? ""), null, { timeout: 15000 });
    // The zones lie in the facsimile companion; only those of the surface of page 1v are drawn.
    await zonesAre(page, ["line_10_1", "line_10_2"]);

    await caretAfter(page, "mitten im Kodex.");
    await zonesAre(page, ["line_10_1", "line_10_2*"]);
    // A selection over both lines marks both zones.
    await caretAfter(page, "Hier beginnt das Buch");
    await page.keyboard.press("Shift+ArrowDown");
    await zonesAre(page, ["line_10_1*", "line_10_2*"]);
    await caretAfter(page, "mitten im Kodex.");
    await zonesAre(page, ["line_10_1", "line_10_2*"]);

    // Break the second pointer in memory. The first line must never stand in for it.
    await selectText(page, "line_10_2");
    await page.keyboard.insertText("line_10_9");
    await caretAfter(page, "mitten im Kodex.");
    await zonesAre(page, ["line_10_1", "line_10_2"]);
    await page.keyboard.press("Control+z");
    await caretAfter(page, "mitten im Kodex.");
    await zonesAre(page, ["line_10_1", "line_10_2*"]);

    // The zone of the first line, clicked in the image, puts the caret on that line.
    const box = await page.locator('#viewer polygon[data-zone="line_10_1"]').boundingBox();
    assert.ok(box, "the zone has a place on the screen");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await zonesAre(page, ["line_10_1*", "line_10_2"]);
    const line = await page.evaluate(() => document.querySelector("#editor .cm-activeLine")?.textContent ?? "");
    assert.match(line, /Hier beginnt das Buch/, "the caret stands on the line of the zone");

    // Turning the page draws the zones of the next surface alone.
    await page.click("#page-next");
    await page.waitForFunction(() => /Seite 2r, Bild 00000011\.jpg/.test(document.getElementById("viewer")?.getAttribute("aria-label") ?? ""), null, { timeout: 15000 });
    // The caret stands behind the page break, before the first line, so no zone is marked until it reaches one.
    await zonesAre(page, ["line_11_1"]);
    await caretAfter(page, "Die zweite Seite");
    await zonesAre(page, ["line_11_1*"]);
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-FAC-04 a missing line target clears the outline and returning restores it", { timeout: 60000 }, async () => {
  const server = await startServer(CODEX);
  const book = BOOK.replace('<lb facs="#line_10_2"/>', '<lb facs="#missing"></lb>');
  const app = await openEditor(browser, server.origin, {
    path: "/?doc=data/kodex-buch.xml",
    expected: [],
    prepare: async (context) => {
      await imageService(context);
      await context.route(`${server.origin}/data/kodex-buch.xml`, (route) => route.fulfill({ contentType: "application/xml", body: book }));
    },
  });
  const { page } = app;
  try {
    await caretAfter(page, "Hier beginnt das Buch");
    await zonesAre(page, ["line_10_1*", "line_10_2"]);
    await caretAfter(page, "mitten im Kodex.");
    await zonesAre(page, ["line_10_1", "line_10_2"]);
    assert.equal(await page.locator("#zone-status").innerText(), "Keine Bildzone zugeordnet.");
    await caretAfter(page, "Hier beginnt das Buch");
    await zonesAre(page, ["line_10_1*", "line_10_2"]);
    assert.equal(await page.locator("#zone-status").isVisible(), false);
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-FAC-04 the same edition without facsimileZones draws no zone over the image", { timeout: 60000 }, async () => {
  const server = await startServer(CODEX);
  const without = EDITION.replace(/\n\s*facsimileZones: \{[^}]*\},\n/, "\n");
  assert.notEqual(without, EDITION, "the slot was taken out of the edition");
  const app = await openEditor(browser, server.origin, {
    path: "/?doc=data/kodex-buch.xml",
    expected: [],
    prepare: async (context) => {
      await imageService(context);
      await context.route(`${server.origin}/edition/edition.js`, (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: without }));
    },
  });
  const { page } = app;
  try {
    await page.waitForFunction(() => /Seite 1v, Bild 00000010\.jpg/.test(document.getElementById("viewer")?.getAttribute("aria-label") ?? ""), null, { timeout: 15000 });
    // The image has opened when the viewer holds a drawn canvas that is not blank.
    await page.waitForFunction(() => document.getElementById("viewer")?.dataset.blank === undefined && !!document.querySelector("#viewer canvas"), null, { timeout: 15000 });
    await caretAfter(page, "mitten im Kodex.");
    await page.waitForTimeout(500);
    assert.deepEqual(await drawn(page), []);
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-FAC-04 a list of types draws only zones of those types, and a zone two lines of the page point to says so and leaves the caret", { timeout: 60000 }, async () => {
  const server = await startServer(CODEX);
  const edition = EDITION.replace('facsimileZones: { lineBreak: "lb", attribute: "facs" }', 'facsimileZones: { lineBreak: "lb", attribute: "facs", type: ["Line"] }');
  assert.notEqual(edition, EDITION);
  const facs = FACS.replace('xml:id="line_10_1"', 'xml:id="line_10_1" type="Line"').replace('xml:id="line_10_2"', 'xml:id="line_10_2" type="Column"');
  const book = BOOK.replace('facs="#line_10_2"', 'facs="#line_10_1"');
  assert.notEqual(book, BOOK);
  const app = await openEditor(browser, server.origin, {
    path: "/?doc=data/kodex-buch.xml",
    expected: [],
    prepare: async (context) => {
      await imageService(context);
      await context.route(`${server.origin}/edition/edition.js`, (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: edition }));
      await context.route(`${server.origin}/data/kodex-buch.xml`, (route) => route.fulfill({ status: 200, contentType: "application/xml", body: book }));
      await context.route(`${server.origin}/data/kodex-buch.facs.xml`, (route) => route.fulfill({ status: 200, contentType: "application/xml", body: facs }));
    },
  });
  const { page } = app;
  try {
    // Only the zone of the type Line is drawn; line_11_1 on the next page has no type.
    await zonesAre(page, ["line_10_1"]);
    // The caret stands in the header, which counts to the first page, away from both lines.
    await caretAfter(page, "Erfunden.");
    const before = await page.evaluate(() => document.querySelector("#editor .cm-activeLine")?.textContent ?? "");
    const box = await page.locator('#viewer polygon[data-zone="line_10_1"]').boundingBox();
    assert.ok(box);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForFunction(() => /2 Zeilen dieser Seite verweisen auf die Zone line_10_1/.test(document.getElementById("iiif-status")?.textContent ?? ""), null, { timeout: 15000 });
    assert.match(before, /Erfunden/);
    assert.equal(await page.evaluate(() => document.querySelector("#editor .cm-activeLine")?.textContent ?? ""), before, "the caret stays where it was");
    await page.click("#page-next");
    await page.waitForFunction(() => /Seite 2r/.test(document.getElementById("viewer")?.getAttribute("aria-label") ?? ""), null, { timeout: 15000 });
    await page.waitForTimeout(500);
    assert.deepEqual(await drawn(page), []);
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-FAC-04 an image of another aspect ratio than its surface draws no zone and says why", { timeout: 60000 }, async () => {
  const server = await startServer(CODEX);
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/kodex-buch.xml", expected: [], prepare: (context) => imageService(context, 32) });
  const { page } = app;
  try {
    await page.waitForFunction(() => /anderes Seitenverhältnis/.test(document.getElementById("iiif-status")?.textContent ?? ""), null, { timeout: 15000 });
    assert.deepEqual(await drawn(page), []);
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-FAC-04 TC-NFR-05 the pages turned by keyboard forth and back show image and zones of each page, and the focus stays with the page buttons", { timeout: 60000 }, async () => {
  const server = await startServer(CODEX);
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/kodex-buch.xml", expected: [], prepare: imageService });
  const { page } = app;
  const shows = (/** @type {string} */ named) => page.waitForFunction((n) => document.getElementById("viewer")?.getAttribute("aria-label")?.includes(n), named, { timeout: 15000 });
  const focused = () => page.evaluate(() => document.activeElement?.id);
  try {
    await shows("Seite 1v, Bild 00000010.jpg");
    await zonesAre(page, ["line_10_1", "line_10_2"]);
    await page.focus("#page-next");
    await page.keyboard.press("Enter");
    await shows("Seite 2r, Bild 00000011.jpg");
    await zonesAre(page, ["line_11_1"]);
    assert.equal(await focused(), "page-prev", "the last page has no next one, so the focus goes to the way back");
    await page.keyboard.press("Enter");
    await shows("Seite 1v, Bild 00000010.jpg");
    await zonesAre(page, ["line_10_1", "line_10_2"]);
    assert.equal(await focused(), "page-next");
  } finally {
    await app.close();
    await server.close();
  }
});
