// What the scenario files share. They hold the checks that one script ran in
// sequence before: the recorder that turns each run of that script into one
// test with a subtest per check, a page opener with the heartbeat and console collection the checks
// rely on, and the helpers the runs use. Every context a run opens gets the
// stand-ins of services.mjs, so a run needs no network, and the run fails on
// a request outside the test server that no stand-in answered. The cases
// written as single tests use harness.mjs, whose docState returns a pair.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installServices } from "./services.mjs";

/** The edition folder the scenarios open, with its edition/ and data/. */
const DOCS = new URL("../editions/szd/", import.meta.url);

export const ORIGINAL = readFileSync(new URL("data/o_szd.1222.tei.xml", DOCS), "utf8");
export const INDEX = JSON.parse(readFileSync(new URL("data/index.json", DOCS), "utf8"));
export const ALL_DOCS = INDEX.collections.flatMap((/** @type {any} */ c) => c.documents);
export const REICHNER = ALL_DOCS.find((/** @type {any} */ d) => d.objectId === "o_szd.1750");
export const lf = (/** @type {string} */ text) => text.replace(/\r\n/g, "\n");
export const REICHNER_TEXT = lf(readFileSync(new URL(REICHNER.path, DOCS), "utf8"));
export const REICHNER_URL = new URL(REICHNER.path, DOCS);
export const ACTIONS_TEXT = readFileSync(new URL("edition/actions.json", DOCS), "utf8");
export const ACTIONS = JSON.parse(ACTIONS_TEXT).actions;

/**
 * @typedef {(name: string, ok: unknown, detail?: string) => void} Check
 * @typedef {import("playwright").Page} Page
 * @typedef {(contextOptions?: object, initScript?: (arg: any) => void, initArg?: unknown) => Promise<{ page: Page, errors: string[] }>} Opener
 * @typedef {{ check: Check, open: Opener, newContext: (options?: object) => Promise<import("playwright").BrowserContext>, baseUrl: string, startUrl: string }} Run
 */

/**
 * Runs the body of one run of the old script with a recorder, then reports
 * every recorded check as a subtest named as in the old script, also when the
 * body threw, so a failing check fails by its name and the throw fails the run.
 * At its end the run asserts that no request left the test server unanswered.
 * @param {import("node:test").TestContext} t
 * @param {{ browser: import("playwright").Browser, origin: string }} env
 * @param {(run: Run) => Promise<void>} body
 */
export async function scenario(t, { browser, origin }, body) {
  /** @type {{ name: string, ok: boolean, detail: string }[]} */
  const results = [];
  /** @type {import("playwright").BrowserContext[]} */
  const contexts = [];
  /** @type {string[][]} */
  const records = [];
  /** @type {Check} */
  const check = (name, ok, detail = "") => {
    // A promise is always truthy, so a check handed one by mistake would hold whatever it resolves to.
    if (typeof (/** @type {any} */ (ok)?.then) === "function") {
      results.push({ name, ok: false, detail: "the check was handed a promise instead of its value; the case must await it" });
      return;
    }
    results.push({ name, ok: !!ok, detail });
  };
  const newContext = async (/** @type {object} */ options = {}) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, ...options });
    contexts.push(context);
    // The person has declined an initials code for the session, so a save does not ask for one; a case that asks removes this.
    await context.addInitScript(() => sessionStorage.setItem("teicrafter-szd:pseudonym-declined", "1"));
    records.push(await installServices(context, origin));
    return context;
  };
  /**
   * Opens the example letter through ?doc= in a new context and waits for the
   * facsimile, as the old script did. @param {object} [contextOptions]
   * @param {((arg: any) => void) | undefined} [initScript] @param {unknown} [initArg]
   */
  async function open(contextOptions = {}, initScript = undefined, initArg = undefined) {
    const ctx = await newContext(contextOptions);
    // The longest stall of the main thread since the last reset, from a 50 ms heartbeat.
    await ctx.addInitScript(() => {
      /** @type {any} */ (window).__maxStall = 0;
      let last = performance.now();
      setInterval(() => {
        const now = performance.now();
        /** @type {any} */ (window).__maxStall = Math.max(/** @type {any} */ (window).__maxStall, now - last - 50);
        last = now;
      }, 50);
    });
    if (initScript) await ctx.addInitScript(initScript, initArg);
    const page = await ctx.newPage();
    /** @type {string[]} */
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto(startUrl);
    try {
      await page.waitForFunction(() => document.getElementById("page-label")?.textContent?.includes("von"), null, { timeout: 30000 });
    } catch (err) {
      const shown = await page.evaluate(() => ["iiif-status", "xml-status"].map((id) => `${id}: ${document.getElementById(id)?.textContent ?? ""}`).join(" | "));
      throw new Error(`The facsimile did not load within 30 s (${shown}; ${errors.join(" | ")})`, { cause: err });
    }
    await page.waitForTimeout(1500);
    return { page, errors };
  }
  const baseUrl = `${origin}/`;
  const startUrl = new URL("?doc=data/o_szd.1222.tei.xml", baseUrl).href;
  try {
    await body({ check, open, newContext, baseUrl, startUrl });
  } finally {
    await Promise.all(contexts.map((c) => c.close().catch(() => {})));
    for (const r of results) await t.test(r.name, () => assert.ok(r.ok, r.detail || "the check did not hold"));
  }
  assert.deepEqual(records.flat(), [], "requests outside the test server that no stand-in answered");
}

