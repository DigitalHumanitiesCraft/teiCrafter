// Time limits of the checks (TC-VAL-01, TC-VAL-04, TC-SAV-07): validation, the
// well-formedness check and the patterns of the action registry run in
// workers, and a check that did not answer within its limit is shown as not
// checked with its cause. The document is the public example letter. A
// pattern that hangs is a pattern of the registry as a person could enter it
// under "Aktionen"; a check that hangs is a worker script answered by the case
// in place of the editor's, since libxml2 does not hang on a real document.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { caretAfter, docState, LETTER, LETTER_MANIFEST, launch, openEditor, openLetter, sameWrites, save, saveState, startServer, status, openFromDisk } from "./harness.mjs";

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

const ORIGINAL = LETTER.toString("utf8");
const REGISTRY = JSON.parse(await readFile(new URL("../editions/szd/edition/actions.json", import.meta.url), "utf8"));
const INDEX = JSON.parse(await readFile(new URL("../editions/szd/data/index.json", import.meta.url), "utf8"));

/**
 * The registry of the repository with one field of one action replaced.
 * @param {string} id @param {(action: any) => void} change
 */
function registryWith(id, change) {
  const copy = structuredClone(REGISTRY);
  change(copy.actions.find((/** @type {any} */ a) => a.id === id));
  return JSON.stringify(copy);
}

/** Answers a file of the editor with another body. @param {string} path under docs/ @param {string} body @param {string} contentType */
const answered = (path, body, contentType) => async (/** @type {import("playwright").BrowserContext} */ context) => {
  await context.route(`${server.origin}/${path}`, (route) => route.fulfill({ status: 200, contentType, body }));
};

/**
 * Counts from now on, for every worker the editor ends, how often the event
 * loop of the page turned and how many keys reached the document between the
 * last request to that worker and its end. A pattern that ran on the main
 * thread would allow neither. The longest pause of the loop in milliseconds
 * would measure the speed of the machine as well. The patterns get two
 * seconds here, so that a slow page still turns often while one runs.
 * @param {import("playwright").Page} page
 */
const watchMainThread = (page) =>
  page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.__ended = [];
    w.__asked = 0;
    let turns = 0;
    let keys = 0;
    const asked = new WeakMap();
    const { postMessage, terminate } = Worker.prototype;
    Worker.prototype.postMessage = function (/** @type {any[]} */ ...given) {
      asked.set(this, { turns, keys });
      w.__asked++;
      return /** @type {any} */ (postMessage).apply(this, given);
    };
    Worker.prototype.terminate = function () {
      const since = asked.get(this);
      if (since) w.__ended.push({ turns: turns - since.turns, keys: keys - since.keys });
      return terminate.call(this);
    };
    document.querySelector(".cm-content")?.addEventListener("input", () => keys++);
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      turns++;
      setTimeout(() => channel.port2.postMessage(0), 5);
    };
    channel.port2.postMessage(0);
  });
/** @param {import("playwright").Page} page @returns {Promise<{ turns: number, keys: number }[]>} */
const endedPatterns = (page) => page.evaluate(() => /** @type {any} */ (window).__ended);

const labelOf = (/** @type {import("playwright").Page} */ page, /** @type {string} */ id) => page.locator(`#${id}`).textContent();
/** Waits until a check button reads `label`, or gives up, so the assertion that follows reports what is shown. @param {import("playwright").Page} page @param {string} id @param {string} label */
const reads = (page, id, label, timeout = 8000) => page.waitForFunction(([i, l]) => document.getElementById(i)?.textContent === l, [id, label], { timeout }).catch(() => {});

/** Selects a passage of the document by its text, as a pointer selection would. @param {import("playwright").Page} page @param {string} passage */
const select = (page, passage) =>
  page.evaluate(async (p) => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
    const at = view.state.doc.toString().indexOf(p);
    view.dispatch({ selection: { anchor: at, head: at + p.length }, scrollIntoView: true });
    view.focus();
  }, passage);

// Sixty-two letters and spaces before a brace: a pattern that repeats a
// repeated group over them and then fails tries every way to split them.
const LONG_PASSAGE = "überhaupt alle Vertriebsangelegenheiten einem sehr grossen und {damit";
assert.ok(ORIGINAL.includes(LONG_PASSAGE), "the letter no longer holds the passage the cases select");

