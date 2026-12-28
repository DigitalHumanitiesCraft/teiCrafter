// The first save that asks for the initials code, the order of the action
// menu, and the reading version on a phone beside a narrow desktop window
// that stays an editor.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { caretAfter, launch, offered, openEditor, openLetter, press, started, startServer } from "./harness.mjs";
import { ACTIONS_TEXT, ORIGINAL, doubleClickWord, selectText } from "./scenario.mjs";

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

const DOC = "/?doc=data/o_szd.1222.tei.xml";
const PHONE = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true };

/** Waits until the status area matches. @param {import("playwright").Page} page @param {RegExp} pattern */
const says = (page, pattern) => page.waitForFunction((p) => new RegExp(p).test(document.getElementById("xml-status")?.innerText ?? ""), pattern.source, { timeout: 15000 });

/** Records whether the save picker was called while the page had a user activation, which a real picker requires. */
const watchPicker = async (/** @type {import("playwright").BrowserContext} */ context) => {
  await context.addInitScript(() => {
    const w = /** @type {any} */ (window);
    const real = w.showSaveFilePicker;
    w.__pickerActive = [];
    w.showSaveFilePicker = (/** @type {any[]} */ ...args) => {
      w.__pickerActive.push(navigator.userActivation.isActive);
      return real(...args);
    };
  });
};