/** Trimmed text content of an element. @param {Page} page @param {string} sel */
export const label = (page, sel) => /** @type {Promise<string>} */ (page.textContent(sel)).then((s) => s.trim());

/** The editor's text as saving would write it, read from the CodeMirror view. @param {Page} page */
export const editorText = (page) =>
  page.evaluate(async () => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    return EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))).state.sliceDoc();
  });

/** A paste as the clipboard delivers it, through CodeMirror's own paste handling. @param {Page} page @param {string} text */
export const paste = (page, text) =>
  page.evaluate((t) => {
    const data = new DataTransfer();
    data.setData("text/plain", t);
    /** @type {HTMLElement} */ (document.querySelector(".cm-content")).dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);

export const bareLf = (/** @type {string} */ text) => (text.match(/(^|[^\r])\n/g) ?? []).length;

/** The badge's words as one string: label, then the detail after the separator that css/app.css draws. @param {Page} page */
export const docStateText = (page) =>
  page.evaluate(() => [document.getElementById("doc-state-label")?.textContent, document.getElementById("doc-state-detail")?.textContent].filter(Boolean).join(" | "));

/** @param {Page} page */
export const unsavedDot = (page) =>
  page.evaluate(() => {
    const save = /** @type {HTMLElement} */ (document.getElementById("tei-save"));
    return save.hasAttribute("data-unsaved") && getComputedStyle(save, "::before").content !== "none";
  });

/** @param {Page} page */
export async function validate(page) {
  // While the check of well-formedness that opening starts runs, the button repeats that check and does not validate,
  // so the click waits for its result, in German or English (core/labels, check.running and check.notChecked).
  await page.waitForFunction(() => !["Prüfe …", "Checking …", "Nicht geprüft", "Not checked"].includes(document.getElementById("wf-label")?.textContent ?? ""), null, { timeout: 15000 }).catch(() => {});
  await page.click("#check-button");
  // The running label in German and in English (core/labels, check.running).
  await page.waitForFunction(() => !["Prüfe …", "Checking …"].includes(document.getElementById("valid-label")?.textContent ?? ""), null, { timeout: 60000 });
  return label(page, "#valid-label");
}

/**
 * Real pointer double-click on a word in the editor, after scrolling its line
 * into the rendered viewport (CodeMirror renders only visible lines).
 * @param {Page} page @param {string} lineText @param {string} word
 */
export async function doubleClickWord(page, lineText, word) {
  const line = page.locator(".cm-line", { hasText: lineText }).first();
  // A scroll still pending from the last edit would undo the reset below, and
  // CodeMirror renders the new viewport only after the scroll event.
  await page.waitForTimeout(150);
  await page.evaluate(() => (/** @type {HTMLElement} */ (document.querySelector(".cm-scroller")).scrollTop = 0));
  await page.waitForTimeout(150);
  for (let i = 0; i < 40 && !(await line.count()); i++) {
    await page.evaluate(() => (/** @type {HTMLElement} */ (document.querySelector(".cm-scroller")).scrollTop += 300));
    await page.waitForTimeout(50);
  }
  await line.scrollIntoViewIfNeeded();
  const point = await line.evaluate((el, w) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const i = (n.textContent ?? "").indexOf(w);
      if (i < 0) continue;
      const r = document.createRange();
      r.setStart(n, i);
      r.setEnd(n, i + w.length);
      const b = r.getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    }
    return null;
  }, word);
  if (!point) throw new Error(`"${word}" is not in the line "${lineText}"`);
  await page.mouse.dblclick(point.x, point.y);
  await page.waitForTimeout(300);
}

