// TC-FAC-05 to TC-FAC-07 in the page, on variants of the trial edition under
// test/editions/codex answered by routes: further kinds of zones are drawn
// for viewing and switched on and off, the zone of the caret's line comes
// into view by the smallest move, and a page and column are reached from the
// bar above the image and kept in the address. The image service is the
// stand-in of facsimile-zones.test.mjs, with images large enough to zoom into.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { caretAfter, launch, offered, openEditor, press, started, startServer } from "./harness.mjs";

const CODEX = join(import.meta.dirname, "..", "editions", "codex");
const EDITION = await readFile(join(CODEX, "edition", "edition.js"), "utf8");
const BOOK = await readFile(join(CODEX, "data", "kodex-buch.xml"), "utf8");
const FACS = await readFile(join(CODEX, "data", "kodex-buch.facs.xml"), "utf8");
const PAGE_IMAGE = await readFile(new URL("../../docs/core/vendor/openseadragon/images/home_rest.png", import.meta.url));
const PATH = "/?doc=data/kodex-buch.xml";

const ZONES = 'facsimileZones: { lineBreak: "lb", attribute: "facs" }';
const KINDS = `facsimileZones: { lineBreak: "lb", attribute: "facs", type: ["Line"], label: "Zeilen", kinds: [
    { type: "TextRegion", subtype: ["header"], label: "Kopfzeilen", style: "dashed" },
    { type: "ImageRegion", label: "Bilder", style: "dotted" },
  ] }`;
const PLACES = `pageNavigation: { label: "Folio" }, textView: { columnBreak: "cb", placeLabels: { page: "fol. {n}", column: "fol. {page} {column}" } }`;

/** Narrow line zones near the edges of the page, with a head and a picture as regions, and one line as wide as the page. */
const REGIONS = FACS.replaceAll('<zone xml:id="line_', '<zone type="Line" xml:id="line_')
  .replace("10,10 90,10 90,20 10,20", "45,4 55,4 55,7 45,7")
  .replace("10,30 90,30 90,40 10,40", "45,90 55,90 55,93 45,93")
  .replace('<zone type="Line" xml:id="line_10_1"', '<zone type="TextRegion" subtype="header" xml:id="head" ulx="40" uly="2" lrx="60" lry="9"/>\n    <zone type="ImageRegion" subtype="any" points="20,30 80,30 80,70 20,70"/>\n    <zone type="Line" xml:id="line_10_1"')
  .replace("10,10 90,10 90,20 10,20", "2,10 98,10 98,14 2,14");
/** The second page in two columns, the second of which begins with the wide line. */
const COLUMNS = BOOK.replace('<p><lb facs="#line_11_1"/>Die zweite Seite', '<cb/><p><lb/>Erste Spalte <cb/><lb facs="#line_11_1"/>Die zweite Seite');

