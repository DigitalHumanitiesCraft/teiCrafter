// The text toolbar keeps one row whatever font the system gives it. The row
// checks of the scenarios run with the font of this machine; these cases run
// the same checks with a wider font and letter spacing, as a system whose
// interface font is wider than the one here sets the labels, and with the
// longest labels the check buttons show while a check runs or has no result.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { launch, openLetter, startServer } from "./harness.mjs";

/** @type {{ origin: string, close: () => Promise<void> }} */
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

/** A wide sans-serif, spaced wider still, so labels take more room than with any common interface font. */
const WIDE = ".pane-text .toolbar, .pane-text .toolbar * { font-family: Verdana, 'DejaVu Sans', sans-serif !important; letter-spacing: 0.08em !important; }";

/** The pane widths of the scenario checks: half of 1440 px, and a 900 px window. */
const WINDOWS = [
  { width: 1440, height: 900 },
  { width: 900, height: 800 },
];

/**
 * Whether the text toolbar is one row and every control in it lies inside the
 * pane, with the labels it shows and the check buttons whose tooltip lacks the
 * full words of a label the narrow bar may cut.
 * @param {import("playwright").Page} page
 */
const measure = (page) =>
  page.evaluate(() => {
    const bar = /** @type {HTMLElement} */ (document.querySelector(".pane-text > .toolbar"));
    const box = bar.getBoundingClientRect();
    const controls = [...bar.querySelectorAll(":scope > button, :scope > .segmented")].filter((c) => !(/** @type {HTMLElement} */ (c).hidden));
    const outside = controls.filter((c) => c.getBoundingClientRect().right > box.right + 0.5).map((c) => c.id);
    const labels = [...bar.querySelectorAll(".check .label")].map((l) => l.textContent);
    const untold = [...bar.querySelectorAll(".check")].filter((c) => !(/** @type {HTMLElement} */ (c).dataset.tip ?? "").includes(c.querySelector(".label")?.textContent ?? "")).map((c) => c.id);
    return { height: box.height, outside, labels, untold };
  });

/** Lets the open spots of every text be checked without an answer, so their label stays the running one. */
const unansweredSpots = async (/** @type {import("playwright").BrowserContext} */ context, /** @type {string} */ origin) => {
  await context.route(`${origin}/js/check-worker.js`, (route) =>
    route.fulfill({ status: 200, contentType: "text/javascript", body: 'import "./drop-spots.js";\nimport "./check-worker.js?own";\n' }),
  );
  await context.route(`${origin}/js/drop-spots.js`, (route) =>
    route.fulfill({ status: 200, contentType: "text/javascript", body: 'self.addEventListener("message", (e) => { if (e.data.kind === "spots" && e.data.text.includes("§§")) e.stopImmediatePropagation(); });\n' }),
  );
};

for (const wide of [false, true]) {
  test(`TC-NFR-05 the text toolbar stays one row in both views and with the longest labels, with ${wide ? "a wide font" : "the font of this machine"}`, { timeout: 90000 }, async () => {
    const app = await openLetter(browser, server.origin, { prepare: (context) => unansweredSpots(context, server.origin) });
    try {
      const { page } = app;
      if (wide) await page.addStyleTag({ content: WIDE });
      await page.waitForFunction(() => document.getElementById("work-label")?.textContent === "7 offene Stellen", null, { timeout: 10000 });
      /** @type {string[]} */
      const failures = [];
      const check = async (/** @type {string} */ what) => {
        for (const size of WINDOWS) {
          await page.setViewportSize(size);
          await page.waitForTimeout(100);
          const m = await measure(page);
          if (m.height >= 50 || m.outside.length || m.untold.length) failures.push(`${what} at ${size.width} px: ${Math.round(m.height)} px high, outside ${JSON.stringify(m.outside)}, tooltip without the label ${JSON.stringify(m.untold)}, labels ${JSON.stringify(m.labels)}`);
        }
      };
      await check("XML view");
      await page.click("#view-text");
      await page.waitForFunction(() => document.getElementById("view-text")?.getAttribute("aria-pressed") === "true", null, { timeout: 5000 });
      await check("text view");
      await page.click("#view-xml");
      // The longest label: the open spots of an edited text whose check does not answer.
      await page.setViewportSize(WINDOWS[0]);
      await page.evaluate(async () => {
        const { EditorView } = await import("./vendor/codemirror/codemirror.js");
        const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
        const text = view.state.doc.toString();
        view.dispatch({ changes: { from: text.indexOf("Liebe Frau Meingast!") + 20, insert: "§§" }, userEvent: "input.type" });
      });
      await page.waitForFunction(() => document.getElementById("work-label")?.textContent === "Offene Stellen werden geprüft", null, { timeout: 5000 });
      await check("a running check of the open spots");
      await page.waitForFunction(() => document.getElementById("work-label")?.textContent === "Offene Stellen nicht geprüft", null, { timeout: 10000 });
      await check("a check of the open spots without a result");
      assert.deepEqual(failures, []);
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  });
}