/**
 * The drawn selection carries the theme's blue mix, and the native selection
 * is transparent and keeps the token's colour, so selected markup stays legible.
 * @param {Check} check @param {Page} page @param {string} scheme
 */
export async function checkSelection(check, page, scheme) {
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+Home");
  for (let i = 0; i < 6; i++) await page.keyboard.press("Shift+ArrowDown");
  await page.waitForTimeout(200);
  const r = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.background = "color-mix(in oklch, var(--blue) 38%, transparent)";
    probe.style.color = "var(--blue)";
    document.body.append(probe);
    const expected = getComputedStyle(probe).backgroundColor;
    const blue = getComputedStyle(probe).color;
    probe.remove();
    const layer = document.querySelector(".cm-selectionBackground");
    const sel = /** @type {Selection} */ (getSelection());
    const token = [...document.querySelectorAll(".cm-line span")].find((s) => sel.containsNode(s, true) && getComputedStyle(s).color === blue);
    return {
      background: layer && getComputedStyle(layer).backgroundColor,
      expected,
      token: token?.textContent,
      selected: token && getComputedStyle(token, "::selection").color,
      nativeBackground: token && getComputedStyle(token, "::selection").backgroundColor,
      blue,
    };
  });
  check(`selection background is the blue mix (${scheme})`, r.background === r.expected, `${r.background} vs ${r.expected}`);
  check(
    `selected element name keeps its colour (${scheme})`,
    !!r.token && r.selected === r.blue && r.nativeBackground === "rgba(0, 0, 0, 0)",
    `${r.token}: ${r.selected} on ${r.nativeBackground}`,
  );
  await page.keyboard.press("Control+Home");
}

/** Opens a document from the list by its object id; the list closes on the way. @param {Page} page @param {string} objectId */
export async function chooseDocument(page, objectId) {
  await page.click("#docs-button");
  await page.fill("#docs-query", objectId);
  await page.locator(`.doc-item[data-object="${objectId}"]`).click();
}

/** Selects a passage of the document by its text, as a pointer selection would. @param {Page} page @param {string} needle */
export const selectText = (page, needle, offset = 0, length = needle.length) =>
  page.evaluate(
    async ([n, o, l]) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor")));
      const at = view.state.doc.toString().indexOf(/** @type {string} */ (n)) + /** @type {number} */ (o);
      view.dispatch({ selection: { anchor: at, head: at + /** @type {number} */ (l) }, scrollIntoView: true });
      view.focus();
    },
    /** @type {[string, number, number]} */ ([needle, offset, length]),
  );
/** @param {Page} page @param {string} needle */
export const caretAt = (page, needle, offset = 0) => selectText(page, needle, offset, 0);
/** @param {Page} page */
export const selection = (page) =>
  page.evaluate(async () => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    const { from, to } = EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))).state.selection.main;
    return { from, to };
  });
/** @param {Page} page @param {string} id */
export const pressed = (page, id) => page.getAttribute(`#${id}`, "aria-pressed").then((v) => v === "true");
/** @param {Page} page */
export const shownText = (page) => page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector(".cm-content")).innerText);