test("the first save without a code asks for one: cancelling saves nothing and keeps the text, the code taken goes on to the picker with the click's activation", async () => {
  const app = await openEditor(browser, server.origin, { path: DOC, askCode: true, prepare: watchPicker });
  try {
    const { page } = app;
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    assert.equal(!(await offered(page, "#editor-button")), true, "the header shows a code before one is set");
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type("x");
    const edited = await app.text();
    await page.keyboard.press("Control+s");
    await page.waitForSelector("#editor-dialog[open]");
    assert.deepEqual([await page.textContent("#editor-without"), await page.textContent("#editor-set")], ["Ohne Kürzel speichern", "Übernehmen und speichern"]);
    await page.keyboard.press("Escape");
    await says(page, /^Nicht gespeichert/);
    assert.equal(await page.locator("#editor-dialog[open]").count(), 0);
    assert.equal((await app.writes()).length, 0, "a cancelled question wrote the file");
    assert.equal(await app.text(), edited, "a cancelled question changed the text");

    await page.click("#tei-save");
    await page.waitForSelector("#editor-dialog[open]");
    await page.fill("#editor-code", "E01");
    await page.click("#editor-set");
    await says(page, /^Gespeichert in/);
    const writes = await app.writes();
    assert.equal(writes.length, 1);
    assert.match(writes[0].toString("utf8"), /<change when="[\d-]+" who="#editor-E01">/);
    assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).__pickerActive), [true], "the picker was called without the activation of the click");
    assert.deepEqual([await offered(page, "#editor-button"), (await page.textContent("#editor-label"))?.trim()], [true, "Kürzel E01"]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("saving without a code is chosen once and holds for the session", async () => {
  const app = await openEditor(browser, server.origin, { path: DOC, askCode: true });
  try {
    const { page } = app;
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type("x");
    await page.click("#tei-save");
    await page.waitForSelector("#editor-dialog[open]");
    await page.click("#editor-without");
    await says(page, /^Gespeichert in/);
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type("y");
    await page.click("#tei-save");
    await page.waitForFunction(() => (/** @type {any} */ (window).__disk.writes.length === 2), null, { timeout: 15000 });
    assert.equal(await page.locator("#editor-dialog[open]").count(), 0, "the question came again");
    const writes = await app.writes();
    assert.ok(writes.every((w) => !w.toString("utf8").includes("editor-")), "a save without a code recorded an editor");
    // The choice stays visible and can be changed, so the button names it.
    assert.match((await page.textContent("#editor-button")) ?? "", /Ohne Kürzel/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

/** The menu items of the passages in document order, the suggested one marked with a star. @param {import("playwright").Page} page */
const menuOrder = (page) => page.evaluate(() => [...document.querySelectorAll("#actions-items .actions-group:not([aria-label='Ganzer Absatz']) button[data-action]")].map((b) => /** @type {HTMLElement} */ (b).dataset.action + (b.hasAttribute("data-suggested") ? "*" : "")));
/** Whether the items are drawn in document order, column by column. @param {import("playwright").Page} page */
const drawnInOrder = (page) =>
  page.evaluate(() => {
    const boxes = [...document.querySelectorAll("#actions-items .actions-group:not([aria-label='Ganzer Absatz']) button[data-action]")].map((b) => b.getBoundingClientRect());
    return boxes.every((b, i) => i === 0 || b.left > boxes[i - 1].left + 2 || (Math.abs(b.left - boxes[i - 1].left) <= 2 && b.top > boxes[i - 1].top));
  });

test("at an open spot the menu marks its action in its place, which has the focus, and the keys follow the columns", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await page.waitForFunction(() => document.getElementById("work-label")?.textContent === "7 offene Stellen", null, { timeout: 10000 });
    await page.locator(".cm-content").click();
    // The menu follows a pointer selection a moment after the click; F8 comes after that moment, as a person's key does.
    await page.waitForTimeout(300);
    await page.keyboard.press("Control+Home");
    await page.keyboard.press("F8");
    await page.waitForSelector("#actions:not([hidden])");
    const order = await menuOrder(page);
    const at = order.findIndex((o) => o.endsWith("*"));
    assert.deepEqual(order.map((o) => o.replace("*", "")), ["person", "place", "organisation", "date", "del", "unclear", "add"], "an entry left its place");
    assert.equal(order.filter((o) => o.endsWith("*")).length, 1);
    assert.equal(await drawnInOrder(page), true, "the drawn order differs from the document order");
    assert.equal(await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.action), order[at].slice(0, -1), "the suggested action does not have the focus");
    await page.keyboard.press("ArrowLeft");
    assert.equal(await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.action), order[at - 4].replace("*", ""), "the arrow does not lead to the entry beside it");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.action), order[at + 1]);
    await page.keyboard.press("Escape");
    assert.equal(await page.isHidden("#actions"), true);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("a menu of many actions with long labels stays inside its frame and the window, and the keys follow the columns where the registry names a sign first", async () => {
  const registry = JSON.parse(ACTIONS_TEXT);
  registry.actions.sort((/** @type {any} */ a, /** @type {any} */ b) => Number(!!b.resolves) - Number(!!a.resolves));
  const keys = [..."abcdefghijklmnopqrstuvwxyz"].filter((k) => !registry.actions.some((/** @type {any} */ a) => a.key === k));
  const elements = ["term", "name", "rs", "title", "foreign", "emph", "mentioned", "quote", "num", "measure", "abbr", "expan", "sic", "corr", "geogName"];
  for (const [i, element] of elements.entries()) registry.actions.push({ id: `more${i}`, label: `Weitere Auszeichnung ${element}`, key: keys[i], element, views: ["xml", "text"], enabled: true });
  const app = await openLetter(browser, server.origin, {
    prepare: (context) => context.route(`${server.origin}/edition/actions.json`, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(registry) })),
  });
  try {
    const { page } = app;
    for (const width of [1280, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await selectText(page, "Reichner");
      await page.keyboard.press("Control+.");
      await page.waitForSelector("#actions:not([hidden])");
      const outside = await page.evaluate(() => {
        const menu = /** @type {HTMLElement} */ (document.getElementById("actions"));
        const m = menu.getBoundingClientRect();
        const buttons = [...menu.querySelectorAll("button[data-action]")].filter((b) => b.checkVisibility());
        return { count: buttons.length, over: buttons.filter((b) => { const r = b.getBoundingClientRect(); return r.right > m.right || r.left < m.left || b.scrollWidth > b.clientWidth + 1; }).map((b) => b.textContent), window: m.left >= 0 && m.top >= 0 && m.right <= innerWidth && m.bottom <= innerHeight, sideways: menu.scrollWidth > menu.clientWidth };
      });
      assert.ok(outside.count > 15, `${outside.count} actions show`);
      assert.deepEqual([outside.over, outside.window, outside.sideways], [[], true, false], `at ${width} px`);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/menu-many-${width}.png` });
      const drawn = await page.evaluate(() => [...document.querySelectorAll("#actions button[data-action]")].filter((b) => b.checkVisibility() && !(/** @type {HTMLButtonElement} */ (b).disabled)).map((b) => /** @type {HTMLElement} */ (b).dataset.action));
      await page.evaluate((id) => /** @type {HTMLElement} */ (document.querySelector(`#actions button[data-action="${id}"]`)).focus(), drawn[0]);
      const walked = [];
      for (const _ of drawn) {
        walked.push(await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.action));
        await page.keyboard.press("ArrowDown");
      }
      assert.deepEqual(walked, drawn);
      await page.keyboard.press("Escape");
    }
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("a suggestion that answers late is marked and moves nothing", async () => {
  // Person last in the registry; the patterns answer after 600 ms.
  const registry = JSON.parse(ACTIONS_TEXT);
  registry.actions.push(...registry.actions.splice(registry.actions.findIndex((/** @type {any} */ a) => a.id === "person"), 1));
  const app = await openLetter(browser, server.origin, {
    prepare: async (context) => {
      const body = (/** @type {string} */ text, /** @type {string} */ type) => (/** @type {any} */ route) => route.fulfill({ status: 200, contentType: type, body: text });
      await context.route(`${server.origin}/edition/actions.json`, body(JSON.stringify(registry, null, 2), "application/json"));
      await context.route(`${server.origin}/core/js/check-worker.js`, body(`import "./slow-first.js";\nimport "./check-worker.js?own";\n`, "text/javascript"));
      await context.route(
        `${server.origin}/core/js/slow-first.js`,
        body(`self.addEventListener("message", (e) => { if (e.data.kind === "match") for (const until = Date.now() + 600; Date.now() < until; ); });\n`, "text/javascript"),
      );
    },
  });
  try {
    const { page } = app;
    await page.waitForFunction(() => document.getElementById("work-label")?.textContent === "7 offene Stellen", null, { timeout: 10000 });
    await doubleClickWord(page, "Herr Reichner", "Reichner");
    await page.waitForSelector("#actions:not([hidden])");
    const before = await menuOrder(page);
    assert.ok(before.includes("person"), `the entries are not shown before the answer: ${before}`);
    const marked = before.map((id) => (id === "person" ? "person*" : id));
    await page.hover("#actions-items button >> nth=1");
    await page.waitForTimeout(1200);
    assert.deepEqual(await menuOrder(page), marked, "the order changed under the pointer");
    await page.keyboard.press("Escape");
    await page.mouse.move(5, 5);
    await doubleClickWord(page, "Liebe Frau Meingast!", "Meingast");
    await page.mouse.move(5, 5);
    await page.waitForTimeout(1200);
    const after = await menuOrder(page);
    assert.deepEqual(after, marked, "the late suggestion moved an entry");
    assert.equal(await drawnInOrder(page), true);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("on a phone the document is read: nothing is editable, nothing saves, and one switch shows text or facsimile at the full height", async () => {
  const app = await openEditor(browser, server.origin, { path: DOC, device: PHONE });
  try {
    const { page } = app;
    assert.equal(await page.evaluate(() => "reading" in document.documentElement.dataset), true, "a phone gets the editor");
    await page.waitForFunction(() => document.getElementById("workspace")?.dataset.view === "text", null, { timeout: 15000 });
    assert.equal(await page.getAttribute(".cm-content", "contenteditable"), "false");
    for (const id of ["tei-save", "view-switch", "check-button", "proposals-button", "actions-button", "work-button", "diff-button", "editor-button", "xml-status", "keys-button"]) {
      assert.equal(await offered(page, `#${id}`), false, `#${id} shows on the phone`);
    }
    assert.equal(await page.isVisible(".app-footer .reading-only"), true, "the sentence about editing on a computer is missing");
    assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1), "the page scrolls around the text");
    for (const id of ["docs-button", "show-text", "show-facs"]) {
      const box = await page.locator(`#${id}`).boundingBox();
      assert.ok(box && box.height >= 44, `#${id} is smaller than a finger: ${box?.height}`);
    }

    // Typing, Ctrl+S and a selection change nothing and open nothing.
    await page.locator(".cm-content").tap();
    await page.keyboard.type("abc");
    await page.keyboard.press("Control+s");
    await page.keyboard.press("Control+.");
    await page.waitForTimeout(400);
    assert.equal(await app.text(), ORIGINAL);
    assert.equal((await app.writes()).length, 0);
    assert.equal(await page.isHidden("#actions"), true);

    await page.tap("#show-facs");
    assert.deepEqual(
      await page.evaluate(() => [getComputedStyle(/** @type {Element} */ (document.querySelector(".pane-image"))).visibility, getComputedStyle(/** @type {Element} */ (document.querySelector(".pane-text"))).visibility]),
      ["visible", "hidden"],
    );
    await page.tap("#show-text");
    assert.equal(await page.evaluate(() => getComputedStyle(/** @type {Element} */ (document.querySelector(".pane-text"))).visibility), "visible");
    assert.equal(await page.getAttribute("#show-text", "aria-pressed"), "true");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("on a phone a document that is not well-formed says so in a sentence, and the start view offers the list only", async () => {
  const broken = ORIGINAL.replace("<body>", "<body><p>");
  assert.notEqual(broken, ORIGINAL);
  const app = await openEditor(browser, server.origin, {
    path: DOC,
    device: PHONE,
    prepare: (context) => context.route(`${server.origin}/data/o_szd.1222.tei.xml`, (route) => route.fulfill({ status: 200, contentType: "application/xml", body: broken })),
  });
  try {
    const { page } = app;
    await page.waitForFunction(() => /nicht wohlgeformt/.test(document.getElementById("reading-note")?.textContent ?? ""), null, { timeout: 15000 });
    assert.equal(await page.isVisible("#reading-note"), true);
    assert.equal(await page.isHidden("#editor"), true, "the XML shows on the phone");
    await page.goto(`${server.origin}/`);
    await started(page);
    assert.deepEqual([await page.isHidden("#start-open"), await page.isVisible("#start-docs")], [true, true]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("a 360 px desktop window stays a full editor", async () => {
  const app = await openEditor(browser, server.origin, { path: DOC, device: { viewport: { width: 360, height: 740 } } });
  try {
    const { page } = app;
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    assert.equal(await page.evaluate(() => "reading" in document.documentElement.dataset), false);
    for (const id of ["tei-save", "view-switch", "check-button", "actions-button", "work-button"]) assert.equal(await offered(page, `#${id}`), true, `#${id} is missing`);
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type("x");
    const typed = await app.text();
    assert.equal(typed.length, ORIGINAL.length + 1, "typing did not reach the text");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("at 360 px Ctrl+. opens the menu for a selection whose start is scrolled above the view: the start comes into view and the menu stands there with the focus", async () => {
  const app = await openEditor(browser, server.origin, { path: DOC, device: { viewport: { width: 360, height: 740 } } });
  try {
    const { page } = app;
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    // A selection from the salutation to far below it, then the editor scrolled so that its start lies above the view.
    const scrolled = await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const text = view.state.sliceDoc();
      const from = text.indexOf("Liebe Frau Meingast!");
      view.dispatch({ selection: { anchor: from, head: from + "Liebe Frau Meingast!".length } });
      view.focus();
      view.scrollDOM.scrollTop = view.scrollDOM.scrollHeight;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const start = view.coordsAtPos(from);
      return !start || start.bottom < view.scrollDOM.getBoundingClientRect().top;
    });
    assert.equal(scrolled, true, "the start of the selection is not scrolled out");
    await page.keyboard.press("Control+.");
    await page.waitForFunction(() => !document.getElementById("actions")?.hidden && document.getElementById("actions")?.contains(document.activeElement), null, { timeout: 5000 });
    const placed = await page.evaluate(() => {
      const r = /** @type {HTMLElement} */ (document.getElementById("actions")).getBoundingClientRect();
      return r.top >= 0 && r.bottom <= innerHeight;
    });
    assert.equal(placed, true, "the menu stands inside the window");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
