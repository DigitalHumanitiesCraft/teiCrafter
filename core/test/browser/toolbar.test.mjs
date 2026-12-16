// The text toolbar whatever font the system gives it. At half of a 1440 px
// window and in a 900 px window it is one row, also with the longest labels
// the check buttons show while a check runs or has no result. At every pane
// width, down to a phone and to a pane the splitter narrows, every control
// lies inside the pane, overlaps no other, keeps at least the size of its
// target and its content, the tooltip of a check button carries the full
// words of a label the bar may cut, and a label shows at least its first three
// characters and the ellipsis or none of it. Beside the chosen sizes the cases
// step through every window width from 320 to 1800 px, and the last of these
// also holds when a label changes while the width stays. They run with the font of this
// machine and with a wider font and letter spacing, as a system whose
// interface font is wider than the one here sets the labels.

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

/** The smallest target the toolbar gives a control: 2rem, the icon buttons of the narrowest pane. */
const TARGET = 32;

/**
 * The windows and pane widths measured. `row` says the bar must be one row
 * there. `narrow` is how many steps of the splitter widen the facsimile.
 */
const SIZES = [
  { name: "half of 1440 px", width: 1440, height: 900, narrow: 0, row: true },
  { name: "900 px", width: 900, height: 800, narrow: 0, row: true },
  // Just wider than 40rem, where the key of the counter shows and the labels are short of room.
  { name: "half of 1340 px", width: 1340, height: 900, narrow: 0, row: false },
  { name: "360 px", width: 360, height: 800, narrow: 0, row: false },
  { name: "1440 px with the splitter at 65 %", width: 1440, height: 900, narrow: 3, row: false },
  { name: "1440 px with the splitter at 75 %", width: 1440, height: 900, narrow: 5, row: false },
];

/**
 * What a size breaks: a second row where one is required, a control outside
 * the pane, two controls that overlap, a control smaller than its target or
 * than its content, a check button whose tooltip lacks its label.
 * @param {import("playwright").Page} page @param {boolean} row
 */
const faults = (page, row) =>
  page.evaluate(
    ({ row, target }) => {
      const pane = /** @type {HTMLElement} */ (document.querySelector(".pane-text")).getBoundingClientRect();
      const bar = /** @type {HTMLElement} */ (document.querySelector(".pane-text > .toolbar"));
      const name = (/** @type {Element} */ c) => c.id || c.textContent?.trim() || c.className;
      const controls = [...bar.querySelectorAll("button")].filter((c) => c.checkVisibility());
      const boxes = controls.map((c) => ({ c, r: c.getBoundingClientRect() }));
      /** @type {string[]} */
      const found = [];
      if (row && bar.getBoundingClientRect().height >= 50) found.push(`${Math.round(bar.getBoundingClientRect().height)} px high`);
      for (const { c, r } of boxes) {
        if (r.left < pane.left - 0.5 || r.right > pane.right + 0.5 || r.top < pane.top - 0.5) found.push(`${name(c)} outside the pane`);
        if (r.width < target - 0.5 || r.height < target - 0.5) found.push(`${name(c)} ${Math.round(r.width)}x${Math.round(r.height)} px`);
        // Icon and key must lie inside their button; a cut label is the ellipsis it is meant to be. The tooltip is no content.
        for (const part of c.querySelectorAll(".icon, .key")) {
          const p = part.getBoundingClientRect();
          if (part.checkVisibility() && (p.left < r.left - 0.5 || p.right > r.right + 0.5)) found.push(`${name(c)} narrower than its ${part.classList.contains("key") ? "key" : "icon"}`);
        }
      }
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i].r;
          const b = boxes[j].r;
          if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) found.push(`${name(boxes[i].c)} overlaps ${name(boxes[j].c)}`);
        }
      }
      for (const c of bar.querySelectorAll(".check")) {
        if (!(/** @type {HTMLElement} */ (c).dataset.tip ?? "").includes(c.querySelector(".label")?.textContent ?? "")) found.push(`${c.id} tooltip without its label`);
      }
      // A label shows at least its first three characters and the ellipsis, or nothing: hidden, or a box of a pixel for assistive technology.
      const ruler = document.body.appendChild(document.createElement("span"));
      ruler.style.cssText = "position: absolute; visibility: hidden; white-space: nowrap;";
      for (const label of /** @type {NodeListOf<HTMLElement>} */ (bar.querySelectorAll(".check .label"))) {
        const box = label.getBoundingClientRect();
        if (!label.checkVisibility() || box.width <= 1.5) continue;
        const style = getComputedStyle(label);
        ruler.style.font = style.font;
        ruler.style.letterSpacing = style.letterSpacing;
        ruler.textContent = `${[...(label.textContent ?? "")].slice(0, 3).join("")}…`;
        const least = ruler.getBoundingClientRect().width;
        if (box.width < least - 0.5) found.push(`${label.id} cut to ${Math.round(box.width)} px, less than its first three characters and the ellipsis (${Math.round(least)} px)`);
      }
      ruler.remove();
      return found;
    },
    { row, target: TARGET },
  );

