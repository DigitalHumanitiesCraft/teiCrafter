// The draft (js/draft.js, TC-COL-04) and the folder store
// (js/folderstore.js, TC-COL-03) in a real browser: IndexedDB and locks over
// two windows, a crash of the browser, and a folder of the File System
// Access API. The modules run in the page of the editor before anything of
// the interface uses them.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { startServer } from "./harness.mjs";

const BASE = { commit: "c1", files: { "a.xml": "<a>base</a>", "a.app.xml": "<b/>" } };
/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;
/** @type {string} */
let profile;
/** @type {import("playwright").BrowserContext} */
let context;
const start = async () => {
  context = await chromium.launchPersistentContext(profile);
  await context.route("**/*", (route) => (route.request().url().startsWith(`${server.origin}/`) ? route.continue() : route.abort()));
};
before(async () => {
  server = await startServer();
  profile = await mkdtemp(join(tmpdir(), "teicrafter-drafts-"));
  await start();
});
after(async () => {
  await context.close();
  await server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

/**
 * Crashes the browser and waits until its processes are gone. The connection closes earlier, and a browser started on
 * the same profile meanwhile meets files the old one still holds.
 */
async function crash() {
  const session = await /** @type {import("playwright").Browser} */ (context.browser()).newBrowserCDPSession();
  const { processInfo } = await session.send("SystemInfo.getProcessInfo");
  const gone = new Promise((done) => context.once("close", () => done(undefined)));
  session.send("Browser.crash").catch(() => {});
  await gone;
  const runs = (/** @type {number} */ id) => {
    try {
      return process.kill(id, 0);
    } catch (err) {
      return /** @type {any} */ (err).code !== "ESRCH";
    }
  };
  const left = () => processInfo.filter(({ id }) => runs(id));
  for (const end = Date.now() + 20000; left().length && Date.now() < end; ) await new Promise((done) => setTimeout(done, 50));
  assert.deepEqual(left(), [], "the crashed browser still runs");
}

/** A page with the drafts of a person in an edition as `drafts`. */
async function open(person = "anna", place = "server/book/main") {
  const page = await context.newPage();
  await page.goto(`${server.origin}/core/VERSION.json`);
  await page.evaluate(async (who) => {
    const at = "/core/js/draft.js";
    const { createDrafts, createAutosave } = await import(at);
    Object.assign(window, { drafts: createDrafts({ storageKey: "test", ...who }), createAutosave });
  }, { person, place });
  return page;
}
/** @param {import("playwright").Page} page @param {string} call @param {any[]} args @returns {Promise<any>} */
const ask = (page, call, ...args) => page.evaluate(([name, list]) => /** @type {any} */ (window).drafts[name](...list), /** @type {const} */ ([call, args]));
const own = (/** @type {string} */ text) => ({ base: BASE, files: { ...BASE.files, "a.xml": text } });

test("a draft survives a crash of the browser with the state it was made from", async () => {
  const page = await open();
  assert.equal(await ask(page, "load", "a.xml"), null);
  const { id, ...first } = await ask(page, "save", "a.xml", own("<a>1</a>"), 0);
  assert.deepEqual(first, { revision: 1, saved: true });
  assert.match(id, /^[\w-]{36}$/);
  assert.deepEqual(await ask(page, "save", "a.xml", own("<a>2</a>"), 1), { id, revision: 2, saved: true });
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).drafts.hold("a.xml").then((/** @type {any} */ h) => !!h)), true);
  await crash();
  await start();
  const again = await open();
  const draft = await ask(again, "load", "a.xml");
  assert.deepEqual([draft.id, draft.revision, draft.base, draft.files], [id, 2, BASE, { ...BASE.files, "a.xml": "<a>2</a>" }]);
  assert.deepEqual((await ask(again, "list")).map((/** @type {any} */ d) => [d.document, d.commit]), [["a.xml", "c1"]]);
  // The window that held the document is gone, so it is free.
  assert.equal(await again.evaluate(() => /** @type {any} */ (window).drafts.hold("a.xml").then((/** @type {any} */ h) => !!h)), true);
  await ask(again, "remove", "a.xml", 2);
  await again.close();
});

test("one window writes a document, and it is free again once released or closed", async () => {
  const [one, two] = [await open(), await open()];
  const hold = (/** @type {import("playwright").Page} */ page, /** @type {string} */ name) =>
    page.evaluate(async (n) => {
      const held = await /** @type {any} */ (window).drafts.hold(n);
      /** @type {any} */ (window).held = held;
      return !!held;
    }, name);
  assert.equal(await hold(one, "b.xml"), true);
  assert.equal(await hold(two, "b.xml"), false);
  assert.equal(await hold(two, "c.xml"), true);
  await one.evaluate(() => /** @type {any} */ (window).held.release());
  await two.waitForFunction(async () => !!(await /** @type {any} */ (window).drafts.hold("b.xml")));
  await two.close();
  await one.waitForFunction(async () => !!(await /** @type {any} */ (window).drafts.hold("c.xml")));
  await one.close();
});