/** @type {import("playwright").Browser} */
let browser;
/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;
before(async () => {
  browser = await launch();
  server = await startServer(CODEX);
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/**
 * Opens the book with the edition, the text and the facsimile given.
 * @param {{ edition?: string, facs?: string, path?: string, device?: object }} [options]
 */
async function open({ edition = EDITION, facs = REGIONS, path = PATH, device } = {}) {
  const body = (/** @type {string} */ contentType, /** @type {string} */ text) => (/** @type {import("playwright").Route} */ route) => route.fulfill({ status: 200, contentType, body: text });
  const app = await openEditor(browser, server.origin, {
    path,
    expected: [],
    device,
    prepare: async (context) => {
      await context.route("https://iiif.example.org/**", (route) => {
        const url = route.request().url();
        const headers = { "access-control-allow-origin": "*" };
        if (!url.endsWith("/info.json")) return route.fulfill({ status: 200, contentType: "image/png", headers, body: PAGE_IMAGE });
        return route.fulfill({ status: 200, contentType: "application/json", headers, body: JSON.stringify({ "@context": "http://iiif.io/api/image/2/context.json", "@id": url.replace(/\/info\.json$/, ""), protocol: "http://iiif.io/api/image", width: 4000, height: 4000, sizes: [{ width: 4000, height: 4000 }], profile: ["http://iiif.io/api/image/2/level0.json"] }) });
      });
      await context.route(`${server.origin}/edition/edition.js`, body("text/javascript", edition));
      await context.route(`${server.origin}/data/kodex-buch.xml`, body("application/xml", COLUMNS));
      await context.route(`${server.origin}/data/kodex-buch.facs.xml`, body("application/xml", facs));
    },
  });
  await shows(app.page, path.includes("page=2r") ? "2r" : "1v");
  return app;
}

/** Waits until the viewer shows a page and its zones. @param {import("playwright").Page} page @param {string} label */
async function shows(page, label) {
  await page.waitForFunction((l) => document.getElementById("viewer")?.getAttribute("aria-label")?.includes(`Seite ${l},`) && !!document.querySelector("#viewer canvas"), label, { timeout: 15000 });
}
/** @param {string} from @param {string} to */
const variant = (from, to) => {
  const text = EDITION.replace(from, to);
  assert.notEqual(text, EDITION);
  return text;
};
const withKinds = () => variant(ZONES, KINDS);
const withPlaces = () => variant(ZONES, `${KINDS}, ${PLACES}`);
/** The zone and the viewer on the screen. @param {import("playwright").Page} page @param {string} id */
const boxes = (page, id) =>
  page.evaluate((zone) => {
    const rect = (/** @type {string} */ s) => {
      const { left, top, right, bottom, width } = /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect();
      return { left, top, right, bottom, width };
    };
    return { zone: rect(`#viewer polygon[data-zone="${zone}"]`), view: rect("#viewer") };
  }, id);
/** Whether a zone lies within the visible part of the image. @param {{ zone: any, view: any }} b */
const inside = ({ zone, view }) => zone.left >= view.left - 1 && zone.right <= view.right + 1 && zone.top >= view.top - 1 && zone.bottom <= view.bottom + 1;
/** Compares two places of a zone to the pixel. @param {any} now @param {any} then @param {string} message */
const stays = (now, then, message) => assert.ok(Math.abs(now.left - then.left) < 1 && Math.abs(now.top - then.top) < 1, `${message}: ${JSON.stringify([then, now])}`);
/** Zooms in on the middle of the page and waits for the end of the motion. @param {import("playwright").Page} page @param {number} [steps] */
async function zoomIn(page, steps = 4) {
  await page.waitForSelector('#viewer polygon[data-zone="line_10_1"]', { state: "attached" });
  for (let i = 0; i < steps; i++) await press(page, "#img-in");
  await page.waitForTimeout(1600);
}
const activeLine = (/** @type {import("playwright").Page} */ page) => page.evaluate(() => document.querySelector("#editor .cm-activeLine")?.textContent ?? "");
const hash = (/** @type {import("playwright").Page} */ page) => page.evaluate(() => location.hash);
const pressed = (/** @type {import("playwright").Page} */ page) => page.evaluate(() => [...document.querySelectorAll("#page-columns button")].map((b) => `${b.textContent}${b.getAttribute("aria-pressed") === "true" ? "*" : ""}`).join(" "));

test("TC-FAC-05 further kinds of zones are drawn with an outline of their own, and a click on one leaves the text alone", { timeout: 60000 }, async () => {
  const app = await open({ edition: withKinds() });
  const { page } = app;
  try {
    await page.waitForSelector("#viewer polygon[data-region]", { state: "attached" });
    const looks = await page.evaluate(() => ["dashed", "dotted"].map((s) => {
      const style = getComputedStyle(/** @type {Element} */ (document.querySelector(`#viewer [data-style="${s}"] polygon[data-region]`)));
      return [style.stroke, style.strokeDasharray];
    }));
    assert.notEqual(looks[0][0], looks[1][0], "the kinds differ in colour");
    assert.notEqual(looks[0][1], looks[1][1], "and in the dashes of the outline");
    assert.ok(looks.every(([, dash]) => dash !== "none"));
    await caretAfter(page, "mitten im Kodex.");
    const before = [await activeLine(page), await app.text(), await page.locator("#iiif-status").textContent()];
    const box = await page.locator("#viewer [data-style=dotted] polygon[data-region]").boundingBox();
    assert.ok(box);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(300);
    assert.deepEqual([await activeLine(page), await app.text(), await page.locator("#iiif-status").textContent()], before);
    // A line inside a region still leads to its text.
    const line = await page.locator('#viewer polygon[data-zone="line_10_1"]').boundingBox();
    assert.ok(line);
    await page.mouse.click(line.x + line.width / 2, line.y + line.height / 2);
    assert.match(await activeLine(page), /Hier beginnt das Buch/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FAC-05 the pointer reaches the smallest zone under it, with its title, and the image pans under a region", { timeout: 60000 }, async () => {
  // The small zone stands before the large one that surrounds it, and a line runs through both.
  const facs = REGIONS.replace('<zone type="ImageRegion"', '<zone type="TextRegion" subtype="header" xml:id="inner" ulx="45" uly="56" lrx="55" lry="66"/>\n    <zone type="ImageRegion" xml:id="outer"').replace("45,90 55,90 55,93 45,93", "25,60 75,60 75,63 25,63");
  const app = await open({ edition: withKinds(), facs });
  const { page } = app;
  try {
    await page.waitForSelector("#viewer polygon[data-region]", { state: "attached" });
    const outer = await page.locator('#viewer polygon[data-region="outer"]').boundingBox();
    assert.ok(outer);
    /** The zone and the title under a point given in parts of the outer zone, which runs from 20 to 80 and from 30 to 70. @param {number} x @param {number} y */
    const under = (x, y) =>
      page.evaluate(([px, py]) => {
        const hit = /** @type {SVGElement} */ (document.elementsFromPoint(px, py).find((e) => e instanceof SVGPolygonElement));
        return [hit?.dataset.region ?? hit?.dataset.zone, hit?.closest("g")?.querySelector("title")?.textContent ?? ""];
      }, [outer.x + ((x - 20) / 60) * outer.width, outer.y + ((y - 30) / 40) * outer.height]);
    assert.deepEqual(await under(50, 61.5), ["inner", "Kopfzeilen"]);
    assert.deepEqual(await under(30, 40), ["outer", "Bilder"]);
    assert.deepEqual(await under(30, 61.5), ["line_10_2", ""]);
    // A click still reaches the line below a smaller region.
    await page.mouse.click(outer.x + outer.width / 2, outer.y + (31.5 / 40) * outer.height);
    await page.waitForSelector('#viewer polygon[data-zone="line_10_2"][data-current]', { state: "attached" });
    // A kind that is switched off is not in the way of the one below it.
    await page.click("#image-button");
    await page.getByLabel("Kopfzeilen").uncheck();
    await page.keyboard.press("Escape");
    assert.deepEqual(await under(50, 58), ["outer", "Bilder"]);
    // A drag that begins on a region moves the image.
    await zoomIn(page, 1);
    const from = await page.locator('#viewer polygon[data-region="outer"]').boundingBox();
    assert.ok(from);
    await page.mouse.move(from.x + from.width / 4, from.y + from.height / 4);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 4 + 60, from.y + from.height / 4, { steps: 5 });
    await page.waitForTimeout(1600);
    await page.mouse.up();
    const to = await page.locator('#viewer polygon[data-region="outer"]').boundingBox();
    assert.ok(to && to.x - from.x > 40, JSON.stringify([from, to]));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FAC-04 only the outline of the place in the text shows, another comes under the pointer and still takes the click, and the person can have all", { timeout: 60000 }, async () => {
  const app = await open({ edition: variant(ZONES, KINDS.replace("{ lineBreak", "{ placeOnly: true, lineBreak")) });
  const { page } = app;
  const seen = () => page.evaluate(() => [...document.querySelectorAll("#viewer .zones polygon:is([data-zone], [data-region])")].filter((p) => p instanceof SVGElement && getComputedStyle(p).stroke !== "rgba(0, 0, 0, 0)").map((p) => /** @type {SVGElement} */ (p).dataset.zone ?? /** @type {SVGElement} */ (p).dataset.region));
  const button = page.locator("#zones-place");
  try {
    await page.waitForSelector("#viewer polygon[data-region]", { state: "attached" });
    await caretAfter(page, "mitten im Kodex.");
    await page.waitForSelector('#viewer polygon[data-zone="line_10_2"][data-current]', { state: "attached" });
    assert.deepEqual(await seen(), ["line_10_2"]);
    assert.equal(await button.getAttribute("aria-pressed"), "true");
    const { zone } = await boxes(page, "line_10_1");
    const at = /** @type {[number, number]} */ ([(zone.left + zone.right) / 2, (zone.top + zone.bottom) / 2]);
    await page.mouse.move(...at);
    assert.deepEqual((await seen()).sort(), ["line_10_1", "line_10_2"]);
    await page.mouse.click(...at);
    await page.waitForSelector('#viewer polygon[data-zone="line_10_1"][data-current]', { state: "attached" });
    await page.mouse.move(2, 2);
    assert.deepEqual(await seen(), ["line_10_1"]);
    await press(page, "#zones-place");
    assert.equal((await seen()).length, 4);
    await page.reload();
    await started(page);
    await page.waitForSelector("#viewer polygon[data-region]", { state: "attached" });
    assert.equal(await button.getAttribute("aria-pressed"), "false");
    assert.equal((await seen()).length, 4);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FAC-05 a button switches the zones, a menu each kind, by keyboard as well, and the browser remembers both", { timeout: 60000 }, async () => {
  const app = await open({ edition: withKinds() });
  const { page } = app;
  const visible = () => page.evaluate(() => [...document.querySelectorAll("#viewer .zones polygon:is([data-zone], [data-region])")].filter((p) => p.getBoundingClientRect().width > 0).length);
  try {
    const toggle = page.locator("#zones-toggle");
    await page.waitForSelector("#viewer polygon[data-region]", { state: "attached" });
    assert.equal(await offered(page, "#zones-toggle"), true);
    assert.equal(await toggle.getAttribute("aria-pressed"), "true");
    assert.equal(await visible(), 4);
    await caretAfter(page, "mitten im Kodex.");
    const { zone } = await boxes(page, "line_10_1");
    await page.focus("#image-button");
    await page.keyboard.press("ArrowDown");
    await toggle.focus();
    await page.keyboard.press("Space");
    assert.equal(await toggle.getAttribute("aria-pressed"), "false");
    assert.equal(await visible(), 0);
    await page.keyboard.press("Escape");
    // A hidden line takes no click.
    await page.mouse.click((zone.left + zone.right) / 2, (zone.top + zone.bottom) / 2);
    assert.match(await activeLine(page), /mitten im Kodex/);
    await page.reload();
    await started(page);
    await shows(page, "1v");
    await page.waitForSelector("#viewer polygon[data-region]", { state: "attached" });
    assert.equal(await toggle.getAttribute("aria-pressed"), "false");
    assert.equal(await visible(), 0);
    await press(page, "#zones-toggle");
    assert.equal(await visible(), 4);

    await toggle.focus();
    assert.deepEqual(await page.locator("#zones-panel label").allInnerTexts(), ["Zeilen", "Kopfzeilen", "Bilder"]);
    for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
    await page.keyboard.press("Space");
    assert.equal(await page.getByLabel("Kopfzeilen").isChecked(), false);
    assert.equal(await visible(), 3);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#zones-panel").isVisible(), false);
    await page.reload();
    await started(page);
    await page.waitForSelector("#viewer polygon[data-region]", { state: "attached" });
    assert.equal(await visible(), 3);
    // With the facsimile hidden the button goes with it.
    await press(page, "#facs-hide");
    assert.equal(await offered(page, "#zones-toggle"), false);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FAC-05 without further kinds the button stands alone, and without the slot there is none", { timeout: 60000 }, async () => {
  const app = await open({ edition: variant(ZONES, 'facsimileZones: { type: ["Line"] }') });
  try {
    await app.page.waitForSelector("#zones-toggle:not([hidden])", { state: "attached" });
    assert.equal(await offered(app.page, "#zones-toggle"), true);
    assert.equal(await offered(app.page, "#zones-panel"), false);
    assert.equal(await app.page.locator("#page-form").isVisible(), false);
    assert.equal(await app.page.locator("#page-columns").isVisible(), false);
    assert.equal(await hash(app.page), "", "without the slot pageNavigation the address stays as it is");
  } finally {
    await app.close();
  }
  const without = await open({ edition: variant(`${ZONES},`, "") });
  try {
    await without.page.waitForTimeout(500);
    assert.equal(await offered(without.page, "#zones-toggle"), false);
  } finally {
    await without.close();
  }
});

test("TC-FAC-06 the wheel over the image enlarges it beyond the pixels of the photograph and moves neither text nor page, and a drag moves the enlarged image", { timeout: 60000 }, async () => {
  const app = await open({ edition: withKinds(), device: { viewport: { width: 1280, height: 400 } } });
  const { page } = app;
  const state = () => page.evaluate(() => [Math.round(document.querySelector("#editor .cm-scroller")?.scrollTop ?? -1), document.getElementById("page-label")?.textContent, scrollY]);
  const image = () => page.evaluate(() => /** @type {Element} */ (document.querySelector("#viewer .zone-layer")).getBoundingClientRect().toJSON());
  try {
    await page.waitForSelector("#viewer polygon[data-region]", { state: "attached" });
    const before = await state();
    const { view } = await boxes(page, "line_10_1");
    const [x, y] = [(view.left + view.right) / 2, (view.top + view.bottom) / 2];
    await page.mouse.move(x, y);
    // The viewer takes one step of the wheel in 50 ms.
    const wheel = async (/** @type {number} */ steps, /** @type {number} */ by) => {
      for (let i = 0; i < steps; i++) {
        await page.mouse.wheel(0, by);
        await page.waitForTimeout(60);
      }
    };
    await wheel(25, -120);
    await page.waitForTimeout(1600);
    const near = await image();
    // The photograph is 4000 pixels wide.
    assert.ok(near.width >= 8000, `the image stops at ${Math.round(near.width)} px`);
    assert.deepEqual(await state(), before);
    await page.mouse.down();
    await page.mouse.move(x - 120, y - 40, { steps: 6 });
    await page.waitForTimeout(200);
    await page.mouse.up();
    await page.waitForTimeout(1600);
    const moved = await image();
    assert.ok(near.x - moved.x > 100 && near.y - moved.y > 30, JSON.stringify([near, moved]));
    await wheel(35, 120);
    await page.waitForTimeout(1600);
    assert.ok((await image()).width < view.right - view.left);
    assert.deepEqual(await state(), before);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FAC-06 the zone of the line the caret moves to comes into view by the smallest move, and the zoom stays where the zone fits", { timeout: 60000 }, async () => {
  const app = await open({ edition: withKinds() });
  const { page } = app;
  try {
    await zoomIn(page);
    const start = await boxes(page, "line_10_2");
    assert.equal(inside(start), false, "the line lies outside the visible part");
    await caretAfter(page, "mitten im Kodex.");
    await page.waitForTimeout(1600);
    const shown = await boxes(page, "line_10_2");
    assert.ok(inside(shown), JSON.stringify(shown));
    assert.ok(Math.abs(shown.zone.width - start.zone.width) < 1, "the zoom is kept");
    assert.ok(Math.abs(shown.zone.left - start.zone.left) < 1, "the image moves only in the direction needed");
    assert.ok(shown.view.bottom - shown.zone.bottom < 12, "and no further than needed");
    // The caret stays on its line: the image does not come back after the person moves it away.
    const { view } = shown;
    await page.mouse.move((view.left + view.right) / 2, (view.top + view.bottom) / 2);
    await page.mouse.down();
    await page.mouse.move((view.left + view.right) / 2, view.bottom - 5, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(1600);
    assert.equal(inside(await boxes(page, "line_10_2")), false);
    await page.locator("#editor .cm-content").focus();
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(1600);
    assert.equal(inside(await boxes(page, "line_10_2")), false);
    // The turned image is moved in its own direction.
    await press(page, "#rotate");
    await page.waitForTimeout(1600);
    await caretAfter(page, "Hier beginnt das Buch");
    await page.waitForTimeout(1600);
    assert.ok(inside(await boxes(page, "line_10_1")), JSON.stringify(await boxes(page, "line_10_1")));
  } finally {
    await app.close();
  }
});

test("TC-FAC-06 a line wider than the visible part is zoomed out until it fits", { timeout: 60000 }, async () => {
  const app = await open({ edition: withKinds() });
  const { page } = app;
  try {
    await page.click("#page-next");
    await shows(page, "2r");
    await page.waitForSelector('#viewer polygon[data-zone="line_11_1"]', { state: "attached" });
    for (let i = 0; i < 4; i++) await press(page, "#img-in");
    await page.waitForTimeout(1600);
    await caretAfter(page, "Die zweite Seite");
    await page.waitForTimeout(1600);
    const { zone, view } = await boxes(page, "line_11_1");
    assert.ok(inside({ zone, view }), JSON.stringify({ zone, view }));
    assert.ok(zone.width > (view.right - view.left) * 0.9, "and no smaller than needed");
  } finally {
    await app.close();
  }
});

test("TC-FAC-06 with reduced motion the image jumps, and it stays where the person clicked or while they drag", { timeout: 60000 }, async () => {
  const app = await open({ edition: withKinds(), device: { reducedMotion: "reduce" } });
  const { page } = app;
  /** The caret put on a line by script, as a gesture on the image goes on. @param {string} text */
  const caretAt = (text) =>
    page.evaluate(async (words) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      view.dispatch({ selection: { anchor: view.state.sliceDoc().indexOf(words) + 2 } });
    }, text);
  /** The zone after two frames, in which a jump is done and a motion has hardly begun. @param {string} id */
  const soon = async (id) => {
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
    return boxes(page, id);
  };
  try {
    await zoomIn(page);
    await caretAt("mitten im Kodex.");
    assert.ok(inside(await soon("line_10_2")), "the line is in view at once");
    const { view } = await boxes(page, "line_10_2");
    const x = (view.left + view.right) / 2;
    const y = (view.top + view.bottom) / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 20, y, { steps: 3 });
    await page.waitForTimeout(800);
    const held = await boxes(page, "line_10_1");
    await caretAt("Hier beginnt das Buch");
    await page.waitForTimeout(300);
    stays((await boxes(page, "line_10_1")).zone, held.zone, "the image stays while the person holds it");
    await page.mouse.up();
    await page.waitForTimeout(1600);

    // A line that is partly visible and clicked keeps the image where it is.
    await caretAt("mitten im Kodex.");
    await page.waitForTimeout(800);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 12, { steps: 4 });
    await page.waitForTimeout(300);
    await page.mouse.up();
    await page.waitForTimeout(1600);
    await caretAt("Ein Buch mit");
    const cut = await boxes(page, "line_10_2");
    assert.equal(inside(cut), false, "the line reaches out of the view");
    assert.ok(cut.zone.top < cut.view.bottom - 3, "and part of it can be clicked");
    await page.mouse.click((cut.zone.left + cut.zone.right) / 2, cut.zone.top + 2);
    await page.waitForTimeout(800);
    assert.match(await activeLine(page), /mitten im Kodex/);
    stays((await boxes(page, "line_10_2")).zone, cut.zone, "a line clicked in the image leaves it where it is");
  } finally {
    await app.close();
  }
});

test("TC-FAC-07 a page label goes to its page in image and text, an unknown one is named and changes nothing, and a column button moves the caret", { timeout: 60000 }, async () => {
  const app = await open({ edition: withPlaces() });
  const { page } = app;
  try {
    const input = page.getByRole("textbox", { name: "Folio aufrufen" });
    assert.equal(await input.inputValue(), "1v");
    assert.equal(await page.locator("#page-columns").isVisible(), false, "a page without columns offers none");
    await input.fill("9r");
    await input.press("Enter");
    assert.match(await page.locator("#iiif-status").innerText(), /Keine Seite.*„9r“/);
    assert.match(await page.locator("#viewer").getAttribute("aria-label") ?? "", /Seite 1v/);
    assert.equal(await hash(page), "#page=1v");
    await input.press("Escape");
    assert.equal(await input.inputValue(), "1v");
    assert.equal(await page.locator("#iiif-status").innerText(), "");

    const text = await app.text();
    await input.fill("fol. 2R");
    await input.press("Enter");
    await shows(page, "2r");
    assert.equal(await input.inputValue(), "2r");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "page-input", "the field keeps the focus for the next page");
    assert.equal(await pressed(page), "a* b");
    await page.getByRole("button", { name: "Spalte b" }).click();
    assert.equal(await pressed(page), "a b*");
    assert.match(await activeLine(page), /Die zweite Seite/);
    await page.waitForSelector('#viewer polygon[data-zone="line_11_1"][data-current]', { state: "attached" });
    assert.equal(await hash(page), "#page=2r&column=b");
    assert.equal(await app.text(), text, "nothing is written");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FAC-07 the address keeps page and column across a reload in both views, and leaves ?doc= and a hash of another meaning alone", { timeout: 60000 }, async () => {
  const app = await open({ edition: withPlaces(), path: `${PATH}#page=2r&column=b` });
  const { page } = app;
  try {
    await page.waitForFunction(() => document.querySelector("#viewer polygon[data-current]"));
    assert.match(await activeLine(page), /Die zweite Seite/);
    assert.equal(await page.evaluate(() => location.search + location.hash), "?doc=data/kodex-buch.xml#page=2r&column=b");
    await page.click("#view-text");
    await page.waitForFunction(() => document.getElementById("view-text")?.getAttribute("aria-pressed") === "true");
    await page.reload();
    await started(page);
    await shows(page, "2r");
    await page.waitForFunction(() => document.getElementById("view-text")?.getAttribute("aria-pressed") === "true");
    assert.equal(await pressed(page), "a b*");
    assert.equal(await hash(page), "#page=2r&column=b");
    // The text view rests the caret behind the column break, which still is the first line of the column.
    await page.waitForSelector('#viewer polygon[data-zone="line_11_1"][data-current]', { state: "attached" });
    await page.getByRole("button", { name: "Spalte a" }).click();
    assert.equal(await pressed(page), "a* b");
    assert.equal(await page.locator("#viewer polygon[data-current]").count(), 0);
    await page.getByRole("button", { name: "Spalte b" }).click();
    await page.waitForSelector('#viewer polygon[data-zone="line_11_1"][data-current]', { state: "attached" });
    // Another address of the same document, entered by hand, goes to its place.
    await page.evaluate(() => (location.hash = "#page=1v"));
    await shows(page, "1v");
    // A page the document lacks is no place, so it opens at its start.
    await page.goto(`${server.origin}/?doc=data/kodex-buch.xml&x=1#page=99r`);
    await started(page);
    await shows(page, "1v");
    assert.equal(await hash(page), "#page=1v");
  } finally {
    await app.close();
  }
  const other = await open({ edition: withPlaces(), path: `${PATH}#stelle` });
  try {
    await other.page.click("#page-next");
    await shows(other.page, "2r");
    assert.equal(await hash(other.page), "#stelle");
  } finally {
    await other.close();
  }
});

test("TC-FAC-07 a document the address does not name takes no place from it and leaves none", { timeout: 60000 }, async () => {
  const app = await open({ edition: withPlaces(), path: `${PATH}#page=2r&column=b` });
  const { page } = app;
  try {
    await page.setInputFiles("#tei-file", { name: "anderes.xml", mimeType: "application/xml", buffer: Buffer.from(COLUMNS.replace(/<xi:include[^>]*>/g, "")) });
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("anderes.xml"));
    assert.equal(await page.evaluate(() => location.search + location.hash), "");
  } finally {
    await app.close();
  }
});