/** Lets the open spots of every text with „§§“ be checked without an answer, so their label stays the running one. */
const unansweredSpots = async (/** @type {import("playwright").BrowserContext} */ context, /** @type {string} */ origin) => {
  await context.route(`${origin}/js/check-worker.js`, (route) =>
    route.fulfill({ status: 200, contentType: "text/javascript", body: 'import "./drop-spots.js";\nimport "./check-worker.js?own";\n' }),
  );
  await context.route(`${origin}/js/drop-spots.js`, (route) =>
    route.fulfill({ status: 200, contentType: "text/javascript", body: 'self.addEventListener("message", (e) => { if (e.data.kind === "spots" && e.data.text.includes("§§")) e.stopImmediatePropagation(); });\n' }),
  );
};

for (const wide of [false, true]) {
  test(`TC-NFR-05 the text toolbar is one row at half of 1440 px and at 900 px, and at every pane width every control stays inside the pane, apart from the others and at its target size, in both views and with the longest labels, with ${wide ? "a wide font" : "the font of this machine"}`, { timeout: 120000 }, async () => {
    const app = await openLetter(browser, server.origin, { prepare: (context) => unansweredSpots(context, server.origin) });
    try {
      const { page } = app;
      if (wide) await page.addStyleTag({ content: WIDE });
      await page.waitForFunction(() => document.getElementById("work-label")?.textContent === "7 offene Stellen", null, { timeout: 10000 });
      /** @type {string[]} */
      const failures = [];
      // The splitter moves by keyboard in steps of 5 %, from the half it starts at.
      let steps = 0;
      const splitTo = async (/** @type {number} */ wanted) => {
        for (; steps !== wanted; steps += steps < wanted ? 1 : -1) {
          await page.focus("#splitter");
          await page.keyboard.press(steps < wanted ? "ArrowLeft" : "ArrowRight");
        }
      };
      const check = async (/** @type {string} */ what) => {
        for (const size of SIZES) {
          await page.setViewportSize({ width: size.width, height: size.height });
          await splitTo(size.narrow);
          await page.waitForTimeout(100);
          for (const f of await faults(page, size.row)) failures.push(`${what}, ${size.name}: ${f}`);
        }
        await splitTo(0);
        // Every pane width the window gives between a phone and a wide screen, in steps of 10 px of the window.
        for (let width = 320; width <= 1800; width += 10) {
          await page.setViewportSize({ width, height: 900 });
          await page.waitForTimeout(30);
          for (const f of await faults(page, false)) failures.push(`${what}, ${width} px: ${f}`);
        }
      };
      await check("XML view");
      await page.click("#view-text");
      await page.waitForFunction(() => document.getElementById("view-text")?.getAttribute("aria-pressed") === "true", null, { timeout: 5000 });
      await check("text view");
      await page.click("#view-xml");
      await page.setViewportSize({ width: 1440, height: 900 });
      // The longest labels: the open spots of an edited text whose check does not answer.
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

  test(`TC-NFR-05 a label that changes while the window keeps its width still shows at least its first three characters and the ellipsis or none of it, with ${wide ? "a wide font" : "the font of this machine"}`, { timeout: 180000 }, async () => {
    const app = await openLetter(browser, server.origin);
    try {
      const { page } = app;
      if (wide) await page.addStyleTag({ content: WIDE });
      await page.waitForFunction(() => document.getElementById("work-label")?.textContent === "7 offene Stellen", null, { timeout: 10000 });
      // Every label the check buttons show (app.js, setCheck). A label's box does not follow its words, so only a
      // change to words whose first three characters are wider can leave a box too narrow: per button, the
      // narrowest of them is fitted by the window width, then the widest put in while the width stays.
      const words = {
        "wf-button": ["Prüfe …", "Nicht geprüft", "Fehler Zeile 39", "Nicht wohlgeformt", "Wohlgeformt", "Git-Konflikt Zeile 1"],
        "valid-button": ["12 Schemafehler", "TEI-konform", "Neu validieren", "Validieren", "Prüfe …", "Nicht prüfbar", "Nicht geprüft", "Prüfung fehlgeschlagen"],
        "work-button": ["Offene Stellen nicht geprüft", "Offene Stellen werden geprüft", "1 offene Stelle", "7 offene Stellen", "Keine offenen Stellen"],
      };
      // The words are written as setCheck writes them, label and tooltip, which is all a change of a check does to the bar.
      const pairs = await page.evaluate((words) => {
        const ruler = document.body.appendChild(document.createElement("span"));
        ruler.style.cssText = "position: absolute; visibility: hidden; white-space: nowrap;";
        /** @type {Record<string, [string, string]>} */
        const chosen = {};
        for (const [id, list] of Object.entries(words)) {
          const style = getComputedStyle(/** @type {HTMLElement} */ (document.querySelector(`#${id} .label`)));
          ruler.style.font = style.font;
          ruler.style.letterSpacing = style.letterSpacing;
          const least = list.map((w) => {
            ruler.textContent = `${[...w].slice(0, 3).join("")}…`;
            return { w, px: ruler.getBoundingClientRect().width };
          });
          least.sort((a, b) => a.px - b.px);
          chosen[id] = [least[0].w, least[least.length - 1].w];
        }
        ruler.remove();
        return chosen;
      }, words);
      const put = (/** @type {Record<string, string>} */ which) =>
        page.evaluate((which) => {
          for (const [id, w] of Object.entries(which)) {
            const button = /** @type {HTMLElement} */ (document.getElementById(id));
            /** @type {HTMLElement} */ (button.querySelector(".label")).textContent = w;
            button.dataset.tip = w;
          }
        }, which);
      const narrowest = Object.fromEntries(Object.entries(pairs).map(([id, [a]]) => [id, a]));
      await put(narrowest);
      // Two frames, so observers that react to a change have run and laid the bar out.
      const settled = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      /** @type {string[]} */
      const failures = [];
      let tried = 0;
      for (const view of ["xml", "text"]) {
        await page.click(`#view-${view}`);
        await page.waitForFunction((v) => document.getElementById(`view-${v}`)?.getAttribute("aria-pressed") === "true", view, { timeout: 5000 });
        // Switching the view may let a check answer, so the narrowest words are written again.
        await put(narrowest);
        for (let width = 320; width <= 1800; width += 2) {
          await page.setViewportSize({ width, height: 900 });
          await settled();
          // The buttons whose label shows and whose box is too narrow for the first three characters of the widest words.
          const tight = await page.evaluate((pairs) => {
            const ruler = document.body.appendChild(document.createElement("span"));
            ruler.style.cssText = "position: absolute; visibility: hidden; white-space: nowrap;";
            const found = [];
            for (const [id, [, wide]] of Object.entries(pairs)) {
              const label = /** @type {HTMLElement} */ (document.querySelector(`#${id} .label`));
              const box = label.getBoundingClientRect().width;
              if (!label.checkVisibility() || box <= 1.5) continue;
              const style = getComputedStyle(label);
              ruler.style.font = style.font;
              ruler.style.letterSpacing = style.letterSpacing;
              ruler.textContent = `${[...wide].slice(0, 3).join("")}…`;
              if (box < ruler.getBoundingClientRect().width - 0.5) found.push(id);
            }
            ruler.remove();
            return found;
          }, pairs);
          for (const id of tight) {
            tried++;
            await put({ [id]: pairs[id][1] });
            await settled();
            for (const f of await faults(page, false)) failures.push(`${view} view, ${width} px, ${id} changed to „${pairs[id][1]}“: ${f}`);
            await put({ [id]: pairs[id][0] });
            await settled();
          }
        }
      }
      // Without such a width the case would prove nothing.
      assert.ok(tried > 0, "no width leaves a label room for its narrowest words and too little for its widest");
      assert.deepEqual(failures, []);
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  });
}