test("a window that does not know the stored revision overwrites and removes nothing", async () => {
  const [one, two] = [await open(), await open()];
  const { id } = await ask(one, "save", "d.xml", own("<a>one</a>"), 0);
  assert.deepEqual(await ask(two, "save", "d.xml", own("<a>two</a>"), 0), { id, revision: 1, saved: false });
  assert.equal(await ask(two, "remove", "d.xml", 0), false);
  assert.equal((await ask(two, "load", "d.xml")).files["a.xml"], "<a>one</a>");
  // After handing in the draft stands on a newer state.
  const next = { commit: "c2", files: { ...BASE.files, "a.xml": "<a>one</a>" } };
  await ask(one, "save", "d.xml", { base: next, files: { ...next.files, "a.app.xml": null } }, 1);
  const draft = await ask(two, "load", "d.xml");
  assert.deepEqual([draft.base, draft.files], [next, { "a.xml": "<a>one</a>", "a.app.xml": null }]);
  assert.equal(await ask(two, "remove", "d.xml", 2), true);
  assert.equal(await ask(one, "load", "d.xml"), null);
  await one.close();
  await two.close();
});

test("a draft belongs to its person and the place it is handed in to", async () => {
  const page = await open("anna");
  await ask(page, "save", "e.xml", own("<a>anna</a>"), 0);
  for (const [person, place] of [["berta", "server/book/main"], ["anna", "server/book/trial"], ["anna", "other/book/main"]]) {
    const other = await open(person, place);
    assert.equal(await ask(other, "load", "e.xml"), null);
    // Nor does it hold the document for them.
    assert.equal(await other.evaluate(() => /** @type {any} */ (window).drafts.hold("e.xml").then((/** @type {any} */ h) => !!h)), true);
    await other.close();
  }
  // Every draft in this browser can be shown with whose it is.
  assert.deepEqual((await ask(page, "list")).map((/** @type {any} */ d) => [d.document, d.person, d.place]), [["e.xml", "anna", "server/book/main"]]);
  await ask(page, "remove", "e.xml", 1);
  await page.close();
});

test("revisions rise over a removed draft, so an old window overwrites and removes nothing", async () => {
  const [one, two] = [await open(), await open()];
  const old = await ask(one, "save", "f.xml", own("<a>one</a>"), 0);
  await ask(two, "remove", "f.xml", 1);
  const next = await ask(two, "save", "f.xml", own("<a>two</a>"), 0);
  assert.ok(next.saved && next.revision > old.revision && next.id !== old.id);
  assert.equal((await ask(one, "save", "f.xml", own("<a>old</a>"), old.revision)).saved, false);
  assert.equal(await ask(one, "remove", "f.xml", old.revision), false);
  assert.equal((await ask(two, "load", "f.xml")).files["a.xml"], "<a>two</a>");
  await ask(two, "remove", "f.xml", next.revision);
  await one.close();
  await two.close();
});

test("a file added at the same commit gets its base", async () => {
  const page = await open();
  await ask(page, "save", "g.xml", own("<a>1</a>"), 0);
  const base = { commit: "c1", files: { ...BASE.files, "g.work.json": "{}" } };
  await ask(page, "save", "g.xml", { base, files: base.files }, 1);
  assert.deepEqual((await ask(page, "load", "g.xml")).base, base);
  await ask(page, "remove", "g.xml", 2);
  await page.close();
});

test("steady typing is saved every few seconds, and a failed save is tried again", async () => {
  const page = await open();
  const result = await page.evaluate(async () => {
    const wait = (/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms));
    let saves = 0;
    let fail = false;
    let failures = 0;
    const auto = /** @type {any} */ (window).createAutosave({ delay: 200, longest: 500, save: async () => { if (fail) throw new Error("full"); saves++; }, failed: () => failures++ });
    for (let i = 0; i < 18; i++) {
      auto.changed();
      await wait(50);
    }
    const typing = saves;
    await auto.flush();
    const rested = auto.pending();
    fail = true;
    auto.changed();
    await auto.flush();
    const failed = [failures, auto.pending()];
    fail = false;
    const before = saves;
    await auto.flush();
    return { typing: typing >= 1 && typing <= 3, rested, failed, tried: saves - before };
  });
  assert.deepEqual(result, { typing: true, rested: false, failed: [1, true], tried: 1 });
  await page.close();
});

test("the folder store works on a folder of the browser, and two windows write one after the other", async () => {
  const [one, two] = [await open(), await open()];
  for (const [page, person] of /** @type {const} */ ([[one, "anna"], [two, "berta"]])) {
    await page.evaluate(async (person) => {
      const at = "/core/js/folderstore.js";
      const { createFolderStore } = await import(at);
      const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle("book", { create: true });
      Object.assign(window, { store: createFolderStore({ folder, person, wait: 5 }) });
    }, person);
  }
  const call = (/** @type {import("playwright").Page} */ page, /** @type {string} */ name, /** @type {any[]} */ ...args) =>
    page.evaluate(([n, list]) => /** @type {any} */ (window).store[n](...list).then((/** @type {any} */ r) => r, (/** @type {any} */ e) => ({ kind: e.kind })), /** @type {const} */ ([name, args]));
  const empty = await call(one, "read", ["data/a.xml"]);
  assert.deepEqual(empty.files, { "data/a.xml": null });
  const writes = await Promise.all([one, two].map((page, i) => call(page, "write", { expected: empty.commit, files: { "data/a.xml": `<a>${i}ſ\r\n</a>` }, message: "m" })));
  assert.deepEqual(writes.map((w) => w.kind ?? "written").sort(), ["changed", "written"]);
  const now = await call(two, "read", ["data/a.xml"]);
  assert.equal(now.files["data/a.xml"], `<a>${writes[0].commit ? 0 : 1}ſ\r\n</a>`);
  assert.deepEqual((await call(two, "read", ["data/a.xml"], empty.commit)).files, { "data/a.xml": null });
  await one.close();
  await two.close();
});