test("TC-VAL-04 a marker pattern that backtracks catastrophically is ended at its limit: open spots count as not checked with the pattern named, typing stays responsive and nothing is annotated", { timeout: 90000 }, async () => {
  // The marker of the deletion as a person could enter it: a repeated group inside a repetition.
  const registry = registryWith("del", (a) => (a.resolves.marker = "((?:[^<>~]+)+)~~~"));
  const app = await openLetter(browser, server.origin, { limits: { patterns: 2000 }, prepare: answered("edition/actions.json", registry, "application/json") });
  try {
    const { page } = app;
    await reads(page, "work-label", "Offene Stellen nicht geprüft");
    assert.equal(await labelOf(page, "work-label"), "Offene Stellen nicht geprüft");
    assert.equal(
      (await status(page)).trim(),
      "Offene Stellen nicht geprüft: Das Muster von „Streichung“ hat nicht innerhalb von 2 s geantwortet und wurde beendet. Die Muster stehen unter „Mehr“, „Annotationsaktionen“.",
    );
    assert.equal(await labelOf(page, "wf-label"), "Wohlgeformt", "the well-formedness check waits for the patterns");
    assert.deepEqual(await docState(page), ["In Bearbeitung", "offene Stellen nicht geprüft"]);
    assert.equal(await page.locator("#accept").isHidden(), true, "a document whose open spots were not checked can be accepted");

    // The pattern runs again after the pause that follows typing, and the last key is pressed while it runs.
    await caretAfter(page, "Liebe Frau Meingast!");
    await watchMainThread(page);
    await page.keyboard.type("ab");
    await page.waitForFunction(() => /** @type {any} */ (window).__asked > 0, null, { timeout: 8000 });
    await page.keyboard.type("c");
    await page.waitForFunction(() => /** @type {any} */ (window).__ended.length > 0, null, { timeout: 8000 });
    const [run] = await endedPatterns(page);
    assert.ok(run.turns > 1, "the main thread was not free while the pattern ran");
    assert.equal(run.keys, 1, "the key pressed while the pattern ran waited for its end");
    assert.equal(await app.text(), ORIGINAL.replace("Liebe Frau Meingast!", "Liebe Frau Meingast!abc"));
    await reads(page, "work-label", "Offene Stellen nicht geprüft");
    assert.equal(await labelOf(page, "work-label"), "Offene Stellen nicht geprüft");

    // F8 has no checked spot to go to and says so.
    const typed = await app.text();
    await page.keyboard.press("F8");
    await page.waitForFunction(() => /^Offene Stellen nicht geprüft/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 5000 }).catch(() => {});
    assert.match(await status(page), /^Offene Stellen nicht geprüft: Das Muster von „Streichung“ hat nicht innerhalb von 2 s geantwortet/);

    // The menu opens at once; the action whose marker hangs writes nothing.
    await select(page, LONG_PASSAGE);
    await page.keyboard.press("Control+.");
    assert.equal(await page.locator("#actions").isVisible(), true, "the menu waits for the patterns");
    await page.waitForFunction(() => !document.getElementById("actions-note")?.hidden, null, { timeout: 5000 }).catch(() => {});
    assert.equal(await labelOf(page, "actions-note"), "Kein Vorschlag: Das Muster von „Streichung“ hat nicht innerhalb von 2 s geantwortet und wurde beendet.");
    assert.equal(await page.locator("#actions-items [data-suggested]").count(), 0);
    await page.keyboard.press("s");
    await page.waitForFunction(() => /^Nicht ausgezeichnet/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 5000 }).catch(() => {});
    assert.equal(
      (await status(page)).trim(),
      "Nicht ausgezeichnet: Das Muster von „Streichung“ hat nicht innerhalb von 2 s geantwortet und wurde beendet. Der Text ist unverändert.",
    );
    assert.equal(await app.text(), typed);

    // Saving stays possible, and the confirmation does not call the open spots counted.
    await save(page, /Gespeichert in/);
    assert.equal((await status(page)).trim(), "Gespeichert in o_szd.1222.tei.xml. Stand: In Bearbeitung, offene Stellen nicht geprüft.");
    sameWrites(await app.writes(), [Buffer.from(typed, "utf8")]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-VAL-04 the document list does not show the open document as free of open spots when they were not checked", async () => {
  const registry = registryWith("del", (a) => (a.resolves.marker = "((?:[^<>~]+)+)~~~"));
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/o_szd.1222.tei.xml", limits: { patterns: 500 }, prepare: answered("edition/actions.json", registry, "application/json") });
  try {
    const { page } = app;
    await reads(page, "work-label", "Offene Stellen nicht geprüft");
    assert.equal(await labelOf(page, "work-label"), "Offene Stellen nicht geprüft");
    await page.click("#docs-button");
    const entry = page.locator(".doc-item[aria-current='true'] .doc-state-icon");
    assert.equal(await entry.count(), 1, "the open document has no entry in the list");
    assert.deepEqual([await entry.getAttribute("data-state"), await entry.locator("svg").getAttribute("aria-label")], ["unchecked", "Offene Stellen nicht geprüft"]);
    assert.equal(await entry.locator("use").getAttribute("href"), "#i-unchecked");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-VAL-04 a pattern run that ends before it names an action does not blame the action named by the run before", { timeout: 60000 }, async () => {
  const registry = registryWith("del", (a) => (a.resolves.marker = "((?:[^<>~]+)+)~~~"));
  const app = await openLetter(browser, server.origin, {
    limits: { patterns: 500 },
    prepare: async (context) => {
      await answered("edition/actions.json", registry, "application/json")(context);
      // Only the edited document stalls before reporting a step. Opening the
      // letter still runs the real marker pattern.
      await answered("core/js/check-worker.js", HANGING_CHECK, "text/javascript")(context);
      await answered("core/js/hang-first.js", APPLY_MIRROR + `
        self.addEventListener("message", (e) => {
          const text = __mirror(e.data);
          if (__isKind(e.data, "spots") && text.includes("Meingast!abc")) e.stopImmediatePropagation();
        });`, "text/javascript")(context);
    },
  });
  try {
    const { page } = app;
    await reads(page, "work-label", "Offene Stellen nicht geprüft");
    assert.match(await status(page), /^Offene Stellen nicht geprüft: Das Muster von „Streichung“ hat nicht innerhalb von 0,5 s geantwortet/);
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type("abc");
    // The old unchecked label can persist through the typing debounce.
    await page.waitForFunction(() => document.getElementById("work-button")?.dataset.state === "busy", null, { timeout: 5000 });
    await reads(page, "work-label", "Offene Stellen nicht geprüft");
    assert.ok(await page.isHidden("#accept"));
    const typed = await app.text();
    await page.keyboard.press("F8");
    const unnamed = "Offene Stellen nicht geprüft: Die Prüfung der Muster hat nicht innerhalb von 0,5 s geantwortet und wurde beendet. Die Muster stehen unter „Mehr“, „Annotationsaktionen“.";
    await page.waitForFunction((expected) => document.getElementById("xml-status")?.innerText.trim() === expected, unnamed, { timeout: 5000 });
    assert.equal(await app.text(), typed);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

for (const key of ["p", "e"]) {
  test(`TC-VAL-04 a suggestion pattern that backtracks catastrophically still allows ${key === "p" ? "a markerless person" : "an addition with its own marker"}`, { timeout: 90000 }, async () => {
    const registry = registryWith("person", (a) => (a.suggest = "^(?:[\\p{L} ]+)+$"));
    const app = await openLetter(browser, server.origin, { limits: { patterns: 2000 }, prepare: answered("edition/actions.json", registry, "application/json") });
    try {
      const { page } = app;
      await reads(page, "work-label", "7 offene Stellen");
      assert.equal(await labelOf(page, "work-label"), "7 offene Stellen", "a suggestion pattern is no pattern of the open spots");
      await select(page, LONG_PASSAGE);
      await watchMainThread(page);
      await page.keyboard.press("Control+.");
      assert.equal(await page.locator("#actions").isVisible(), true);
      await page.waitForFunction(() => !document.getElementById("actions-note")?.hidden, null, { timeout: 5000 }).catch(() => {});
      assert.equal(await labelOf(page, "actions-note"), "Kein Vorschlag: Das Muster von „Person“ hat nicht innerhalb von 2 s geantwortet und wurde beendet.");
      assert.equal(await page.locator("#actions-items [data-suggested]").count(), 0);
      const [run] = await endedPatterns(page);
      assert.ok(run.turns > 1, "the main thread was not free while the pattern ran");
      assert.equal(await app.text(), ORIGINAL);
      const action = REGISTRY.actions.find((entry) => entry.key === key);
      assert.equal(Boolean(action.resolves?.marker), key === "e");
      await page.keyboard.press(key);
      if (key === "p") {
        await page.waitForSelector("#mark-dialog[open]");
        assert.equal(await app.text(), ORIGINAL);
        await page.click("#mark-unlinked");
      }
      // The addition retries its own marker. The menu closes after the answer.
      await page.waitForSelector("#actions", { state: "hidden", timeout: 5000 });
      const tag = key === "p" ? "persName" : "add";
      assert.equal(await app.text(), ORIGINAL.replace(LONG_PASSAGE, `<${tag}>${LONG_PASSAGE}</${tag}>`));
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  });
}

test("TC-VAL-01 an error the parser places at the end of a line is marked in the text", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await reads(page, "wf-label", "Wohlgeformt");
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type("<");
    await reads(page, "wf-label", "Fehler Zeile 39");
    assert.equal(await labelOf(page, "wf-label"), "Fehler Zeile 39");
    assert.equal(await app.text(), ORIGINAL.replace("Liebe Frau Meingast!", "Liebe Frau Meingast!<"));
    // The parser names the position after the bracket, where the line ends; the mark needs a character to show on.
    const marked = await page.locator(".cm-lintRange-error").allTextContents();
    assert.deepEqual(marked, ["<"]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-VAL-04 the confirmation of a save names no state for a text that was edited while the file was written", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await reads(page, "work-label", "7 offene Stellen");
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type("a");
    await page.evaluate(() => (/** @type {any} */ (window).__disk.slow = 600));
    await page.keyboard.press("Control+s");
    // A deletion written by hand: the text in the editor now has one open spot more than the saved one.
    await page.keyboard.type("~~b~~");
    await page.waitForFunction(() => /Gespeichert in|Nicht gespeichert/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 15000 }).catch(() => {});
    assert.equal((await status(page)).trim(), "Gespeichert in o_szd.1222.tei.xml.");
    sameWrites(await app.writes(), [Buffer.from(ORIGINAL.replace("Liebe Frau Meingast!", "Liebe Frau Meingast!a"), "utf8")]);
    assert.equal(await app.text(), ORIGINAL.replace("Liebe Frau Meingast!", "Liebe Frau Meingast!a~~b~~"));
    assert.equal(await saveState(page), "Ungespeicherte Änderungen");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

// Stands in for js/check-worker.js: the editor's own worker, whose answer about a selection comes 400 ms later.
const SLOW_MATCH = `import "./slow-first.js";\nimport "./check-worker.js?own";\n`;
const SLOW_FIRST = `self.addEventListener("message", (e) => { if (e.data.kind === "match") for (const until = Date.now() + 400; Date.now() < until; ); });\n`;

test("TC-VAL-04 an action whose pattern is still running when the menu is closed writes nothing", async () => {
  const app = await openLetter(browser, server.origin, {
    prepare: async (context) => {
      await answered("core/js/check-worker.js", SLOW_MATCH, "text/javascript")(context);
      await answered("core/js/slow-first.js", SLOW_FIRST, "text/javascript")(context);
    },
  });
  try {
    const { page } = app;
    await reads(page, "work-label", "7 offene Stellen");
    await select(page, LONG_PASSAGE);
    await page.keyboard.press("Control+.");
    // The deletion has a marker pattern; its key is pressed and the menu closed before the pattern has answered.
    await page.keyboard.press("s");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(1500);
    assert.equal(await app.text(), ORIGINAL);
    assert.equal(await page.locator("#actions").isHidden(), true);
    // The same key with the menu left open annotates, so the case does test a pattern that answers.
    await page.keyboard.press("Control+.");
    await page.keyboard.press("s");
    await page.waitForFunction(() => document.getElementById("actions")?.hidden, null, { timeout: 5000 }).catch(() => {});
    assert.equal(await app.text(), ORIGINAL.replace(LONG_PASSAGE, `<del>${LONG_PASSAGE}</del>`));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

// Stands in for js/check-worker.js: the editor's own worker, except that a
// text holding two section signs is never answered.
const HANGING_CHECK = `import "./hang-first.js";\nimport "./check-worker.js?own";\n`;
const APPLY_MIRROR = `let __txt = "";
function __mirror(d) {
  if (typeof d.text === "string") __txt = d.text;
  else if (d.kind === "edit" && Array.isArray(d.changes)) {
    let out = "", pos = 0;
    for (const [from, to, ins] of d.changes) { out += __txt.slice(pos, from) + ins; pos = to; }
    __txt = out + __txt.slice(pos);
  }
  return typeof d.text === "string" ? d.text : __txt;
}
function __isKind(d, want) {
  if (d.kind === want) return true;
  if (want === "wellformed") return d.kind === "check" || (d.kind === "open" && !!d.check);
  if (want === "spots") return d.kind === "open" && !!d.spots;
  return false;
}\n`;
const HANG_FIRST = `${APPLY_MIRROR}self.addEventListener("message", (e) => { const txt = __mirror(e.data); if (__isKind(e.data, "wellformed") && txt.includes("§§")) for (;;) {} });\n`;

test("TC-VAL-01 TC-VAL-04 a well-formedness check that does not answer is shown as not checked, never as well-formed or malformed, and its worker is replaced", { timeout: 90000 }, async () => {
  const app = await openLetter(browser, server.origin, {
    limits: { wellFormed: 2500 },
    prepare: async (context) => {
      await answered("core/js/check-worker.js", HANGING_CHECK, "text/javascript")(context);
      await answered("core/js/hang-first.js", HANG_FIRST, "text/javascript")(context);
    },
  });
  try {
    const { page } = app;
    await reads(page, "wf-label", "Wohlgeformt");
    assert.equal(await labelOf(page, "wf-label"), "Wohlgeformt");
    assert.deepEqual(await docState(page), ["In Bearbeitung", "7 offene Stellen"]);

    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type("§§");
    const typed = ORIGINAL.replace("Liebe Frau Meingast!", "Liebe Frau Meingast!§§");
    assert.equal(await app.text(), typed);
    // While the check runs, the text is not called well-formed, and the running check is not called one that failed.
    await page.waitForTimeout(1200);
    assert.equal(await labelOf(page, "wf-label"), "Prüfe …");
    assert.deepEqual(await docState(page), ["In Bearbeitung", "Wohlgeformtheit wird geprüft"]);
    await reads(page, "wf-label", "Nicht geprüft");
    assert.equal(await labelOf(page, "wf-label"), "Nicht geprüft");
    // In the toolbar that shows icons only, not checked has a mark of its own, of another shape than the one of an error.
    assert.equal(await page.getAttribute("#check-button use", "href"), "#i-unchecked");
    assert.notEqual(await page.locator("#i-unchecked").innerHTML(), await page.locator("#i-error").innerHTML());
    assert.equal(await page.getAttribute("#check-button", "data-tip"), "Nicht geprüft\nErneut versuchen");
    assert.equal(
      (await status(page)).trim(),
      "Wohlgeformtheit nicht geprüft: Die Prüfung hat nicht innerhalb von 2,5 s geantwortet und wurde beendet. Der Text gilt weder als wohlgeformt noch als fehlerhaft. Die nächste Änderung oder ein Klick auf „Nicht geprüft“ prüft erneut.",
    );
    assert.deepEqual(await docState(page), ["In Bearbeitung", "Wohlgeformtheit nicht geprüft"]);
    assert.equal(await page.locator("#accept").isHidden(), true);
    assert.equal(await page.locator(".cm-lintRange-error, .cm-problem").count(), 0, "a text that was not checked is marked as faulty");

    // The text view needs a text known to be well-formed.
    // The button says that it is not available; a click on it still answers with the reason.
    await page.click("#view-text", { force: true });
    await page.waitForFunction(() => /^Die Textansicht braucht/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 6000 }).catch(() => {});
    assert.match(await status(page), /^Die Textansicht braucht ein wohlgeformtes Dokument\. Die Wohlgeformtheit wurde nicht geprüft: Die Prüfung hat nicht innerhalb von 2,5 s geantwortet und wurde beendet\./);
    assert.equal(await page.getAttribute("#view-xml", "aria-pressed"), "true");

    // The worker was replaced: the next text is checked again, and a damaged one is reported with its line.
    await caretAfter(page, "Liebe Frau Meingast!§§");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    await reads(page, "wf-label", "Wohlgeformt");
    assert.equal(await labelOf(page, "wf-label"), "Wohlgeformt");
    await page.keyboard.type("<");
    const line = ORIGINAL.slice(0, ORIGINAL.indexOf("Liebe Frau Meingast!")).split("\n").length;
    await reads(page, "wf-label", `Fehler Zeile ${line + 1}`);
    assert.match((await labelOf(page, "wf-label")) ?? "", /^Fehler Zeile \d+$/);
    assert.deepEqual(await docState(page), ["In Bearbeitung", "nicht wohlgeformt"]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-VAL-04 saving a text whose check did not answer writes the text, and it stays not checked until a worker answers for it", { timeout: 90000 }, async () => {
  const app = await openLetter(browser, server.origin, {
    limits: { wellFormed: 2500 },
    prepare: async (context) => {
      await answered("core/js/check-worker.js", HANGING_CHECK, "text/javascript")(context);
      await answered("core/js/hang-first.js", HANG_FIRST, "text/javascript")(context);
    },
  });
  try {
    const { page } = app;
    await reads(page, "wf-label", "Wohlgeformt");
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type("§§");
    await reads(page, "wf-label", "Nicht geprüft");
    await save(page, /Gespeichert in/);
    // The parser of the browser guards the save alone; what is shown stays what the worker said.
    assert.equal((await status(page)).trim(), "Gespeichert in o_szd.1222.tei.xml. Stand: In Bearbeitung, Wohlgeformtheit nicht geprüft.");
    assert.equal(await labelOf(page, "wf-label"), "Nicht geprüft");
    assert.equal(await page.getAttribute("#view-text", "aria-disabled"), "true");
    sameWrites(await app.writes(), [Buffer.from(ORIGINAL.replace("Liebe Frau Meingast!", "Liebe Frau Meingast!§§"), "utf8")]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-03 a save that leaves the record out because the check of the text ended without a result says so, not that the check has no result yet", { timeout: 90000 }, async () => {
  const app = await openLetter(browser, server.origin, {
    bytes: Buffer.from(DECLARED_E01, "utf8"),
    code: "E01",
    limits: { wellFormed: 1000 },
    prepare: async (context) => {
      await answered("core/js/check-worker.js", HANGING_CHECK, "text/javascript")(context);
      await answered("core/js/hang-first.js", HANG_FIRST, "text/javascript")(context);
    },
  });
  try {
    const { page } = app;
    await reads(page, "wf-label", "Wohlgeformt");
    await caretAfter(page, "Liebe Frau Meingast!");
    // Malformed for the parser of the browser, and a text the worker never answers on.
    // Inserted at once: typed key by key, a slow machine checks " §§" first, and
    // "Nicht geprüft" may then belong to that text rather than to the saved one.
    await page.keyboard.insertText(" §§ <");
    await reads(page, "wf-label", "Nicht geprüft", 10000);
    assert.equal(await labelOf(page, "wf-label"), "Nicht geprüft");
    await save(page, /Gespeichert in/);
    assert.match((await status(page)).trim(), /^Gespeichert in o_szd\.1222\.tei\.xml\. Die Bearbeitung als E01 wurde nicht vermerkt, weil der Text beim Speichern nicht als wohlgeformt bestätigt war: Der Parser des Browsers las ihn als nicht wohlgeformt, und die Prüfung der Wohlgeformtheit war für ihn ohne Ergebnis geblieben\. /);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
test("TC-VAL-01 a save inside the typing pause starts the check of the saved text at once, before the pause would", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, server.origin, { prepare: heldCheck("spots") });
  try {
    const { page } = app;
    await heldReach(page, 1);
    await release(page);
    await reads(page, "work-label", "7 offene Stellen", 10000);
    await caretAfter(page, "Liebe Frau Meingast!");
    // The write takes long, so nothing after the confirmed write asks for the check either.
    await page.evaluate(() => (/** @type {any} */ (window).__disk.slow = 3000));
    const typed = await page.evaluate(() => Date.now());
    await page.keyboard.type("a");
    await page.keyboard.press("Control+s");
    const text = ORIGINAL.replace("Liebe Frau Meingast!", "Liebe Frau Meingast!a");
    await page.waitForFunction((t) => /** @type {any} */ (window).__received.some((/** @type {any} */ r) => (r.kind === "wellformed" || r.kind === "check" || (r.kind === "open" && r.check)) && r.text === t), text, { timeout: 5000 }).catch(() => {});
    const asked = await page.evaluate((t) => /** @type {any} */ (window).__received.find((/** @type {any} */ r) => (r.kind === "wellformed" || r.kind === "check" || (r.kind === "open" && r.check)) && r.text === t)?.at ?? 0, text);
    assert.ok(asked > 0, "the saved text was never checked");
    // The typing pause is 300 ms after the last key; the save asked well before it ended.
    assert.ok(asked - typed < 250, `the check of the saved text was asked ${asked - typed} ms after typing`);
    await heldReach(page, 2);
    await release(page);
    await writesReach(app, 1, 6000);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
test("TC-SAV-07 an unexpected error shown while the state of a save is determined stays, and the state is not laid over it", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, server.origin, { prepare: heldCheck("spots") });
  try {
    const { page } = app;
    await heldReach(page, 1);
    await release(page);
    await reads(page, "work-label", "7 offene Stellen", 10000);
    await recordStatus(page);
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type("a");
    await page.keyboard.press("Control+s");
    await writesReach(app, 1);
    await page.waitForFunction(() => /^Gespeichert in/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 5000 });
    // The spots of the saved text are held, so its state is still being determined when the error happens.
    await heldReach(page, 2);
    await page.evaluate(() => setTimeout(() => { throw new Error("Probe"); }, 0));
    await page.waitForFunction(() => /^Unerwarteter Fehler: Probe\./.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 3000 });
    await release(page);
    await reads(page, "work-label", "7 offene Stellen", 10000);
    await page.waitForTimeout(300);
    assert.match((await status(page)).trim(), /^Unerwarteter Fehler: Probe\. /);
    assert.deepEqual((await page.evaluate(() => /** @type {any} */ (window).__statuses)).filter((/** @type {string} */ s) => /Stand: /.test(s)), []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-03 the confirmation of a save of a text with Git conflict markers stays and names the conflict", { timeout: 60000 }, async () => {
  const lines = ORIGINAL.split("\n");
  const at = lines.findIndex((l) => l.includes("Herr Reichner"));
  const conflicted = [...lines.slice(0, at), "<<<<<<< HEAD", lines[at], "=======", lines[at].replace("Herr Reichner", "Herrn Reichner"), ">>>>>>> origin/main", ...lines.slice(at + 1)].join("\n");
  const app = await openLetter(browser, server.origin, { bytes: Buffer.from(conflicted, "utf8") });
  try {
    const { page } = app;
    await reads(page, "wf-label", `Git-Konflikt Zeile ${at + 1}`, 10000);
    // The file opens at the conflict, so the line edited is one beside it.
    await caretAfter(page, "Herr Reichner");
    await page.keyboard.type("a");
    await reads(page, "wf-label", `Git-Konflikt Zeile ${at + 1}`, 10000);
    await save(page, /Gespeichert in/);
    await writesReach(app, 1);
    await page.waitForTimeout(500);
    const shown = (await status(page)).trim();
    assert.match(shown, /^Gespeichert in o_szd\.1222\.tei\.xml\. /);
    assert.ok(shown.includes(`Git-Konflikt ab Zeile ${at + 1}: Die Datei enthält hier zwei Fassungen derselben Stelle.`), shown);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
test("TC-SAV-03 a note of a save says what was the case when the text was saved, so it stays true beside the state and when a later save repeats it", { timeout: 60000 }, async () => {
  const app = await openEditor(browser, server.origin, { bytes: Buffer.from(DECLARED_E01, "utf8"), code: "E01", prepare: heldCheck("wellformed") });
  try {
    const { page } = app;
    await page.click("#start-open");
    // The opening check is held until the test lets it answer.
    await heldReach(page, 1);
    await release(page);
    await reads(page, "wf-label", "Wohlgeformt", 10000);
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type(" a < b");
    // Saved while the check of the edited text has not answered.
    await page.keyboard.press("Control+s");
    await writesReach(app, 1);
    const note = "Die Bearbeitung als E01 wurde nicht vermerkt, weil der Text beim Speichern nicht als wohlgeformt bestätigt war: Der Parser des Browsers las ihn als nicht wohlgeformt, und die Prüfung der Wohlgeformtheit hatte für ihn noch kein Ergebnis. Der Eintrag wird mit dem nächsten Speichern eines wohlgeformten Textes geschrieben.";
    await page.waitForFunction(() => /^Gespeichert in/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 5000 });
    assert.equal((await status(page)).trim(), `Gespeichert in o_szd.1222.tei.xml. ${note}`);
    const level = await page.getAttribute("#xml-status", "data-state");
    await release(page);
    await page.waitForFunction(() => /^Fehler/.test(document.getElementById("wf-label")?.textContent ?? ""), null, { timeout: 8000 });
    await page.waitForFunction(() => /Stand: /.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 8000 });
    assert.match((await status(page)).trim(), new RegExp(`^Gespeichert in o_szd\\.1222\\.tei\\.xml\\. ${note.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} Stand: In Bearbeitung, nicht wohlgeformt\\.$`));
    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => /^Nichts gespeichert/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 5000 });
    assert.equal((await status(page)).trim(), `Nichts gespeichert: o_szd.1222.tei.xml ist seit dem Speichern unverändert. ${note}`);
    // Repeated at the level of the save it repeats: a record that follows later is no error, and no confirmation either.
    assert.equal(await page.getAttribute("#xml-status", "data-state"), level);
    assert.equal(level, "");
    // The same file opened again is another document: saving it unchanged repeats nothing of the save before.
    const held = await heldCount(page);
    await openFromDisk(page);
    // The opened text may already be answered for, so the check is not always asked again.
    await heldReach(page, held + 1, 1500);
    await release(page);
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent?.startsWith("Fehler"), null, { timeout: 8000 });
    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => /^Nichts gespeichert/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 5000 });
    assert.equal((await status(page)).trim(), "Nichts gespeichert: o_szd.1222.tei.xml ist seit dem Öffnen unverändert.");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
test("TC-SAV-05 a document opened after another shows its own facsimile, never the manifest of the one before", { timeout: 60000 }, async () => {
  const OTHER_MANIFEST = "https://gams.uni-graz.at/o:szd.1481/sdef:IIIF/getManifest";
  const app = await openLetter(browser, server.origin, { expected: [LETTER_MANIFEST, OTHER_MANIFEST] });
  try {
    const { page } = app;
    await page.waitForFunction((m) => /** @type {HTMLInputElement} */ (document.getElementById("iiif-url")).value === m, LETTER_MANIFEST, { timeout: 8000 });
    await chooseFromList(page, "o_szd.1481");
    await reads(page, "wf-label", "Wohlgeformt", 10000);
    assert.equal(await page.inputValue("#iiif-url"), OTHER_MANIFEST);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FAC-01 a late image of the first letter leaves the second letter's image on screen", { timeout: 60000 }, async () => {
  const first = `${server.origin}/red.svg`;
  const second = `${server.origin}/blue.svg`;
  const held = Promise.withResolvers();
  const app = await openEditor(browser, server.origin, {
    expected: [],
    prepare: async (context) => {
      for (const [manifest, image, colour] of [
        [LETTER_MANIFEST, first, "red"],
        ["https://gams.uni-graz.at/o:szd.1481/sdef:IIIF/getManifest", second, "blue"],
      ]) {
        // Only the path to a whole image from https://iiif.io/api/cookbook/recipe/0001-mvm-image/manifest.json
        await context.route(manifest, (route) => route.fulfill({
          headers: { "access-control-allow-origin": "*" },
          json: { items: [{ items: [{ items: [{ body: { id: image } }] }] }] },
        }));
        await context.route(image, async (route) => {
          if (image === first) await held.promise;
          await route.fulfill({ contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="${colour}"/></svg>` });
        });
      }
    },
  });
  try {
    const { page } = app;
    await Promise.all([page.waitForRequest(first), page.click("#start-open")]);
    await chooseFromList(page, "o_szd.1481");
    // Sample the composited view, including the drawer that OpenSeadragon chooses on this machine.
    const centre = async () => {
      const box = await page.locator("#viewer").boundingBox();
      assert.ok(box);
      const pixel = await page.screenshot({ clip: { x: Math.floor(box.x + box.width / 2), y: Math.floor(box.y + box.height / 2), width: 1, height: 1 } });
      return page.evaluate(async (png) => {
        const image = new Image();
        image.src = "data:image/png;base64," + png;
        await image.decode();
        const context = /** @type {CanvasRenderingContext2D} */ (document.createElement("canvas").getContext("2d"));
        context.drawImage(image, 0, 0);
        return [...context.getImageData(0, 0, 1, 1).data];
      }, pixel.toString("base64"));
    };
    const displayed = async (/** @type {number[]} */ rgba) => {
      const until = Date.now() + 10000;
      let actual = await centre();
      while (actual.some((v, i) => v !== rgba[i]) && Date.now() < until) actual = await centre();
      assert.deepEqual(actual, rgba);
    };
    const blue = [0, 0, 255, 255];
    await displayed(blue);
    const late = page.waitForResponse(first);
    held.resolve(undefined);
    const response = await late;
    assert.ok(response.ok());
    assert.equal(await response.finished(), null);
    for (let sample = 0; sample < 5; sample++) assert.deepEqual(await centre(), blue);
    // The late response must itself be a picture that the viewer can display.
    await chooseFromList(page, "o_szd.1222");
    await displayed([255, 0, 0, 255]);
    assert.deepEqual(app.errors, []);
  } finally {
    held.resolve(undefined);
    await app.close();
  }
});

test("TC-SAV-05 the facsimile is looked up once per document: a later successful check neither reloads it nor fills a field the person emptied", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await page.waitForFunction((m) => /** @type {HTMLInputElement} */ (document.getElementById("iiif-url")).value === m, LETTER_MANIFEST, { timeout: 8000 });
    // The first lookup ends, with its own second request, before requests are counted.
    await page.waitForFunction(() => document.getElementById("iiif-status")?.textContent !== "Lade …", null, { timeout: 8000 });
    let asked = 0;
    page.on("request", (r) => {
      if (r.url() === LETTER_MANIFEST) asked++;
    });
    await page.fill("#iiif-url", "");
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type("a");
    await reads(page, "wf-label", "Prüfe …", 2000);
    await reads(page, "wf-label", "Wohlgeformt", 10000);
    await page.waitForTimeout(300);
    assert.equal(await page.inputValue("#iiif-url"), "");
    assert.equal(asked, 0);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-03 a validation after a save ends what the save reported, and its result is shown", { timeout: 120000 }, async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await reads(page, "work-label", "7 offene Stellen", 10000);
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type("a");
    await save(page, /Gespeichert in/);
    await page.click("#check-button");
    await page.waitForFunction(() => document.getElementById("valid-label")?.textContent === "TEI-konform", null, { timeout: 90000 });
    await page.waitForTimeout(200);
    const shown = await status(page);
    assert.doesNotMatch(shown, /^Gespeichert in/);
    assert.match(shown, /Gültig gegen /);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
test("TC-SAV-07 a validation that does not answer ends in a message with its limit, and the document counts as not validated", { timeout: 90000 }, async () => {
  const app = await openLetter(browser, server.origin, {
    limits: { validation: 700 },
    prepare: answered("core/js/validate-worker.js", `self.addEventListener("message", () => {});\n`, "text/javascript"),
  });
  try {
    const { page } = app;
    await reads(page, "wf-label", "Wohlgeformt");
    await page.click("#check-button");
    assert.equal(await labelOf(page, "valid-label"), "Prüfe …");
    await reads(page, "valid-label", "Nicht geprüft");
    assert.equal(await labelOf(page, "valid-label"), "Nicht geprüft");
    assert.match(
      (await status(page)).trim(),
      /^Nicht validiert: Die Prüfung gegen .+ hat nach \d+(,\d)? s nicht geantwortet und wurde beendet\. Das Dokument gilt als nicht validiert\.$/,
    );
    assert.equal(await page.locator("#check-button").isDisabled(), false);
    assert.equal(await page.locator("#accept").isHidden(), true);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-07 a check worker that does not load ends in a message with the cause for both of its checks", { timeout: 90000 }, async () => {
  const app = await openLetter(browser, server.origin, {
    prepare: async (context) => {
      await context.route(`${server.origin}/core/js/check-worker.js`, (route) => route.fulfill({ status: 404, contentType: "text/plain", body: "" }));
    },
  });
  try {
    const { page } = app;
    await reads(page, "wf-label", "Nicht geprüft");
    assert.equal(await labelOf(page, "wf-label"), "Nicht geprüft");
    assert.equal(await labelOf(page, "work-label"), "Offene Stellen nicht geprüft");
    const shown = await status(page);
    assert.match(shown, /Wohlgeformtheit nicht geprüft: Die Prüfung ist abgebrochen/);
    assert.match(shown, /Offene Stellen nicht geprüft: Die Prüfung der Muster ist abgebrochen/);
    assert.deepEqual(await docState(page), ["In Bearbeitung", "Wohlgeformtheit nicht geprüft"]);
  } finally {
    await app.close();
  }
});

test("TC-VAL-04 the browser reads title and idnos of a document as the worker does, from the fileDesc of the first teiHeader, never from the body", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const facts = await app.page.evaluate(async () => {
      const { parseXml, documentFacts } = await import("./core/js/tei.js");
      const doc = (/** @type {string} */ fileDesc) =>
        `<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader>${fileDesc}</teiHeader><text><body><p><title>Im Text</title><idno type="objectId">o_szd.999</idno></p></body></text></TEI>`;
      const read = (/** @type {string} */ text) => documentFacts(/** @type {Document} */ (parseXml(text).doc));
      return [read(doc('<fileDesc><titleStmt><title>Echt</title></titleStmt><publicationStmt><idno type="objectId">o_szd.1</idno></publicationStmt></fileDesc>')), read(doc("<fileDesc><titleStmt/></fileDesc>"))];
    });
    assert.deepEqual(facts.map((f) => [f.title, f.idnos]), [["Echt", { objectId: "o_szd.1" }], ["", {}]]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-VAL-01 the check in the worker agrees with the parser of the browser on every document of the working set and on damaged copies of each", { timeout: 180000 }, async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const paths = INDEX.collections.flatMap((/** @type {any} */ c) => c.documents.map((/** @type {any} */ d) => d.path));
    assert.ok(paths.length >= 40, "the document list is shorter than the working set");
    const result = await app.page.evaluate(async (list) => {
      const { createWorkerClient } = await import("./core/js/lib/worker-client.js");
      const { parseXml, documentFacts } = await import("./core/js/tei.js");
      const client = createWorkerClient(() => new Worker(new URL("./core/js/check-worker.js", document.baseURI), { type: "module" }));
      // Damage a person causes while typing: a lost bracket, a bare ampersand, an end tag
      // that closes another element, an attribute twice, a prefix nobody declared, an unknown entity.
      const damages = {
        "as it is": (/** @type {string} */ t) => t,
        "a lost bracket": (/** @type {string} */ t) => t.replace("</p>", "</p"),
        "a bare ampersand": (/** @type {string} */ t) => t.replace("</p>", " & </p>"),
        "a wrong end tag": (/** @type {string} */ t) => t.replace("</p>", "</div>"),
        "an attribute twice": (/** @type {string} */ t) => t.replace("<body", '<body n="1" n="2"'),
        "an undeclared prefix": (/** @type {string} */ t) => t.replace("<body", "<body x:n='1'"),
        "an unknown entity": (/** @type {string} */ t) => t.replace("</p>", "&nbsp;</p>"),
        "text after the root": (/** @type {string} */ t) => `${t.trimEnd()}\nEnde`,
        // What a person can type into the declaration and the prolog of an open document. The text
        // is a string, so the declared encoding says nothing about it; both parsers must read it alike.
        "Latin-1 declared": (/** @type {string} */ t) => t.replace(/encoding="UTF-8"/i, 'encoding="ISO-8859-1"'),
        "ASCII declared": (/** @type {string} */ t) => t.replace(/encoding="UTF-8"/i, 'encoding="US-ASCII"'),
        "UTF-16 declared": (/** @type {string} */ t) => t.replace(/encoding="UTF-8"/i, 'encoding="UTF-16"'),
        "an unknown entity beside an external subset": (/** @type {string} */ t) => t.replace(/<TEI\b/, '<!DOCTYPE TEI SYSTEM "tei.dtd">\n<TEI').replace("</p>", "&nbsp;</p>"),
        "an entity of the internal subset": (/** @type {string} */ t) => t.replace(/<TEI\b/, '<!DOCTYPE TEI [<!ENTITY szd "Stefan Zweig Digital">]>\n<TEI').replace("</title>", " &szd;</title>"),
      };
      /** @type {string[]} */
      const differences = [];
      let compared = 0;
      let malformed = 0;
      for (const path of list) {
        const original = await (await fetch(path)).text();
        for (const [name, damage] of Object.entries(damages)) {
          const text = damage(original);
          if (name !== "as it is" && text === original) continue;
          const answer = await client.request({ kind: "wellformed", text }, { limit: 20000 });
          const { doc, error } = parseXml(text);
          compared++;
          if (!doc) malformed++;
          if (!answer.ok) {
            differences.push(`${path}, ${name}: not checked (${answer.cause} ${answer.detail})`);
            continue;
          }
          const worker = answer.value;
          // The status the acceptance writes: revisionDesc as a TEI child of the first teiHeader.
          const header = doc?.getElementsByTagNameNS("http://www.tei-c.org/ns/1.0", "teiHeader")[0];
          const status = [...(header?.children ?? [])].find((c) => c.namespaceURI === "http://www.tei-c.org/ns/1.0" && c.localName === "revisionDesc")?.getAttribute("status") ?? "";
          const page = doc ? JSON.stringify({ wellFormed: true, facts: { ...documentFacts(doc), status } }) : JSON.stringify({ wellFormed: false, line: error?.line });
          const own = worker.state === "ok" ? JSON.stringify({ wellFormed: true, facts: worker.facts }) : worker.state === "error" ? JSON.stringify({ wellFormed: false, line: worker.error.line }) : JSON.stringify({ unchecked: worker.why });
          // With an external subset an undeclared entity is a matter of validity, not of well-formedness (XML 1.0, WFC Entity Declared).
          // libxml2 warns and reads the text, the browser refuses it; the worker must say well-formed.
          if (name === "an unknown entity beside an external subset") {
            if (worker.state !== "ok") differences.push(`${path}, ${name}: worker ${own.slice(0, 300)}`);
            continue;
          }
          if (page !== own) differences.push(`${path}, ${name}: browser ${page.slice(0, 300)} | worker ${own.slice(0, 300)}`);
        }
      }
      return { differences, compared, malformed };
    }, paths);
    assert.deepEqual(result.differences, []);
    assert.ok(result.compared >= paths.length * 6, `only ${result.compared} texts were compared`);
    assert.ok(result.malformed >= paths.length * 5, `only ${result.malformed} of the damaged copies are malformed for the browser`);
  } finally {
    await app.close();
  }
});

/**
 * Stands in for js/check-worker.js: the editor's own worker, whose answers of
 * one kind come `ms` milliseconds later.
 * @param {"spots" | "match" | "wellformed"} kind @param {number} ms
 */
const slowCheck = (kind, ms) => async (/** @type {import("playwright").BrowserContext} */ context) => {
  await answered("core/js/check-worker.js", `import "./slow-first.js";\nimport "./check-worker.js?own";\n`, "text/javascript")(context);
  await answered("core/js/slow-first.js", `${APPLY_MIRROR}self.addEventListener("message", (e) => { __mirror(e.data); if (__isKind(e.data, ${JSON.stringify(kind)})) for (const until = Date.now() + ${ms}; Date.now() < until; ); });\n`, "text/javascript")(context);
};

/**
 * Stands in for js/check-worker.js: the editor's own worker, which tells the
 * page through a BroadcastChannel what it received, and holds every request
 * of one kind until the test releases it with `release`, so a test orders
 * steps by the worker's answers rather than by time. A held request must be
 * released within the time limit of its check.
 * @param {"spots" | "match" | "wellformed"} kind
 */
const heldCheck = (kind) => async (/** @type {import("playwright").BrowserContext} */ context) => {
  await answered("core/js/check-worker.js", `import "./held-first.js";\nimport "./check-worker.js?own";\n`, "text/javascript")(context);
  await answered(
    "core/js/held-first.js",
    `${APPLY_MIRROR}const channel = new BroadcastChannel("held-check");
const held = [];
let passing = null;
self.addEventListener("message", (e) => {
  if (e === passing) return;
  const txt = __mirror(e.data);
  const match = __isKind(e.data, ${JSON.stringify(kind)});
  channel.postMessage({ kind: e.data.kind, check: !!e.data.check, spots: !!e.data.spots, text: txt, at: Date.now(), held: match });
  if (!match) return;
  e.stopImmediatePropagation();
  held.push(e.data);
});
channel.onmessage = (m) => {
  if (m.data !== "release") return;
  for (const data of held.splice(0)) {
    passing = new MessageEvent("message", { data });
    self.dispatchEvent(passing);
  }
  passing = null;
};
`,
    "text/javascript",
  )(context);
  // The page keeps what the worker received, newest last.
  await context.addInitScript(() => {
    const w = /** @type {any} */ (window);
    w.__received = [];
    new BroadcastChannel("held-check").onmessage = (m) => w.__received.push(m.data);
  });
};

/** Waits until the worker holds `count` requests in all, or gives up. @param {import("playwright").Page} page @param {number} count */
const heldReach = (page, count, timeout = 5000) =>
  page.waitForFunction((n) => /** @type {any} */ (window).__received.filter((/** @type {any} */ r) => r.held).length >= n, count, { timeout }).catch(() => {});

/** Lets the worker answer every request it holds. @param {import("playwright").Page} page */
const release = (page) => page.evaluate(() => new BroadcastChannel("held-check").postMessage("release"));

/** How many requests the worker held so far. @param {import("playwright").Page} page */
const heldCount = (page) => page.evaluate(() => /** @type {any} */ (window).__received.filter((/** @type {any} */ r) => r.held).length);
/** The open spots the editor holds, each as the text it covers in the text the editor holds. @param {import("playwright").Page} page */
const spotTexts = (page) =>
  page.evaluate(async () => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    const { openSpotsIn } = await import("./core/js/spots.js");
    const { state } = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
    return openSpotsIn(state).map((/** @type {any} */ s) => /** @type {string} */ (state.sliceDoc(s.from, s.to)));
  });

/** The text of the selection in the editor. @param {import("playwright").Page} page */
const selectedText = (page) =>
  page.evaluate(async () => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    const { state } = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
    return /** @type {string} */ (state.sliceDoc(state.selection.main.from, state.selection.main.to));
  });

/** Waits until the number of writes reaches `count`, or gives up. @param {Awaited<ReturnType<typeof openEditor>>} app @param {number} count */
async function writesReach(app, count, timeout = 5000) {
  for (const until = Date.now() + timeout; Date.now() < until; await app.page.waitForTimeout(20)) if ((await app.writes()).length >= count) return;
}

test("TC-VAL-04 an answer about the open spots that arrives while the editor holds another text is applied once the text returns to the one asked, and never placed in another text", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, server.origin, { prepare: slowCheck("spots", 200) });
  try {
    const { page } = app;
    await reads(page, "work-label", "7 offene Stellen", 10000);
    const opened = await spotTexts(page);
    assert.equal(opened.length, 7);
    // "a" is asked, "b" is typed before its answer arrives, and Backspace returns to the text asked before the next check.
    const seen = await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const { openSpotsIn } = await import("./core/js/spots.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const at = view.state.doc.toString().indexOf("Liebe Frau Meingast!") + 20;
      view.focus();
      view.dispatch({ changes: { from: at, insert: "a" }, selection: { anchor: at + 1 }, userEvent: "input.type" });
      setTimeout(() => view.dispatch({ changes: { from: at + 1, insert: "b" }, selection: { anchor: at + 2 }, userEvent: "input.type" }), 400);
      setTimeout(() => view.dispatch({ changes: { from: at + 1, to: at + 2 }, selection: { anchor: at + 1 }, userEvent: "delete.backward" }), 600);
      /** @type {string[]} */
      const samples = [];
      for (const until = performance.now() + 2500; performance.now() < until; await new Promise((r) => setTimeout(r, 10))) {
        samples.push(JSON.stringify(openSpotsIn(view.state).map((/** @type {any} */ s) => view.state.sliceDoc(s.from, s.to))));
      }
      return [...new Set(samples)];
    });
    assert.deepEqual(seen, [JSON.stringify(opened)], "the editor held open spots that are positions in another text");
    await reads(page, "work-label", "7 offene Stellen");
    assert.equal(await labelOf(page, "work-label"), "7 offene Stellen");
    assert.deepEqual(await docState(page), ["In Bearbeitung", "7 offene Stellen"]);
    // F8 goes to a spot of this text.
    await page.keyboard.press("F8");
    await page.waitForTimeout(1500);
    assert.ok(opened.includes(await selectedText(page)), `F8 selected ${JSON.stringify(await selectedText(page))}: ${await status(page)}`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-VAL-04 while the open spots of an edited text are checked, button, badge and document list say that they are being checked and state no count", { timeout: 60000 }, async () => {
  const app = await openEditor(browser, server.origin, {
    path: "/?doc=data/korrespondenzen/o_szd.1481.tei.xml",
    expected: ["https://gams.uni-graz.at/o:szd.1481/sdef:IIIF/getManifest"],
    // Within the limit of the patterns, so the check answers late but answers.
    prepare: slowCheck("spots", 1500),
  });
  try {
    const { page } = app;
    await reads(page, "work-label", "Keine offenen Stellen", 15000);
    assert.equal(await labelOf(page, "work-label"), "Keine offenen Stellen");
    // A deletion written by hand in the body: the edited text has one open spot.
    const seen = await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const text = view.state.doc.toString();
      const at = text.indexOf("</p>", text.indexOf("<body"));
      const edited = performance.now();
      view.dispatch({ changes: { from: at, insert: "~~b~~" }, userEvent: "input.type" });
      const shown = () => `${document.getElementById("work-label")?.textContent} | ${document.getElementById("doc-state-detail")?.textContent}`;
      const running = "Offene Stellen werden geprüft | offene Stellen werden geprüft";
      // Through the typing pause the outcome of the earlier text stays, as for well-formedness; then the running check is named.
      while (shown() !== running && performance.now() - edited < 1500) await new Promise((r) => setTimeout(r, 10));
      const named = performance.now() - edited;
      /** @type {string[]} */
      const samples = [];
      for (const until = performance.now() + 400; performance.now() < until; await new Promise((r) => setTimeout(r, 10))) samples.push(shown());
      return { named, after: [...new Set(samples)] };
    });
    assert.ok(seen.named < 1500, "the running check was never named");
    assert.deepEqual(seen.after, ["Offene Stellen werden geprüft | offene Stellen werden geprüft"], "a count, or a check that failed, was shown for a text whose check had not answered");
    await page.click("#docs-button");
    const entry = page.locator(".doc-item[aria-current='true'] .doc-state-icon");
    assert.deepEqual([await entry.getAttribute("data-state"), await entry.locator("svg").getAttribute("aria-label")], ["checking", "Offene Stellen werden geprüft"]);
    assert.equal(await entry.locator(".doc-open-count").count(), 0);
    await page.keyboard.press("Escape");
    await reads(page, "work-label", "1 offene Stelle", 8000);
    assert.equal(await labelOf(page, "work-label"), "1 offene Stelle");
    assert.deepEqual(await docState(page), ["In Bearbeitung", "1 offene Stelle"]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

/**
 * The state icon of a document's entry under every filter of the list, or
 * "hidden", and the count line of its collection, read with the list open.
 * @param {import("playwright").Page} page @param {string} objectId
 */
const entryUnderFilters = (page, objectId) =>
  page.evaluate((id) => {
    const select = /** @type {HTMLSelectElement} */ (document.getElementById("docs-state"));
    /** @type {Record<string, string>} */
    const seen = {};
    for (const value of ["", "open", "draft", "approved"]) {
      select.value = value;
      select.dispatchEvent(new Event("change"));
      const item = [...document.querySelectorAll(".doc-item")].find((b) => /** @type {HTMLElement} */ (b).dataset.object === id);
      seen[value || "all"] = item ? /** @type {HTMLElement} */ (item.querySelector(".doc-state-icon")).dataset.state ?? "" : "hidden";
      if (!value) seen.line = item?.closest("section")?.querySelector(".docs-progress")?.textContent ?? "";
    }
    select.value = "";
    select.dispatchEvent(new Event("change"));
    return seen;
  }, objectId);

/** Chooses a document from the list, discarding unsaved work when asked. @param {import("playwright").Page} page @param {string} objectId */
async function chooseFromList(page, objectId) {
  if (!(await page.isVisible("#docs-dialog"))) await page.click("#docs-button");
  await page.locator(`.doc-item[data-object="${objectId}"]`).click();
  const discard = page.locator("dialog[open] button", { hasText: "Verwerfen" });
  await discard.waitFor({ timeout: 1500 }).catch(() => {});
  if (await discard.count()) await discard.click();
  await page.waitForFunction((id) => document.getElementById("doc-meta")?.textContent?.startsWith(id), objectId, { timeout: 10000 });
}

/** The count line of a collection as the list words it; a total of zero is left out. */
const countLine = (/** @type {number} */ all, /** @type {number} */ accepted, /** @type {number} */ open) =>
  [`${all} Dokumente`, ...(accepted ? [`${accepted} abgenommen`] : []), ...(open ? [`${open} mit offenen Stellen`] : [])].join(", ");

test("TC-VAL-04 a document left while the open spots of an edited text are checked shows in the list the answer for the text its file holds, never a running check, under every filter and in the totals", { timeout: 90000 }, async () => {
  const app = await openEditor(browser, server.origin, {
    path: "/?doc=data/korrespondenzen/o_szd.1481.tei.xml",
    expected: ["https://gams.uni-graz.at/o:szd.1481/sdef:IIIF/getManifest", "https://gams.uni-graz.at/o:szd.1437/sdef:IIIF/getManifest"],
    prepare: heldCheck("spots"),
  });
  try {
    const { page } = app;
    await heldReach(page, 1);
    await release(page);
    await reads(page, "work-label", "Keine offenen Stellen", 10000);
    const collection = INDEX.collections.find((/** @type {any} */ c) => c.key === "korrespondenzen");
    const indexLine = countLine(collection.documents.length, collection.documents.filter((/** @type {any} */ d) => d.status === "approved").length, collection.documents.filter((/** @type {any} */ d) => d.open > 0).length);
    // An edit starts a check of the open spots, which is held while the document is left.
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const text = view.state.doc.toString();
      view.dispatch({ changes: { from: text.indexOf("</p>", text.indexOf("<body")), insert: " x" }, userEvent: "input.type" });
    });
    await heldReach(page, 2);
    await page.waitForFunction(() => document.getElementById("work-label")?.textContent === "Offene Stellen werden geprüft", null, { timeout: 3000 });
    await chooseFromList(page, "o_szd.1437");
    await heldReach(page, 3);
    await release(page);
    await reads(page, "work-label", "Keine offenen Stellen", 10000);
    await page.click("#docs-button");
    // The answer for the text the file holds was no open spots in a draft.
    assert.deepEqual(await entryUnderFilters(page, "o_szd.1481"), { all: "draft", line: indexLine, open: "hidden", draft: "draft", approved: "hidden" });
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-VAL-04 a document left before any check read its status keeps the state of the index, an accepted one stays accepted", { timeout: 90000 }, async () => {
  // The index names o_szd.1481 as accepted; nothing else of it changes.
  const index = structuredClone(INDEX);
  const entry = index.collections.flatMap((/** @type {any} */ c) => c.documents).find((/** @type {any} */ d) => d.objectId === "o_szd.1481");
  entry.status = "approved";
  const app = await openEditor(browser, server.origin, {
    path: "/?doc=data/korrespondenzen/o_szd.1481.tei.xml",
    expected: ["https://gams.uni-graz.at/o:szd.1437/sdef:IIIF/getManifest"],
    prepare: async (context) => {
      await answered("data/index.json", JSON.stringify(index), "application/json")(context);
      await heldCheck("wellformed")(context);
    },
  });
  try {
    const { page } = app;
    await heldReach(page, 1);
    await chooseFromList(page, "o_szd.1437");
    await release(page);
    await heldReach(page, 2);
    await release(page);
    await reads(page, "wf-label", "Wohlgeformt", 10000);
    await page.click("#docs-button");
    const seen = await entryUnderFilters(page, "o_szd.1481");
    assert.equal(seen.all, "approved");
    assert.equal(seen.approved, "approved");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
for (const listOpened of [false, true]) {
  test(`TC-VAL-04 the entry of a document left with discarded changes speaks of its file: the answer for the text the file holds where there is one, never the answer for the discarded text, ${listOpened ? "with" : "without"} the list opened in between`, { timeout: 120000 }, async () => {
    // Index and answer differ in both directions: o_szd.1481 holds no open spot and the index says 4, o_szd.1207 holds 3 and the index says none.
    const index = structuredClone(INDEX);
    const docs = index.collections.flatMap((/** @type {any} */ c) => c.documents);
    docs.find((/** @type {any} */ d) => d.objectId === "o_szd.1481").open = 4;
    docs.find((/** @type {any} */ d) => d.objectId === "o_szd.1207").open = 0;
    const collection = index.collections.find((/** @type {any} */ c) => c.key === "korrespondenzen");
    for (const [objectId, answer, typed] of /** @type {const} */ ([
      ["o_szd.1481", "Keine offenen Stellen", "1 offene Stelle"],
      ["o_szd.1207", "3 offene Stellen", "4 offene Stellen"],
    ])) {
      const app = await openEditor(browser, server.origin, {
        path: `/?doc=data/korrespondenzen/${objectId}.tei.xml`,
        expected: [`https://gams.uni-graz.at/o:szd.${objectId.slice(6)}/sdef:IIIF/getManifest`, "https://gams.uni-graz.at/o:szd.1437/sdef:IIIF/getManifest"],
        prepare: answered("data/index.json", JSON.stringify(index), "application/json"),
      });
      try {
        const { page } = app;
        const label = (/** @type {string} */ text) => page.waitForFunction((t) => document.getElementById("work-label")?.textContent === t, text, { timeout: 10000 });
        await label(answer);
        // A marker of an open spot typed into the text, then discarded.
        await page.evaluate(async () => {
          const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
          const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
          const text = view.state.doc.toString();
          view.dispatch({ changes: { from: text.indexOf("</p>", text.indexOf("<body")), insert: " ~~x~~" }, userEvent: "input.type" });
        });
        await label(typed);
        if (listOpened) {
          await page.click("#docs-button");
          await page.waitForSelector("#docs-dialog[open]");
          await page.keyboard.press("Escape");
        }
        await chooseFromList(page, "o_szd.1437");
        await label("Keine offenen Stellen");
        await page.click("#docs-button");
        const seen = await entryUnderFilters(page, objectId);
        const count = await page.locator(`.doc-item[data-object="${objectId}"]`).locator(".doc-open-count").allTextContents();
        const withOpen = collection.documents.filter((/** @type {any} */ d) => (d.objectId === objectId ? objectId === "o_szd.1207" : d.open > 0)).length;
        const line = countLine(collection.documents.length, 0, withOpen);
        if (objectId === "o_szd.1481") assert.deepEqual({ ...seen, count }, { all: "draft", line, open: "hidden", draft: "draft", approved: "hidden", count: [] });
        else assert.deepEqual({ ...seen, count }, { all: "open", line, open: "open", draft: "open", approved: "hidden", count: ["3"] });
        assert.deepEqual(app.errors, []);
      } finally {
        await app.close();
      }
    }
  });
}

for (const [answeredFirst, picked] of /** @type {const} */ ([[true, "o_szd.1207-kopie.xml"], [false, "o_szd.1207-kopie.xml"], [true, "o_szd.1207.tei.xml"]])) {
  const own = picked === "o_szd.1207.tei.xml";
  test(`TC-VAL-04 a document of the list saved into ${own ? "a file of the name of its own file" : "another file"} is no longer the document of the list: its entry ${own ? "drops the answer for the text its file held, since the editor cannot tell whether the save overwrote that file, and shows the index" : "keeps the answer for the text its file holds, never the one for the saved copy"}, ${answeredFirst ? "after" : "before"} the check of the saved text answered`, { timeout: 120000 }, async () => {
    // The index says o_szd.1207 holds no open spot, its file holds 3, the saved copy 4.
    const index = structuredClone(INDEX);
    index.collections.flatMap((/** @type {any} */ c) => c.documents).find((/** @type {any} */ d) => d.objectId === "o_szd.1207").open = 0;
    const app = await openEditor(browser, server.origin, {
      path: "/?doc=data/korrespondenzen/o_szd.1207.tei.xml",
      // The file the save picker returns.
      name: picked,
      expected: ["https://gams.uni-graz.at/o:szd.1207/sdef:IIIF/getManifest", "https://gams.uni-graz.at/o:szd.1437/sdef:IIIF/getManifest"],
      prepare: async (context) => {
        await answered("data/index.json", JSON.stringify(index), "application/json")(context);
        await heldCheck("spots")(context);
      },
    });
    try {
      const { page } = app;
      await heldReach(page, 1);
      await release(page);
      await reads(page, "work-label", "3 offene Stellen", 10000);
      assert.equal(await labelOf(page, "work-label"), "3 offene Stellen");
      await page.evaluate(async () => {
        const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
        const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
        const text = view.state.doc.toString();
        view.dispatch({ changes: { from: text.indexOf("</p>", text.indexOf("<body")), insert: " ~~x~~" }, userEvent: "input.type" });
      });
      await heldReach(page, 2);
      if (answeredFirst) {
        await release(page);
        await reads(page, "work-label", "4 offene Stellen", 10000);
        assert.equal(await labelOf(page, "work-label"), "4 offene Stellen");
      }
      await page.click("#tei-save");
      await page.waitForFunction(() => /^Gespeichert in/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 10000 });
      // The header and the confirmation name the file the editor now works on, and no entry of the list is the open document.
      assert.ok((await status(page)).trim().startsWith(`Gespeichert in ${picked}.`));
      assert.equal(await labelOf(page, "doc-meta"), `${picked} | Signatur SZ-SAM/B7.37 | Stefan Zweig Digital`);
      await page.click("#docs-button");
      assert.equal(await page.locator(".doc-item[aria-current='true']").count(), 0);
      await page.keyboard.press("Escape");
      await chooseFromList(page, "o_szd.1437");
      for (let held = await heldCount(page); ; held = await heldCount(page)) {
        await release(page);
        if (await page.evaluate(() => document.getElementById("work-label")?.textContent === "Keine offenen Stellen")) break;
        await heldReach(page, held + 1, 1000);
      }
      await page.click("#docs-button");
      const count = await page.locator(".doc-item[data-object='o_szd.1207']").locator(".doc-open-count").allTextContents();
      const seen = await entryUnderFilters(page, "o_szd.1207");
      // A file of the same name may be the file of the entry with the saved text in it, or a file elsewhere: only the index is known then.
      assert.deepEqual({ open: seen.open, count }, own ? { open: "hidden", count: [] } : { open: "open", count: ["3"] });
      if (!own) assert.equal(seen.all, "open");
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  });
}

test("TC-VAL-04 an entry of the document list counts the open spots in the text, never the pending proposals, which no file holds", { timeout: 90000 }, async () => {
  const app = await openEditor(browser, server.origin, {
    path: "/?doc=data/o_szd.1222.tei.xml",
    expected: [LETTER_MANIFEST, "https://gams.uni-graz.at/o:szd.1481/sdef:IIIF/getManifest"],
  });
  try {
    const { page } = app;
    await reads(page, "work-label", "7 offene Stellen", 10000);
    const proposals = { format: "teicrafter-proposals/0.2", document: "o_szd.1222", producer: { kind: "llm-agent", model: "test" }, proposals: [{ id: "n", text: "Nizza", element: "placeName" }] };
    await page.setInputFiles("#proposals-file", { name: "o_szd.1222.vorschlaege.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(proposals)) });
    // The button counts the proposal as work still to do.
    await reads(page, "work-label", "8 offene Stellen", 5000);
    assert.equal(await labelOf(page, "work-label"), "8 offene Stellen");
    const countOf = () => page.locator(".doc-item[data-object='o_szd.1222']").locator(".doc-open-count").allTextContents();
    await page.click("#docs-button");
    assert.deepEqual(await countOf(), ["7"], "the entry of the open document");
    await page.keyboard.press("Escape");
    await chooseFromList(page, "o_szd.1481");
    await reads(page, "work-label", "Keine offenen Stellen", 10000);
    await page.click("#docs-button");
    assert.deepEqual(await countOf(), ["7"], "the entry of the document left");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-VAL-04 while the open spots of the open document are checked it stays visible under every filter of the document list and is counted in neither total", { timeout: 60000 }, async () => {
  const app = await openEditor(browser, server.origin, {
    path: "/?doc=data/korrespondenzen/o_szd.1481.tei.xml",
    expected: ["https://gams.uni-graz.at/o:szd.1481/sdef:IIIF/getManifest"],
    prepare: heldCheck("spots"),
  });
  try {
    const { page } = app;
    await heldReach(page, 1);
    await release(page);
    await reads(page, "work-label", "Keine offenen Stellen", 10000);
    const collection = INDEX.collections.find((/** @type {any} */ c) => c.key === "korrespondenzen");
    const others = collection.documents.filter((/** @type {any} */ d) => !d.path.endsWith("o_szd.1481.tei.xml"));
    const accepted = others.filter((/** @type {any} */ d) => d.status === "approved").length;
    const withOpen = others.filter((/** @type {any} */ d) => d.open > 0).length;
    const line = (/** @type {number} */ open) => countLine(collection.documents.length, accepted, withOpen + open);
    // Every filter of the list, read in one step while the request for the edited text is held.
    const filters = () =>
      page.evaluate(() => {
        const select = /** @type {HTMLSelectElement} */ (document.getElementById("docs-state"));
        /** @type {Record<string, any>} */
        const seen = {};
        for (const value of ["", "open", "draft", "approved"]) {
          select.value = value;
          select.dispatchEvent(new Event("change"));
          const current = document.querySelector(".doc-item[aria-current='true']");
          seen[value || "all"] = { shown: !!current, line: current?.closest("section")?.querySelector(".docs-progress")?.textContent ?? "" };
        }
        select.value = "";
        select.dispatchEvent(new Event("change"));
        return seen;
      });
    // A deletion written by hand in the body: the edited text has one open spot, and its check is held.
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const text = view.state.doc.toString();
      view.dispatch({ changes: { from: text.indexOf("</p>", text.indexOf("<body")), insert: "~~b~~" }, userEvent: "input.type" });
    });
    await heldReach(page, 2);
    await reads(page, "work-label", "Offene Stellen werden geprüft", 3000);
    await page.click("#docs-button");
    const running = await filters();
    for (const value of ["all", "open", "draft", "approved"]) assert.deepEqual(running[value], { shown: true, line: line(0) }, `filter ${value} while the check runs`);
    await release(page);
    await reads(page, "work-label", "1 offene Stelle", 10000);
    const answered = await filters();
    assert.deepEqual([answered.open, answered.approved.shown], [{ shown: true, line: line(1) }, false]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
test("TC-SAV-05 a document is identified as soon as it is opened, while the check that reads its header has not answered", { timeout: 60000 }, async () => {
  const app = await openEditor(browser, server.origin, { prepare: heldCheck("wellformed") });
  try {
    const { page } = app;
    await page.click("#start-open");
    await heldReach(page, 1);
    assert.equal(await labelOf(page, "doc-meta"), "o_szd.1222.tei.xml | Stefan Zweig Digital");
    assert.equal(await labelOf(page, "doc-title"), "o_szd.1222.tei.xml");
    await release(page);
    await reads(page, "wf-label", "Wohlgeformt");
    assert.equal(await labelOf(page, "doc-title"), "Brief an Anna Meingast vom 4. Januar 1935");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-05 when the check of the opened text ends without a result, the first successful check brings the header facts and the facsimile", { timeout: 90000 }, async () => {
  // The opened text holds "§§" in a comment, on which the stand-in worker never answers.
  const hanging = ORIGINAL.replace("<text>", "<!-- §§ -->\n  <text>");
  assert.notEqual(hanging, ORIGINAL);
  const app = await openLetter(browser, server.origin, {
    bytes: Buffer.from(hanging, "utf8"),
    limits: { wellFormed: 1000 },
    prepare: async (context) => {
      await answered("core/js/check-worker.js", HANGING_CHECK, "text/javascript")(context);
      await answered("core/js/hang-first.js", HANG_FIRST, "text/javascript")(context);
    },
  });
  try {
    const { page } = app;
    await reads(page, "wf-label", "Nicht geprüft", 10000);
    assert.equal(await labelOf(page, "wf-label"), "Nicht geprüft");
    assert.equal(await page.inputValue("#iiif-url"), "");
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const at = view.state.doc.toString().indexOf("<!-- §§ -->\n  ");
      view.dispatch({ changes: { from: at, to: at + "<!-- §§ -->\n  ".length }, userEvent: "delete" });
    });
    await reads(page, "wf-label", "Wohlgeformt", 10000);
    assert.equal(await labelOf(page, "doc-title"), "Brief an Anna Meingast vom 4. Januar 1935");
    assert.equal(await page.inputValue("#iiif-url"), LETTER_MANIFEST);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-VAL-04 an accepted file keeps its state in the badge while its first check runs, and an edited text is in progress", { timeout: 60000 }, async () => {
  const accepted = ORIGINAL.replace("  </teiHeader>", '    <revisionDesc status="approved">\n      <change when="2026-01-05" status="approved">Abgenommen.</change>\n    </revisionDesc>\n  </teiHeader>');
  assert.notEqual(accepted, ORIGINAL);
  const app = await openEditor(browser, server.origin, { bytes: Buffer.from(accepted, "utf8"), prepare: heldCheck("wellformed") });
  try {
    const { page } = app;
    await page.click("#start-open");
    await heldReach(page, 1);
    assert.deepEqual(await docState(page), ["Abgenommen", "Wohlgeformtheit wird geprüft"]);
    await release(page);
    await reads(page, "wf-label", "Wohlgeformt");
    assert.equal((await docState(page))[0], "Abgenommen");
    // An edit is checked again, and the edited text is in progress while that check runs.
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type("a");
    await heldReach(page, 2);
    assert.deepEqual(await docState(page), ["In Bearbeitung", "Wohlgeformtheit wird geprüft"]);
    await release(page);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
test("TC-VAL-04 a document opened again names its open spots only when they were checked for it, also where its text equals the earlier one", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, server.origin, { prepare: slowCheck("spots", 1500) });
  try {
    const { page } = app;
    await reads(page, "work-label", "7 offene Stellen", 10000);
    const seen = await page.evaluate(async () => {
      document.getElementById("tei-open")?.click();
      const label = () => document.getElementById("work-label")?.textContent ?? "";
      for (const until = performance.now() + 3000; performance.now() < until && label() !== "Offene Stellen werden geprüft"; ) await new Promise((r) => setTimeout(r, 5));
      /** @type {string[]} */
      const samples = [];
      for (const until = performance.now() + 1000; performance.now() < until; await new Promise((r) => setTimeout(r, 10))) samples.push(label());
      return [...new Set(samples)];
    });
    assert.deepEqual(seen, ["Offene Stellen werden geprüft"]);
    await reads(page, "work-label", "7 offene Stellen", 8000);
    assert.equal(await labelOf(page, "work-label"), "7 offene Stellen");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

/** Records every text the status area shows from now on. @param {import("playwright").Page} page */
const recordStatus = (page) =>
  page.evaluate(() => {
    const w = /** @type {any} */ (window);
    const area = /** @type {HTMLElement} */ (document.getElementById("xml-status"));
    w.__statuses = [area.innerText];
    new MutationObserver(() => w.__statuses.push(area.innerText)).observe(area, { childList: true, subtree: true, characterData: true });
  });

test("TC-VAL-04 the confirmation of a save names no state when the text was edited after the confirmation and before the checks of the saved text answered", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, server.origin, { prepare: heldCheck("spots") });
  try {
    const { page } = app;
    await heldReach(page, 1);
    await release(page);
    await reads(page, "work-label", "7 offene Stellen", 10000);
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type("a");
    const before = await heldCount(page);
    await recordStatus(page);
    await page.keyboard.press("Control+s");
    await writesReach(app, 1);
    // The confirmation is shown in the step that compares the editor with the saved text for the first time; the patterns of the saved text are held.
    await page.waitForFunction(() => /^Gespeichert in/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 2000 }).catch(() => {});
    assert.equal((await status(page)).trim(), "Gespeichert in o_szd.1222.tei.xml.");
    await heldReach(page, before + 1);
    assert.equal(await heldCount(page), before + 1, "the patterns of the saved text were not asked");
    // Typed after that comparison and before the patterns of the saved text answer.
    await page.keyboard.type("x");
    await release(page);
    // Then the patterns of the edited text are asked and answered.
    await heldReach(page, before + 2);
    await release(page);
    await reads(page, "work-label", "7 offene Stellen", 10000);
    assert.deepEqual((/** @type {string[]} */ (await page.evaluate(() => /** @type {any} */ (window).__statuses))).filter((s) => /Stand/.test(s)), [], "a state was named for a text the editor no longer held");
    sameWrites(await app.writes(), [Buffer.from(ORIGINAL.replace("Liebe Frau Meingast!", "Liebe Frau Meingast!a"), "utf8")]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
test("TC-SAV-07 once the bytes are confirmed the editor is free again: a second save while the state is checked writes, and a save during a write is named", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, server.origin, { prepare: slowCheck("spots", 1500) });
  try {
    const { page } = app;
    await reads(page, "work-label", "7 offene Stellen", 10000);
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type("a");
    await page.keyboard.press("Control+s");
    await writesReach(app, 1);
    assert.equal((await app.writes()).length, 1);
    await page.waitForFunction(() => document.getElementById("save-state")?.textContent === "", null, { timeout: 2000 }).catch(() => {});
    assert.equal(await saveState(page), "", "the confirmed write still counts as unsaved");
    // The patterns of the saved text still run; an edit and a second save are written at once.
    await page.keyboard.type("b");
    await page.keyboard.press("Control+s");
    await writesReach(app, 2, 1000);
    assert.equal((await app.writes()).length, 2, "the second save was not written while the state of the first was checked");
    await page.waitForFunction(() => /Stand: /.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 15000 }).catch(() => {});
    assert.equal((await status(page)).trim(), "Gespeichert in o_szd.1222.tei.xml. Stand: In Bearbeitung, 7 offene Stellen.");
    // A save while the bytes are written is not started twice and says why.
    await page.evaluate(() => (/** @type {any} */ (window).__disk.slow = 800));
    await page.keyboard.type("c");
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(100);
    await page.keyboard.press("Control+s");
    assert.equal((await status(page)).trim(), "o_szd.1222.tei.xml wird gerade gespeichert. Erneutes Speichern ist möglich, sobald das Schreiben bestätigt ist.");
    await writesReach(app, 3);
    await page.waitForFunction(() => /Stand: /.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 15000 }).catch(() => {});
    const typed = (/** @type {string} */ s) => Buffer.from(ORIGINAL.replace("Liebe Frau Meingast!", `Liebe Frau Meingast!${s}`), "utf8");
    sameWrites(await app.writes(), [typed("a"), typed("ab"), typed("abc")]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

/** The letter with the editor E01 declared, as after an earlier save, so a save writes only today's record. */
const DECLARED_E01 = ORIGINAL.replace("      </titleStmt>", '        <respStmt xml:id="editor-E01"><resp>Bearbeitet im teiCrafter SZD unter einem Pseudonym</resp><name>E01</name></respStmt>\n      </titleStmt>');

test("TC-SAV-03 what a save reported is held only until the text changes: undoing back to the saved text after a fault shows nothing of that fault", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await reads(page, "wf-label", "Wohlgeformt");
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type(" a");
    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => /Stand: /.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 15000 }).catch(() => {});
    assert.equal((await status(page)).trim(), "Gespeichert in o_szd.1222.tei.xml. Stand: In Bearbeitung, 7 offene Stellen.");
    // Typing within half a second joins the undo step of the typing before, so the pause lets Ctrl+Z return to the saved text.
    await page.waitForTimeout(800);
    await page.keyboard.type(" <");
    await page.waitForFunction(() => /Nicht wohlgeformt/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 8000 }).catch(() => {});
    assert.match(await status(page), /Nicht wohlgeformt/);
    await page.keyboard.press("Control+z");
    // The button and the status area are written in the same step, so once the button names the saved text the status area holds for it too.
    await reads(page, "wf-label", "Wohlgeformt");
    assert.equal(await app.text(), ORIGINAL.replace("Liebe Frau Meingast!", "Liebe Frau Meingast! a"));
    assert.equal(await labelOf(page, "wf-label"), "Wohlgeformt");
    assert.doesNotMatch(await status(page), /Nicht wohlgeformt/, "the status area names a fault of a text the editor no longer holds");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-03 the confirmation is shown once the bytes are confirmed, and a second save of the unchanged text keeps the note of the first", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, server.origin, { bytes: Buffer.from(DECLARED_E01, "utf8"), code: "E01", prepare: slowCheck("spots", 1500) });
  try {
    const { page } = app;
    await reads(page, "work-label", "7 offene Stellen", 10000);
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type(" a < b");
    await page.keyboard.press("Control+s");
    await writesReach(app, 1);
    // The patterns of the saved text still run, and the save already says what it wrote and what it left out.
    await page.waitForFunction(() => /^Gespeichert in/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 1000 }).catch(() => {});
    assert.match((await status(page)).trim(), /^Gespeichert in o_szd\.1222\.tei\.xml\. Die Bearbeitung als E01 wurde nicht vermerkt, weil /);
    await page.keyboard.press("Control+s");
    assert.match((await status(page)).trim(), /^Nichts gespeichert: o_szd\.1222\.tei\.xml ist seit dem Speichern unverändert\. Die Bearbeitung als E01 wurde nicht vermerkt, weil /);
    // Once the state of the first save is known, it replaces nothing the second one reported.
    await reads(page, "work-label", "7 offene Stellen", 10000);
    await page.waitForTimeout(300);
    assert.match((await status(page)).trim(), /^Nichts gespeichert: .* Die Bearbeitung als E01 wurde nicht vermerkt, weil /);
    assert.equal((await app.writes()).length, 1);
    // Asking the check again ends what the saves held, and the fault of the text is listed.
    await page.click("#check-button");
    await page.waitForFunction(() => /Nicht wohlgeformt/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 5000 }).catch(() => {});
    assert.match(await status(page), /Nicht wohlgeformt/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-03 once another document is open, nothing more is shown for a save of the first, neither in the status area nor in what it holds", { timeout: 60000 }, async () => {
  const broken = ORIGINAL.replace("</p>", "</p");
  const app = await openLetter(browser, server.origin, {
    prepare: async (context) => {
      await slowCheck("spots", 1500)(context);
      // Every document of the list is served as the letter with a lost bracket.
      await context.route(/\/data\/.*\.tei\.xml$/, (route) => route.fulfill({ status: 200, contentType: "application/xml", body: broken }));
    },
  });
  try {
    const { page } = app;
    await reads(page, "work-label", "7 offene Stellen", 10000);
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type("a");
    await page.keyboard.press("Control+s");
    await writesReach(app, 1);
    await page.waitForFunction(() => /^Gespeichert in/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 1000 }).catch(() => {});
    assert.equal((await status(page)).trim(), "Gespeichert in o_szd.1222.tei.xml.");
    await page.click("#docs-button");
    await page.locator(".doc-item:not([aria-current])").first().click();
    await page.waitForFunction(() => /^Fehler Zeile/.test(document.getElementById("wf-label")?.textContent ?? ""), null, { timeout: 10000 }).catch(() => {});
    const shown = (await status(page)).trim();
    assert.match(shown, /Nicht wohlgeformt/);
    // The patterns of the saved text answer first, then those of the opened one.
    await page.waitForFunction(() => /offene Stelle/.test(document.getElementById("work-label")?.textContent ?? "") && !/werden geprüft/.test(document.getElementById("work-label")?.textContent ?? ""), null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(300);
    assert.equal((await status(page)).trim(), shown, "a report of the first document's save reached the status area of the second");
    // A check asked again for the opened text is shown, so nothing holds its status area.
    await page.click("#check-button");
    await page.waitForTimeout(500);
    assert.match(await status(page), /Nicht wohlgeformt/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
/** Samples the label of the well-formedness check while a step runs in the page, and returns every label seen. @param {import("playwright").Page} page @param {() => Promise<void>} step @param {number} ms */
async function wellFormedLabels(page, step, ms) {
  await page.evaluate((duration) => {
    const w = /** @type {any} */ (window);
    w.__labels = [];
    const until = performance.now() + duration;
    const sample = () => {
      w.__labels.push(document.getElementById("wf-label")?.textContent);
      if (performance.now() < until) setTimeout(sample, 10);
    };
    sample();
  }, ms);
  await step();
  await page.waitForTimeout(ms);
  return [...new Set(/** @type {string[]} */ (await page.evaluate(() => /** @type {any} */ (window).__labels)))];
}

test("TC-VAL-01 the verdict shown comes from libxml2 in the worker: a save inside the typing pause neither shows the verdict of the browser nor opens the text view", { timeout: 90000 }, async () => {
  const quickSave = async (/** @type {import("playwright").Page} */ page) => {
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type("a");
    await page.keyboard.press("Control+s");
  };
  // XML 1.1 with an entity whose value refers to U+0001 inside a tag: 1.1 [2] Char allows the reference, and what an
  // entity puts in libxml2 reads by the rules of 1.0, a limit of the check and no finding about the text.
  const version11 = ORIGINAL.replace('<?xml version="1.0"', '<?xml version="1.1"').replace("<TEI ", '<!DOCTYPE TEI [<!ENTITY e "<x&#x1;/>">]>\n<TEI ').replace("Liebe Frau Meingast!", "Liebe Frau Meingast!&e;");
  assert.equal(version11.slice(0, version11.indexOf("&e;")).split("\n").length, 40);
  let app = await openLetter(browser, server.origin, { bytes: Buffer.from(version11, "utf8") });
  try {
    const { page } = app;
    await reads(page, "wf-label", "Nicht geprüft");
    assert.equal(await labelOf(page, "wf-label"), "Nicht geprüft");
    const reason = "Wohlgeformtheit nicht geprüft: Die Prüfung liest XML nur nach den Regeln der Version 1.0. Das Dokument erklärt die Version 1.1 und deklariert die Entität e. Der Text, den eine Entität einsetzt, kann Zeichen enthalten, die XML 1.1 erlaubt und XML 1.0 nicht, und die Prüfung kann ihn nicht nach 1.1 lesen. Deshalb kann sie den Fehler, den sie in Zeile 40 findet, nach 1.1 weder bestätigen noch ausschließen. Der Text gilt weder als wohlgeformt noch als fehlerhaft.";
    assert.equal((await status(page)).trim(), reason);
    const labels = await wellFormedLabels(page, () => quickSave(page), 2500);
    assert.deepEqual(labels.filter((l) => l !== "Nicht geprüft" && l !== "Prüfe …"), [], "another verdict was shown");
    assert.equal(await page.getAttribute("#view-text", "aria-disabled"), "true");
    assert.equal((await status(page)).trim(), "Gespeichert in o_szd.1222.tei.xml. Stand: In Bearbeitung, Wohlgeformtheit nicht geprüft.");
    assert.equal((await app.writes()).length, 1);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
  // XML 1.1 with references to U+0001 in an entity value and in the text: 1.1 [2] Char and §4.1 allow both, so the text is well-formed.
  const allowed11 = ORIGINAL.replace('<?xml version="1.0"', '<?xml version="1.1"').replace("<TEI ", '<!DOCTYPE TEI [<!ENTITY e "&#x1;">]>\n<TEI ').replace("Liebe Frau Meingast!", "Liebe Frau Meingast!&#x1;");
  app = await openLetter(browser, server.origin, { bytes: Buffer.from(allowed11, "utf8") });
  try {
    await reads(app.page, "wf-label", "Wohlgeformt", 10000);
    assert.equal(await labelOf(app.page, "wf-label"), "Wohlgeformt");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
  // Nesting deeper than libxml2 reads under XML_PARSE_HUGE (2048): not checked, with a reason that names the depth and no option of the library.
  const deep = ORIGINAL.replace("Liebe Frau Meingast!", `Liebe Frau Meingast!${"<hi>".repeat(2100)}x${"</hi>".repeat(2100)}`);
  app = await openLetter(browser, server.origin, { bytes: Buffer.from(deep, "utf8") });
  try {
    const { page } = app;
    await reads(page, "wf-label", "Nicht geprüft");
    assert.equal(await labelOf(page, "wf-label"), "Nicht geprüft");
    assert.match((await status(page)).trim(), /^Wohlgeformtheit nicht geprüft: Die Prüfung liest Elemente nur bis zu einer Verschachtelungstiefe von 2048 und hat in Zeile 39 aufgehört, wo das Dokument tiefer verschachtelt ist\. Was danach folgt, hat sie nicht gelesen\. Der Text gilt weder als wohlgeformt noch als fehlerhaft\.$/);
    assert.deepEqual(await docState(page), ["In Bearbeitung", "Wohlgeformtheit nicht geprüft"]);
    assert.ok(!(await page.locator("body").innerText()).includes("XML_PARSE_HUGE"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
  // A nested entity that libxml2 reads and the parser of the browser refuses: the verdict shown stays the one of libxml2.
  // Where a browser draws that line depends on its version, so the case makes its parser refuse this text.
  const entities = '<!DOCTYPE TEI [<!ENTITY a "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;"><!ENTITY b "&c;&c;&c;&c;&c;&c;&c;&c;&c;&c;"><!ENTITY c "xxxxxxxxxx">]>\n';
  const expanded = ORIGINAL.replace("<TEI ", `${entities}<TEI `).replace("Liebe Frau Meingast!", "Liebe Frau Meingast!&a;");
  const refusing = (/** @type {import("playwright").BrowserContext} */ context) =>
    context.addInitScript(() => {
      const parse = DOMParser.prototype.parseFromString;
      DOMParser.prototype.parseFromString = function (text, type) {
        return parse.call(this, String(text).includes('<!ENTITY a "&b;') ? "<refused" : text, type);
      };
    });
  app = await openLetter(browser, server.origin, { bytes: Buffer.from(expanded, "utf8"), prepare: refusing });
  try {
    const { page } = app;
    await reads(page, "wf-label", "Wohlgeformt");
    assert.equal(await labelOf(page, "wf-label"), "Wohlgeformt");
    assert.equal(await page.evaluate((t) => !!new DOMParser().parseFromString(t, "application/xml").querySelector("parsererror"), expanded), true, "the browser reads the expanded entity");
    const labels = await wellFormedLabels(page, () => quickSave(page), 2500);
    assert.deepEqual(labels.filter((l) => l !== "Wohlgeformt" && l !== "Prüfe …"), [], "the verdict of the browser was shown");
    assert.equal(await labelOf(page, "wf-label"), "Wohlgeformt");
    assert.equal((await app.writes()).length, 1);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-VAL-01 a limit of libxml2 makes a text not checked only when it is the only error: a fault beside it is shown as the fault, a warning alone leaves the text well-formed", { timeout: 90000 }, async () => {
  const line = (/** @type {string} */ text, /** @type {string} */ part) => text.slice(0, text.indexOf(part)).split("\n").length;
  const cases = [
    // XML 1.1 with an end tag that closes another element: the version is a warning, the end tag the fault.
    { name: "XML 1.1 with a wrong end tag", text: ORIGINAL.replace('<?xml version="1.0"', '<?xml version="1.1"').replace("</p>", "</div>"), fault: /^Zeile \d+ Nicht wohlgeformt: <p> aus Zeile \d+ wird mit <\/div> geschlossen\. Start- und Endtag müssen gleich heißen\.$/, part: "</div>" },
    // The name of an option of libxml2 is text of the document, never a sign of a limit.
    { name: "an entity named like an option of libxml2", text: ORIGINAL.replace("Liebe Frau Meingast!", "Liebe Frau Meingast!&XML_PARSE_HUGE;"), fault: /^Zeile \d+ Nicht wohlgeformt: Die Entität &XML_PARSE_HUGE; ist nicht deklariert\. /, part: "&XML_PARSE_HUGE;" },
    { name: "a version beyond 1.x", text: ORIGINAL.replace('<?xml version="1.0"', '<?xml version="2.0"'), fault: /^Zeile \d+ Nicht wohlgeformt: Meldung des Parsers: „Unsupported version '2\.0'“$/, part: "<?xml" },
    // A reference to a character neither version allows, found by the editor in the text and named in words, also under 1.1.
    { name: "XML 1.1 with a reference to U+0000", text: ORIGINAL.replace('<?xml version="1.0"', '<?xml version="1.1"').replace("Liebe Frau Meingast!", "Liebe Frau Meingast!&#0;"), fault: /^Zeile \d+ Nicht wohlgeformt: Der Zeichenverweis verweist auf U\+0000, und das ist in XML nicht erlaubt, weder in Version 1\.0 noch in 1\.1\.$/, part: "&#0;" },
    { name: "a reference beyond Unicode", text: ORIGINAL.replace("Liebe Frau Meingast!", "Liebe Frau Meingast!&#x110000;"), fault: /^Zeile \d+ Nicht wohlgeformt: Der Zeichenverweis verweist auf eine Zahl jenseits von Unicode, und das ist in XML nicht erlaubt, weder in Version 1\.0 noch in 1\.1\.$/, part: "&#x110000;" },
  ];
  for (const c of cases) {
    assert.notEqual(c.text, ORIGINAL, c.name);
    const app = await openLetter(browser, server.origin, { bytes: Buffer.from(c.text, "utf8") });
    try {
      const { page } = app;
      await page.waitForFunction(() => /^(Fehler|Nicht|Wohlgeformt)/.test(document.getElementById("wf-label")?.textContent ?? ""), null, { timeout: 10000 }).catch(() => {});
      assert.equal(await labelOf(page, "wf-label"), `Fehler Zeile ${line(c.text, c.part)}`, c.name);
      // The file is named in a paragraph above the fault.
      assert.match((await status(page)).trim().replace(/^Die Datei o_szd\.1222\.tei\.xml ist beschädigt\..*\s+/, ""), c.fault, c.name);
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  }
  // A namespace name that is no absolute URI draws a warning of libxml2 and no error.
  const warned = ORIGINAL.replace("<body", '<body xmlns:x="foo"');
  const app = await openLetter(browser, server.origin, { bytes: Buffer.from(warned, "utf8") });
  try {
    await reads(app.page, "wf-label", "Wohlgeformt", 10000);
    assert.equal(await labelOf(app.page, "wf-label"), "Wohlgeformt");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
test("TC-VAL-04 Enter pressed before the patterns answer applies nothing when the answer suggests no action", async () => {
  const app = await openLetter(browser, server.origin, { prepare: slowCheck("match", 400) });
  try {
    const { page } = app;
    await reads(page, "work-label", "7 offene Stellen");
    await select(page, LONG_PASSAGE);
    await page.keyboard.press("Control+.");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(1500);
    assert.equal(await page.locator("#actions-items [data-suggested]").count(), 0, "the patterns suggest an action for the passage");
    assert.equal(await page.locator("dialog[open]").count(), 0, "a dialog was opened");
    assert.equal(await app.text(), ORIGINAL);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "actions", "an item took the focus without being chosen");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SEC-02 an action whose selection changed while its pattern ran writes nothing and says so", async () => {
  const app = await openLetter(browser, server.origin, { prepare: slowCheck("match", 400) });
  try {
    const { page } = app;
    await reads(page, "work-label", "7 offene Stellen");
    await select(page, LONG_PASSAGE);
    await page.keyboard.press("Control+.");
    await page.keyboard.press("s");
    // Another passage is selected while the menu keeps the focus, as an undo does.
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const at = view.state.doc.toString().indexOf("Liebe Frau Meingast!");
      view.dispatch({ selection: { anchor: at, head: at + 10 } });
    });
    await page.waitForFunction(() => /^Nicht ausgezeichnet/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 5000 }).catch(() => {});
    assert.equal((await status(page)).trim(), "Nicht ausgezeichnet: Die Auswahl hat sich geändert, während das Muster der Aktion geprüft wurde. Der Text ist unverändert.");
    assert.equal(await app.text(), ORIGINAL);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-07 a validation that waited behind the preparation of the schema names the time it really took", { timeout: 90000 }, async () => {
  const app = await openLetter(browser, server.origin, {
    limits: { validation: 6000 },
    prepare: answered("core/js/validate-worker.js", `self.addEventListener("message", () => {});\n`, "text/javascript"),
  });
  try {
    const { page } = app;
    await reads(page, "wf-label", "Wohlgeformt");
    const started = Date.now();
    await page.click("#check-button");
    await reads(page, "valid-label", "Nicht geprüft", 30000);
    const waited = (Date.now() - started) / 1000;
    const shown = (await status(page)).trim();
    const said = /^Nicht validiert: Die Prüfung gegen .+ hat nach (\d+(?:,\d)?) s nicht geantwortet und wurde beendet\. Das Dokument gilt als nicht validiert\.$/.exec(shown);
    assert.ok(said, shown);
    const seconds = Number(said[1].replace(",", "."));
    assert.ok(Math.abs(seconds - waited) < 1, `the message names ${seconds} s, the validation took ${waited} s`);
    assert.ok(seconds > 6.5, `the validation took ${seconds} s, which does not show the wait behind the preparation`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-VAL-04 validation reads the text as the string it is, whatever encoding its declaration names", { timeout: 120000 }, async () => {
  const app = await openLetter(browser, server.origin);
  try {
    // An identifier of letters beyond ASCII is a valid name only when its letters are read as they are.
    const named = ORIGINAL.replace("<body>", '<body xml:id="Grüße">');
    assert.notEqual(named, ORIGINAL);
    const variants = {
      "as it is": named,
      "Latin-1 declared": named.replace('encoding="UTF-8"', 'encoding="ISO-8859-1"'),
      "ASCII declared": named.replace('encoding="UTF-8"', 'encoding="US-ASCII"'),
      "UTF-16 declared": named.replace('encoding="UTF-8"', 'encoding="UTF-16"'),
    };
    assert.ok(Object.values(variants).slice(1).every((v) => v !== named), "the letter no longer declares UTF-8");
    const result = await app.page.evaluate(async (list) => {
      const { chooseSchema, createValidator } = await import("./core/js/validate.js");
      const { default: source } = await import("./edition/edition.js");
      const schema = await chooseSchema(source.schemas);
      const validator = createValidator(60000);
      /** @type {Record<string, string>} */
      const out = {};
      for (const [name, text] of Object.entries(list)) {
        const r = await validator.validate(text, schema.url);
        out[name] = r.ok ? JSON.stringify(r.value) : `not checked: ${r.cause} ${r.detail}`;
      }
      return out;
    }, variants);
    for (const name of Object.keys(variants)) assert.equal(result[name], result["as it is"], name);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
